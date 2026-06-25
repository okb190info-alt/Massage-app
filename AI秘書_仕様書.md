# AI秘書アプリ 仕様書
**作成日：2026-06-25**
**最終更新：2026-06-25**
**対象者：岡部郁生**

---

## 🧭 これは何？

岡部さんのGmail・Notion・返信業務を自動化する**個人専用のWebアプリ**です。
スマホからでもPCからでもブラウザで開いて使えます。

**URL：** https://cjtnvvlj.gensparkclaw.com  
**GitHub：** https://github.com/okb190info/Massage-app

---

## 🎯 背景とプランニング

### 課題
- メールが溜まる（転職サービス・広告・メルマガが多い）
- 返信が必要なメールを見落としやすい
- Notionへのタスク登録が手間
- 仕事用・プライベート用のメールが混在

### 解決策
1. **自動仕分け** → 不要メールは自動アーカイブ、重要メールだけ通知
2. **返信案自動生成** → 文章・URLを貼るだけで4パターン出す
3. **Notionワンクリック登録** → フォームに入れるだけでカレンダーにも反映
4. **毎朝・昼の自動チェック** → 放置しても勝手に処理

---

## 🗂️ 機能一覧

### 機能①：メール自動仕分け（毎日5時・12時に自動実行）

| 種類 | 対象 | 処理 |
|---|---|---|
| 🗑️ 自動アーカイブ | ビズリーチ・AMBI・広告・メルマガ等 | 自動で既読＋アーカイブ |
| ⚠️ 要確認 | クライアント・法律・金融・個人名 | 返信案4パターン生成＋通知 |
| 📋 情報系 | ニュース・お知らせ | 既読にするだけ |

仕分けはルールベース（AI不使用）で高速動作。クレジット消費ゼロ。

### 機能②：クイック返信案生成（ホーム画面）

| 入力方法 | 動作 |
|---|---|
| メール・LINE・Slack等の文章を貼り付け | 内容を読んで返信案4パターン生成 |
| 一般WebページURL | ページ内容を取得して返信案生成 |
| Gmail URL | **不可**（ログイン認証の制限）→「返信案を見る」ボタンを使用 |

**4パターン：**
- フォーマル（丁寧・敬語）
- 簡潔（短くてプロ）
- カジュアル（少し柔らかい）
- 短め（「承知しました」系）

### 機能③：要確認メールへの返信（ホーム画面）

1. 「メールをチェック」ボタン → 未読メールを取得・仕分け
2. 要確認メールのカードに「✍️ 返信案を見る」ボタン
3. モーダルで4パターン返信案を表示（編集可能）
4. 「📤 送信」ボタンでアプリ内から直接Gmail送信
5. 「✉️ Gmailで開く」ボタンでGmail画面に直接ジャンプ

### 機能④：Notionタスク登録

タイトル＋日時＋優先度を入力 → Notionタスク管理DBにワンタップ登録。  
実行日・優先順位（高/中/低）・ステータス（未着手）が自動セット。

### 機能⑤：メール検索

キーワードを入れるだけでGmail全体を検索。  
検索結果に「✉️ 開く」ボタンでGmailに直接ジャンプ。

### 機能⑥：月次メール診断（毎月1日）

メール全体を読んで「このサブスク解約できそう」「このサービス使ってる？」などを提案。

### 機能⑦：設定画面（⚙️タブ）

- Google AI APIキーをUI上から入力・変更可能
- 設定はサーバー側の `config.json` に保存
- 連携サービス一覧（Gmail・Notion・自動実行スケジュール）を確認可能

---

## 🤖 AI エンジン

| 優先順位 | AI | 用途 | コスト |
|---|---|---|---|
| 1位（優先） | **Gemini 2.5 Flash** | 返信案生成 | Google AI Studio（無料枠あり） |
| 2位（フォールバック） | **Claude Sonnet 4.6** | Gemini使用不可時 | Genspark Plusプラン消費 |

- Gemini APIキーが設定されていればGeminiを使用（Claude消費ゼロ）
- Gemini 503エラー時は自動で最大3回リトライ（2秒・4秒待ち）

---

## 🏗️ 技術的な仕組み（非エンジニア向け）

```
岡部さん（スマホ/PC）
    ↓ ブラウザでアクセス
【Webアプリ画面】← index.html（見た目）
    ↓ API呼び出し
【サーバー（Node.js）】← server.js（頭脳）
    ├─ gsk（Gensparkツール）→ Gmail操作
    ├─ Notion API → タスクDB操作
    └─ Gemini/Claude API → 返信案生成
```

### 各パーツの役割

| パーツ | 場所 | 役割 |
|---|---|---|
| `index.html` | `/var/www/ai-secretary/public/` | 画面（見た目） |
| `server.js` | `/var/www/ai-secretary/` | サーバー（API処理） |
| `.env` | `/var/www/ai-secretary/` | 秘密情報（Notion Token等） |
| `config.json` | `/var/www/ai-secretary/` | UIから変更可能な設定（APIキー等） |
| `pm2` | VM上で常時起動 | サーバーを24時間動かし続ける |
| `Caddy` | VM上のWebサーバー | URLをサーバーに繋ぐ |
| `cron` | OpenClawスケジューラ | 毎朝・昼に自動実行 |

---

## 🔑 連携サービス

| サービス | 用途 | 認証方法 |
|---|---|---|
| Gmail（okb190.info@gmail.com） | メール読み取り・送信 | Genspark OAuth（gskコマンド） |
| Notion タスク管理DB | タスク登録・取得 | Integration Token |
| Gemini 2.5 Flash | 返信案生成 | Google AI APIキー |
| Claude Sonnet 4.6 | フォールバックAI | Genspark APIキー |

### 重要な設定値（.env / config.json）
```
NOTION_TOKEN = ntn_495876...（Notion Integration Token）
NOTION_DB_ID = 70eb8ba7...（タスク管理DBのID）
GMAIL_ACCOUNT = okb190.info@gmail.com
GOOGLE_API_KEY = AQ.Ab8RN... （config.jsonにも保存）
```

---

## 📡 APIエンドポイント一覧

| メソッド | パス | 機能 |
|---|---|---|
| GET | `/api/health` | サーバー死活確認 |
| GET | `/api/emails/triage` | 未読メール取得・仕分け |
| POST | `/api/emails/reply` | メールへの返信案生成 |
| POST | `/api/emails/send-reply` | アプリ内Gmail送信 |
| GET | `/api/emails/search?q=xxx` | メール検索 |
| POST | `/api/reply-draft` | テキスト/URLから返信案生成 |
| GET | `/api/tasks/today` | 今日のNotionタスク取得 |
| POST | `/api/tasks` | Notionタスク登録 |
| GET | `/api/config` | API設定取得（マスク表示） |
| POST | `/api/config` | API設定保存 |

---

## 📁 ファイル構成

```
/var/www/ai-secretary/
├── server.js          ← サーバー本体（全APIロジック）
├── package.json       ← 使用ライブラリ（express/dotenv/node-fetch/cors）
├── .env               ← 秘密情報（GitHubに入れない）
├── config.json        ← UIから変更可能な設定
└── public/
    ├── index.html     ← アプリ画面（HTML/CSS/JS 1ファイル）
    └── manifest.json  ← PWA設定（ホーム画面追加用）

/home/work/.openclaw/workspace/
├── prompts/
│   └── mail_triage_prompt.md  ← 仕分けプロンプト
└── docs/
    └── AI秘書_仕様書.md       ← この仕様書
```

---

## 🎨 デザイン仕様

- **ベース：** ホワイト系（#f8fafc）
- **アクセント：** インディゴ（#6366f1）
- **モバイルファースト：** スマホで使いやすいボトムナビ
- **PWA対応：** ホーム画面に追加でアプリのように動作

---

## ⏰ 自動実行スケジュール

| 時刻（JST） | 処理内容 |
|---|---|
| 毎日 5:00 | Gmail仕分け → 要確認メールをGensparkチャットに報告 |
| 毎日 12:00 | Gmail仕分け → 要確認メールをGensparkチャットに報告 |
| 毎月 1日 10:00 | メール全体を診断 → サブスク・登録サービスの整理提案 |

---

## 📱 スマホでアプリっぽく使う（PWA）

1. スマホのブラウザで https://cjtnvvlj.gensparkclaw.com を開く
2. 「ホーム画面に追加」をタップ
3. アイコンが追加され、アプリのように起動できる

---

## 🔧 メンテナンス

### サーバー再起動
```bash
pm2 restart ai-secretary
```
### ログ確認
```bash
pm2 logs ai-secretary
```
### Notion Tokenが切れた場合
1. https://www.notion.so/my-integrations でトークンを再生成
2. `/var/www/ai-secretary/.env` の `NOTION_TOKEN=` を更新
3. `pm2 restart ai-secretary`

### Google APIキーの変更
アプリの「⚙️設定」タブから変更可能。

---

## 🗺️ 今後の拡張アイデア

| アイデア | 難易度 | 効果 |
|---|---|---|
| 仕事用Gmail追加（ikuo.okabe@blued.jp） | 低 | Genspark側で連携できれば即対応可能 |
| Google Calendar連携 | 低 | スケジュールとNotion両方に同時登録 |
| LINE Bot連携 | 中 | LINEから「メール確認して」と話しかけられる |
| Slack通知 | 低 | 要確認メールをSlackに送る |

---

*このアプリはVM（okb190-info-96fcfe6c-3104-vm.azure.gensparkclaw.com）上で動いています。*
*VMが起動している限り24時間稼働します。*
