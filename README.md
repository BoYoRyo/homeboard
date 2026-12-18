# HomeBoard

家族向け情報ダッシュボード。リビングの縦型モニター向け。

## フェーズ

| Phase | 内容 | 状態 |
|-------|------|------|
| 1 | 時計・日付・月間カレンダー・祝日 | ✅ 実装済み |
| 2 | 天気（Open-Meteo） | ✅ 実装済み |
| 3 | 家族予定（TimeTree 連携） | ✅ 実装済み |

## 画面構成

```
┌─────────────────┐
│      時計        │  時・分を縦に大きく表示
│      日付        │
│   天気（今日）   │  天気・降水確率・現在気温・最高/最低
│  月間カレンダー  │  6週固定・祝日チップ
│  終日 | 時刻別   │  ← TimeTree 今日の予定
└─────────────────┘
```

## 技術スタック

- フロントエンド: 素の HTML / CSS / JS（フレームワークなし）
- 祝日: [holidays-jp](https://holidays-jp.github.io/api/v1/)（無料・APIキー不要）
- 天気: [Open-Meteo](https://api.open-meteo.com/)（無料・APIキー不要）
- 予定: TimeTree 内部 API（非公式・ローカルプロキシ経由）
- ホスティング: Vercel（静的 + サーバーレス関数）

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
`/api/events` で TimeTree の今日の予定を取得する。HTML、CSS、JS の変更はブラウザの再読み込みで反映される。
終了は `Ctrl+C`。TimeTree の設定が未完了でも画面の開発は可能。

## Vercel へのデプロイ

### 1. 環境変数をダッシュボードで設定

Vercel ダッシュボード → プロジェクト → **Settings → Environment Variables**:

| 変数名 | 値 |
|---|---|
| `TIMETREE_EMAIL` | TimeTree のメールアドレス |
| `TIMETREE_PASSWORD` | TimeTree のパスワード |
| `TIMETREE_CALENDAR` | カレンダー名（部分一致） |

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

TimeTree へのログインは **1 日 1 回**（日付ベースでキャッシュ）。
- ローカル: `session_cache.json`（gitignore 済み）
- Vercel: `/tmp/timetree_session.json`（関数コンテナ内）

毎日 0 時に `buildSchedule()` が呼ばれ、その最初のリクエストで再ログインする。

## デザイン方針

- 白黒（電子ペーパー対応）
- 今日：黒塗り・文字は背景色
- 土日・祝日：枠線で区別（色なし）
- フォントサイズは `clamp()` でレスポンシブ対応

## 注意事項

TimeTree の内部 API（非公式）を使用しているため、仕様変更により動作しなくなる可能性があります。
