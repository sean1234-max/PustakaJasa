// What the order chat learned from people (Sean, 2026-12-16 — the permit bot's way, bot_learned 0136): a Jenis
// Plak as a form wrote it → the code a salesman or Production gave. Next time the same words come, that code is
// offered as one tap. Plain logic here; the reads and writes are in orderChat.ts.

import { esc } from './telegram.ts';

export type LearnedRow = { id: number; question: string; answer: string; sekolah: string | null; from_production: boolean };

// The words as the lookup key: upper case, single spaces ("pkc  263 " → "PKC 263")
export const learnKey = (s: unknown) => String(s ?? '').toUpperCase().replace(/\s+/g, ' ').trim();

// A code as the catalog writes it, compared without spaces / case ("pkc263" = "PKC 263")
export const codeKey = (s: unknown) => String(s ?? '').replace(/\s+/g, '').toUpperCase();

// The answer to offer: this school's first, then Production's over a salesman's, then the newest — and only a
// code the catalog still sells
export function pickLearned(rows: LearnedRow[], sekolah: string | null | undefined, codes: string[]): LearnedRow | null {
  const sells = new Set(codes.map(codeKey));
  const school = learnKey(sekolah);
  const score = (r: LearnedRow) => (school && learnKey(r.sekolah) === school ? 2 : 0) + (r.from_production ? 1 : 0);
  return rows.filter((r) => sells.has(codeKey(r.answer))).sort((a, b) => score(b) - score(a) || b.id - a.id)[0] ?? null;
}

// The catalog's own spelling of a typed code; null = not a code it sells
export const catalogCode = (typed: string, codes: string[]) => codes.find((c) => codeKey(c) === codeKey(typed)) ?? null;

// The notice in the Production group for a salesman's "🙋 Ask Production" — a reply to it is the answer
export function askNoticeHtml(a: { salesman: string; sekolah: string; question: string }) {
  return [
    `🙋 <b>${esc(a.salesman)}</b> asks / 问${a.sekolah ? ` (${esc(a.sekolah)})` : ''}:`,
    esc(a.question),
    '',
    '↩️ Reply to this message with the answer — it goes to him and the bot remembers it. / 回复这条消息就会传给他，bot 也会记住。',
  ].join('\n');
}
