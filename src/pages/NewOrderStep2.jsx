import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Nav from '../components/Nav';
import DraftRestoredNote from '../components/DraftRestoredNote';
import CategoryTabs from '../components/CategoryTabs';
import OrderCategoryBlock from '../components/OrderCategoryBlock';
import CrystalPreview from '../components/CrystalPreview';
import MedalDesignPicker from '../components/MedalDesignPicker';
import PlakPreview from '../components/PlakPreview';
import KertasKerjaUpload from '../components/KertasKerjaUpload';
import KertasKerjaIssue from '../components/KertasKerjaIssue';
import { isCrystalCode } from '../utils/exportCsv';
import { useAppState } from '../state/useAppState';
import { checkAnswer } from '../utils/checkAnswers';
import { buildCategoryCartItems } from '../state/categoryCartItems';
import {
  ACTIVE_CATEGORIES, CUSTOM_MATRIX_LABEL_SUFFIX, filterHiddenPlakCatalog, flattenPlakCatalog, getStockStatus, isDynamicCategoryKey, resolveCategory, nextFreeCategoryKey,
} from '../data/catalog';
import { computeBlocks, noopUpdaters } from '../utils/computeBlocks';
import { createDraftUpdaters } from '../utils/draftUpdaters';
import { checkEngravingText } from '../lib/grammarCheckApi';
import { formFillOfFile, readingsOf } from '../lib/formFillApi';
import { aiPlaquesOf } from '../utils/reviewChecks';
import {
  checkAgainstReading, checkLines, indexLines, issueKey, linesCoverage, MIN_LINES_COVERAGE, MIN_READING_COVERAGE, readingCoverage, WRONG_FILE_ISSUE,
} from '../utils/kertasKerjaCheck';
import { linesOfAll, linesOfKertasKerja } from '../lib/kertasKerjaLinesApi';
import { replacePhrase, selfCheckIssues } from '../utils/orderSelfCheck';
import { tagImportFiles } from '../utils/importFiles';
import { canUseAiReader } from '../lib/fileReadApi';
import { downloadBinaryFile } from '../utils/downloadBlob';
import { draftPlaques } from '../utils/draftForm';
import { FORM_TEMPLATE_URL } from '../utils/formRoundTrip';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const DRAFT_FIELDS = {
  lineValues: 'lineValues', matrixValues: 'matrixValues', rowsByBlock: 'rowsByBlock', plakRows: 'plakRows',
  nextRowId: 'nextRowId', nextPlakRowId: 'nextPlakRowId',
  columnsByBlock: 'columnsByBlock', nextColumnId: 'nextColumnId',
  visibleBlocksByCategory: 'visibleBlocksByCategory',
};

const EDITABLE = { lines: true, rowDesc: true, rowQty: true, addRemoveRows: true, matrix: true, jenisPlak: true };

export default function NewOrderStep2() {
  const { state, patch, addToCart, addAllToCart, importFormAnugerahExcel, convertImportToForm, readSkippedSheetsWithAi, refreshPlakCatalog } = useAppState();
  // the latest Jenis Plak list on arrival — Production may have changed it since login
  useEffect(() => { refreshPlakCatalog(); }, [refreshPlakCatalog]);
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  // The last import's result ({ ok, message, warnings }) and the answers to
  // its questions live in AppState, not this page, so they're still here
  // after the teacher steps back to Function Details — every question must
  // be answered before Add to Cart (Sean, 2026-10-03).
  const importStatus = state.step2ImportStatus || null;
  const setImportStatus = (value) => patch({ step2ImportStatus: value });
  const [importing, setImporting] = useState(false);
  // The last imported file, kept only for this page visit so its skipped
  // sheets can be offered to the AI sheet reader (readSkippedSheetsWithAi).
  const lastImportFileRef = useRef(null);
  const [aiReading, setAiReading] = useState(false);
  // The order on the page, written into a FORM ANUGERAH (.xlsx) on request.
  const [formExport, setFormExport] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  // Clicking a "couldn't match Jenis Plak" warning jumps straight to that
  // one field — see jumpToBlock/the effect below. `pendingScrollBlockIdx`
  // is only a request ("scroll to this block once it's actually on
  // screen"); a category switch re-renders the whole block list first, so
  // the target element may not exist yet at click time. `flashBlockIdx` is
  // the block currently mid-flash (OrderCategoryBlock's flashJenisPlak
  // prop) — cleared after the animation finishes so clicking the SAME
  // warning again still re-triggers it.
  const [pendingScrollBlockIdx, setPendingScrollBlockIdx] = useState(null);
  const [flashBlockIdx, setFlashBlockIdx] = useState(null);
  // Answers to the import's `type:'choice'` cross-check questions (see
  // AppState's importFormAnugerahExcel / the "Confirm before continuing"
  // panel below), keyed by warning id → chosen option key. An unanswered
  // choice question blocks Add to Cart.
  const choiceAnswers = state.step2ChoiceAnswers || {};
  const setChoiceAnswers = (next) => patch((st) => ({
    step2ChoiceAnswers: typeof next === 'function' ? next(st.step2ChoiceAnswers || {}) : next,
  }));
  // AI proofread of the engraving lines, run on Add to Cart. `checking` is
  // the spinner while it runs; `pendingCheck` = { issues, proceed } holds
  // the found issues + the add action to run once the teacher is done
  // reviewing them. Both are purely advisory — see grammarCheckApi.js.
  const [checking, setChecking] = useState(false);
  const [pendingCheck, setPendingCheck] = useState(null);
  const [checkOkToast, setCheckOkToast] = useState(false);

  // "Import from Excel" — lets a teacher upload (by click OR drag-and-drop
  // from Explorer) their own past order instead of typing every
  // class/subject/qty by hand — either a filled-in copy of the FORM
  // ANUGERAH Excel template (see src/utils/excelImport.js) or a Word
  // "WORDING/KUANTITI/KOD HADIAH" order table (see src/utils/docxImport.js),
  // a completely different shape some schools use instead. Loads into
  // the matching category tab(s) for review here on Step 2 — never adds
  // straight to cart, so a parsing mistake never reaches an order
  // un-reviewed.
  // Text PDFs are read by the AI reader (pdfImport.js), so only offered
  // to the roles allowed to use it.
  const pdfAllowed = canUseAiReader(state.role);

  // One import at a time: state updates land a render later, so a fast
  // double click is stopped by this ref, not the flag.
  const busyRef = useRef(false);

  // A FORM ANUGERAH the form bot filled (formFillTag.js): its kertas kerja goes on the order by itself, and
  // Add to Cart checks the plaques against the bot's reading of it (Sean, 2026-11-26). Nothing for any other
  // file, or when the reading can't be fetched.
  const attachFormFill = (file) => formFillOfFile(file).then((fill) => {
    if (!fill) return;
    patch((st) => {
      const kk = st.kertasKerjaFiles || [];
      const hasKk = !fill.kkPath || kk.some((f) => f.path === fill.kkPath);
      return {
        formFillIds: [...new Set([...(st.formFillIds || []), fill.id])],
        ...(hasKk ? {} : { kertasKerjaFiles: [...kk, { path: fill.kkPath, name: fill.kkName || 'kertas kerja' }] }),
      };
    });
  }).catch((err) => console.error('form fill lookup failed:', err));

  // One file into the draft. `keep`: tabs another uploaded file already filled — this file's copy
  // of one opens as "<tab> (2)" (AppState.jsx). Returns the import result + the status to show.
  const importOneFile = async (file, keep) => {
    let result;
    let status;
    try {
      result = await importFormAnugerahExcel(file, { keep });
      // A Word / PDF order shows in the FORM ANUGERAH layout straight away
      // (Sean, 2026-10-19), the same as an Excel order.
      if (result.ok && /\.(docx|pdf)$/i.test(file.name)) result = await convertImportToForm(file, result, { keep });
      status = { ...result };
      delete status.aiCategorized;
      if (result.ok) attachFormFill(file);
      if (result.ok) {
        // This upload session's files, and the tabs each one filled — the
        // same file uploaded again takes its tabs over.
        const mine = new Set(result.categories || []);
        patch((st) => ({
          step2UploadedFiles: [
            ...(st.step2UploadedFiles || []).filter((f) => f.name !== file.name)
              .map((f) => ({ ...f, categories: (f.categories || []).filter((k) => !mine.has(k)) })),
            { name: file.name, categories: [...mine] },
          ],
        }));
        // Sheets the rules skipped but laid out like one the AI already
        // learned (from anyone's file) are read straight away, at no cost.
        // The rest stay on the "Read with AI" button.
        if (pdfAllowed && (status.skippedSheets || []).length) {
          const mem = await readSkippedSheetsWithAi(file, status.skippedSheets, '', { memoryOnly: true });
          if (mem.ok && mem.learnedSheets?.length) {
            const learned = mem.learnedSheets;
            (mem.categories || []).forEach((k) => mine.add(k));
            patch((st) => ({
              step2UploadedFiles: (st.step2UploadedFiles || []).map((f) => (f.name === file.name ? { ...f, categories: [...new Set([...(f.categories || []), ...(mem.categories || [])])] } : f)),
            }));
            status = {
              ...status,
              message: `${status.message} ${mem.message}`,
              skippedSheets: mem.remaining,
              warnings: [
                ...(status.warnings || []).filter((w) => !(w.type === 'truncated' && learned.some((n) => w.text.includes(`"${n}"`)))),
                ...(mem.warnings || []),
              ],
            };
          }
        }
        result = { ...result, categories: [...mine] };
      }
    } catch (err) {
      console.error('Import failed:', err);
      result = { ok: false, message: 'Could not read this file. Please try again.' };
      status = result;
    }
    return { result, status };
  };

  // Several files at once (Sean, 2026-10-22: a kertas kerja in more than one file): read one
  // after another into the same order — a tab an earlier file filled is kept, the later file's
  // copy opens as "<tab> (2)" — then shown as one status, a line per file.
  const handleImportFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length || importing || busyRef.current) return;
    const allowed = pdfAllowed ? /\.(xlsx|docx|pdf)$/i : /\.(xlsx|docx)$/i;
    const bad = files.filter((f) => !allowed.test(f.name));
    if (bad.length) {
      setImportStatus({ ok: false, message: `${bad.map((f) => f.name).join(', ')}: ${pdfAllowed ? 'please upload .xlsx, .docx or .pdf files.' : 'please upload .xlsx or .docx files.'}` });
      return;
    }
    busyRef.current = true;
    setImporting(true);
    setImportStatus(null);
    setChoiceAnswers({});
    // file name -> the tabs it filled, kept here as the loop goes (state lands a render later)
    const owned = new Map((state.step2UploadedFiles || []).map((f) => [f.name, f.categories || []]));
    const done = [];
    try {
      for (const file of files) {
        const keep = new Set([...owned].filter(([name]) => name !== file.name).flatMap(([, cats]) => cats));
        const one = await importOneFile(file, keep);
        if (one.result.ok) owned.set(file.name, one.result.categories || []);
        done.push({ file, ...one });
      }
    } finally {
      busyRef.current = false;
      setImporting(false);
    }
    setFormExport(null);
    const ok = done.filter((d) => d.result.ok);
    // the "Read with AI" offer follows the last file that still has skipped sheets
    const withSkipped = [...ok].reverse().find((d) => (d.status.skippedSheets || []).length);
    lastImportFileRef.current = (withSkipped || done[done.length - 1]).file;
    const seen = new Set();
    setImportStatus(done.length === 1 ? done[0].status : {
      ok: ok.length > 0,
      message: done.map((d) => `${d.file.name}: ${d.status.message}`).join('\n'),
      skippedSheets: withSkipped ? withSkipped.status.skippedSheets : [],
      warnings: done.flatMap((d) => d.status.warnings || []).filter((w) => !w.id || (!seen.has(w.id) && seen.add(w.id))),
    });
    // Said once, up front, right after the upload — those rows came in with
    // a blank Jenis Plak, and a teacher who only reads the order at Add to
    // Cart time wouldn't know which ones the file itself didn't resolve.
    const unmatched = [...new Set(ok.flatMap((d) => d.result.warnings || []).filter((w) => w.type === 'plakMismatch').map((w) => w.raw))];
    if (unmatched.length > 0) {
      window.alert(`Jenis Plak ini tidak dijumpai dalam katalog. Sila pilih sendiri sebelum tambah ke troli:\n\n${unmatched.map((raw) => `• ${raw}`).join('\n')}\n\nThese Jenis Plak couldn't be matched to the catalog — please choose them manually before adding to cart.`);
    }
  };

  // The FORM ANUGERAH from a Telegram order draft (NewOrderStep1 ?draft=): uploaded once, as if picked here
  const draftFile = state.pendingDraftFile;
  useEffect(() => {
    if (!draftFile) return;
    patch({ pendingDraftFile: null });
    handleImportFiles([draftFile]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per draft file
  }, [draftFile]);

  // "Read with AI" for the sheets the rule-based reader skipped. Its tabs
  // and notes are ADDED to the current import (nothing already imported is
  // touched), and the offer goes away once used.
  const aiSheets = importStatus?.ok && !importStatus.aiDone && lastImportFileRef.current && canUseAiReader(state.role)
    ? (importStatus.skippedSheets || []) : [];
  const handleReadWithAi = async () => {
    if (aiReading || aiSheets.length === 0) return;
    setAiReading(true);
    let result;
    try {
      result = await readSkippedSheetsWithAi(lastImportFileRef.current, aiSheets, '');
      // The AI-read sheets are new tabs of this file.
      if (result.ok) {
        const name = lastImportFileRef.current.name;
        const cats = result.categories || [];
        patch((st) => ({
          step2UploadedFiles: (st.step2UploadedFiles || []).map((f) => (f.name === name ? { ...f, categories: [...new Set([...(f.categories || []), ...cats])] } : f)),
        }));
      }
    } finally {
      setAiReading(false);
    }
    const prev = importStatus || {};
    setImportStatus({
      ...prev,
      aiDone: !!result.ok,
      message: result.ok ? `${prev.message} ${result.message}` : prev.message,
      aiError: result.ok ? '' : result.message,
      // The rule reader's "this sheet was skipped" lines are answered now.
      warnings: [
        ...(prev.warnings || []).filter((w) => !(result.ok && w.type === 'truncated' && /were skipped|Couldn't recognize the format of sheet/.test(w.text))),
        ...(result.warnings || []),
      ],
    });
  };

  const handleDownloadForm = async () => {
    if (formExport?.busy) return;
    const { plaques, selempang, front, priceOf, skipped, unready } = draftPlaques(state);
    if (!plaques.length && !selempang.length) {
      setFormExport({ error: skipped.length ? `Nothing in the order has a quantity yet: ${skipped.join('; ')}` : 'The order is empty — upload a file or fill in a tab first.' });
      return;
    }
    setFormExport({ busy: true });
    try {
      const res = await fetch(FORM_TEMPLATE_URL);
      if (!res.ok) {
        setFormExport({ error: 'The blank FORM ANUGERAH template is not on the site yet — please ask an administrator.' });
        return;
      }
      const { fillOrderTemplate } = await import('../utils/templateExport');
      const out = await fillOrderTemplate(await res.arrayBuffer(), { plaques, selempang, front, priceOf });
      const first = (state.step2UploadedFiles || [])[0]?.name;
      const base = (first || state.sekolah || 'Order').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Order';
      downloadBinaryFile(`${base} (FORM ANUGERAH).xlsx`, out.buffer, XLSX_MIME);
      const placedTotal = Object.values(out.placed).reduce((a, n) => a + n, 0);
      setFormExport({
        notes: [
          `${placedTotal} of ${out.plaqueCount} plaques written into the form (${Object.entries(out.placed).map(([k, n]) => `${k}: ${n}`).join(', ')}), as the order is on this page now. The form has a fixed place for each line, so a changed row order is not shown in it; the order itself keeps it.`,
          ...out.notes,
          ...(unready.length ? ['Still to fix (fill it in the Excel, e.g. the KOD, then upload the form again):', ...unready] : []),
          ...skipped.map((x) => `Not in the form (no plaques yet): ${x}`),
        ],
      });
    } catch (err) {
      console.error('Could not fill the FORM ANUGERAH:', err);
      setFormExport({ error: 'Could not make the Excel form. Please try again.' });
    }
  };

  // The import's cross-check questions (matrix column vs its own TOTAL row,
  // etc.) — shown in their own panel, and every one must be answered before
  // Add to Cart. Answering "fill it back in" applies the exact draft edits
  // AppState resolved at import time (addPatches); the other answers just
  // acknowledge (the draft already holds the real figures).
  const choiceWarnings = useMemo(
    () => (importStatus?.warnings || []).filter((w) => w.type === 'choice'),
    [importStatus],
  );
  const unansweredChoices = choiceWarnings.filter((w) => !choiceAnswers[w.id]);

  // The import's own warning list is a snapshot from the moment the file
  // was read. A "couldn't match Jenis Plak" entry is no longer shown here —
  // it's a "this category still needs a Jenis Plak" problem, and
  // `incompleteCategories` below already tracks that live for every
  // category in one place. What's left is `truncated` (this file had more
  // sections than fit): it describes the upload itself, not any one block,
  // so it just stays for the session.
  const liveImportWarnings = useMemo(
    () => (importStatus?.warnings || []).filter((w) => w.type !== 'plakMismatch' && w.type !== 'choice'),
    [importStatus],
  );

  // Clicking a warning switches to the category it's about (KLAS_MATRIX
  // unless the warning names its own — see AppState.jsx's `categorized`
  // import for PPKI/MP THP 1), then queues the scroll — both state updates
  // land in the SAME event handler, so React batches them into one
  // re-render, and `blocks` (below) is itself derived from state.category
  // via useMemo, so by the time the effect below actually runs (after that
  // render commits to the DOM), the target block is already there. A
  // `mode:'matrix'` category like PPKI/MP THP 1 only ever has one block and
  // no scroll target of its own — switching to its tab is already the
  // whole story, so there's nothing further to scroll to.
  const jumpToBlock = (blockIdx, catKey = 'KLAS_MATRIX') => {
    if (state.category !== catKey) patch({ category: catKey });
    if (catKey !== 'KLAS_MATRIX') return;
    setPendingScrollBlockIdx(blockIdx);
  };
  useEffect(() => {
    if (pendingScrollBlockIdx == null || state.category !== 'KLAS_MATRIX') return undefined;
    const el = document.getElementById(`klas-matrix-plak-${pendingScrollBlockIdx}`);
    setPendingScrollBlockIdx(null);
    if (!el) return undefined; // block isn't currently revealed — nothing to scroll to
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashBlockIdx(pendingScrollBlockIdx);
    // Two 0.6s pulses (see index.css's flash-highlight) — cleared afterward
    // so the SAME warning clicked again still re-triggers the animation
    // instead of the class already being on and doing nothing.
    const timer = setTimeout(() => setFlashBlockIdx(null), 1300);
    return () => clearTimeout(timer);
  }, [pendingScrollBlockIdx, state.category]);

  const answerChoice = (w, optionKey) => {
    if ((optionKey === 'add' || optionKey === 'fix') && w.addPatches?.length) {
      const mv = { ...state.matrixValues };
      w.addPatches.forEach((p) => { mv[p.mkey] = p.value; });
      patch({ matrixValues: mv });
    }
    // FRONT PG questions (AppState's importFormAnugerahExcelInto): the
    // chosen side's value goes into Function Details.
    const fieldPatch = w.options.find((o) => o.key === optionKey)?.fieldPatch;
    if (fieldPatch) patch(fieldPatch);
    setChoiceAnswers((a) => ({ ...a, [w.id]: optionKey }));
    if (optionKey === 'keep') jumpToBlock(w.blockIdx, w.catKey || 'KLAS_MATRIX');
  };

  const updaters = useMemo(() => createDraftUpdaters(patch, DRAFT_FIELDS), [patch]);
  // "Make a copy of this sheet" (Sean, 2026-11-16): the open tab copied to "<tab> (2)", which opens
  const copyCurrentTab = () => {
    const from = state.category;
    const used = new Set([...allCategories.map((c) => c.key), ...(state.cart || []).map((ci) => ci.categoryKey)]);
    const to = nextFreeCategoryKey(from, used);
    updaters.onCopyCategory(from, to);
    patch({ category: to });
  };

  const { blocks: allBlocks } = useMemo(() => computeBlocks(
    state.category, state.lineValues, state.matrixValues, state.rowsByBlock, state.plakRows, state.columnsByBlock, updaters, state.plakCatalog, state.schoolLanguage,
  ), [state.category, state.lineValues, state.matrixValues, state.rowsByBlock, state.plakRows, state.columnsByBlock, updaters, state.plakCatalog, state.schoolLanguage]);

  // Only OTHERS (see catalog.js's blocksCount: 6, one per Tahun) ever
  // computes more than one block — the rest stay revealed until the
  // teacher clicks "Duplicate" (see draftUpdaters.js's onDuplicateBlock).
  // No category is open until the teacher either uploads a FORM ANUGERAH
  // file (which auto-selects whichever categories it filled — see AppState's
  // importFormAnugerahExcel `landOn`) or clicks a tab. computeBlocks always
  // returns something (it falls back to the first category for an unknown
  // key), so the blocks are only actually shown once a real category is set.
  const visibleCount = state.visibleBlocksByCategory[state.category] || 1;
  const blocks = state.category ? allBlocks.slice(0, visibleCount) : [];

  // Every category that's been started (a qty typed, a line filled) but
  // isn't ready to add — no Jenis Plak picked, a total that doesn't add
  // up, etc. Same check Add to Cart runs (buildCategoryCartItems), just
  // surfaced up front for all categories at once instead of one toast at
  // a time. Blocks "Add All to Cart" while any remain. `draftForCheck` is
  // the exact slice of state that check reads — memoized so it only
  // rebuilds when a real field changes, not on every unrelated patch.
  const draftForCheck = useMemo(() => ({
    lineValues: state.lineValues, matrixValues: state.matrixValues, rowsByBlock: state.rowsByBlock,
    plakRows: state.plakRows, columnsByBlock: state.columnsByBlock,
    plakCatalog: state.plakCatalog, schoolLanguage: state.schoolLanguage,
  }), [
    state.lineValues, state.matrixValues, state.rowsByBlock, state.plakRows,
    state.columnsByBlock, state.plakCatalog, state.schoolLanguage,
  ]);
  // A renamed/duplicated template sheet (excelImport.js) has no standing
  // tab in ACTIVE_CATEGORIES — the only place it's discoverable is
  // visibleBlocksByCategory, which the import sets for it (see
  // AppState.jsx's `parsed.categorized` handling). Appended after the
  // static list so a fresh order (no import yet) behaves exactly as before.
  const allCategories = useMemo(() => {
    const dynamicCats = Object.keys(state.visibleBlocksByCategory || {})
      .filter(isDynamicCategoryKey)
      .map(resolveCategory)
      .filter(Boolean);
    return [...ACTIVE_CATEGORIES, ...dynamicCats];
  }, [state.visibleBlocksByCategory]);

  // Crystals in this category's draft, per block (Sean, 2026-10-15): drawn on their designs
  // before the block's Reference Sample — instead of it when every plaque is a crystal. Read from
  // the same items Add to Cart makes, so a block that can't be added yet (a typo, a missing Jenis
  // Plak) shows its Reference Sample as before until it's fixed.
  // The plaques (not crystals) get the Plak Preview the same way (Sean, 2026-11-02).
  const cartItemsByBlock = useMemo(() => {
    const res = state.category ? buildCategoryCartItems(draftForCheck, state.category) : {};
    const byBlock = {};
    (res.items || []).forEach((it) => {
      const b = it.blockIdx ?? 0;
      byBlock[b] = byBlock[b] || { all: [], crystal: [], plak: [] };
      byBlock[b].all.push(it);
      byBlock[b][isCrystalCode(it.jenisPlak) ? 'crystal' : 'plak'].push(it);
    });
    return byBlock;
  }, [state.category, draftForCheck]);
  const blockOrder = useCallback(
    (items) => ({ id: '', items, sekolah: state.sekolah, schoolLanguage: state.schoolLanguage, logoDataUrl: state.logoDataUrl }),
    [state.sekolah, state.schoolLanguage, state.logoDataUrl],
  );
  const crystalsByBlock = useMemo(() => Object.fromEntries(Object.entries(cartItemsByBlock)
    .filter(([, g]) => g.crystal.length > 0)
    .map(([b, g]) => [b, { order: blockOrder(g.crystal), only: g.crystal.length === g.all.length }])), [cartItemsByBlock, blockOrder]);
  const plaksByBlock = useMemo(() => Object.fromEntries(Object.entries(cartItemsByBlock)
    .filter(([, g]) => g.plak.length > 0)
    .map(([b, g]) => [b, blockOrder(g.plak)])), [cartItemsByBlock, blockOrder]);

  const categoryResults = useMemo(() => (
    allCategories.map((cat) => ({ cat, res: buildCategoryCartItems(draftForCheck, cat.key) }))
  ), [allCategories, draftForCheck]);
  const incompleteCategories = useMemo(() => categoryResults
    .filter(({ res }) => res.engaged && res.error)
    .map(({ cat, res }) => ({ key: cat.key, label: cat.label, error: res.error })), [categoryResults]);
  // A Jenis Plak hidden from the picker (out of stock) that came in from the uploaded file: shown
  // here straight away, the Cart won't submit it (Sean, 2026-11-02).
  const hiddenPlakIssues = useMemo(() => categoryResults.flatMap(({ cat, res }) => [...new Set((res.items || [])
    .map((it) => it.jenisPlak)
    .filter((code) => code && getStockStatus(code, state.plakCatalog)?.hidden))]
    .map((code) => ({ key: `${cat.key}::${code}`, catKey: cat.key, label: cat.label, code }))), [categoryResults, state.plakCatalog]);

  // Codes Production has hidden (e.g. out of stock) never appear in the
  // teacher's picker — see filterHiddenPlakCatalog.
  const visiblePlakCatalog = useMemo(() => filterHiddenPlakCatalog(state.plakCatalog), [state.plakCatalog]);

  // Every filled engraving text across the given categories — the
  // Reference Sample lines plus each Kuantiti row's own text (its
  // description, UMUM's ①–④) — for the AI spelling check, each with
  // `target` (where a fix goes) and its block (confirmed words are kept per
  // block). `extras` = UMUM row lines the Reference Sample leaves blank,
  // which the teacher must confirm.
  const collectEngraving = (catKeys) => {
    const lines = [];
    const extras = [];
    catKeys.forEach((catKey) => {
      const catLabel = resolveCategory(catKey)?.label || catKey;
      const { blocks: catBlocks } = computeBlocks(
        catKey, state.lineValues, state.matrixValues, state.rowsByBlock, state.plakRows, state.columnsByBlock,
        noopUpdaters, state.plakCatalog, state.schoolLanguage,
      );
      catBlocks.forEach((blk) => {
        const blockKey = `${catKey}::${blk.idx}`;
        (blk.lines || []).forEach((ln) => {
          [ln, ln.secondLine].filter(Boolean).forEach((l) => {
            const text = String(l.value || '').trim();
            const label = (l.placeholder || 'Line').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
            if (text) lines.push({ id: l.key, label, text, blockKey, where: `${catLabel} — Reference Sample`, target: { lineKey: l.key } });
          });
        });
        if (blk.selempang) return;
        (blk.rows || []).forEach((row, ri) => {
          const fields = [
            ...(!blk.hideDescColumn ? [{ key: 'desc', label: blk.descColumnLabel || 'Description', value: row.desc }] : []),
            ...(row.tokohFields || []).filter((f) => f.contohSlot !== undefined),
          ];
          fields.forEach((f) => {
            const text = String(f.value || '').trim();
            if (!text || text === '-') return;
            const where = `${catLabel} — row ${ri + 1} ${f.label}`;
            lines.push({ id: `${blockKey}::row::${row.id}::${f.key}`, label: f.label, text, blockKey, where, target: { rowsKey: blockKey, rowId: row.id, field: f.key } });
            if (f.extraLine) extras.push({ type: 'extra', text, where });
          });
        });
      });
    });
    return { lines, extras };
  };

  // Add to cart, but first: UMUM lines missing from the Reference Sample
  // (confirm each) and the AI spelling check over every engraving text. A
  // flagged word must be fixed ("Use fix") or confirmed right ("This word
  // is correct" — kept on the order so Production sees it) before the add
  // goes through (Sean, 2026-10-03). If the AI is down nothing is flagged.
  const runAddWithCheck = async (catKeys, proceed) => {
    const { lines, extras } = collectEngraving(catKeys);
    let aiIssues = [];
    if (lines.length > 0) {
      setChecking(true);
      try {
        ({ issues: aiIssues } = await checkEngravingText(lines));
      } catch { aiIssues = []; }
      setChecking(false);
    }
    const byId = new Map(lines.map((l) => [l.id, l]));
    const okWords = (blockKey) => (state.lineValues[`${blockKey}::wordsOk`] || '').split(',');
    // One panel entry per (block, wrong word, fix), however many lines have it.
    const grouped = new Map();
    aiIssues.forEach((it) => {
      const line = byId.get(it.lineId);
      if (!line || okWords(line.blockKey).includes(it.original.toUpperCase())) return;
      const key = `${line.blockKey}|${it.original}|${it.suggestion}`;
      const prev = grouped.get(key);
      grouped.set(key, prev
        ? { ...prev, targets: [...prev.targets, line.target] }
        : { ...it, type: 'ai', blockKey: line.blockKey, where: line.where, targets: [line.target] });
    });
    let kkIssues = [];
    if (state.formFillIds?.length || state.kertasKerjaFiles?.length || state.importFiles?.length) {
      setChecking(true);
      try {
        kkIssues = await kertasKerjaIssuesFor(catKeys, lines);
      } catch (err) {
        console.error('kertas kerja check failed:', err);
      }
      setChecking(false);
    }
    let ownIssues = [];
    try {
      ownIssues = websiteIssuesFor(catKeys, lines);
    } catch (err) {
      console.error('website check failed:', err);
    }
    const issues = [...extras, ...grouped.values(), ...kkIssues, ...ownIssues];
    if (issues.length > 0) {
      setPendingCheck({ issues, proceed });
    } else {
      proceed();
      if (lines.length > 0) {
        setCheckOkToast(true);
        setTimeout(() => setCheckOkToast(false), 2500);
      }
    }
  };

  // The plaques against the form bot's reading of the kertas kerja, the salesman's own kertas kerja and the
  // uploaded order file each plaque was read from (kertasKerjaCheck.js — plain code, no AI). One entry per
  // question across the blocks; an answer the salesman gave for a block (::kkOk) isn't asked again. A
  // spelling fix can go into the lines (Reference Sample, rows) and the MP subjects that have the word.
  const kkOkOf = (blockKey) => (state.lineValues[`${blockKey}::kkOk`] || '').split(',').filter(Boolean);
  const hasWord = (text, word) => new RegExp(`(?<![A-Z])${word}(?![A-Z])`, 'i').test(String(text || ''));
  const kertasKerjaIssuesFor = async (catKeys, lines) => {
    // each plaque tagged with the upload it was read from (importFiles.js) — a typed plaque has none
    const items = tagImportFiles(catKeys.flatMap((catKey) => buildCategoryCartItems(draftForCheck, catKey).items || []), state);
    const importPaths = [...new Set(items.map((it) => it.importFile).filter(Boolean))];
    const importFile = (path) => (state.importFiles || []).find((f) => f.path === path) || { path, name: path };
    // the form bot's reading of its kertas kerja, the lines of the salesman's own and of the order files
    // (kertasKerjaLinesApi.js)
    const [readings, kkLines, importLines] = await Promise.all([
      // the bot's reading failing mustn't take the file checks with it
      readingsOf(state.formFillIds).catch((err) => { console.error('form fill readings failed:', err); return []; }),
      linesOfAll(state.kertasKerjaFiles),
      Promise.all(importPaths.map((path) => linesOfKertasKerja(importFile(path)))),
    ]);
    const known = [state.sekolah, state.picName];
    const notOnPlaque = flattenPlakCatalog(state.plakCatalog).map((p) => p.code);
    const importIndex = new Map(importPaths.map((path, i) => [path, importLines[i]?.length ? indexLines(importLines[i], known, notOnPlaque) : null]));
    if (!readings.length && !kkLines.length && ![...importIndex.values()].some(Boolean)) return [];
    const plaquesOf = (its) => aiPlaquesOf({ schoolLanguage: state.schoolLanguage, items: its });
    // judged on the whole order (these plaques and the cart's), so Add and Add All agree about a file
    const orderPlaques = plaquesOf([...items, ...(state.cart || [])]);
    const kkIndex = kkLines.length ? indexLines(kkLines, known, notOnPlaque) : null;
    // a reading that no longer fits these plaques (the bot's Excel replaced by another file): not used
    const useReadings = readings.length > 0 && readingCoverage(orderPlaques, readings) >= MIN_READING_COVERAGE;
    // the salesman's kertas kerja with little of the order in it: one question about the file, not dozens of
    // words — and once he says it is the right file, its words aren't checked (they would all differ)
    const wrongFile = !!kkIndex && linesCoverage(orderPlaques, kkIndex) < MIN_LINES_COVERAGE;
    const grouped = new Map();
    const add = (i, blockKey) => {
      const key = issueKey(i);
      const prev = grouped.get(key);
      grouped.set(key, prev
        ? { ...prev, count: prev.count + i.count, blockKeys: [...new Set([...prev.blockKeys, blockKey])] }
        : { ...i, type: 'kk', blockKeys: [blockKey], sheetLabel: i.plaque?.sheet || 'Order' });
    };
    items.forEach((item) => {
      const blockKey = `${item.categoryKey}::${item.blockIdx ?? 0}`;
      const answered = kkOkOf(blockKey);
      const plaques = plaquesOf([item]);
      if (wrongFile && plaques.length && !answered.includes(issueKey(WRONG_FILE_ISSUE))) add({ ...WRONG_FILE_ISSUE, count: 0 }, blockKey);
      // the same question from the order file, the bot's reading and the kertas kerja counts once for this
      // item — asked as the kertas kerja's (the teacher's) where it has it. The order file is the source of
      // these plaques: what differs is an import loss or a change made here, never "the wrong file".
      const fileIndex = importIndex.get(item.importFile);
      const own = new Map([
        ...(fileIndex ? checkLines(plaques, fileIndex, { wholePlaque: true }).map((i) => ({ ...i, source: 'file' })) : []),
        ...(useReadings ? checkAgainstReading(plaques, readings, known) : []),
        ...(kkIndex && !wrongFile ? checkLines(plaques, kkIndex) : []),
      ].map((i) => [issueKey(i), i]));
      [...own.values()].filter((i) => !answered.includes(issueKey(i))).forEach((i) => add(i, blockKey));
    });
    const subjectTargets = (i) => Object.entries(state.matrixValues || {})
      .filter(([k, v]) => k.endsWith(CUSTOM_MATRIX_LABEL_SUFFIX) && i.blockKeys.some((b) => k.startsWith(`${b.split('::')[0]}::`)) && hasWord(v, i.word))
      .map(([k]) => ({ matrixKey: k }));
    return [...grouped.values()].map((i) => ({
      ...i,
      targets: i.kind !== 'typo' ? [] : [
        ...lines.filter((l) => i.blockKeys.includes(l.blockKey) && hasWord(l.text, i.word)).map((l) => l.target),
        ...subjectTargets(i),
      ],
    }));
  };

  // The website's own questions (orderSelfCheck.js): a joined / split word (MATAPELAJARAN), the same plaque on
  // two rows of a sheet (TAHAP 2 twice, no TAHAP 1) — Sean, 2026-11-27. Answers kept like the kertas kerja's.
  const websiteIssuesFor = (catKeys, lines) => {
    const items = catKeys.flatMap((catKey) => buildCategoryCartItems(draftForCheck, catKey).items || []);
    const plaquesOf = (its) => aiPlaquesOf({ schoolLanguage: state.schoolLanguage, items: its });
    return selfCheckIssues({ items, lines, rowsByBlock: state.rowsByBlock, plaquesOf })
      .filter((i) => !i.blockKeys.every((b) => kkOkOf(b).includes(issueKey(i))))
      .map((i) => ({ ...i, type: 'kk', sheetLabel: i.plaque?.sheet || 'Order' }));
  };

  const handleAddCategory = () => {
    if (checking) return;
    refreshPlakCatalog();
    // A category that isn't ready to add at all — let addToCart surface its
    // own toast, don't spend a check on it.
    if (buildCategoryCartItems(draftForCheck, state.category).error) { addToCart(); return; }
    runAddWithCheck([state.category], addToCart);
  };

  const handleAddAll = () => {
    if (checking) return;
    refreshPlakCatalog();
    const engagedKeys = allCategories
      .filter((c) => buildCategoryCartItems(draftForCheck, c.key).engaged)
      .map((c) => c.key);
    runAddWithCheck(engagedKeys, addAllToCart);
  };

  // Salesman Edit Order: ONE "Save Changes" (Sean, 2026-11-10) — the same as Add All to Cart, then the
  // cart's Save Changes (Cart.jsx runs it on arrival: kertas kerja / crystal / stock checks included)
  const handleSaveEdit = () => {
    if (checking) return;
    const engagedKeys = allCategories
      .filter((c) => buildCategoryCartItems(draftForCheck, c.key).engaged)
      .map((c) => c.key);
    // a category that can't be added: addAllToCart shows why, nothing is saved
    if (engagedKeys.some((k) => buildCategoryCartItems(draftForCheck, k).error)) { addAllToCart(); return; }
    runAddWithCheck(engagedKeys, () => {
      if (engagedKeys.length) addAllToCart();
      navigate('/cart', { state: { autoSave: true } });
    });
  };

  // An answered question leaves the panel; the answer is kept for the order (checkAnswers.js — case memory, 0135)
  const resolveIssue = (issue, answer) => {
    setPendingCheck((p) => (p ? { ...p, issues: p.issues.filter((x) => x !== issue) } : p));
    patch((st) => ({ checkAnswers: [...(st.checkAnswers || []), checkAnswer(issue, answer)] }));
  };
  // "Use fix" — replace the first occurrence of `original` in every line
  // that has it. If the text changed since the check, that line is skipped.
  const replaceFirst = (cur, issue) => {
    const idx = cur.indexOf(issue.original);
    return idx === -1 ? null : cur.slice(0, idx) + issue.suggestion + cur.slice(idx + issue.original.length);
  };
  const applyFix = (issue) => {
    issue.targets.forEach((t) => {
      if (t.lineKey) {
        const next = replaceFirst(state.lineValues[t.lineKey] || '', issue);
        if (next !== null) updaters.onLine(t.lineKey, next);
        return;
      }
      const row = (state.rowsByBlock[t.rowsKey] || []).find((r) => r.id === t.rowId);
      const next = replaceFirst(String(row?.[t.field] || ''), issue);
      if (next !== null) updaters.onRowField(t.rowsKey, t.rowId, t.field, next);
    });
    resolveIssue(issue, 'fix');
  };
  // "This word is correct" — remembered on the block (wordsOk), so it isn't
  // asked again and Production sees it at review.
  const keepWord = (issue) => {
    const key = `${issue.blockKey}::wordsOk`;
    const words = (state.lineValues[key] || '').split(',').filter(Boolean);
    const word = issue.original.toUpperCase();
    if (!words.includes(word)) updaters.onLine(key, [...words, word].join(','));
    resolveIssue(issue, 'keep');
  };
  // The file's spelling (or the website's fix: MATA PELAJARAN, TAHAP 1 on the later row), everywhere the
  // question's targets have it
  const applyKkFix = (issue) => {
    const from = issue.fixFrom ?? issue.word;
    const to = issue.fixTo ?? issue.kk;
    issue.targets.forEach((t) => {
      if (t.matrixKey) { updaters.onMatrix(t.matrixKey, replacePhrase(state.matrixValues[t.matrixKey], from, to)); return; }
      if (t.lineKey) { updaters.onLine(t.lineKey, replacePhrase(state.lineValues[t.lineKey], from, to)); return; }
      const row = (state.rowsByBlock[t.rowsKey] || []).find((r) => r.id === t.rowId);
      if (row) updaters.onRowField(t.rowsKey, t.rowId, t.field, replacePhrase(row[t.field], from, to));
    });
    resolveIssue(issue, 'fix');
  };
  // "The teacher wants it this way" — remembered on each block (::kkOk): not asked again, Production sees it
  const keepKk = (issue) => {
    const key = issueKey(issue);
    issue.blockKeys.forEach((b) => {
      const answered = kkOkOf(b);
      if (!answered.includes(key)) updaters.onLine(`${b}::kkOk`, [...answered, key].join(','));
    });
    resolveIssue(issue, 'keep');
  };
  const proceedFromPanel = () => {
    if (pendingCheck?.issues.length) return;
    const proceed = pendingCheck?.proceed;
    setPendingCheck(null);
    if (proceed) proceed();
  };

  return (
    <div className="screen-wrap">
      <Nav />
      <DraftRestoredNote />

      <div className="step-header">
        <div className="step step-done">
          <div className="step-dot">✓</div>
          <span>Function Details</span>
        </div>
        <div className="step-line" />
        <div className="step step-active">
          <div className="step-dot">2</div>
          <span>Order Details</span>
        </div>
      </div>

      <div className="card elev-md">
        <div className="card-kicker">{state.editOrderId ? `Edit Order — ${state.editOrderId}` : 'New Order — Product'}</div>
        <div className="card-title" style={{ marginBottom: state.editOrderId ? 'var(--space-2)' : 'var(--space-6)' }}>Order Details</div>
        {state.editOrderId && (
          <p className="hint-text" style={{ margin: '0 0 var(--space-6)' }}>
            Every category of this order is already in the cart. Change one here and add it to the cart again to replace it, or
            upload a newer order file: it becomes the order&apos;s file (the old one is kept, but no longer used).
            When done, Review &amp; Save.
          </p>
        )}

        {/* Import Order File — its own standalone part, one shared control
            for the whole order rather than something each category tab has
            its own copy of. Whatever it detects lands in that section's own
            category (see AppState.jsx's importFormAnugerahExcel); the
            "Jenis Anugerah (Category)" tabs below are purely for reviewing/
            editing the result afterward, not for choosing where to import. */}
        <div style={{ maxWidth: 560, margin: '0 auto var(--space-6)' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept={pdfAllowed ? '.xlsx,.docx,.pdf' : '.xlsx,.docx'}
            style={{ display: 'none' }}
            multiple
            onChange={(e) => {
              handleImportFiles(e.target.files);
              e.target.value = ''; // allow re-selecting the same file after a failed import
            }}
          />
          <div
            className={`image-drop image-drop-stacked${dragOver ? ' image-drop-over' : ''}`}
            style={{ cursor: importing ? 'wait' : 'pointer' }}
            onClick={() => !importing && fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (!importing) handleImportFiles(e.dataTransfer.files);
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.6 }}>
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <div>
              <div className="image-drop-title">{importing ? 'Reading…' : 'Import Order File'}</div>
              <div className="image-drop-sub">Drag & drop your filled-in FORM ANUGERAH .xlsx or WORDING .docx{pdfAllowed ? ' (or a PDF order list)' : ''} here, or click to browse — one file or several at once</div>
            </div>
          </div>
          {importStatus && (
            <p className="hint-text" style={{ margin: '4px 0 0', color: importStatus.ok ? '#1f8a3b' : '#c0392b', fontWeight: 600, whiteSpace: 'pre-line' }}>
              {importStatus.message}
            </p>
          )}
          {importStatus?.aiError && (
            <p className="hint-text" style={{ margin: '4px 0 0', color: '#c0392b', fontWeight: 600 }}>{importStatus.aiError}</p>
          )}
          {aiSheets.length > 0 && (
            <button type="button" className="btn btn-secondary" style={{ marginTop: 8 }} disabled={aiReading} onClick={handleReadWithAi}>
              {aiReading ? 'AI is reading…' : `Read ${aiSheets.length} skipped sheet(s) with AI`}
            </button>
          )}
          {/* Separate from the plain success/failure line above — flags a
              file that had more sections than could be imported (`truncated`),
              which the teacher must follow up on separately. Per-field
              problems (an un-matched Jenis Plak, an unfilled category) are
              in the red "can't be added to cart" panel below the tabs. */}
          {liveImportWarnings.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#b45309', fontWeight: 600, fontSize: '0.9em' }}>
              {liveImportWarnings.map((w) => (
                <li key={w.text}>⚠ {w.text}</li>
              ))}
            </ul>
          )}
        </div>

        {pdfAllowed && importStatus?.ok && (
          <div style={{ maxWidth: 560, margin: '0 auto var(--space-6)' }}>
            <div>
              <button type="button" className="btn btn-secondary" disabled={!!formExport?.busy} onClick={handleDownloadForm}>
                {formExport?.busy ? 'Filling the form…' : 'Download Excel (FORM ANUGERAH)'}
              </button>
              {formExport?.error && <p className="hint-text" style={{ margin: '4px 0 0', color: '#c0392b', fontWeight: 600 }}>{formExport.error}</p>}
              {formExport?.notes && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.9em' }}>
                  {formExport.notes.map((n) => <li key={n}>{n}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}

        <KertasKerjaUpload stateKey="kertasKerjaFiles" />

        <div className="card-kicker">Jenis Anugerah (Category)</div>
        <div style={{ margin: 'var(--space-3) 0 var(--space-2)' }}>
          <CategoryTabs categories={allCategories} active={state.category} onSelect={(key) => patch({ category: key })} />
          {state.category && (
            <button type="button" className="btn btn-secondary" style={{ marginTop: 'var(--space-2)' }} onClick={copyCurrentTab} title="A new tab with everything on this one, to change">
              Make a copy of this sheet
            </button>
          )}
        </div>
        <div style={{ marginBottom: 'var(--space-6)' }} />

        {incompleteCategories.length > 0 && (
          <div className="login-error" style={{ margin: '0 0 var(--space-4)', textAlign: 'left' }}>
            <strong>These categories can’t be added to cart yet:</strong>
            <ul style={{ margin: 'var(--space-2) 0 0', paddingLeft: 18 }}>
              {incompleteCategories.map((c) => (
                <li key={c.key} style={{ marginBottom: 2 }}>
                  <button
                    type="button"
                    onClick={() => patch({ category: c.key })}
                    style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', textDecoration: 'underline', cursor: 'pointer' }}
                  >
                    {c.label}
                  </button>
                  {' — '}{c.error}
                </li>
              ))}
            </ul>
          </div>
        )}

        {hiddenPlakIssues.length > 0 && (
          <div className="login-error" role="alert" style={{ margin: '0 0 var(--space-4)', textAlign: 'left' }}>
            <strong>Jenis Plak tidak cukup stok — sila hubungi Salesman. Order ini tidak boleh dihantar:</strong>
            <ul style={{ margin: 'var(--space-2) 0 0', paddingLeft: 18 }}>
              {hiddenPlakIssues.map((h) => (
                <li key={h.key} style={{ marginBottom: 2 }}>
                  <button
                    type="button"
                    onClick={() => patch({ category: h.catKey })}
                    style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', textDecoration: 'underline', cursor: 'pointer' }}
                  >
                    {h.label}
                  </button>
                  {' — '}{h.code}
                </li>
              ))}
            </ul>
            <div style={{ fontWeight: 400, marginTop: 4 }}>(Out of stock — please contact your Salesman. This order can&apos;t be submitted.)</div>
            <button type="button" className="btn btn-secondary" style={{ marginTop: 'var(--space-2)' }} onClick={refreshPlakCatalog}>Reload Jenis Plak list</button>
          </div>
        )}

        {choiceWarnings.length > 0 && (
          <div className="confirm-panel">
            <div className="confirm-panel-title">
              Confirm before continuing
              {unansweredChoices.length > 0 && <span className="confirm-panel-count">{unansweredChoices.length} left</span>}
            </div>
            {choiceWarnings.map((w) => {
              const answered = choiceAnswers[w.id];
              return (
                <div key={w.id} className={`confirm-item${answered ? ' confirm-item-done' : ''}`}>
                  <p className="confirm-item-q">{w.text}</p>
                  {answered ? (
                    <p className="confirm-item-a">
                      ✓ {w.options.find((o) => o.key === answered)?.label}
                      <button type="button" className="confirm-undo" onClick={() => setChoiceAnswers((a) => { const n = { ...a }; delete n[w.id]; return n; })}>change</button>
                    </p>
                  ) : (
                    <div className="confirm-item-opts">
                      {w.options.map((o) => (
                        <button key={o.key} type="button" className="btn btn-ghost" onClick={() => answerChoice(w, o.key)}>
                          {o.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!state.category && (
          <div className="hint-text" style={{ textAlign: 'center', padding: 'var(--space-8) var(--space-4)', color: 'var(--text-muted, #6b7280)' }}>
            Muat naik fail FORM ANUGERAH di atas untuk isi automatik, atau pilih satu kategori di atas untuk isi sendiri.
          </div>
        )}

        {blocks.map((blk, i) => (
          <div key={blk.idx}>
            {/* Beyond a couple of hand-Duplicated blocks, an import can land a
                dozen+ independent sections in this one category — with no
                visual break between them a long review looks like one
                confusing wall of tables. Labeled by the actual sheet it came
                from (PPKI, MP THP 1, ...) when known — see computeBlocks.js's
                sourceSheet — falling back to a bare ordinal for a hand-added
                or hand-duplicated block that never came from a file. */}
            {blocks.length > 1 && (
              <div className="card-kicker" style={i > 0 ? { marginTop: 'var(--space-8)' } : undefined}>
                {blk.sourceSheet || `Section ${i + 1} of ${blocks.length}`}
              </div>
            )}
            <OrderCategoryBlock
              blk={blk}
              editable={EDITABLE}
              plakOptions={visiblePlakCatalog}
              isLastBlock={i === blocks.length - 1}
              flashJenisPlak={flashBlockIdx === blk.idx}
              crystalSample={(
                <>
                  {blk.medalDesign && <MedalDesignPicker value={blk.medalDesign.value} onPick={blk.medalDesign.set} />}
                  {plaksByBlock[blk.idx] && <PlakPreview order={plaksByBlock[blk.idx]} />}
                  {crystalsByBlock[blk.idx] && <CrystalPreview order={crystalsByBlock[blk.idx].order} role="teacher" showArtwork={false} />}
                </>
              )}
              hideReferenceSample={!!crystalsByBlock[blk.idx]?.only}
            />
          </div>
        ))}

        {pendingCheck && (
          <div className="confirm-panel" style={{ marginTop: 'var(--space-5)' }}>
            <div className="confirm-panel-title">
              {pendingCheck.issues.length === 0 ? 'All answered' : `Check before adding — ${pendingCheck.issues.length} left`}
            </div>
            <p className="hint-text" style={{ margin: '0 0 var(--space-3)' }}>
              It is engraved exactly as written. Answer each one to add to cart.
            </p>
            {pendingCheck.issues.map((issue, k) => (
              <div key={k} className="confirm-item">
                <p className="hint-text" style={{ margin: 0 }}>{issue.type === 'kk' ? issue.sheetLabel : issue.where}</p>
                {issue.type === 'kk' ? (
                  <KertasKerjaIssue issue={issue} onFix={() => applyKkFix(issue)} onKeep={() => keepKk(issue)} />
                ) : issue.type === 'extra' ? (
                  <>
                    <p className="confirm-item-q" style={{ margin: 0, fontSize: 14 }}>
                      Engrave <strong>{issue.text}</strong> too?
                    </p>
                    <p className="hint-text" style={{ margin: '2px 0 0' }}>It isn&apos;t in the Reference Sample. To remove it, go Back to editing.</p>
                    <div className="confirm-item-opts">
                      <button type="button" className="btn btn-secondary" onClick={() => resolveIssue(issue, 'engrave')}>Yes, engrave it</button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="confirm-item-q" style={{ margin: 0, fontSize: 14 }}>
                      Which spelling: <strong>{issue.suggestion}</strong> or <strong>{issue.original}</strong>?
                    </p>
                    {issue.note && <p className="hint-text" style={{ margin: '2px 0 0' }}>{issue.note}</p>}
                    <div className="confirm-item-opts" style={{ marginTop: 6 }}>
                      <button type="button" className="btn btn-secondary" onClick={() => applyFix(issue)}>{issue.suggestion}</button>
                      <button type="button" className="btn btn-secondary" onClick={() => keepWord(issue)}>{issue.original}</button>
                    </div>
                  </>
                )}
              </div>
            ))}
            <div className="row-actions" style={{ marginTop: 'var(--space-3)' }}>
              <button type="button" className="btn btn-primary" disabled={pendingCheck.issues.length > 0} onClick={proceedFromPanel}>
                Add to cart
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setPendingCheck(null)}>Back to editing</button>
            </div>
          </div>
        )}

        <div className="row-split" style={{ marginTop: 'var(--space-6)' }}>
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/order/step1')}>← Back</button>
          {state.cartToast && <span className="toast-inline">{state.cartToast}</span>}
          {!state.cartToast && checkOkToast && <span className="toast-inline">✓ Spelling OK</span>}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            {state.editOrderId ? (
              <button type="button" className="btn btn-primary" onClick={handleSaveEdit} disabled={unansweredChoices.length > 0 || incompleteCategories.length > 0 || checking}>
                {checking ? 'Checking…' : 'Save Changes'}
              </button>
            ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              {state.category && (
                <button type="button" className="btn btn-ghost" onClick={handleAddCategory} disabled={unansweredChoices.length > 0 || checking}>
                  {checking ? 'Checking…' : 'Add this category only'}
                </button>
              )}
              {/* One click adds every category that has filled data — the
                  common case after an import fills several at once. */}
              <button type="button" className="btn btn-primary" onClick={handleAddAll} disabled={unansweredChoices.length > 0 || incompleteCategories.length > 0 || checking}>
                {checking ? 'Checking…' : 'Add All to Cart'}
              </button>
            </div>
            )}
            {unansweredChoices.length > 0 && (
              <span className="hint-text" style={{ margin: 0 }}>Answer the {unansweredChoices.length} question(s) above first.</span>
            )}
            {unansweredChoices.length === 0 && incompleteCategories.length > 0 && (
              <span className="hint-text" style={{ margin: 0 }}>Fix the {incompleteCategories.length} category(s) flagged above first.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
