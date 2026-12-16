import { describe, it, expect } from 'vitest';
import { checkAnswer, mergeCaseFields } from './checkAnswers';

const AT = '2026-12-16T00:00:00.000Z';

describe('checkAnswer', () => {
  it('records a kertas kerja typo the salesman fixed', () => {
    const issue = { type: 'kk', kind: 'typo', source: 'file', word: 'MUHAMMAD', kk: 'MUHAMAD', where: 'plaque', count: 2, plaque: {} };
    expect(checkAnswer(issue, 'fix', AT)).toEqual({
      at: AT, answer: 'fix', type: 'kk', kind: 'typo', source: 'file', word: 'MUHAMMAD', fix: 'MUHAMAD', where: 'plaque', count: 2,
    });
  });

  it('records the website fix target (fixTo) over kk', () => {
    const issue = { type: 'kk', kind: 'same', word: 'TAHAP_2', fixFrom: 'TAHAP 2', fixTo: 'TAHAP 1', where: 'plaque' };
    expect(checkAnswer(issue, 'fix', AT)).toMatchObject({ kind: 'same', word: 'TAHAP_2', fix: 'TAHAP 1' });
  });

  it('records an AI spelling word kept as typed', () => {
    const issue = { type: 'ai', original: 'PELJARAN', suggestion: 'PELAJARAN', where: 'UMUM — line 2' };
    expect(checkAnswer(issue, 'keep', AT)).toMatchObject({ type: 'ai', kind: null, word: 'PELJARAN', fix: 'PELAJARAN', answer: 'keep' });
  });

  it('records a missing UMUM line the salesman engraved', () => {
    expect(checkAnswer({ type: 'extra', text: 'SESI 2026', where: 'UMUM — row 1' }, 'engrave', AT))
      .toMatchObject({ type: 'extra', word: 'SESI 2026', fix: null });
  });
});

describe('mergeCaseFields', () => {
  it('adds an edit to the order without losing or repeating what it had', () => {
    const order = { formFillIds: ['a'], checkAnswers: [{ word: 'X' }] };
    const st = { formFillIds: ['a', 'b'], checkAnswers: [{ word: 'Y' }] };
    expect(mergeCaseFields(order, st)).toEqual({ formFillIds: ['a', 'b'], checkAnswers: [{ word: 'X' }, { word: 'Y' }] });
  });

  it('copes with an old order that has neither', () => {
    expect(mergeCaseFields({}, {})).toEqual({ formFillIds: [], checkAnswers: [] });
  });
});
