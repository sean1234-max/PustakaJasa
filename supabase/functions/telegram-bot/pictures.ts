// Pictures the bot can't draw itself (Sean, 2026-12-16): the plaque sample (the website's Plak Preview, its
// fonts and templates) and a school's orders as the salesman dashboard shows them. The bot leaves a job in
// bot_pictures (0137); the Agent Desk — the website page Sean's Mac keeps open, a Production login — draws it,
// uploads the PNGs to the private bot-pictures bucket and marks it done. The bot waits a while, then sends them.
// The Mac off: null — the caller says it in words instead.

import { db } from './db.ts';
// @ts-ignore a plain JS bundle
import { buildCsvRows, CSV_COLUMNS } from './plaques.bundle.js';

const POLL_MS = 3000;
export const PICTURE_WAIT_MS = 45_000;
const LINK_SECONDS = 600;                 // Telegram fetches the picture at once
export const SAMPLES_PER_PICTURE = 4;
export const MAX_SAMPLES = 8;

type Item = { jenisPlak: string; [k: string]: unknown };
export type SamplePicture = { label: string; jenisPlak: string; row: string[] };

// One plaque per Jenis Plak (the first row of each), as Plak Preview's plakPicturesPng takes them
export function samplePictures(items: Item[], max = MAX_SAMPLES): SamplePicture[] {
  const code = CSV_COLUMNS.indexOf('jenis_plak');
  const seen = new Set<string>();
  const out: SamplePicture[] = [];
  for (const item of items || []) {
    if (out.length >= max || seen.has(String(item.jenisPlak))) continue;
    const row = buildCsvRows({ items: [item] }, null, [item]).rows[0] as string[] | undefined;
    if (!row) continue;
    seen.add(String(item.jenisPlak));
    out.push({ label: String(row[code] || item.jenisPlak), jenisPlak: String(item.jenisPlak), row: row.map((v) => String(v ?? '')) });
  }
  return out;
}

// The job, then its pictures' links once drawn — or null when nothing drew it in time
export async function drawPictures(kind: 'sample' | 'orders', payload: Record<string, unknown>, waitMs = PICTURE_WAIT_MS): Promise<string[] | null> {
  const { data: job, error } = await db.from('bot_pictures').insert({ kind, payload }).select('id').single();
  if (error) { console.error('bot_pictures insert failed:', error.message); return null; }
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const { data: row } = await db.from('bot_pictures').select('status, paths, error').eq('id', job.id).maybeSingle();
    if (row?.status === 'failed') { console.error('bot picture failed:', row.error); return null; }
    if (row?.status !== 'done') continue;
    const links = await Promise.all((row.paths as string[]).map(async (p) => (await db.storage.from('bot-pictures').createSignedUrl(p, LINK_SECONDS)).data?.signedUrl));
    return links.filter((l): l is string => !!l);
  }
  // nobody drew it: not left waiting for a Desk that comes back hours later
  await db.from('bot_pictures').update({ status: 'failed', error: 'not drawn in time' }).eq('id', job.id).eq('status', 'waiting');
  return null;
}
