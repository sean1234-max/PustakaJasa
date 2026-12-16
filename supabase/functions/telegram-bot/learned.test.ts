import { askNoticeHtml, catalogCode, learnKey, pickLearned, type LearnedRow } from './learned.ts';

const same = (got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const row = (id: number, answer: string, sekolah: string | null = null, from_production = false): LearnedRow => ({ id, question: 'PLAK BIASA', answer, sekolah, from_production });
const CODES = ['PKC 263', 'PK 262 / A', 'YK-610'];

Deno.test('the lookup key ignores case and extra spaces', () => {
  same(learnKey('  pkc   263 '), 'PKC 263');
  same(learnKey(null), '');
});

Deno.test('the newest answer wins when nothing else differs', () => {
  same(pickLearned([row(1, 'PKC 263'), row(2, 'YK-610')], 'SK A', CODES)?.answer, 'YK-610');
});

Deno.test("this school's answer beats a newer one from elsewhere", () => {
  same(pickLearned([row(1, 'PKC 263', 'sk  taman'), row(5, 'YK-610', 'SK LAIN')], 'SK TAMAN', CODES)?.answer, 'PKC 263');
});

Deno.test("Production's answer beats a newer salesman's", () => {
  same(pickLearned([row(1, 'PKC 263', null, true), row(2, 'YK-610')], null, CODES)?.answer, 'PKC 263');
});

Deno.test('a code the catalog no longer sells is never offered', () => {
  same(pickLearned([row(1, 'PKC 999')], null, CODES), null);
  same(pickLearned([], null, CODES), null);
});

Deno.test('a typed code is matched to the catalog spelling', () => {
  same(catalogCode('pkc263', CODES), 'PKC 263');
  same(catalogCode('pk 262/a', CODES), 'PK 262 / A');
  same(catalogCode('nothing', CODES), null);
});

Deno.test('the notice escapes what the salesman sent', () => {
  const html = askNoticeHtml({ salesman: 'Ali', sekolah: 'SK <A>', question: 'Jenis Plak "X & Y"?' });
  if (!html.includes('SK &lt;A&gt;') || !html.includes('X &amp; Y')) throw new Error(html);
});
