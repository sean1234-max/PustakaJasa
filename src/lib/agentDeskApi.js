import { supabase } from './supabaseClient';

// The Agent Desk (supabase/migrations/0137_agent_batch2.sql): the orders whose AI file is still to make, and the
// pictures the Telegram bot asked for (bot_pictures, uploaded to the private bot-pictures bucket).

const WAITING_PICTURE_MS = 60 * 1000; // the bot waits less than this: an older job is nobody's any more

/** The next order just in Typing with no AI file yet, claimed so a second Desk doesn't take it too */
export async function claimNextOrder() {
  const { data, error } = await supabase.from('orders').select('id')
    .eq('status', 'In Production').is('typed_at', null).is('cancelled_at', null)
    .is('ai_generated_at', null).is('ai_generated_note', null)
    .order('created_at').limit(1);
  if (error) throw error;
  const id = data?.[0]?.id;
  if (!id) return null;
  const { data: claimed, error: claimError } = await supabase.from('orders').update({ ai_generated_note: 'Agent Desk: generating…' })
    .eq('id', id).is('ai_generated_note', null).select('id');
  if (claimError) throw claimError;
  return claimed?.length ? id : null;
}

/** The AI file made (or why not) — the Desk skips it from now on */
export async function markAiGenerated(orderId, note) {
  const { error } = await supabase.from('orders')
    .update({ ai_generated_at: new Date().toISOString(), ai_generated_note: String(note || '').slice(0, 300) }).eq('id', orderId);
  if (error) throw error;
}

export async function fetchRecentGenerated(limit = 15) {
  const { data, error } = await supabase.from('orders').select('id, sekolah, ai_generated_at, ai_generated_note')
    .not('ai_generated_note', 'is', null).neq('ai_generated_note', 'before the Agent Desk').order('ai_generated_at', { ascending: false, nullsFirst: true }).limit(limit);
  if (error) throw error;
  return data || [];
}

export async function fetchWaitingPictures() {
  const since = new Date(Date.now() - WAITING_PICTURE_MS).toISOString();
  const { data, error } = await supabase.from('bot_pictures').select('*').eq('status', 'waiting').gte('created_at', since).order('created_at');
  if (error) throw error;
  return data || [];
}

export async function finishPicture(job, blobs) {
  const paths = [];
  for (const [i, blob] of blobs.entries()) {
    const path = `${job.id}/${i + 1}.png`;
    const { error } = await supabase.storage.from('bot-pictures').upload(path, blob, { contentType: 'image/png', upsert: false });
    if (error) throw error;
    paths.push(path);
  }
  const { error } = await supabase.from('bot_pictures').update({ status: 'done', paths, done_at: new Date().toISOString() }).eq('id', job.id);
  if (error) throw error;
}

export async function failPicture(job, message) {
  const { error } = await supabase.from('bot_pictures').update({ status: 'failed', error: String(message).slice(0, 500) }).eq('id', job.id);
  if (error) throw error;
}
