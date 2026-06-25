# AI秘書 (Massage-app)

岡部郁生専用のAI秘書Webアプリです。

## 機能
- 📬 Gmail自動仕分け（毎日5時・12時）
- ✍️ 返信案4パターン生成（Gemini 2.5 Flash）
- 📝 Notionタスク登録
- 🔍 メール検索 + Gmail直リンク
- 📤 アプリ内Gmail送信

## URL
https://cjtnvvlj.gensparkclaw.com

## 技術スタック
- Node.js + Express（バックエンド）
- Vanilla HTML/CSS/JS（フロントエンド）
- Gemini 2.5 Flash API（AI）
- Notion API（タスク管理）
- gsk CLI（Gmail操作）

## セットアップ
```bash
npm install
cp .env.example .env  # 必要な環境変数を設定
pm2 start server.js --name ai-secretary
```

## 環境変数（.env）
```
NOTION_TOKEN=xxx
NOTION_DB_ID=xxx
GMAIL_ACCOUNT=xxx@gmail.com
ANTHROPIC_BASE_URL=https://www.genspark.ai/api/anthropic
PORT=3000
```

詳細は `AI秘書_仕様書.md` を参照。
