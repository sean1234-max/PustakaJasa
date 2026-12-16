// "改单 / Tambahan" (Sean, 2026-12-16). The salesman says he wants an order changed or added to, naming the
// school / teacher, or sending the original kertas kerja. The agent finds the order and asks "this one?"
// (school, teacher, Shipment, Function, price). No → a picture of all that school's orders, he picks one. Yes →
// he says what to change; the agent writes it as a list, he confirms, and it goes to Production: a bot_requests
// row the order page shows (kind 'amend' before the invoice — Edit Order; 'tambahan' after — a Tambahan) and a
// notice in the Production group, whose replies go back to him (relay.ts). Production makes the change.
// The session (bot_amend_sessions, 0137) keeps the conversation: its history is what the agent reads.

import { db } from './db.ts';
import { esc } from './telegram.ts';
import { formBot } from './formBot.ts';
import { callTool } from './ai.ts';
import { readFile, type FileContent } from './files.ts';
import { orderPlaquesText } from './order.ts';
import { tr, langOfProfile } from './i18n.ts';
import { dayOf, showDate, stageText } from './orderStatus.ts';
import { drawPictures } from './pictures.ts';
import { PRODUCTION_GROUPS } from './orderChat.ts';
import { AMEND_RE, CANCEL_RE, rankOrders } from './amendMatch.ts';

type Msg = Record<string, any>;
type FileRef = { fileId: string; name: string; messageId: number };
type Turn = { role: 'salesman' | 'agent'; text: string };
type Change = { lines: string[]; question: string | null };
type Session = {
  id: string; chat_id: number; telegram_user_id: number; profile_id: string; state: string; order_id: string | null;
  candidates: string[]; files: FileRef[]; change: Change | null; history: Turn[]; request_id: string | null;
};
type Order = {
  id: string; sekolah: string; pic_name: string | null; status: string; reviewed_at: string | null; typed_at: string | null;
  invoice_id: string | null; shipment_date: string | null; function_date: string | null; total_amount: number | null;
  urgent: boolean | null; parent_order_id: string | null; items?: any[];
};

const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://pustaka-jasa.vercel.app';
const ORDER_FIELDS = 'id, sekolah, pic_name, status, reviewed_at, typed_at, invoice_id, shipment_date, function_date, total_amount, urgent, parent_order_id';
const OPEN_DAYS = 3;          // an unfinished change is forgotten after this
const HISTORY_MAX = 20;
const MAX_ORDERS = 300;       // the salesman's orders the words are matched against
const AI_CANDIDATES = 30;     // his newest open orders shown to the AI with a kertas kerja
const PICK_MAX = 8;           // number buttons under the orders picture
const MAX_FILES = 5;
const ORDER_TEXT_CHARS = 1500;

// ------------------------------------------------------------------ session
async function openSession(chatId: number, userId: number): Promise<Session | null> {
  const since = new Date(Date.now() - OPEN_DAYS * 86_400_000).toISOString();
  const { data, error } = await db.from('bot_amend_sessions').select('*').eq('chat_id', chatId).eq('telegram_user_id', userId)
    .not('state', 'in', '(sent,cancelled)').gte('updated_at', since).order('updated_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data as Session | null;
}

async function save(s: Session, patch: Partial<Session>): Promise<Session> {
  const { error } = await db.from('bot_amend_sessions').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', s.id);
  if (error) throw error;
  return { ...s, ...patch };
}

const withTurn = (s: Session, turn: Turn) => [...(s.history || []), { ...turn, text: turn.text.slice(0, 2000) }].slice(-HISTORY_MAX);

async function salesmanOf(telegramUserId: number) {
  const { data: link } = await db.from('telegram_links').select('profile_id').eq('telegram_user_id', telegramUserId).maybeSingle();
  if (!link) return null;
  const { data: p } = await db.from('profiles').select('id, display_name, role, status').eq('id', link.profile_id).maybeSingle();
  return p && p.role === 'salesman' && p.status === 'active' ? { id: p.id as string, name: String(p.display_name || 'Salesman') } : null;
}

const textOf = (m: Msg) => String(m.text ?? m.caption ?? '').trim();
const fileOf = (m: Msg): FileRef | null => {
  if (m.document) return { fileId: m.document.file_id, name: m.document.file_name || 'file', messageId: m.message_id };
  if (Array.isArray(m.photo) && m.photo.length) return { fileId: m.photo[m.photo.length - 1].file_id, name: 'photo.jpg', messageId: m.message_id };
  return null;
};

/** A private message batch for the amend chat: one is open, or a message asks for a change */
export async function amendWanted(msgs: Msg[]): Promise<boolean> {
  const m = msgs[0];
  if (m?.chat?.type !== 'private' || !m.from?.id) return false;
  if (msgs.some((x) => AMEND_RE.test(textOf(x)))) return true;
  return !!(await openSession(m.chat.id, Number(m.from.id)));
}

// ------------------------------------------------------------------ messages
export async function handleAmend(msgs: Msg[]) {
  const first = msgs[0];
  const chatId = first.chat.id;
  const userId = Number(first.from.id);
  const salesman = await salesmanOf(userId);
  if (!salesman) {
    return formBot.reply(chatId, first.message_id, 'To change an order, link your salesman account first (the 6-digit code from the website). / 要改单，请先连接你的 salesman 帐号（网站上的 6 位数号码）。');
  }
  const text = msgs.map(textOf).filter(Boolean).join('\n');
  const files = msgs.map(fileOf).filter((f): f is FileRef => !!f);
  let s = await openSession(chatId, userId);
  if (!s) {
    const { data, error } = await db.from('bot_amend_sessions')
      .insert({ chat_id: chatId, telegram_user_id: userId, profile_id: salesman.id }).select('*').single();
    if (error) throw error;
    s = data as Session;
  }
  const t = tr(await langOfProfile(db, salesman.id));
  if (CANCEL_RE.test(text)) {
    await save(s, { state: 'cancelled' });
    return formBot.ask(chatId, null, t('✖ OK, nothing changed.', '✖ 好，不改了。'));
  }
  s = await save(s, { history: withTurn(s, { role: 'salesman', text: text || `(${files.length} file)` }), files: [...(s.files || []), ...files].slice(-MAX_FILES) });
  if (s.state === 'what' || s.state === 'review') return writeChange(s, salesman);
  return findOrder(s, salesman);
}

// Which order: the words (ORD / invoice / school / teacher), else the kertas kerja read against his open orders
async function findOrder(s: Session, salesman: { id: string; name: string }) {
  const t = tr(await langOfProfile(db, salesman.id));
  const { data, error } = await db.from('orders').select(ORDER_FIELDS).eq('salesman_id', salesman.id).is('cancelled_at', null)
    .order('created_at', { ascending: false }).limit(MAX_ORDERS);
  if (error) throw error;
  const orders = (data || []) as Order[];
  const said = s.history.filter((h) => h.role === 'salesman').map((h) => h.text).join('\n');
  let ranked = rankOrders(said, orders);
  if (!ranked.length && s.files.length) {
    const wait = await formBot.ask(s.chat_id, null, t('🔎 Looking for the order this kertas kerja is from…', '🔎 正在找这份 kertas kerja 是哪张单…'));
    const picked = await pickByFile(s, orders.filter((o) => !['Completed', 'Cancelled'].includes(o.status)).slice(0, AI_CANDIDATES));
    if (wait) await formBot.deleteMessage(s.chat_id, wait);
    ranked = orders.filter((o) => o.id === picked);
  }
  if (!ranked.length) {
    await save(s, { state: 'find' });
    return formBot.ask(s.chat_id, null, t(
      '✏️ Which order? Type the <b>school name</b> (and teacher), the ORD number or the invoice number — or send the original kertas kerja.',
      '✏️ 是哪张单？请打<b>学校名字</b>（和老师），或 ORD 单号 / invoice 号码 — 或发原本的 kertas kerja。'));
  }
  return confirmOrder(s, ranked[0], ranked.slice(1).map((o) => o.id), t);
}

// "This order?" — school, teacher, Shipment, Function, price
async function confirmOrder(s: Session, o: Order, others: string[], t: ReturnType<typeof tr>) {
  await save(s, { state: 'confirm', order_id: o.id, candidates: others });
  return formBot.ask(s.chat_id, null, [
    `🔎 <b>${t('Is it this order?', '是这张单吗？')}</b>`,
    orderHtml(o, t),
  ].join('\n'), [[btn(s, 'yes', t('✅ Yes, this one', '✅ 是这张')), btn(s, 'no', t('❌ No', '❌ 不是'))], [btn(s, 'cancel', t('✖ Cancel', '✖ 取消'))]]);
}

function orderHtml(o: Order, t: ReturnType<typeof tr>) {
  const ship = dayOf(o.shipment_date);
  const func = dayOf(o.function_date);
  const lang = t('en', 'zh') as 'en' | 'zh';
  return [
    `📋 <a href="${SITE_URL}/#/sales/orders/${encodeURIComponent(o.id)}">${esc(o.id)}</a> · <b>${esc(o.sekolah)}</b>${o.parent_order_id ? ` · Tambahan (${esc(o.parent_order_id)})` : ''}`,
    `👩‍🏫 Cikgu: ${esc(o.pic_name || '—')}`,
    `🚚 ${t('Shipment', '出货')}: ${ship ? showDate(ship) : '—'} · 🎉 Function: ${func ? showDate(func) : '—'}`,
    `💰 RM ${Number(o.total_amount || 0).toFixed(2)} · Invoice: ${esc(o.invoice_id || t('none yet', '还没有'))}`,
    stageText(o as never, lang),
  ].join('\n');
}

const btn = (s: Session, action: string, label: string): [string, string] => [label.slice(0, 60), `a:${s.id}:${action}`.slice(0, 64)];

// ------------------------------------------------------------------ buttons
export async function handleAmendButton(cb: Msg) {
  const [, id, action, arg] = String(cb.data).split(':');
  const { data } = await db.from('bot_amend_sessions').select('*').eq('id', id).maybeSingle();
  const s = data as Session | null;
  if (!s || Number(cb.from?.id) !== Number(s.telegram_user_id)) return formBot.answerButton(cb.id, 'Not yours / 不是你的');
  if (['sent', 'cancelled'].includes(s.state)) return formBot.answerButton(cb.id, 'Already done / 已经处理了');
  await formBot.answerButton(cb.id);
  await formBot.dropButtons(cb.message.chat.id, cb.message.message_id);
  const salesman = await salesmanOf(Number(cb.from.id));
  if (!salesman) return;
  const t = tr(await langOfProfile(db, salesman.id));
  if (action === 'cancel') {
    await save(s, { state: 'cancelled' });
    return formBot.ask(s.chat_id, null, t('✖ OK, nothing changed.', '✖ 好，不改了。'));
  }
  if (action === 'no') return showSchoolOrders(s, salesman.id, t);
  if (action === 'pick' && arg) return askWhat(await save(s, { order_id: arg }), salesman, t);
  if (action === 'yes') return askWhat(s, salesman, t);
  if (action === 'edit') {
    await save(s, { state: 'what' });
    return formBot.ask(s.chat_id, null, t('✏️ What is not right? Type it.', '✏️ 哪里不对？请打字说明。'));
  }
  if (action === 'send') return sendToProduction(s, salesman, t);
}

// Not that one: all that school's orders as the salesman dashboard shows them, he picks the number
async function showSchoolOrders(s: Session, salesmanId: string, t: ReturnType<typeof tr>) {
  const { data: shown } = await db.from('orders').select('sekolah').eq('id', s.order_id).maybeSingle();
  const { data, error } = await db.from('orders').select(ORDER_FIELDS).eq('salesman_id', salesmanId).eq('sekolah', shown?.sekolah ?? '').is('cancelled_at', null)
    .order('created_at', { ascending: false }).limit(PICK_MAX + 1);
  if (error) throw error;
  const others = [...new Set([...(data || []).map((o) => o.id), ...s.candidates])].slice(0, PICK_MAX);
  const { data: rows } = await db.from('orders').select(ORDER_FIELDS).in('id', others);
  const list = others.map((id) => (rows || []).find((o) => o.id === id)).filter(Boolean) as Order[];
  await save(s, { state: 'pick' });
  if (!list.length) {
    await save(s, { state: 'find' });
    return formBot.ask(s.chat_id, null, t('✏️ Which order then? Type the school name, ORD or invoice number.', '✏️ 那是哪张单？请打学校名字、ORD 或 invoice 号码。'));
  }
  const lang = t('en', 'zh') as 'en' | 'zh';
  const pictures = await drawPictures('orders', {
    title: shown?.sekolah || t('Your orders', '你的订单'),
    orders: list.map((o, i) => ({
      n: i + 1, id: o.id, sekolah: o.sekolah, cikgu: o.pic_name || '', invoice: o.invoice_id || '',
      shipment: dayOf(o.shipment_date) ? showDate(dayOf(o.shipment_date)!) : '', function: dayOf(o.function_date) ? showDate(dayOf(o.function_date)!) : '',
      total: Number(o.total_amount || 0).toFixed(2), stage: stageText(o as never, lang).replace(/<[^>]+>/g, ''),
    })),
  });
  if (pictures?.length) await formBot.sendPhotos(s.chat_id, pictures.map((url) => ({ url, caption: '' })));
  const lines = list.map((o, i) => `${i + 1}. ${esc(o.id)} · ${esc(o.pic_name || '—')} · ${t('Function', 'Function')} ${dayOf(o.function_date) ? showDate(dayOf(o.function_date)!) : '—'} · RM ${Number(o.total_amount || 0).toFixed(2)}`);
  return formBot.ask(s.chat_id, null, [`🔢 <b>${t('Which order?', '是哪一张？')}</b>`, ...(pictures?.length ? [] : lines)].join('\n'), [
    ...list.map((o, i) => [btn(s, `pick:${o.id}`, `${i + 1} · ${o.id} · ${o.pic_name || ''}`)]),
    [btn(s, 'cancel', t('✖ None of these', '✖ 都不是'))],
  ]);
}

// That's the order: what to change — written at once if he already said it
async function askWhat(s: Session, salesman: { id: string; name: string }, t: ReturnType<typeof tr>) {
  const s2 = await save(s, { state: 'what', history: withTurn(s, { role: 'agent', text: `Order ${s.order_id} confirmed.` }) });
  const said = s2.history.filter((h) => h.role === 'salesman').map((h) => h.text).join(' ');
  // only "tambahan SK X" so far: ask, no AI
  if (!s2.files.length && said.replace(AMEND_RE, '').trim().split(/\s+/).length <= 6) {
    return formBot.ask(s.chat_id, null, t(
      '✏️ What to change or add? Type it (e.g. "add 5 TAHAP 3", "JOHAN → NAIB JOHAN"), or send the new kertas kerja.',
      '✏️ 要改什么 / 加什么？请打字（例如「加 5 个 TAHAP 3」、「JOHAN 改成 NAIB JOHAN」），或发新的 kertas kerja。'));
  }
  return writeChange(s2, salesman);
}

// ------------------------------------------------------------------ the change, written
const CHANGE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['lines', 'question'],
  properties: {
    lines: { type: 'array', items: { type: 'string' }, description: 'each change Production must make, one short line: ADD / CHANGE … → … / REMOVE, with the award, Jenis Plak and quantity' },
    question: { type: ['string', 'null'], description: 'one short question to the salesman when what he wants is not clear, else null' },
  },
} as const;

async function writeChange(s: Session, salesman: { id: string; name: string }) {
  const t = tr(await langOfProfile(db, salesman.id));
  const { data: order } = await db.from('orders').select(`${ORDER_FIELDS}, items`).eq('id', s.order_id).maybeSingle();
  if (!order) return findOrder(s, salesman);
  const wait = await formBot.ask(s.chat_id, null, t('✍️ Writing the change…', '✍️ 正在写改动…'));
  const files = await fileContents(s.files);
  const system = `You help a salesman of a Malaysian school-award plaque company change an order that is already in the system. Text is Malay, usually ALL CAPS.
You get the order as it is (sheet | Jenis Plak | engraved lines × how many), the conversation with the salesman, and maybe files (a new or corrected kertas kerja).
Write the changes Production must make, one short line each, in the salesman's words where possible: "ADD: …", "CHANGE: … → …", "REMOVE: …", naming the award / plaque, its Jenis Plak and the quantity. With a new kertas kerja, compare it with the order and list every difference as a change. Never invent changes he did not ask for.
If you cannot tell what he wants, give no lines and ask ONE short question (in ${t('English', 'Chinese')}). Call write_change exactly once.`;
  const convo = s.history.map((h) => `${h.role === 'salesman' ? 'Salesman' : 'Agent'}: ${h.text}`).join('\n');
  const content = [
    { type: 'text', text: `ORDER ${order.id} — ${order.sekolah} (Cikgu ${order.pic_name || '-'})\n${orderPlaquesText(order.items || []).slice(0, ORDER_TEXT_CHARS * 4)}\n\nCONVERSATION\n${convo}` },
    ...files,
  ];
  const res = await callTool(system, content as never, { name: 'write_change', description: 'The changes to make, or a question.', schema: CHANGE_SCHEMA }, 'low', 4000).catch((err) => { console.error('write_change failed:', err); return null; });
  if (wait) await formBot.deleteMessage(s.chat_id, wait);
  const change = (res?.input ?? { lines: [], question: null }) as Change;
  if (!change.lines?.length) {
    const q = change.question || t('What exactly should change? Type it.', '具体要改什么？请打字说明。');
    await save(s, { state: 'what', history: withTurn(s, { role: 'agent', text: q }) });
    return formBot.ask(s.chat_id, null, `❓ ${esc(q)}`);
  }
  const kind = order.invoice_id ? 'Tambahan' : t('Edit order', '改单');
  await save(s, { state: 'review', change, history: withTurn(s, { role: 'agent', text: `Change: ${change.lines.join(' | ')}` }) });
  return formBot.ask(s.chat_id, null, [
    `📝 <b>${kind} · ${esc(order.id)} · ${esc(order.sekolah)}</b>`,
    ...change.lines.map((l) => `• ${esc(l)}`),
    '',
    t('Is this right? Production will do it.', '这样对吗？Production 会照这个做。'),
  ].join('\n'), [
    [btn(s, 'send', t('✅ Right — send to Production', '✅ 对 — 交给 Production'))],
    [btn(s, 'edit', t('✏️ Not right', '✏️ 不对')), btn(s, 'cancel', t('✖ Cancel', '✖ 取消'))],
  ]);
}

async function fileContents(files: FileRef[]): Promise<FileContent[]> {
  const out: FileContent[] = [];
  for (const f of files.slice(-MAX_FILES)) {
    try {
      const c = readFile(await formBot.downloadFile(f.fileId), f.name);
      if (c) out.push(c);
    } catch (err) { console.error(`amend: could not read ${f.name}:`, err); }
  }
  return out;
}

// No words to go by, only the kertas kerja: which of his open orders it is (or none)
async function pickByFile(s: Session, orders: (Order & { items?: any[] })[]) {
  if (!orders.length) return null;
  const { data } = await db.from('orders').select('id, items').in('id', orders.map((o) => o.id));
  const list = orders.map((o) => {
    const items = (data || []).find((d) => d.id === o.id)?.items || [];
    return `=== ${o.id} — ${o.sekolah} (Cikgu ${o.pic_name || '-'}, Function ${dayOf(o.function_date) || '-'})\n${orderPlaquesText(items).slice(0, ORDER_TEXT_CHARS)}`;
  }).join('\n\n');
  const system = `A salesman of a Malaysian school-award plaque company sent the kertas kerja of an order he wants to change. Which of his orders below was made from it? Match the school, teacher, event and awards. Answer null when none clearly fits. Call pick_order exactly once.`;
  const res = await callTool(system, [{ type: 'text', text: `HIS ORDERS\n${list}` }, ...(await fileContents(s.files))] as never, {
    name: 'pick_order', description: 'The order the kertas kerja is from.',
    schema: { type: 'object', additionalProperties: false, required: ['orderId'], properties: { orderId: { type: ['string', 'null'] } } },
  }, 'low', 2000).catch((err) => { console.error('pick_order failed:', err); return null; });
  const id = res?.input?.orderId as string | null | undefined;
  return id && orders.some((o) => o.id === id) ? id : null;
}

// ------------------------------------------------------------------ to Production
async function sendToProduction(s: Session, salesman: { id: string; name: string }, t: ReturnType<typeof tr>) {
  const { data: order } = await db.from('orders').select(ORDER_FIELDS).eq('id', s.order_id).maybeSingle();
  const lines = s.change?.lines || [];
  if (!order || !lines.length) return findOrder(s, salesman);
  const kind = order.invoice_id ? 'tambahan' : 'amend';
  const said = s.history.filter((h) => h.role === 'salesman').map((h) => h.text).join('\n');
  const { data: req, error } = await db.from('bot_requests').insert({
    kind, order_id: order.id, requested_by: `${salesman.name} (Telegram)`, source_text: said.slice(0, 4000),
    changes: lines.map((to) => ({ field: 'line', from: '', to })),
  }).select('id').single();
  if (error) throw error;
  const group = PRODUCTION_GROUPS[0];
  const label = kind === 'tambahan' ? 'Tambahan' : 'Edit Order';
  const noticeId = group ? await formBot.ask(group, null, [
    `📝 <b>${label}</b> · <a href="${SITE_URL}/#/production/orders/${encodeURIComponent(order.id)}">${esc(order.id)}</a> · ${esc(order.sekolah)} — ${esc(salesman.name)}`,
    ...lines.map((l) => `• ${esc(l)}`),
    kind === 'tambahan' ? '(invoiced — make it a Tambahan)' : '(no invoice yet — Edit Order)',
    'Reply here to answer him · /stop (as a reply) to talk to him yourself',
  ].join('\n')) : null;
  if (noticeId) {
    const { error: e } = await db.from('bot_asks').insert({ chat_id: s.chat_id, salesman_name: salesman.name, notice_chat_id: Number(group), notice_message_id: noticeId, kind: 'amend', question: lines.join('\n').slice(0, 2000) });
    if (e) console.error('bot_asks (amend) insert failed:', e.message);
    for (const f of s.files) await formBot.copyMessage(group, s.chat_id, f.messageId, undefined, noticeId);
  }
  await save(s, { state: 'sent', request_id: req.id });
  return formBot.ask(s.chat_id, null, t(
    `✅ Sent to Production (${esc(order.id)}). They'll make the change; their answer comes here.`,
    `✅ 已交给 Production（${esc(order.id)}）。他们会改好；有回复会在这里通知你。`));
}
