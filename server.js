require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const fetch = require('node-fetch');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const NOTION_TOKEN = process.env.NOTION_TOKEN;
const NOTION_DB_ID = process.env.NOTION_DB_ID;
const GMAIL_ACCOUNT = process.env.GMAIL_ACCOUNT;
const GSK_CMD = '/usr/bin/gsk';
const CONFIG_PATH = path.join(__dirname, 'config.json');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── CONFIG (APIキー等をUIから保存) ──────────────────────────────────────────
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {}
  return {};
}
function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}

// GET /api/config - 設定取得（キーはマスク）
app.get('/api/config', (req, res) => {
  const cfg = loadConfig();
  res.json({
    googleApiKey: cfg.googleApiKey ? '****' + cfg.googleApiKey.slice(-4) : '',
    hasGoogleKey: !!cfg.googleApiKey,
  });
});

// POST /api/config - 設定保存
app.post('/api/config', (req, res) => {
  const cfg = loadConfig();
  const { googleApiKey } = req.body;
  if (googleApiKey && !googleApiKey.startsWith('****')) cfg.googleApiKey = googleApiKey;
  saveConfig(cfg);
  res.json({ ok: true });
});

// ─── JSONパーサー（コードブロック・ネスト対応） ──────────────────────────────
function parseJsonReply(text) {
  // コードブロック除去
  let s = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  // 最初の { から最後の } を抽出
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end !== -1) {
    try {
      const raw = JSON.parse(s.slice(start, end + 1));
      // 値がオブジェクト（{subject,body}形式）の場合はbodyを抜き出す
      const normalize = v => {
        if (typeof v === 'string') return v;
        if (v && typeof v === 'object') return v.body || v.text || JSON.stringify(v);
        return String(v || '');
      };
      return {
        formal:  normalize(raw.formal),
        concise: normalize(raw.concise),
        casual:  normalize(raw.casual),
        short:   normalize(raw.short),
      };
    } catch {}
  }
  return { formal: s, concise: s, casual: s, short: s };
}

// ─── AI呼び出し (Gemini優先、なければClaude) ──────────────────────────────
async function callAI(systemPrompt, userMessage) {
  const cfg = loadConfig();
  const googleKey = cfg.googleApiKey || process.env.GOOGLE_API_KEY;

  if (googleKey) {
    // Gemini Flash 2.5 - 503時は最大3回リトライ
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${googleKey}`;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: systemPrompt + '\n\n' + userMessage }] }],
          generationConfig: { maxOutputTokens: 2048, temperature: 0.7 },
        }),
      });
      if (response.status === 503 && attempt < 3) {
        await new Promise(r => setTimeout(r, 2000 * attempt)); // 2秒・4秒待ってリトライ
        continue;
      }
      if (!response.ok) {
        const t = await response.text();
        throw new Error(`Gemini API error: ${response.status} ${t}`);
      }
      const data = await response.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
  }

  // フォールバック: Claude via Genspark
  const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  const ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL || 'https://www.genspark.ai/api/anthropic';
  const response = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-5',
      max_tokens: 2048,
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Claude API error: ${response.status} ${text}`);
  }
  const data = await response.json();
  return data.content[0].text;
}

// ─── gskヘルパー ──────────────────────────────────────────────────────────────
function runGsk(args) {
  return new Promise((resolve, reject) => {
    exec(`${GSK_CMD} ${args}`, { maxBuffer: 1024 * 1024 * 10, timeout: 60000 }, (err, stdout, stderr) => {
      if (err) reject({ error: err.message, stderr });
      else resolve(stdout);
    });
  });
}

function parseGskEmails(rawOutput) {
  try {
    const parsed = JSON.parse(rawOutput);
    if (parsed?.session_state?.emails) return parsed.session_state.emails;
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
}

// ─── EMAIL TRIAGE ─────────────────────────────────────────────────────────────
app.get('/api/emails/triage', async (req, res) => {
  try {
    const rawOutput = await runGsk(`gmail search --from_account ${GMAIL_ACCOUNT} --query "is:unread newer_than:1d"`);
    const emails = parseGskEmails(rawOutput);

    if (!emails || emails.length === 0) {
      return res.json({ archived: 0, read: 0, needsReview: 0, emails: [], rawEmails: [] });
    }

    const ARCHIVE_PATTERNS = [
      /ビズリーチ/i, /bizreach/i, /ambi/i, /マイナビ/i, /mynavi/i,
      /openwork/i, /シゴトai/i, /ai転職/i, /tech-camp/i, /capcut/i,
      /kredo/i, /manebu/i, /noreply@/i, /no-reply@/i, /newsletter/i,
      /リノベ/i, /不動産.*メール/i, /mag\.n2i\.jp/i,
    ];
    const REVIEW_PATTERNS = [
      /重要/i, /至急/i, /確認/i, /お願い/i, /ご連絡/i, /ご相談/i,
      /請求/i, /契約/i, /法務/i, /規約/i, /支払/i, /振込/i, /invoice/i,
    ];

    let archived = 0, read = 0;
    const reviewEmails = [];

    for (const email of emails) {
      const from = (email.from || '').toLowerCase();
      const subject = email.subject || '';
      if (ARCHIVE_PATTERNS.some(p => p.test(from) || p.test(subject))) { archived++; continue; }
      const isReview = REVIEW_PATTERNS.some(p => p.test(subject));
      const isPersonal = !/@(gmail\.com|yahoo|hotmail|outlook\.com|noreply|no-reply|newspicks|bizreach|mynavi|ambi|openwork|capcut|kredo|manebu|zkai|mail\.|info@|support@|update@)/i.test(from);
      if (isReview || isPersonal) {
        reviewEmails.push({
          id: email.id,
          subject: email.subject || '(件名なし)',
          from: email.from || '',
          summary: email.snippet || email.body?.slice(0, 100) || '',
          date: email.date || '',
        });
      } else {
        read++;
      }
    }

    res.json({ archived, read, needsReview: reviewEmails.length, emails: reviewEmails, rawEmails: emails });
  } catch (err) {
    console.error('Triage error:', err);
    res.status(500).json({ error: err.error || err.message || 'メール取得エラー' });
  }
});

// ─── EMAIL REPLY (アプリ内送信) ───────────────────────────────────────────────
app.post('/api/emails/send-reply', async (req, res) => {
  try {
    const { messageId, to, subject, body } = req.body;
    if (!body) return res.status(400).json({ error: '本文が必要です' });
    const safeBody = body.replace(/"/g, '\\"').replace(/\n/g, '\\n');
    let cmd;
    if (messageId) {
      cmd = `gmail reply --from_account ${GMAIL_ACCOUNT} --message_id "${messageId}" --body "${safeBody}" --skip_confirmation true`;
    } else {
      cmd = `gmail send --from_account ${GMAIL_ACCOUNT} --to "${to}" --subject "${subject || 'Re:'}" --body "${safeBody}" --skip_confirmation true`;
    }
    const result = await runGsk(cmd);
    res.json({ ok: true, result });
  } catch (err) {
    console.error('Send reply error:', err);
    res.status(500).json({ error: err.error || err.message || '送信エラー' });
  }
});

// ─── EMAIL REPLY DRAFT ────────────────────────────────────────────────────────
app.post('/api/emails/reply', async (req, res) => {
  try {
    const { subject, from, summary } = req.body;
    const prompt = `あなたは岡部郁生のビジネス秘書AIです。以下のメールへの返信文を4パターン作成してください。

必ず以下の形式のみで返答してください。他の説明・コードブロック・マークダウンは不要です：
{"formal":"（フォーマルな返信本文のみ）","concise":"（簡潔な返信本文のみ）","casual":"（カジュアルな返信本文のみ）","short":"（短い一言）"}

件名: \${subject}
差出人: \${from}
内容: \${summary}`;
    const result = await callAI('', prompt);
    const replies = parseJsonReply(result);
    res.json({ replies });
  } catch (err) {
    console.error('Email reply error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── SEARCH ───────────────────────────────────────────────────────────────────
app.get('/api/emails/search', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.status(400).json({ error: '検索クエリが必要です' });
    const rawOutput = await runGsk(`gmail search --from_account ${GMAIL_ACCOUNT} --query "${q}"`);
    const emails = parseGskEmails(rawOutput);
    res.json({ emails, total: emails.length });
  } catch (err) {
    res.status(500).json({ error: err.error || err.message });
  }
});

// ─── URLコンテンツ取得ヘルパー ───────────────────────────────────────────────
async function fetchContext(input) {
  input = input.trim();

  // Gmail URL → メールスレッド取得
  const gmailMatch = input.match(/mail\.google\.com\/mail.*[/#](.*?)$/);
  if (gmailMatch) {
    const msgId = gmailMatch[1].replace(/[^a-zA-Z0-9]/g, '');
    try {
      const raw = await runGsk(`gmail read --from_account ${GMAIL_ACCOUNT} --message_id "${msgId}"`);
      const d = JSON.parse(raw);
      const emails = d?.session_state?.emails || [];
      if (emails.length > 0) {
        const e = emails[0];
        return { type: 'gmail', content: `件名: ${e.subject||''}
差出人: ${e.from||''}
本文:
${e.body||e.snippet||''}`, subject: e.subject, from: e.from };
      }
    } catch {}
    return { type: 'gmail', content: `Gmail URL: ${input}（本文取得失敗）` };
  }

  // 通常URL → Webページ取得
  if (/^https?:\/\//.test(input)) {
    try {
      const res = await fetch(input, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 10000 });
      let html = await res.text();
      // HTMLタグ除去・テキスト抽出（簡易）
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 3000);
      return { type: 'url', content: `URL: ${input}

内容:
${text}` };
    } catch (e) {
      return { type: 'url', content: `URL: ${input}（取得失敗: ${e.message}）` };
    }
  }

  // 通常テキスト
  return { type: 'text', content: input };
}

// ─── REPLY DRAFT (テキスト/URL両対応) ────────────────────────────────────────
app.post('/api/reply-draft', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'テキストが必要です' });

    // URLかテキストか判定して内容取得
    const ctx = await fetchContext(text);

    const prompt = `あなたは岡部郁生のビジネス秘書AIです。以下の内容への返信文を4パターン作成してください。

必ず以下の形式のみで返答してください。他の説明・コードブロック・マークダウンは不要です：
{"formal":"（フォーマルな返信本文のみ）","concise":"（簡潔な返信本文のみ）","casual":"（カジュアルな返信本文のみ）","short":"（短い一言）"}

内容:
${ctx.content}`;

    const result = await callAI('', prompt);
    const replies = parseJsonReply(result);
    res.json({ replies, contextType: ctx.type });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── TASKS ────────────────────────────────────────────────────────────────────
const PRIORITY_MAP = { high: '高', medium: '中', low: '低' };

app.get('/api/tasks/today', async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const response = await fetch(`https://api.notion.com/v1/databases/${NOTION_DB_ID}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${NOTION_TOKEN}`,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28',
      },
      body: JSON.stringify({
        filter: { property: '実行日', date: { equals: today } },
        sorts: [{ property: '実行日', direction: 'ascending' }],
      }),
    });
    const data = await response.json();
    const tasks = (data.results || []).map(page => ({
      id: page.id,
      title: page.properties['タイトル']?.title?.[0]?.plain_text || '(無題)',
      dueDate: page.properties['実行日']?.date?.start || null,
      priority: page.properties['優先順位']?.select?.name || null,
      status: page.properties['ステータス']?.status?.name || null,
    }));
    res.json({ tasks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tasks', async (req, res) => {
  try {
    const { title, dueDate, priority } = req.body;
    if (!title) return res.status(400).json({ error: 'タイトルが必要です' });
    const priorityLabel = PRIORITY_MAP[priority] || '中';
    const properties = {
      'タイトル': { title: [{ text: { content: title } }] },
    };
    if (dueDate) {
      const d = new Date(dueDate);
      properties['実行日'] = { date: { start: d.toISOString() } };
    }
    if (priority) {
      properties['優先順位'] = { select: { name: priorityLabel } };
    }
    const response = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${NOTION_TOKEN}`,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28',
      },
      body: JSON.stringify({ parent: { database_id: NOTION_DB_ID }, properties }),
    });
    const page = await response.json();
    if (page.object === 'error') throw new Error(`Notion API error: ${response.status} ${JSON.stringify(page)}`);
    res.json({ success: true, page });
  } catch (err) {
    console.error('Task creation error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── HEALTH ───────────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  const cfg = loadConfig();
  res.json({ status: 'ok', timestamp: new Date().toISOString(), hasGoogleKey: !!cfg.googleApiKey });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => console.log(`AI秘書サーバー起動: http://localhost:${PORT}`));
