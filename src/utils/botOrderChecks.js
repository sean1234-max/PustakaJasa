// The website's own Add to Cart questions, asked in the Telegram order chat too (Sean, 2026-12-16 — "TAHAP 1
// twice", a class name that differs from the kertas kerja): orderSelfCheck.js (a joined / split word, the same
// plaque on two rows) and kertasKerjaCheck.js against the bot's reading of the teacher's kertas kerja behind this
// Excel (its form_fills id). Each becomes a question botOrder.js hands the chat:
//   a word with a fix (MATAPELAJARAN → MATA PELAJARAN, VENUS → VENUSS from the kertas kerja): kind 'typo' — the
//     chat's fix (subs) or keep (okWords) answers it, as the spelling check's
//   anything else (the same plaque twice, a word not in the kertas kerja, one missing): kind 'note' — ✅ right /
//     ✋ stop, its answer kept under its id
import { selfCheckIssues } from './orderSelfCheck';
import { checkAgainstReading, issueKey, kkOkLabel, readingCoverage, MIN_READING_COVERAGE } from './kertasKerjaCheck';
import { aiPlaquesOf } from './reviewChecks';

const blockKeyOf = (it) => `${it.categoryKey}::${it.blockIdx ?? 0}`;
const QUESTION_TEXT_MAX = 300;

// `items`: the cart items; `lines`: botOrder engravingLines; `readings`: form_fills readings (may be empty);
// `okWords`: [{ blockKey, word }] the salesman kept; `known`: the school and teacher (words a plaque may carry)
export function websiteCheckIssues({ items, lines, rowsByBlock, schoolLanguage, readings = [], okWords = [], known = [] }) {
  const plaquesOf = (its) => aiPlaquesOf({ schoolLanguage, items: its });
  const own = selfCheckIssues({ items, lines: (lines || []).map((l) => ({ text: l.text, blockKey: l.blockKey })), rowsByBlock, plaquesOf });
  const fromReading = readings.length && readingCoverage(plaquesOf(items), readings) >= MIN_READING_COVERAGE
    ? items.flatMap((it) => checkAgainstReading(plaquesOf([it]), readings, known).map((i) => ({ ...i, blockKeys: [blockKeyOf(it)], source: 'kk' })))
    : [];
  const kept = new Set(okWords.map((o) => `${o.blockKey}|${String(o.word).toUpperCase()}`));
  const seen = new Set();
  return [...own, ...fromReading].filter((i) => {
    const key = issueKey(i);
    if (seen.has(key) || i.blockKeys.some((b) => kept.has(`${b}|${String(i.word).toUpperCase()}`))) return false;
    seen.add(key);
    return true;
  });
}

// One issue as the chat's question; `id` from botOrder's questionId
export function checkQuestion(issue, id, zh) {
  const sheet = issue.plaque?.sheet || '';
  const fix = issue.fixTo || issue.kk;
  if ((issue.kind === 'join' || issue.kind === 'typo') && fix) {
    const why = issue.source === 'kk' ? (zh ? '（kertas kerja 写的是这个）' : ' (as the kertas kerja has it)') : '';
    return { id, kind: 'typo', blockKey: issue.blockKeys[0], word: issue.word, suggestion: fix, text: `${sheet}: "${issue.word}" — "${fix}"?${why}` };
  }
  const rows = issue.rowNos?.length ? (zh ? `（第 ${issue.rowNos.join('、')} 行）` : ` (rows ${issue.rowNos.join(', ')})`) : '';
  const level = issue.level?.missing?.length ? (zh ? ` 没有 ${issue.level.missing.join('、')}。` : ` No ${issue.level.missing.join(', ')}.`) : '';
  const text = issue.kind === 'same'
    ? (zh ? `${sheet}：同一个牌子出现不只一次${rows}。${level}对吗？` : `${sheet}: the same plaque more than once${rows}.${level} Is that right?`)
    : (zh ? `${sheet}：和 kertas kerja 不一样 — ${kkOkLabel(issueKey(issue))}。对吗？` : `${sheet}: differs from the kertas kerja — ${kkOkLabel(issueKey(issue))}. Is that right?`);
  return { id, kind: 'note', text: text.slice(0, QUESTION_TEXT_MAX) };
}
