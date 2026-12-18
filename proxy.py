#!/usr/bin/env python3
"""HomeBoard ローカル開発サーバー

使い方:
  TimeTree の環境変数を設定して python proxy.py を実行。
  http://localhost:3001/ で HomeBoard を開く。

エンドポイント:
  GET /api/events  → 今日から7日間の予定を JSON で返す
  GET /events      → 従来のローカルプロキシ用
"""

import json
import mimetypes
import os
import time
from http.server import HTTPServer, BaseHTTPRequestHandler
from datetime import datetime
from pathlib import Path
from api.events import JST, fetch_schedule as fetch_timetree_schedule

mimetypes.add_type('font/woff2', '.woff2')

# ── 環境変数から読み込み（ファイルには保存しない）─────────

EMAIL    = os.environ.get('TIMETREE_EMAIL', '')
PASSWORD = os.environ.get('TIMETREE_PASSWORD', '')
CAL_NAME = os.environ.get('TIMETREE_CALENDAR', '')

# ── 定数 ──────────────────────────────────────────────────

CACHE_FILE = Path(__file__).parent / 'session_cache.json'
PORT       = 3001
STATIC_FILES = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/style.css': 'style.css',
    '/script.js': 'script.js',
    '/garbage-calendar.js': 'garbage-calendar.js',
    '/assets/clock-roboto-thin.woff2': 'assets/clock-roboto-thin.woff2',
}

# レスポンスの in-memory キャッシュ（5分）
_cache: dict = {'data': None, 'at': 0}
CACHE_TTL = 5 * 60

# ── 予定取得 ──────────────────────────────────────────────

def fetch_schedule():
    """今日から7日間の予定を取得する。"""
    if not all([EMAIL, PASSWORD, CAL_NAME]):
        raise RuntimeError('環境変数 TIMETREE_EMAIL / TIMETREE_PASSWORD / TIMETREE_CALENDAR が未設定です')
    now = time.time()
    today = datetime.now(tz=JST).date()
    if _cache['data'] and _cache['data']['date'] == today.isoformat() and now - _cache['at'] < CACHE_TTL:
        return _cache['data']

    result = fetch_timetree_schedule(CACHE_FILE)

    _cache['data'] = result
    _cache['at']   = now
    return result

# ── HTTP サーバー ─────────────────────────────────────────

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path in STATIC_FILES:
            file_path = Path(__file__).parent / STATIC_FILES[path]
            payload = file_path.read_bytes()
            content_type = mimetypes.guess_type(file_path.name)[0] or 'application/octet-stream'
            if content_type.startswith('text/') or content_type == 'application/javascript':
                content_type += '; charset=utf-8'
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(payload)
            return
        if path not in ('/events', '/api/events'):
            self.send_error(404)
            return
        try:
            payload = json.dumps(fetch_schedule(), ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(payload)
        except Exception as e:
            print(f'[proxy] エラー: {e}')
            self.send_response(500)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(str(e).encode())

    def log_message(self, fmt, *args):
        pass  # アクセスログは省略

if __name__ == '__main__':
    print(f'[proxy] http://localhost:{PORT}/ で起動')
    if not all([EMAIL, PASSWORD, CAL_NAME]):
        print('[proxy] TimeTree の環境変数が未設定です。画面のみ確認できます。')
    HTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
