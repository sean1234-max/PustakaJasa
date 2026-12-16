import { grade, readingWords } from './examGrade.ts';

const same = (got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};

Deno.test('the reading as words, TAJUK left out', () => {
  same(readingWords({ award: 'MATA PELAJARAN TERBAIK', subject: 'BAHASA MELAYU', tahun: 1, kelas: 'VENUS', line3: '', line4: '' }), 'MATA PELAJARAN TERBAIK BAHASA MELAYU TAHUN 1 VENUS');
});

Deno.test('every plaque found, same words, same quantity', () => {
  const truth = [{ words: '[red] JOHAN TAHUN 6', qty: 1 }, { words: '[red] JOHAN TAHUN 6', qty: 1 }, { words: '[red] NAIB JOHAN TAHUN 6', qty: 1 }];
  const read = [{ words: 'JOHAN TAHUN 6', qty: 2 }, { words: 'NAIB JOHAN TAHUN 6', qty: 1 }];
  const g = grade(truth, read);
  same([g.plaques, g.found, g.exact, g.qtyRight, g.score, g.missing, g.extra], [3, 3, 3, 2, 100, [], []]);
});

Deno.test('a misspelling still counts as found, not as exact', () => {
  const g = grade([{ words: 'PELAJAR CEMERLANG MUHAMMAD ALI', qty: 1 }], [{ words: 'PELAJAR CEMERLANG MUHAMAD ALI', qty: 1 }]);
  same([g.found, g.exact], [1, 0]);
});

Deno.test('a plaque the reading missed is listed, one it made up is extra', () => {
  const g = grade([{ words: 'TOKOH SUKAN', qty: 1 }, { words: 'TOKOH NILAM', qty: 2 }], [{ words: 'TOKOH SUKAN', qty: 1 }, { words: 'KEHADIRAN PENUH', qty: 5 }]);
  same([g.plaques, g.found, g.score, g.missing, g.extra], [3, 1, 33, ['TOKOH NILAM ×2'], ['KEHADIRAN PENUH ×5']]);
});

Deno.test('TAHUN 1 is not TAHUN 2', () => {
  const g = grade([{ words: 'BAHASA MELAYU TAHUN 1', qty: 1 }, { words: 'BAHASA MELAYU TAHUN 2', qty: 1 }],
    [{ words: 'BAHASA MELAYU TAHUN 1', qty: 1 }, { words: 'BAHASA MELAYU TAHUN 2', qty: 1 }]);
  same([g.found, g.exact, g.extra], [2, 2, []]);
});

Deno.test('nothing to grade', () => {
  same(grade([], []).score, 0);
});
