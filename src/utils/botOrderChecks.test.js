import { describe, it, expect } from 'vitest';
import { checkQuestion } from './botOrderChecks';

describe('checkQuestion', () => {
  it('a joined word is a fix-or-keep question', () => {
    const q = checkQuestion({ kind: 'join', where: 'plaque', word: 'MATAPELAJARAN', kk: 'MATA PELAJARAN', fixTo: 'MATA PELAJARAN', blockKeys: ['umum::0'], plaque: { sheet: 'UMUM' } }, 'kk:1', false);
    expect(q).toMatchObject({ id: 'kk:1', kind: 'typo', blockKey: 'umum::0', word: 'MATAPELAJARAN', suggestion: 'MATA PELAJARAN' });
  });

  it('a class name the kertas kerja spells otherwise says so', () => {
    const q = checkQuestion({ kind: 'typo', where: 'plaque', word: 'VENUS', kk: 'VENUSS', source: 'kk', blockKeys: ['kelas::0'], plaque: { sheet: 'KELAS' } }, 'kk:2', false);
    expect(q.kind).toBe('typo');
    expect(q.text).toContain('as the kertas kerja has it');
  });

  it('the same plaque twice names the rows and the missing level', () => {
    const q = checkQuestion({ kind: 'same', where: 'plaque', word: 'X', rowNos: [2, 3], level: { from: 'TAHAP 2', missing: ['TAHAP 1'] }, blockKeys: ['umum::0'], plaque: { sheet: 'UMUM' } }, 'kk:3', false);
    expect(q).toMatchObject({ id: 'kk:3', kind: 'note' });
    expect(q.text).toBe('UMUM: the same plaque more than once (rows 2, 3). No TAHAP 1. Is that right?');
  });

  it('a word not in the kertas kerja is a yes / stop question, in Chinese too', () => {
    const q = checkQuestion({ kind: 'extra', where: 'plaque', word: 'CEMERLANG', blockKeys: ['umum::0'], plaque: { sheet: 'UMUM' } }, 'kk:4', true);
    expect(q.kind).toBe('note');
    expect(q.text).toContain('kertas kerja');
    expect(q.text).toContain('CEMERLANG');
  });
});
