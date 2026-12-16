// "改单 / Tambahan" (Sean, 2026-12-16), the parts with no database or AI: is the message asking to change an
// order, and which of the salesman's orders do its words name (ORD number, invoice, school, teacher)

export const AMEND_RE = /\b(amend|tambahan|tambah|add[\s-]?on|pinda|pindaan|ubah|edit order)\b|改单|改單|加单|加單|要改|要加|更改/i;
export const CANCEL_RE = /^\s*(cancel|batal|stop|取消|不用了?)\s*$/i;

export type Candidate = { id: string; sekolah: string; pic_name?: string | null; invoice_id?: string | null };

// words that say nothing about which school
const NOISE = new Set(['SK', 'SJK', 'SJKC', 'SJKT', 'SMK', 'SMJK', 'SEK', 'SEKOLAH', 'KEBANGSAAN', 'JENIS', 'MENENGAH', 'RENDAH', 'C', 'T',
  'CIKGU', 'CGU', 'TEACHER', 'PUAN', 'PN', 'ENCIK', 'EN', 'MR', 'MRS', 'MS', 'DAN', 'THE', 'ORDER', 'UNTUK', 'NAK', 'SAYA']);
const words = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 2 && !NOISE.has(w));

/** How well a message names an order: an ORD / invoice number in it wins; else the school's words, then the teacher's */
export function orderScore(text: string, o: Candidate) {
  const up = String(text).toUpperCase();
  if (up.includes(o.id.toUpperCase())) return 10;
  const inv = String(o.invoice_id || '').toUpperCase().replace(/^[A-Z]+-?/, '');
  if (inv.length >= 5 && up.replace(/[^0-9]/g, ' ').split(' ').includes(inv)) return 10;
  const said = new Set(words(text));
  const school = words(o.sekolah);
  if (!school.length) return 0;
  const hit = school.filter((w) => said.has(w)).length / school.length;
  const teacher = words(o.pic_name).filter((w) => w.length >= 3 && said.has(w)).length ? 0.5 : 0;
  return hit >= 0.5 || (hit > 0 && teacher) ? hit + teacher : 0;
}

/** The orders the words name, best first (newest first among equals — the list comes newest first) */
export function rankOrders<T extends Candidate>(text: string, orders: T[]): T[] {
  const scored = orders.map((o, i) => ({ o, i, score: orderScore(text, o) })).filter((x) => x.score > 0);
  const best = Math.max(0, ...scored.map((x) => x.score));
  // "TAMAN PUTERI" said: SK TAMAN MELATI (only TAMAN) is not one of them
  return scored.filter((x) => x.score >= best - NEAR).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.o);
}
const NEAR = 0.25;
