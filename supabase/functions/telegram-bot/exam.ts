// The agent's exam (Sean, 2026-12-16 — the permit bot's exam.ts): past orders Production reviewed that carry the
// teacher's kertas kerja (order_cases, 0135). The bot reads each kertas kerja as it would today and is graded on
// how many of Production's final plaques it found. Run before shipping a change to the reading (prompt, rules):
// ?job=exam&limit=5 (header x-job-key). Readings are cached (formCache.ts), so a rerun costs nothing until
// FORM_READ_VERSION changes. Selempang is not graded.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { readFile } from './files.ts';
import { readForm } from './ai.ts';
import { readFormCached } from './formCache.ts';
import { orderPlaques } from './order.ts';
import { grade, readingWords, type ReadPlaque } from './examGrade.ts';

export const DEFAULT_CASES = 5;
export const MAX_CASES = 20;

type Case = { order_id: string; sekolah: string; kertas_kerja_files: { path: string; name?: string }[]; reviewed_items: Record<string, unknown>[] };

async function examCase(db: SupabaseClient, c: Case) {
  const file = c.kertas_kerja_files[0];
  const name = file.name || file.path.split('/').pop() || 'file';
  const base = { order: c.order_id, school: c.sekolah, file: name, files: c.kertas_kerja_files.length };
  const { data: blob, error } = await db.storage.from('order-imports').download(file.path);
  if (error || !blob) return { ...base, error: `download: ${error?.message ?? 'no file'}` };
  const content = readFile(new Uint8Array(await blob.arrayBuffer()), name);
  if (!content) return { ...base, error: 'not a file the bot reads' };
  const reading = await readFormCached(db, readForm, content, name, '');
  if (!reading) return { ...base, error: 'no reading' };
  const truth = orderPlaques(c.reviewed_items as never[]).map((p) => ({ words: p.lines.join(' '), qty: 1 }));
  const read = ((reading.input.plaques as ReadPlaque[]) || []).map((p) => ({ words: readingWords(p), qty: Number(p.qty) || 0 }));
  return { ...base, cached: reading.cached, ...grade(truth, read) };
}

// The newest `limit` reviewed orders with a kertas kerja, each graded; one failing doesn't stop the others
export async function runExam(db: SupabaseClient, limit: number) {
  const { data, error } = await db.from('order_cases').select('order_id, sekolah, kertas_kerja_files, reviewed_items')
    .not('reviewed_items', 'is', null).neq('kertas_kerja_files', '[]').neq('status', 'Cancelled')
    .order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  const cases = await Promise.all(((data || []) as Case[]).map((c) => examCase(db, c)
    .catch((err) => ({ order: c.order_id, school: c.sekolah, error: String((err as Error)?.message ?? err) }))));
  const graded = cases.filter((c): c is typeof c & { plaques: number; found: number; exact: number } => 'plaques' in c);
  const plaques = graded.reduce((a, c) => a + c.plaques, 0);
  const found = graded.reduce((a, c) => a + c.found, 0);
  const exact = graded.reduce((a, c) => a + c.exact, 0);
  return {
    overall: { cases: cases.length, graded: graded.length, plaques, found, exact, score: plaques ? Math.round((found / plaques) * 100) : 0 },
    cases,
  };
}
