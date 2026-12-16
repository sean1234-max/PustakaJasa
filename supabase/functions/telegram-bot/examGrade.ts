// The exam's grading (exam.ts): Production's final plaques vs a reading of the kertas kerja. Plain logic.

export type ExamPlaque = { words: string; qty: number };
export type ReadPlaque = { award?: string; line3?: string; line4?: string; subject?: string; tahun?: number | null; kelas?: string; qty?: number };

// Same plaque when most of the shorter one's words are in the other — the website's kertas kerja check uses 0.75
// (kertasKerjaCheck.js MATCH_MIN_SHARE); at least 2 shared words
const MATCH_MIN_SHARE = 0.75;
const MATCH_MIN_WORDS = 2;
const MAX_LISTED = 10;

const wordSet = (text: string) => new Set(text.toUpperCase().replace(/\[RED\]/g, ' ').split(/[^A-Z0-9]+/).filter(Boolean));

// [share of the shorter one's words, share of all words] — the second breaks a tie, so NAIB JOHAN goes to NAIB
// JOHAN, not to JOHAN (both hold every word of the shorter one)
function similarity(a: Set<string>, b: Set<string>): [number, number] {
  const shared = [...a].filter((w) => b.has(w)).length;
  if (shared < MATCH_MIN_WORDS) return [0, 0];
  return [shared / Math.min(a.size, b.size), shared / (a.size + b.size - shared)];
}

// The reading's plaque as words (the TAJUK left out on both sides: it is the same on every plaque)
export const readingWords = (p: ReadPlaque) =>
  [p.award, p.line3, p.line4, p.subject, p.tahun ? `TAHUN ${p.tahun}` : '', p.kelas].map((v) => String(v ?? '').trim()).filter(Boolean).join(' ');

// Production's final plaques vs the reading. found / exact count plaques (by quantity); qtyRight counts distinct
// wordings whose quantity the reading got right.
export function grade(truth: ExamPlaque[], read: ExamPlaque[]) {
  const merged = new Map<string, number>();
  truth.forEach((p) => merged.set(p.words, (merged.get(p.words) || 0) + p.qty));
  const readSets = read.map((p) => ({ ...p, set: wordSet(p.words) }));
  const matched = new Set<number>();
  let plaques = 0, found = 0, exact = 0, qtyRight = 0;
  const missing: string[] = [];
  for (const [words, qty] of merged) {
    plaques += qty;
    const set = wordSet(words);
    let best = -1, bestSim: [number, number] = [0, 0];
    readSets.forEach((r, i) => {
      const sim = similarity(set, r.set);
      if (sim[0] > bestSim[0] || (sim[0] === bestSim[0] && sim[1] > bestSim[1])) { best = i; bestSim = sim; }
    });
    if (best < 0 || bestSim[0] < MATCH_MIN_SHARE) { missing.push(`${words} ×${qty}`); continue; }
    matched.add(best);
    found += qty;
    const r = readSets[best];
    if (r.set.size === set.size && [...set].every((w) => r.set.has(w))) exact += qty;
    if (r.qty === qty) qtyRight += 1;
  }
  return {
    plaques, found, exact, distinct: merged.size, qtyRight,
    score: plaques ? Math.round((found / plaques) * 100) : 0,
    missing: missing.slice(0, MAX_LISTED),
    extra: readSets.filter((_, i) => !matched.has(i)).map((r) => `${r.words} ×${r.qty}`).slice(0, MAX_LISTED),
  };
}

