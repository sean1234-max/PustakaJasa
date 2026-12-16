// What the salesman answered at Add to Cart (NewOrderStep2's check panel), kept on the order
// (orders.check_answers, 0135) so the AI agent can learn which questions were right and which were noise.
//   answer: 'fix' (took the suggestion) | 'keep' (as typed / the teacher wants it) | 'engrave' (missing UMUM line)
export function checkAnswer(issue, answer, at = new Date().toISOString()) {
  return {
    at,
    answer,
    type: issue.type ?? null, // 'ai' spelling check | 'kk' kertas kerja / website check | 'extra'
    kind: issue.kind ?? null, // kk: typo, missing, added, join, same, file …
    source: issue.source ?? null, // kk: 'file' = the uploaded order file; else the kertas kerja / bot reading
    word: issue.word ?? issue.original ?? issue.text ?? null,
    fix: issue.fixTo ?? issue.kk ?? issue.suggestion ?? null,
    where: issue.where ?? null,
    count: issue.count ?? null,
  };
}

// Edit Order adds this edit's answers and readings to the order's own
export const mergeCaseFields = (order, st) => ({
  formFillIds: [...new Set([...(order.formFillIds || []), ...(st.formFillIds || [])])],
  checkAnswers: [...(order.checkAnswers || []), ...(st.checkAnswers || [])],
});
