# HomeBoard

家族向け情報ダッシュボード。リビングの縦型モニター向け。

## フェーズ

| Phase | 内容 | 状態 |
|-------|------|------|
| 1 | 時計・日付・祝日 | ✅ 実装済み |
| 2 | 天気（Open-Meteo） | ✅ 実装済み |
| 3 | 家族予定（TimeTree 連携・今日から7日間） | ✅ 実装済み |

## 画面構成

```
┌─────────────────┐
│      時計        │  時・分を縦に大きく表示
│      日付        │
│ 天気 | ゴミ出し │  今日の天気・収集品目
│  時間別の天気    │  6時〜21時の気温・降水確率
│  7日間の予定     │  ← TimeTree・祝日を日付順に表示
└─────────────────┘
```

## 技術スタック

- フロントエンド: 素の HTML / CSS / JS（フレームワークなし）
- 祝日: [holidays-jp](https://holidays-jp.github.io/api/v1/)（無料・APIキー不要）
- 天気: [Open-Meteo](https://open-meteo.com/en/docs)（東大和市役所付近の地点別予報、当日の最高・最低気温、6〜21時の3時間帯ごとの天気・気温・最大降水確率）
- 予定: TimeTree 内部 API（非公式・ローカルプロキシ経由）
- ホスティング: Vercel（静的 + サーバーレス関数）

## ゴミ出しカレンダーの更新

東大和市の芋窪・蔵敷・上北台・立野地区の収集予定を、`garbage-calendar.js` に月ごとに登録している。現在の登録期間は2026年10月〜2027年9月。

次期の[公式ごみ排出カレンダー](https://www.city.higashiyamato.lg.jp/kurashi/gomirecycle/1001937.html)が公開されたら、該当地区の簡易版PDFを確認して次の12か月分の日付を追加し、GitHubへプッシュする。年末年始などの収集休止日は配列に含めない。
登録期間外は「日程未登録」と表示する。

## Windows でローカル開発する

PowerShell を使用する。Git for Windows と Python 3.12 が必要。
Python の外部ライブラリのインストールは不要。

### 1. 環境変数を設定

Windows の「環境変数を編集」でユーザー環境変数に以下の3項目を設定し、PowerShell を開き直す。すでに移行済みの場合は設定不要。

| 変数名 | 値 |
|-------|----|
| `TIMETREE_EMAIL` | TimeTree のメールアドレス |
| `TIMETREE_PASSWORD` | TimeTree のパスワード |
| `TIMETREE_CALENDAR` | カレンダー名（部分一致） |

### 2. 開発サーバーを起動

```powershell
py -3 proxy.py
```

ブラウザで [http://localhost:3001/](http://localhost:3001/) を開く。
`/api/events` で TimeTree の今日から7日間の予定を取得する。HTML、CSS、JS の変更はブラウザの再読み込みで反映される。
終了は `Ctrl+C`。TimeTree の設定が未完了でも画面の開発は可能。

## Vercel へのデプロイ

### 1. 環境変数をダッシュボードで設定

Vercel ダッシュボード → プロジェクト → **Settings → Environment Variables**:

| 変数名 | 値 |
|---|---|
| `TIMETREE_EMAIL` | TimeTree のメールアドレス |
| `TIMETREE_PASSWORD` | TimeTree のパスワード |
| `TIMETREE_CALENDAR` | カレンダー名（部分一致） |

Vercel 本番環境では、Upstash Redis 連携が設定する `KV_REST_API_URL` と `KV_REST_API_TOKEN`、および `TIMETREE_SESSION_KEY`（Fernet 暗号化キー）も必要。

### 2. GitHub 経由でデプロイ

Vercel のプロジェクト設定で Git リポジトリ `BoYoRyo/homeboard` と Production Branch `main` の接続を確認する。接続済みであれば、Windows から通常の Git 操作でデプロイできる。

```powershell
git status
git add <変更したファイル>
git commit -m "変更内容"
git push origin main
```

Vercel の Deployments でビルドの成功を確認する。`/api/events` のサーバーレス関数もデプロイされる。

### セッション管理

TimeTree の認証セッションは期限切れまで再利用する。
- ローカル: `session_cache.json`（gitignore 済み）
- Vercel: Upstash Redis の無料プランに暗号化して保存。複数の関数インスタンスで同時ログインしないよう共有ロックを使用する。

予定は30分ごと、および日付変更時に更新する。保存先が一時的に利用できない場合や、通信障害が発生した場合は再ログインを繰り返さず次回の更新を待つ。

## デザイン方針

- 白黒（電子ペーパー対応）
- 今日：黒塗り・文字は背景色
- 土日・祝日：枠線で区別（色なし）
- フォントサイズは `clamp()` でレスポンシブ対応

## 注意事項

TimeTree の内部 API（非公式）を使用しているため、仕様変更により動作しなくなる可能性があります。
