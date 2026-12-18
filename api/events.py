"""Vercel サーバーレス関数 — TimeTree 今日から7日間の予定を返す

Vercelでは認証セッションを暗号化してRedisに保存する。
セッションの期限切れを確認した場合だけ再ログインする。

Vercel 環境変数（ダッシュボードで設定）:
  TIMETREE_EMAIL
  TIMETREE_PASSWORD
  TIMETREE_CALENDAR
  KV_REST_API_URL
  KV_REST_API_TOKEN
  TIMETREE_SESSION_KEY
"""

import json
import os
import time
import uuid
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler
from datetime import datetime, timezone, timedelta

JST = timezone(timedelta(hours=9))

BASE        = 'https://timetreeapp.com/api/v1'
UA          = 'web/2.1.0/en'
SESSION_KEY = 'homeboard:timetree:session'
LOGIN_LOCK = 'homeboard:timetree:login-lock'
LOGIN_COOLDOWN = 'homeboard:timetree:login-cooldown'

EMAIL    = os.environ.get('TIMETREE_EMAIL', '')
PASSWORD = os.environ.get('TIMETREE_PASSWORD', '')
CAL_NAME = os.environ.get('TIMETREE_CALENDAR', '')

# ── API ヘルパー ───────────────────────────────────────────

def api(path, method='GET', body=None, session_id=None):
    req = urllib.request.Request(f'{BASE}{path}', method=method)
    req.add_header('Content-Type', 'application/json')
    req.add_header('X-Timetreea', UA)
    if session_id:
        req.add_header('Cookie', f'_session_id={session_id}')
    if body:
        req.data = json.dumps(body).encode()
    with urllib.request.urlopen(req, timeout=10) as res:
        cookies = {}
        for h in (res.headers.get_all('Set-Cookie') or []):
            if '_session_id=' in h:
                cookies['_session_id'] = h.split('_session_id=')[1].split(';')[0]
        return json.loads(res.read()), cookies

# ── 認証セッションの永続化 ──────────────────────────────────

def redis_command(*command):
    url = os.environ.get('KV_REST_API_URL') or os.environ.get('UPSTASH_REDIS_REST_URL')
    token = os.environ.get('KV_REST_API_TOKEN') or os.environ.get('UPSTASH_REDIS_REST_TOKEN')
    if not url or not token:
        raise RuntimeError('認証セッションの保存先が未設定です')

    req = urllib.request.Request(url.rstrip('/') + '/', data=json.dumps(command).encode(), method='POST')
    req.add_header('Authorization', f'Bearer {token}')
    req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=5) as res:
            response = json.loads(res.read())
    except (OSError, ValueError) as e:
        raise RuntimeError('認証セッションの保存先に接続できません') from e
    if 'error' in response or 'result' not in response:
        raise RuntimeError('認証セッションの保存先でエラーが発生しました')
    return response['result']


def session_cipher():
    # ローカルプロキシは従来のファイルを使用するので外部ライブラリは不要。
    from cryptography.fernet import Fernet

    key = os.environ.get('TIMETREE_SESSION_KEY', '')
    if not key:
        raise RuntimeError('認証セッションの暗号化キーが未設定です')
    try:
        return Fernet(key.encode('ascii'))
    except (ValueError, UnicodeError) as e:
        raise RuntimeError('認証セッションの暗号化キーが無効です') from e


def decrypt_session(cipher, encrypted):
    from cryptography.fernet import InvalidToken

    try:
        return cipher.decrypt(encrypted.encode('ascii')).decode('utf-8')
    except (InvalidToken, UnicodeError, AttributeError) as e:
        raise RuntimeError('保存された認証セッションを復号できません') from e


def read_session(cache_file=None):
    if cache_file is None:
        cipher = session_cipher()
        encrypted = redis_command('GET', SESSION_KEY)
        return decrypt_session(cipher, encrypted) if encrypted else None

    try:
        cached = json.loads(cache_file.read_text(encoding='utf-8'))
    except (FileNotFoundError, json.JSONDecodeError):
        return None
    return cached.get('session_id') or None


def save_session(session_id, cache_file=None):
    if cache_file is None:
        encrypted = session_cipher().encrypt(session_id.encode()).decode('ascii')
        if redis_command('SET', SESSION_KEY, encrypted) != 'OK':
            raise RuntimeError('認証セッションを保存できませんでした')
        return

    temporary = cache_file.with_name(cache_file.name + '.tmp')
    temporary.write_text(json.dumps({'session_id': session_id}), encoding='utf-8')
    temporary.replace(cache_file)


def keep_session_cookie(session_id, cookies, cache_file=None):
    updated = cookies.get('_session_id')
    if not updated or updated == session_id:
        return session_id

    if cache_file is not None:
        if read_session(cache_file) == session_id:
            save_session(updated, cache_file)
        return updated

    cipher = session_cipher()
    previous = redis_command('GET', SESSION_KEY)
    if previous and decrypt_session(cipher, previous) == session_id:
        replacement = cipher.encrypt(updated.encode()).decode('ascii')
        # 他の処理でセッションが更新されていれば、古い応答で上書きしない。
        redis_command('EVAL', "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('SET', KEYS[1], ARGV[2]) else return 0 end", 1, SESSION_KEY, previous, replacement)
    return updated


# ── 認証（セッション欠損・認証期限切れ時のみログイン） ──────────

def login():
    print('[TimeTree] Refreshing authentication session', flush=True)
    _, ck = api('/auth/email/signin', 'PUT', {
        'uid': EMAIL, 'password': PASSWORD, 'uuid': uuid.uuid4().hex,
    })
    sid = ck.get('_session_id', '')
    if not sid:
        raise RuntimeError('TimeTree ログイン失敗（メール/パスワードを確認してください）')
    return sid

def get_session(cache_file=None, invalid_session=None):
    cached = read_session(cache_file)
    if cached and cached != invalid_session:
        return cached

    if cache_file is not None:
        session_id = login()
        save_session(session_id, cache_file)
        return session_id

    # 複数のVercelインスタンスから同時にログインしないよう共有ロックを使用する。
    owner = uuid.uuid4().hex
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if redis_command('SET', LOGIN_LOCK, owner, 'NX', 'EX', 45) == 'OK':
            try:
                cached = read_session()
                if cached and cached != invalid_session:
                    return cached
                if redis_command('SET', LOGIN_COOLDOWN, '1', 'NX', 'EX', 300) != 'OK':
                    raise RuntimeError('TimeTreeへの再ログインを一時的に待機しています')
                session_id = login()
                save_session(session_id)
                return session_id
            finally:
                try:
                    redis_command('EVAL', "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end", 1, LOGIN_LOCK, owner)
                except RuntimeError:
                    # ロックには有効期限があるため、保存済みのセッションはそのまま利用する。
                    pass

        time.sleep(0.5)
        cached = read_session()
        if cached and cached != invalid_session:
            return cached

    raise RuntimeError('TimeTreeへのログイン処理中です。しばらくしてから再試行してください')

# ── 予定取得 ──────────────────────────────────────────────

def to_dt(ts):
    if ts > 1e11:
        ts /= 1000
    return datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(JST)

def format_schedule(events, today=None):
    """日本時間の今日から7日分を時系列に整形する。"""
    today = today or datetime.now(tz=JST).date()
    end = today + timedelta(days=7)
    rows = []
    allday, timed = [], []

    for ev in events:
        raw = ev.get('start_at')
        if not raw:
            continue
        start = to_dt(raw)
        event_date = start.date()
        if event_date >= end:
            continue
        all_day = bool(ev.get('all_day'))
        if event_date < today:
            raw_end = ev.get('end_at')
            if not raw_end or to_dt(raw_end) <= datetime.combine(today, datetime.min.time(), tzinfo=JST):
                continue
            event_date = today

        title = ev.get('title') or '(無題)'
        event_time = '終日' if all_day else ('継続中' if start.date() < today else start.strftime('%H:%M'))
        rows.append({'date': event_date.isoformat(), 'time': event_time, 'title': title, 'all_day': all_day})

        # 従来の当日分レスポンスも提供する。
        if start.date() == today:
            if all_day:
                allday.append(title)
            else:
                timed.append({'time': event_time, 'title': title})

    rows.sort(key=lambda row: (row['date'], not row['all_day'], row['time'] != '継続中', row['time']))
    timed.sort(key=lambda item: item['time'])
    return {'date': today.isoformat(), 'events': rows, 'allday': allday, 'timed': timed}


def fetch_schedule(cache_file=None):
    if not all([EMAIL, PASSWORD, CAL_NAME]):
        raise RuntimeError('環境変数 TIMETREE_EMAIL / PASSWORD / CALENDAR が未設定です')

    sid = get_session(cache_file)
    try:
        data, cookies = api('/calendars?since=0', session_id=sid)
    except urllib.error.HTTPError as e:
        if e.code not in (401, 403):
            raise
        sid = get_session(cache_file, invalid_session=sid)
        data, cookies = api('/calendars?since=0', session_id=sid)
    sid = keep_session_cookie(sid, cookies, cache_file)
    calendars = data.get('calendars', [])
    target = next((c for c in calendars if CAL_NAME in c.get('name', '')), None)
    if not target:
        names = [c.get('name') for c in calendars]
        raise RuntimeError(f'カレンダー "{CAL_NAME}" が見つかりません。利用可能: {names}')

    cal_id = target.get('id') or target.get('uuid') or target.get('token')

    events_data, cookies = api(f'/calendar/{cal_id}/events/sync?since=0', session_id=sid)
    keep_session_cookie(sid, cookies, cache_file)
    events = events_data.get('events', [])

    return format_schedule(events)

# ── Vercel ハンドラ ────────────────────────────────────────

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            payload = json.dumps(fetch_schedule(), ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(payload)
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(str(e).encode())

    def log_message(self, fmt, *args):
        pass
