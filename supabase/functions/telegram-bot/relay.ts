// Production takes a salesman's chat over (Sean, 2026-12-16 — the permit bot's /stop /start). In the Production
// group, a reply to any of the bot's notices about a salesman (🙋 a question, 📝 a change request, 💬 his message):
//   /stop  — the bot stops answering him; whatever he sends comes to the group (💬), and Production's replies to
//            it go back to him
//   /start — the bot answers him again
//   anything else — a 🙋 question's answer (orderChat.ts handleProductionReply); otherwise sent to him as it is
// Notices are kept in bot_asks (0136, chat_id since 0137), takeovers in bot_takeovers.

import { db } from './db.ts';
import { esc } from './telegram.ts';
import { formBot } from './formBot.ts';
import { handleProductionReply, PRODUCTION_GROUPS } from './orderChat.ts';
import { tr, langOfTelegramUser } from './i18n.ts';

type Msg = Record<string, any>;
type AiAllowed = () => Promise<unknown>;

const STOP_RE = /^\s*\/stop(?:@\w+)?\s*$/i;
const START_RE = /^\s*\/start(?:@\w+)?\s*$/i;
export const nameOf = (from: Msg | undefined) => [from?.first_name, from?.last_name].filter(Boolean).join(' ') || from?.username || 'Production';

/** /stop, /start or what to do with a reply in the Production group */
export function groupCommand(text: string): 'stop' | 'start' | 'say' {
  if (STOP_RE.test(text)) return 'stop';
  if (START_RE.test(text)) return 'start';
  return 'say';
}

export async function takenOver(chatId: number) {
  const { data } = await db.from('bot_takeovers').select('by_name').eq('chat_id', chatId).maybeSingle();
  return data?.by_name as string | undefined;
}

// A reply in the Production group to one of the bot's notices; false: not one
export async function handleGroupReply(msg: Msg, aiAllowed: AiAllowed): Promise<boolean> {
  const to = msg.reply_to_message;
  if (!to) return false;
  const { data: notice, error } = await db.from('bot_asks').select('*').eq('notice_chat_id', msg.chat.id).eq('notice_message_id', to.message_id).maybeSingle();
  if (error) throw error;
  if (!notice) return false;
  const say = (html: string) => formBot.reply(msg.chat.id, msg.message_id, html);
  const by = nameOf(msg.from);
  const command = groupCommand(String(msg.text ?? ''));
  const chatId = Number(notice.chat_id);
  if (command !== 'say' && !chatId) { await say('This notice is from before /stop existed — reply to a newer one. / 这是旧的通知，请回复新的。'); return true; }
  const t = tr(await langOfTelegramUser(db, chatId));
  if (command === 'stop') {
    const { error: e } = await db.from('bot_takeovers').upsert({ chat_id: chatId, by_name: by, at: new Date().toISOString() });
    if (e) throw e;
    await formBot.ask(chatId, null, t(`👤 ${esc(by)} from Production is answering you now.`, `👤 Production 的 ${esc(by)} 现在亲自回答你。`));
    await say(`✋ The bot is quiet in ${notice.salesman_name ? `${esc(notice.salesman_name)}'s` : 'his'} chat — his messages come here; reply to them to answer. /start (as a reply) hands it back. / bot 不再回答他，他的消息会转来这里。`);
    return true;
  }
  if (command === 'start') {
    await db.from('bot_takeovers').delete().eq('chat_id', chatId);
    await formBot.ask(chatId, null, t('🤖 The bot is answering again.', '🤖 bot 回来了，继续为你服务。'));
    await say('🤖 Handed back to the bot. / 已交还给 bot。');
    return true;
  }
  if (notice.session_id) return handleProductionReply(msg, aiAllowed); // a 🙋 from the order chat
  if (!chatId) return false;
  // a change request's or a relayed message's reply: to him as it is (a file too)
  const sent = msg.text
    ? await formBot.ask(chatId, null, `💬 <b>${esc(by)}</b> (Production): ${esc(msg.text)}`)
    : await formBot.copyMessage(chatId, msg.chat.id, msg.message_id, `💬 <b>${esc(by)}</b> (Production)${msg.caption ? `: ${esc(msg.caption)}` : ''}`);
  await say(sent ? `✅ Sent to ${esc(notice.salesman_name || 'him')}` : '❌ Not sent — Telegram refused it.');
  return true;
}

// His message while Production has his chat: to the group, a reply to it goes back (true: passed on)
export async function relayToProduction(msg: Msg, salesmanName: string): Promise<boolean> {
  const by = await takenOver(msg.chat.id);
  const group = PRODUCTION_GROUPS[0];
  if (!by || !group) return false;
  const head = `💬 <b>${esc(salesmanName)}</b> → ${esc(by)}`;
  const noticeId = msg.text
    ? await formBot.ask(group, null, `${head}:\n${esc(msg.text)}`)
    : await formBot.copyMessage(group, msg.chat.id, msg.message_id, `${head}${msg.caption ? `:\n${esc(msg.caption)}` : ''}`);
  if (!noticeId) return false;
  const { error } = await db.from('bot_asks').insert({ chat_id: msg.chat.id, salesman_name: salesmanName, notice_chat_id: Number(group), notice_message_id: noticeId, kind: 'relay', question: String(msg.text ?? msg.caption ?? '').slice(0, 2000) });
  if (error) console.error('bot_asks (relay) insert failed:', error.message);
  return true;
}
