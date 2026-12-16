// Production's Telegram bots (Sean, 2026-11-05) — the team's group only.
//
// The assistant (TELEGRAM_ASSISTANT_BOT_TOKEN, webhook ?bot=assistant; assistant.ts) is the one bot Sean
// talks to there — every message is for it, no @ needed. It answers questions about orders, keeps his
// to-do list, and hands jobs to the other two: ExcelFormAgent's form filling (a kertas kerja → FORM
// ANUGERAH) and ReviewAgent's work (a file compared with an order; Shipment Date / Function Date /
// Remark changed once Sean confirms). It also sends his morning / evening reports (telegram-notify).
//
// The review bot @PjsbReviewAgent (TELEGRAM_BOT_TOKEN) answers in the group only when mentioned:
//   • a salesman's message (pasted, or replied to) → the Shipment Date / Function Date / Remark changes
//     it asks for, as a preview. Production applies them on the order page (Apply / Dismiss), with the
//     website's own functions. Quantities / wording are listed as not handled.
//   • a file (PDF, Word, Excel, picture) with an order number → how it differs from that order.
//   • "summary <day>" → every order placed that day (no AI).
// Requests are kept in bot_requests (migration 0107).
//
// Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_ASSISTANT_BOT_TOKEN, TELEGRAM_CHAT_ID, ANTHROPIC_API_KEY. Set up
// each bot once: open this function with ?setup=1 (review bot), ?setup=1&bot=assistant or
// ?setup=1&bot=form — it registers itself as that bot's webhook (Telegram then signs each call with a
// secret derived from the token). telegram-notify keeps sending the review notices.
//
// The form bot (form.ts, TELEGRAM_FORM_BOT_TOKEN, ?bot=form) serves the salesmen in private chats.

import { db, SUPABASE_URL } from './db.ts';
import { esc, echo, telegramBot, MAX_FILE_BYTES } from './telegram.ts';
import { fillForm, formBot, handleFormMessage } from './form.ts';
import { handleOrderButton } from './orderChat.ts';
import { handleAmendButton } from './amend.ts';
import { handleApproveButton, handleApprovalReply } from './approve.ts';
import { runReviewJob, handleSalesmanGroup, handleReviewButton, groupMoved } from './autoReview.ts';
import { remindSalesman, runApprovalReminders } from './remind.ts';
import { readFile, type FileContent } from './files.ts';
import { askedDay, orderPlaquesText, proposeChanges, type Order } from './order.ts';
import { readChanges, compareFile } from './ai.ts';
import { askAssistant } from './assistant.ts';
import { runExam, DEFAULT_CASES, MAX_CASES } from './exam.ts';

const CHAT_ID = Deno.env.get('TELEGRAM_CHAT_ID') ?? '';
const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://pustaka-jasa.vercel.app';
const BOT_NAME = (Deno.env.get('TELEGRAM_BOT_USERNAME') ?? 'PjsbReviewAgent').toLowerCase();

// ReviewAgent: a salesman's group that became a supergroup is followed to its new id (autoReview.ts)
const bot = telegramBot(Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '', { onMigrate: groupMoved });
const assistantBot = telegramBot(Deno.env.get('TELEGRAM_ASSISTANT_BOT_TOKEN') ?? '');
const ASSISTANT_NAME = (Deno.env.get('TELEGRAM_ASSISTANT_BOT_USERNAME') ?? '').toLowerCase();
type ChangeRequest = { orderId: string; shipmentDate: string | null; functionDate: string | null; remarkAdd: string | null };
const ORDER_ID_RE = /\bORD-?\s?(\d{3,5})\b/i;
const MAX_DIFFS_SHOWN = 25;

const orderLink = (id: string) => `<a href="${SITE_URL}/#/production/orders/${encodeURIComponent(id)}">${esc(id)}</a>`;
const normOrderId = (raw: string) => { const m = ORDER_ID_RE.exec(raw); return m ? `ORD-${m[1].padStart(4, '0')}` : ''; };
const todayMy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date());
const showDate = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const FIELD_LABEL: Record<string, string> = { shipmentDate: 'Shipment Date', functionDate: 'Function Date', remark: 'Remark' };

const HELP = [
  'Mention me in this group:',
  '• Reply to a salesman\'s message with <b>@PjsbReviewAgent</b> — I read the Shipment Date / Function Date / Remark changes and you Apply them on the order page.',
  '• Send a file (PDF, Word, Excel, picture) with <b>@PjsbReviewAgent check ORD-0234</b> — I compare it with that order.',
  '• <b>@PjsbReviewAgent summary 4/11</b> — every order placed that day.',
  '',
  'I also review every new order by myself (the teacher\'s kertas kerja vs the order, and the red lines). When I find something I ask the salesman in his own group — type <b>@PjsbReviewAgent link</b> once in each salesman\'s group so I know whose it is.',
].join('\n');

type Msg = Record<string, any>;

async function aiAllowed() {
  const { data, error } = await db.rpc('ai_budget_status');
  return error || !(Array.isArray(data) && data[0]?.blocked === true);
}

// ------------------------------------------------------------------ change requests
async function handleChanges(msg: Msg, text: string, who: string) {
  const read = await readChanges(text, todayMy());
  if (!read) return bot.reply(msg.chat.id, msg.message_id, 'Sorry, I couldn\'t read that message. Please try again.');
  const blocks = await changeBlocks((read.input.requests as ChangeRequest[]) || [], (read.input.notHandled as string[]) || [], text, who);
  if (!blocks.length) blocks.push(`I didn't find a Shipment Date, Function Date or Remark change with an order number (ORD-xxxx).\n\n${HELP}`);
  return bot.reply(msg.chat.id, msg.message_id, blocks.join('\n\n'));
}

// The change previews (saved in bot_requests for Apply on the order page), one block per order
async function changeBlocks(asked: ChangeRequest[], notHandled: string[], text: string, who: string) {
  const blocks: string[] = [];
  for (const r of asked) {
    const orderId = normOrderId(String(r.orderId || ''));
    if (!orderId) continue;
    const { data: order } = await db.from('orders').select('id, sekolah, status, shipment_date, function_date, remark').eq('id', orderId).maybeSingle();
    if (!order) { blocks.push(`❓ ${esc(orderId)} — no such order.`); continue; }
    const { changes, refused } = proposeChanges(order as Order, r as Record<string, string | null>);
    const lines = [`📝 ${orderLink(orderId)} ${esc(order.sekolah)}`];
    for (const c of changes) {
      lines.push(c.field === 'remark'
        ? `Remark + "${esc(c.to.slice(c.from.length).trim())}"`
        : `${FIELD_LABEL[c.field]}: ${showDate(c.from)} → <b>${showDate(c.to)}</b>`);
    }
    refused.forEach((x) => lines.push(`⚠ ${esc(x)}`));
    if (changes.length) {
      await db.from('bot_requests').insert({ kind: 'change', order_id: orderId, requested_by: who, source_text: text.slice(0, 4000), changes });
      lines.push('👉 Open the order and press <b>Apply</b>');
    } else if (!refused.length) {
      lines.push('Nothing to change — it already says that.');
    }
    blocks.push(lines.join('\n'));
  }
  if (notHandled.length) blocks.push(['⚠ Not done by the bot — change these in Edit Order:', ...notHandled.map((n) => `• ${esc(n)}`)].join('\n'));
  return blocks;
}

// ------------------------------------------------------------------ file compare
const KIND_ICON: Record<string, string> = { missing_in_order: '❌ In the file, not in the order', extra_in_order: '➕ In the order, not in the file', wording: '✏️ Different words', quantity: '🔢 Different quantity', other: '• Other' };

async function handleCompare(msg: Msg, fileMsg: Msg, text: string, who: string) {
  const orderId = normOrderId(text);
  if (!orderId) return bot.reply(msg.chat.id, msg.message_id, 'Which order? Add the order number, e.g. <b>@PjsbReviewAgent check ORD-0234</b>');
  const doc = fileMsg.document;
  const photo = Array.isArray(fileMsg.photo) ? fileMsg.photo[fileMsg.photo.length - 1] : null;
  const file = doc || photo;
  const fileName = doc?.file_name || 'photo.jpg';
  if ((file.file_size || 0) > MAX_FILE_BYTES) return bot.reply(msg.chat.id, msg.message_id, 'That file is too big for me (20 MB at most).');
  const content = readFile(await bot.downloadFile(file.file_id), fileName);
  if (!content) return bot.reply(msg.chat.id, msg.message_id, `I can't read "${esc(fileName)}" — send a PDF, Word (.docx), Excel or a picture.`);
  await bot.reply(msg.chat.id, msg.message_id, `🔍 Comparing ${esc(fileName)} with ${orderLink(orderId)}… (about a minute)`);
  return bot.reply(msg.chat.id, msg.message_id, await compareReport(orderId, content, fileName, who));
}

// The file vs the order, as the message to send (also the assistant's "ReviewAgent" compare job)
async function compareReport(orderId: string, content: FileContent, fileName: string, who: string) {
  const { data: order } = await db.from('orders').select('id, sekolah, items').eq('id', orderId).maybeSingle();
  if (!order) return `${esc(orderId)} — no such order.`;
  const result = await compareFile(content, fileName, orderId, orderPlaquesText(order.items || []));
  if (!result) return 'Sorry, I couldn\'t compare that file. Please try again.';
  const diffs = (result.input.differences as Record<string, string>[]) || [];
  await db.from('bot_requests').insert({ kind: 'compare', order_id: orderId, requested_by: who, source_text: fileName, result: result.input, status: 'done' });
  const lines = [`🔍 ${orderLink(orderId)} ${esc(order.sekolah)} vs ${esc(fileName)}`, esc(result.input.summary)];
  for (const kind of Object.keys(KIND_ICON)) {
    const ofKind = diffs.filter((d) => d.kind === kind);
    if (!ofKind.length) continue;
    lines.push('', `<b>${KIND_ICON[kind]}</b>`);
    ofKind.slice(0, MAX_DIFFS_SHOWN).forEach((d) => {
      const both = [d.inFile && `file: ${esc(d.inFile)}`, d.inOrder && `order: ${esc(d.inOrder)}`].filter(Boolean).join(' · ');
      lines.push(`• ${esc(d.where)}${both ? ` — ${both}` : ''}`);
    });
    if (ofKind.length > MAX_DIFFS_SHOWN) lines.push(`… and ${ofKind.length - MAX_DIFFS_SHOWN} more`);
  }
  if (!diffs.length) lines.push('', '✅ No differences found.');
  return lines.join('\n');
}

// ------------------------------------------------------------------ day summary
// "@PjsbReviewAgent summary 4/11" → every order placed that Malaysian day (Sean 2026-11-05). Straight from
// the database — no AI.
// only a message that starts with it — "what's on my list today" is a question for the assistant
const SUMMARY_RE = /^\s*(summary|summarise|summarize|senarai)\b/i;
const MAX_MESSAGE_CHARS = 3800; // Telegram's limit is 4096
const rm = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function summaryText(day: string) {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const { data, error } = await db.from('orders')
    .select('id, sekolah, sales, status, total_amount, parent_order_id, cancelled_at')
    .gte('created_at', `${day}T00:00:00+08:00`).lt('created_at', `${next}T00:00:00+08:00`)
    .order('created_at');
  if (error) throw error;
  const orders = data || [];
  const live = orders.filter((o) => !o.cancelled_at);
  const total = live.reduce((a, o) => a + Number(o.total_amount || 0), 0);
  const head = `📋 <b>Orders placed on ${showDate(day)}</b> — ${live.length} order(s), ${rm(total)}${orders.length > live.length ? ` (${orders.length - live.length} cancelled)` : ''}`;
  const rows = orders.map((o) => [
    `${o.cancelled_at ? '❌' : '•'} ${orderLink(o.id)} ${esc(o.sekolah)}`,
    o.sales && `(${esc(o.sales)})`,
    `— ${rm(Number(o.total_amount || 0))} · ${esc(o.cancelled_at ? 'Cancelled' : o.status)}`,
    o.parent_order_id && `· Tambahan of ${esc(o.parent_order_id)}`,
  ].filter(Boolean).join(' '));
  const lines = [head, ''];
  for (const [i, row] of rows.entries()) {
    if (lines.join('\n').length + row.length > MAX_MESSAGE_CHARS) { lines.push(`… and ${rows.length - i} more`); break; }
    lines.push(row);
  }
  if (!orders.length) lines.push('No orders were placed that day.');
  return lines.join('\n');
}

// ------------------------------------------------------------------ routing: the review bot
async function handle(msg: Msg) {
  const own = String(msg.text ?? msg.caption ?? '');
  const repliedTo = msg.reply_to_message as Msg | undefined;
  const mentioned = own.toLowerCase().includes(`@${BOT_NAME}`) || repliedTo?.from?.username?.toLowerCase() === BOT_NAME;
  if (!mentioned) return;
  const who = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || 'Telegram';
  const text = [own.replace(new RegExp(`@${BOT_NAME}`, 'ig'), '').trim(), repliedTo?.text ?? repliedTo?.caption ?? ''].filter(Boolean).join('\n\n');
  const fileMsg = msg.document || msg.photo ? msg : repliedTo?.document || repliedTo?.photo ? repliedTo : null;
  if (!text && !fileMsg) return bot.reply(msg.chat.id, msg.message_id, HELP);
  const summaryDay = !fileMsg && SUMMARY_RE.test(own.replace(new RegExp(`@${BOT_NAME}`, 'ig'), '')) ? askedDay(own, todayMy()) : '';
  if (summaryDay) return bot.reply(msg.chat.id, msg.message_id, await summaryText(summaryDay));
  if (!(await aiAllowed())) return bot.reply(msg.chat.id, msg.message_id, 'The AI budget for this month is used up — please do this one by hand.');
  return fileMsg ? handleCompare(msg, fileMsg, text, who) : handleChanges(msg, text, who);
}

// ------------------------------------------------------------------ routing: the assistant
const ASSISTANT_HELP = [
  'Just talk to me here — no @ needed:',
  '• Ask anything about the orders — <b>how many orders are still waiting for review?</b>, <b>where is ORD-0234?</b>',
  '• <b>ORD-0234 remark 改成 BST qty x 10</b> — I show you the change, you say yes, ReviewAgent changes it (Shipment Date, Function Date, Remark).',
  '• Send a kertas kerja: <b>convert to excel</b> — ExcelFormAgent fills FORM ANUGERAH for you.',
  '• Send a file with <b>check ORD-0234</b> — ReviewAgent compares it with that order.',
  '• <b>remember me: 1. help Harriet convert the Excel</b> — I keep your to-do list; <b>my list</b>, <b>1 done</b>.',
  '• <b>summary 4/11</b> — every order placed that day.',
  '• <b>AI 额度剩多少？</b> / <b>我充值了，余额 $30</b> — I keep track of the AI credit and warn you before it runs out.',
  '• Every morning I report the day ahead, every evening what was done, and I ask you when an order looks stuck.',
].join('\n');
const HELP_RE = /^\s*(\/?help|\/start|what can you do\b.*|apa (yang )?(boleh|awak boleh) (buat|tolong)\b.*|你(能|可以|会)做(什么|甚么).*|你会什么.*)\s*[?？]?\s*$/i;

// The assistant's plain-text answer for Telegram's HTML, order numbers as links
const assistantHtml = (text: string) => esc(text).replace(/\bORD-\d{4,5}\b/g, (id) => orderLink(id));

async function handleAssistant(msg: Msg) {
  if (msg.from?.is_bot) return;
  const say = (html: string) => assistantBot.reply(msg.chat.id, msg.message_id, html);
  const raw = String(msg.text ?? msg.caption ?? '');
  const own = (ASSISTANT_NAME ? raw.replace(new RegExp(`@${ASSISTANT_NAME}`, 'ig'), '') : raw).trim();
  const repliedTo = msg.reply_to_message as Msg | undefined;
  const who = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || 'Telegram';
  const quoted = String(repliedTo?.text ?? repliedTo?.caption ?? '');
  const fileMsg = msg.document || msg.photo ? msg : repliedTo?.document || repliedTo?.photo ? repliedTo : null;
  const doc = fileMsg?.document;
  const file = doc || (Array.isArray(fileMsg?.photo) ? fileMsg.photo[fileMsg.photo.length - 1] : null);
  const fileName = file ? doc?.file_name || 'photo.jpg' : null;
  if (!own && !file) return raw ? say(ASSISTANT_HELP) : undefined;
  if (!file && HELP_RE.test(own) && !ORDER_ID_RE.test(own)) return say(ASSISTANT_HELP);
  const summaryDay = !file && SUMMARY_RE.test(own) ? askedDay(own, todayMy()) : '';
  if (summaryDay) return say(await summaryText(summaryDay));
  if (!(await aiAllowed())) return say('The AI budget for this month is used up — please do this one by hand.');

  // the file, read once when a staff job needs it — through the assistant bot (it received the message)
  let content: FileContent | null | undefined;
  let bytes: Uint8Array | undefined;
  const fileContent = async () => {
    if (content !== undefined) return content;
    if ((file.file_size || 0) > MAX_FILE_BYTES) return (content = null);
    bytes = await assistantBot.downloadFile(file.file_id);
    return (content = readFile(bytes, fileName!));
  };
  const cantRead = `I can't read "${fileName}" — send a PDF, Word (.docx), Excel or a picture (20 MB at most).`;

  const reply = await askAssistant({
    db, today: todayMy(), who, sentAt: new Date((Number(msg.date) || Date.now() / 1000) * 1000), fileName,
    convertForm: async (notes) => {
      const c = await fileContent();
      if (!c) return cantRead;
      await say(`📝 ExcelFormAgent is filling FORM ANUGERAH from ${esc(fileName)}… (1–2 minutes)`);
      const filled = await fillForm(c, fileName!, notes, bytes);
      if (!filled.ok) return filled.message;
      await assistantBot.sendDocument(msg.chat.id, msg.message_id, filled.buffer, filled.fileName, filled.caption);
      return `sent ${filled.fileName} (${filled.total} plaques) to the group${filled.notes.length ? `; questions to raise with Sean: ${filled.notes.join(' | ')}` : ''}`;
    },
    // ReviewAgent posts the reminder in the salesman's own group (remind.ts)
    remindSalesman: async (orderId, note) => JSON.stringify(await remindSalesman(db, bot, normOrderId(orderId) || orderId, note)),
    compareFile: async (orderId) => {
      const id = normOrderId(orderId);
      if (!id) return 'not an order number';
      const c = await fileContent();
      if (!c) return cantRead;
      await say(`🔍 ReviewAgent is comparing ${esc(fileName)} with ${orderLink(id)}… (about a minute)`);
      await say(await compareReport(id, c, fileName!, who));
      return 'sent the comparison to the group';
    },
  }, [own || '(a file, no message)', quoted && `(replying to this message: "${quoted.slice(0, 1500)}")`].filter(Boolean).join('\n\n'));
  return say(assistantHtml(reply));
}

// While the bots are paused: is this update from one of the Production group's admins (Sean)?
async function isTester(update: Msg | null) {
  const from = update?.message?.from?.id ?? update?.callback_query?.from?.id;
  return !!from && !!CHAT_ID && (await bot.adminIds(CHAT_ID)).includes(Number(from));
}

// ?job=review — telegram-notify's 3-minute run asks ReviewAgent to review the next order (autoReview.ts).
// Only that function knows the secret key it sends.
const JOB_KEY = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')['default'] ?? '';

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // ?job=exam&limit=5: the agent's exam (exam.ts) — no message sent, so it runs while the bots are paused too
  if (url.searchParams.get('job') === 'exam') {
    if (!JOB_KEY || req.headers.get('x-job-key') !== JOB_KEY) return new Response('forbidden', { status: 403 });
    const limit = Math.min(Number(url.searchParams.get('limit')) || DEFAULT_CASES, MAX_CASES);
    return Response.json(await runExam(db, limit));
  }
  // Sean 2026-12-16: every bot paused (messages are dropped, 200 so Telegram doesn't resend) — except for the
  // Production group's admins (Sean), to try the agent; delete the BOTS_PAUSED secret and turn the
  // telegram-notify cron job back on to resume
  const paused = Deno.env.get('BOTS_PAUSED') === '1';
  const job = url.searchParams.get('job');
  // ?job=simulate&bot=form (Sean 2026-12-17: "你帮我测试"): an update as if Telegram sent it, from a tester only
  // (Production group admin); what the bot sends goes to the real chat and to the logs (telegram.ts echo)
  const simulate = job === 'simulate' && url.searchParams.get('bot') === 'form';
  if (simulate && (!JOB_KEY || req.headers.get('x-job-key') !== JOB_KEY)) return new Response('forbidden', { status: 403 });
  if (simulate) echo.on = true;
  if (paused && job && !simulate) return new Response('paused', { status: 200 });
  if (job === 'review' || job === 'approvals') {
    if (!JOB_KEY || req.headers.get('x-job-key') !== JOB_KEY) return new Response('forbidden', { status: 403 });
    // Sean 2026-11-11: auto review off to save AI cost (nobody read its questions); delete the secret to turn it back on
    if (job === 'review' && Deno.env.get('AUTO_REVIEW_DISABLED') === '1') return new Response('off', { status: 200 });
    // ?job=approvals: remind salesmen to approve their Done Review orders (remind.ts)
    const run = job === 'review' ? runReviewJob(bot, aiAllowed) : runApprovalReminders(db, bot);
    const work = run.then((r) => console.log(`${job} job:`, JSON.stringify(r))).catch((err) => console.error(`${job} job failed:`, err));
    // @ts-ignore EdgeRuntime is provided by the Supabase Edge runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
    return new Response('started', { status: 202 });
  }
  // ?bot=form: the form bot's webhook (form.ts); ?bot=assistant: the assistant's; otherwise the review bot's
  const kind = url.searchParams.get('bot') === 'form' ? 'form' : url.searchParams.get('bot') === 'assistant' ? 'assistant' : 'review';
  const isForm = kind === 'form';
  const which = isForm ? formBot : kind === 'assistant' ? assistantBot : bot;
  if (url.searchParams.get('setup') === '1') {
    return Response.json(await which.setWebhook(`${SUPABASE_URL}/functions/v1/telegram-bot${kind === 'review' ? '' : `?bot=${kind}`}`));
  }
  if (!simulate && req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await which.webhookSecret()) return new Response('forbidden', { status: 403 });
  const update = await req.json().catch(() => null);
  if (simulate && !(await isTester(update))) return new Response('not a tester', { status: 403 });
  if (paused && !(await isTester(update))) return new Response('paused', { status: 200 });
  // the review bot's buttons: a salesman's answers to a review (autoReview.ts)
  if (kind === 'review' && update?.callback_query) {
    // ✅ Approve / CONFIRM / Google Form under an approval reminder (approve.ts), else a review's answer
    const cb = update.callback_query;
    const work = (/^ap[a-z]?:/.test(String(cb.data || '')) ? handleApproveButton(cb, bot) : handleReviewButton(cb, bot))
      .catch((err) => console.error('telegram-bot (review button) failed:', err));
    // @ts-ignore EdgeRuntime is provided by the Supabase Edge runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
    return new Response('ok');
  }
  // the form bot's buttons (the order chat's answers and Submit, orderChat.ts)
  if (isForm && update?.callback_query) {
    const cb = update.callback_query;
    const work = (String(cb.data ?? '').startsWith('a:') ? handleAmendButton(cb) : handleOrderButton(cb, aiAllowed)).catch(async (err) => {
      console.error('telegram-bot (button) failed:', err);
      const chatId = cb.message?.chat?.id;
      if (chatId) await formBot.reply(chatId, cb.message.message_id, 'Sorry, something went wrong. Please try again.').catch(() => {});
    });
    // @ts-ignore EdgeRuntime is provided by the Supabase Edge runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
    return new Response('ok');
  }
  const msg = update?.message;
  // the review bot in a salesman's own group: "link", and his replies to its reviews (autoReview.ts)
  if (msg && kind === 'review' && String(msg.chat?.id) !== CHAT_ID && msg.chat?.type !== 'private') {
    // his reply to the Google Form question after approving (approve.ts) first
    const work = (async () => { if (!(await handleApprovalReply(msg, bot))) await handleSalesmanGroup(msg, bot, BOT_NAME); })()
      .catch((err) => console.error('telegram-bot (salesman group) failed:', err));
    // @ts-ignore EdgeRuntime is provided by the Supabase Edge runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
    return new Response('ok');
  }
  if (!msg || (!isForm && String(msg.chat?.id) !== CHAT_ID)) return new Response('ok');
  // answer in the background — Telegram only waits for the 200
  const work = (isForm ? handleFormMessage(msg, aiAllowed) : kind === 'assistant' ? handleAssistant(msg) : handle(msg)).catch(async (err) => {
    console.error('telegram-bot failed:', err);
    const noCredit = /credit balance is too low/i.test(String(err));
    await which.reply(msg.chat.id, msg.message_id, noCredit ? 'The AI account has run out of credit — please ask Sean to top it up.' : 'Sorry, something went wrong. Please try again.').catch(() => {});
  });
  // @ts-ignore EdgeRuntime is provided by the Supabase Edge runtime
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  return new Response('ok');
});
