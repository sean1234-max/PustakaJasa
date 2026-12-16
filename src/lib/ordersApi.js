import { supabase } from './supabaseClient';
import { malaysiaDayIso } from '../data/catalog';

// Maps between the camelCase order shape used throughout the app
// (src/state/AppState.jsx, src/data/seedOrders.js) and the snake_case
// columns of the `orders` table (supabase/migrations/0001_orders.sql).

// A day picked on a date picker (a Date) is saved as that day's Malaysian
// midnight; an already-stored string is kept as-is.
const storedDay = (v) => (v instanceof Date ? malaysiaDayIso(v) : v ?? null);

function toDbOrder(order) {
  return {
    id: order.id,
    invoice_id: order.invoiceId ?? null,
    invoice_groups: order.invoiceGroups ?? [],
    printed_at: order.printedAt ?? null,
    date_placed: order.datePlaced ?? null,
    delivery_date: order.deliveryDate ?? null,
    total_amount: order.totalAmount ?? 0,
    status: order.status,
    price_adjusted: !!order.priceAdjusted,
    sekolah: order.sekolah ?? null,
    sales: order.sales ?? null,
    salesman_id: order.salesmanId ?? null,
    pic_name: order.picName ?? null,
    phone: order.phone ?? null,
    ketua_panitia: order.ketuaPanitia ?? null,
    // `?? null` alone leaves an empty string as-is — orders_terms_check
    // (0024_add_ketua_panitia_and_terms.sql) rejects '' (only NULL or one of
    // 'L/O'/'Cheque'/'Cash' passes), so a blank Terms value must normalize
    // to null here, not just undefined/null.
    terms: order.terms || null,
    remark: order.remark ?? null,
    shipment_date: storedDay(order.shipmentDate),
    function_date: storedDay(order.functionDate),
    logo_data_url: order.logoDataUrl ?? null,
    logo_file_name: order.logoFileName ?? null,
    logo_remark: order.logoRemark ?? null,
    import_file_path: order.importFilePath ?? null,
    import_file_name: order.importFileName ?? null,
    import_files: order.importFiles ?? [],
    previous_import_files: order.previousImportFiles ?? [],
    salesman_edited_at: order.salesmanEditedAt ?? null,
    kertas_kerja_files: order.kertasKerjaFiles ?? [],
    form_fill_ids: order.formFillIds ?? [],
    check_answers: order.checkAnswers ?? [],
    duplicate_check: order.duplicateCheck ?? null,
    corrected_import_file_path: order.correctedImportFilePath ?? null,
    corrected_import_file_name: order.correctedImportFileName ?? null,
    corrected_import_uploaded_at: order.correctedImportUploadedAt ?? null,
    school_type: order.schoolType ?? null,
    school_language: order.schoolLanguage ?? null,
    items: order.items ?? [],
    snapshot: order.snapshot ?? null,
    created_by: order.createdBy ?? null,
    created_by_salesman: order.createdBySalesman ?? null,
    created_by_production: order.createdByProduction ?? null,
    pending_addon_items: order.pendingAddonItems ?? null,
    pending_addon_status: order.pendingAddonStatus ?? null,
    pending_addon_reject_reason: order.pendingAddonRejectReason ?? null,
    pending_addon_shipment_date: order.pendingAddonShipmentDate ?? null,
    pending_addon_kertas_kerja: order.pendingAddonKertasKerja ?? null,
    cancel_reason: order.cancelReason ?? null,
    cancelled_at: order.cancelledAt ?? null,
    cancelled_by: order.cancelledBy ?? null,
    urgent: !!order.urgent,
    urgent_sheet_synced_at: order.urgentSheetSyncedAt ?? null,
    reviewed_at: order.reviewedAt ?? null,
    typed_at: order.typedAt ?? null,
    kiv_done_at: order.kivDoneAt ?? null,
    plak_done_at: order.plakDoneAt ?? null,
    kiv_production_done_at: order.kivProductionDoneAt ?? null,
    crystal_typed_at: order.crystalTypedAt ?? null,
    kiv_filled_rows: order.kivFilledRows ?? null,
    salesman_delivery: !!order.salesmanDelivery,
    // only "confirmed or not" is sent; the database stamps who and when (0089)
    artwork_confirmed_at: order.artworkConfirmedAt ?? null,
    // kept only with that first confirmation (0102 stamp triggers)
    artwork_manual: !!order.artworkManual,
  };
}

function fromDbOrder(row) {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    invoiceGroups: row.invoice_groups || [],
    invoiceSetAt: row.invoice_set_at || null,
    invoiceSetByName: row.invoice_set_by_name || null,
    invoiceSetByRole: row.invoice_set_by_role || null,
    printedAt: row.printed_at,
    datePlaced: row.date_placed,
    deliveryDate: row.delivery_date,
    totalAmount: Number(row.total_amount),
    status: row.status,
    priceAdjusted: row.price_adjusted,
    sekolah: row.sekolah,
    sales: row.sales,
    salesmanId: row.salesman_id,
    picName: row.pic_name,
    phone: row.phone,
    ketuaPanitia: row.ketua_panitia,
    terms: row.terms,
    remark: row.remark,
    shipmentDate: row.shipment_date,
    functionDate: row.function_date,
    logoDataUrl: row.logo_data_url,
    logoFileName: row.logo_file_name,
    logoRemark: row.logo_remark,
    importFilePath: row.import_file_path || null,
    importFileName: row.import_file_name || null,
    importFiles: row.import_files || [],
    previousImportFiles: row.previous_import_files || [],
    salesmanEditedAt: row.salesman_edited_at || null,
    kertasKerjaFiles: row.kertas_kerja_files || [],
    formFillIds: row.form_fill_ids || [],
    checkAnswers: row.check_answers || [],
    pendingAddonKertasKerja: row.pending_addon_kertas_kerja || null,
    duplicateCheck: row.duplicate_check || null,
    correctedImportFilePath: row.corrected_import_file_path || null,
    correctedImportFileName: row.corrected_import_file_name || null,
    correctedImportUploadedAt: row.corrected_import_uploaded_at || null,
    schoolType: row.school_type,
    schoolLanguage: row.school_language,
    items: row.items || [],
    snapshot: row.snapshot,
    createdBy: row.created_by,
    createdBySalesman: row.created_by_salesman || null,
    createdByProduction: row.created_by_production || null,
    pendingAddonItems: row.pending_addon_items || null,
    pendingAddonStatus: row.pending_addon_status || null,
    pendingAddonRejectReason: row.pending_addon_reject_reason || null,
    pendingAddonShipmentDate: row.pending_addon_shipment_date || null,
    cancelReason: row.cancel_reason || null,
    cancelledAt: row.cancelled_at || null,
    cancelledBy: row.cancelled_by || null,
    urgent: !!row.urgent,
    urgentSheetSyncedAt: row.urgent_sheet_synced_at || null,
    reviewedAt: row.reviewed_at || null,
    typedAt: row.typed_at || null,
    kivDoneAt: row.kiv_done_at || null,
    plakDoneAt: row.plak_done_at || null,
    kivProductionDoneAt: row.kiv_production_done_at || null,
    crystalTypedAt: row.crystal_typed_at || null,
    kivFilledRows: row.kiv_filled_rows || null,
    salesmanDelivery: !!row.salesman_delivery,
    artworkConfirmedAt: row.artwork_confirmed_at || null,
    artworkConfirmedByName: row.artwork_confirmed_by_name || null,
    artworkConfirmedByRole: row.artwork_confirmed_by_role || null,
    artworkManual: !!row.artwork_manual,
    productionNote: row.production_note || '',
    salesmanPrintedAt: row.salesman_printed_at || null,
    parentOrderId: row.parent_order_id || null,
    // orders Tambahans oldest → newest (print lists every earlier one, Sales prints the latest)
    createdAt: row.created_at || null,
  };
}

// Fetches EVERY order the account may see, newest first, however many there are (Sean,
// 2026-11-19: the old newest-500 cap hid ORD-0037 and the In Production ORD-0030 / ORD-0056).
// Supabase gives at most a set number of rows a request, so it pages until the exact count is in.
// ponytail: the whole list loads at login (~20 KB an order: 562 ≈ 11 MB raw, 1–2 MB sent). At
// ~2000 orders (about March 2027) make the list load only what the cards need and the full order
// when it's opened — Sean's agreed step 2.
//
// The list leaves out `snapshot` (the whole New Order draft, ~90% of the table — 62 MB of 256
// orders made every login wait, Sean 2026-11-04) and keeps only its `placedBy`. Every other
// column is listed by name: a NEW orders column must be added here too, or the dashboards won't
// see it (an order opened via fetchOrderById still gets the full row).
const ORDER_LIST_COLUMNS = [
  'id', 'invoice_id', 'date_placed', 'delivery_date', 'total_amount', 'status', 'price_adjusted',
  'sekolah', 'sales', 'pic_name', 'phone', 'remark', 'shipment_date', 'function_date',
  'logo_data_url', 'logo_file_name', 'items', 'created_at', 'created_by', 'school_type',
  'salesman_id', 'pending_addon_items', 'pending_addon_status', 'pending_addon_reject_reason',
  'ketua_panitia', 'terms', 'logo_remark', 'school_language', 'original_total_qty', 'amended',
  'printed_at', 'cancel_reason', 'cancelled_at', 'cancelled_by', 'import_file_path',
  'import_file_name', 'urgent', 'urgent_sheet_synced_at', 'corrected_import_file_path',
  'corrected_import_file_name', 'corrected_import_uploaded_at', 'invoice_groups', 'reviewed_at',
  'typed_at', 'salesman_delivery', 'created_by_salesman', 'import_files', 'invoice_set_at',
  'invoice_set_by_name', 'invoice_set_by_role', 'kiv_done_at', 'plak_done_at',
  'kiv_production_done_at', 'artwork_confirmed_at', 'artwork_confirmed_by_name',
  'artwork_confirmed_by_role', 'parent_order_id', 'crystal_typed_at', 'duplicate_check',
  'kiv_filled_rows', 'pending_addon_shipment_date', 'artwork_manual',
  'production_note', 'salesman_printed_at', 'kertas_kerja_files', 'pending_addon_kertas_kerja',
  'previous_import_files', 'salesman_edited_at', 'created_by_production', 'placed_by:snapshot->>placedBy',
].join(',');

const ORDERS_PAGE_SIZE = 1000;

export async function fetchOrders(userId, role) {
  const page = (from) => {
    let query = supabase.from('orders').select(ORDER_LIST_COLUMNS, { count: 'exact' });
    if (role === 'teacher' && userId) {
      query = query.eq('created_by', userId);
    }
    // salesman/store_admin/production/admin all get a plain select — RLS
    // (supabase/migrations/0039_teacher_free_salesman_pick_invoicing_assign.sql,
    // 0038_invoicing_can_approve.sql, 0047_rename_invoicing_role_to_store_admin.sql)
    // already scopes exactly which rows come back for each of those roles, so
    // no client-side filter is needed here.
    return query.order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(from, from + ORDERS_PAGE_SIZE - 1);
  };
  let rows = [];
  let total = Infinity;
  while (rows.length < total) {
    const { data, error, count } = await page(rows.length);
    if (error) throw error;
    if (!data.length) break;
    rows = [...rows, ...data];
    total = count ?? rows.length;
  }
  // an order placed between two pages pushes the next page down one row — keep each order once
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  return unique.map(({ placed_by, ...row }) => fromDbOrder({ ...row, snapshot: placed_by ? { placedBy: placed_by } : null }));
}

// One order by id — RLS still applies, so a user asking for an order they
// can't see gets null, not an error. Used when a detail page is opened for an
// order that falls outside the fetchOrders() window.
export async function fetchOrderById(id) {
  const { data, error } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? fromDbOrder(data) : null;
}

// Atomically reserves the next order number for `prefix` (e.g. "ORD-")
// via the next_order_seq() Postgres function (supabase/migrations/0009) —
// a single database statement, so concurrent submissions can never be
// handed the same number. `minSeq` only matters the very first time a
// prefix is used; after that the database-side counter takes over.
export async function nextOrderSeq(prefix, minSeq) {
  const { data, error } = await supabase.rpc('next_order_seq', { p_prefix: prefix, p_min_seq: minSeq });
  if (error) throw error;
  return data;
}

// The school's orders that look like the one about to be submitted (0095): same teacher
// (PIC name) and same Function Date.
export async function findPossibleDuplicates(schoolId, functionDate, hashes, picName) {
  const { data, error } = await supabase.rpc('find_possible_duplicates', {
    p_school_id: schoolId, p_function_date: storedDay(functionDate) || '', p_hashes: hashes, p_pic_name: picName || '',
  });
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id, status: r.status, createdAt: r.created_at, submittedBy: r.submitted_by,
    functionDate: r.function_date, totalAmount: Number(r.total_amount) || 0, reasons: r.reasons || [],
  }));
}

export async function insertOrder(order) {
  const { error } = await supabase.from('orders').insert(toDbOrder(order));
  if (error) throw error;
}

// Partial update — only pass the camelCase fields that changed; fields
// absent from `patch` are left untouched in the row.
// Sales approves a reviewed add-on: the database makes it its own order (0091) — the next
// order number, only the add-on's items, parent_order_id = this order — and clears the pending
// add-on here. Returns the new order's id.
export async function approveAddonAsOrder(orderId, items, priceAdjusted) {
  const { data, error } = await supabase.rpc('approve_addon', { p_order_id: orderId, p_items: items, p_price_adjusted: priceAdjusted });
  if (error) throw error;
  return data;
}

// A Tambahan is its own order from submit (0124, Sean 2026-11-11): the next order number (never the
// original's), parent_order_id = the original, Reviewing Order. shipmentDate: stored form or null
// (the original's). Returns the new order's id.
export async function submitTambahan(orderId, items, shipmentDate, kertasKerja) {
  const { data, error } = await supabase.rpc('submit_tambahan', {
    p_order_id: orderId, p_items: items, p_shipment_date: shipmentDate || null, p_kertas_kerja: kertasKerja || null,
  });
  if (error) throw error;
  return data;
}

// The salesman approves a reviewed Tambahan (0124): prices + { shipment_date, function_date, remark,
// salesman_delivery }, straight to In Production (no invoice).
export async function approveTambahan(orderId, items, priceAdjusted, fields) {
  const { error } = await supabase.rpc('approve_tambahan', {
    p_order_id: orderId, p_items: items, p_price_adjusted: priceAdjusted, p_fields: fields,
  });
  if (error) throw error;
}

// The salesman's own Printed mark on a Salesman Approved card (0115); null clears it. Its own write.
export async function saveSalesmanPrinted(id, at) {
  const { error } = await supabase.from('orders').update({ salesman_printed_at: at }).eq('id', id);
  if (error) throw error;
}

// Production's own remark on an In Production card (0109). Its own write, like markArtworkManual.
export async function saveProductionNote(id, note) {
  const { error } = await supabase.from('orders').update({ production_note: note || null }).eq('id', id);
  if (error) throw error;
}

// Manual crystal artwork (0102): confirmed for Production, drawn by a designer.
// The salesman's Manual button on a submitted order; Production's is sent with the insert (toDbOrder).
export async function markArtworkManual(id) {
  const { error } = await supabase.from('orders')
    .update({ artwork_confirmed_at: new Date().toISOString(), artwork_manual: true }).eq('id', id);
  if (error) throw error;
}

export async function updateOrder(id, patch) {
  const fullDbShape = toDbOrder({ id, ...patch });
  const dbPatch = {};
  Object.keys(fullDbShape).forEach((snakeKey) => {
    if (snakeKey === 'id') return;
    const camelKey = snakeKey.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    if (camelKey in patch) dbPatch[snakeKey] = fullDbShape[snakeKey];
  });
  const { error } = await supabase.from('orders').update(dbPatch).eq('id', id);
  if (error) throw error;
}

// Every salesman account — the New Order flow lets the teacher pick freely
// among all of them (no more pre-assignment, see
// supabase/migrations/0039_teacher_free_salesman_pick_invoicing_assign.sql),
// and submitOrder() stamps the order with whichever one they chose. The
// RLS insert policy on `orders` is the real enforcement (still validates
// the chosen id is a genuine salesman account server-side).
// A salesman's New Order school picker (supabase/migrations/0081): active
// schools whose name contains `query`, at most 20.
export async function searchSchools(query) {
  const { data, error } = await supabase.rpc('search_schools', { p_query: query });
  if (error) throw error;
  return (data || []).map((s) => ({ id: s.id, sekolah: s.sekolah, schoolLanguage: s.school_language || 'SK' }));
}

export async function fetchAllSalesmen() {
  const { data: salesmen, error: salesmenError } = await supabase
    .from('profiles')
    .select('id, display_name')
    .eq('role', 'salesman');
  if (salesmenError) throw salesmenError;
  return salesmen.map((s) => ({ id: s.id, name: s.display_name }));
}

// The salesmen a Store Admin has been assigned (invoicing_salesman_assignments
// — table name kept from the old "Invoicing" role, see migration 0047). RLS
// scopes the assignment read to the caller's own rows ("invoicing reads own
// assignments", 0039). Used to populate the Store Admin dashboard's Salesman
// filter with EVERY assigned salesman, not only the ones who happen to have
// an order in view. Returns display names, sorted.
export async function fetchMyAssignedSalesmen() {
  const { data: rows, error } = await supabase
    .from('invoicing_salesman_assignments')
    .select('salesman_id');
  if (error) throw error;
  const ids = [...new Set((rows || []).map((r) => r.salesman_id))];
  if (ids.length === 0) return [];
  const { data: salesmen, error: pErr } = await supabase
    .from('profiles')
    .select('display_name')
    .in('id', ids);
  if (pErr) throw pErr;
  return salesmen
    .map((s) => s.display_name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

// A teacher can pick any salesman at submit time (fetchAllSalesmen above) —
// this hands an already-submitted order to a different one, for when the
// teacher picked the wrong one. supabase/migrations "reassign_order_salesman"
// is the only path that can move an order's salesman_id: it re-validates
// caller/ownership/target server-side (a plain client update can't, since
// the salesman UPDATE policy's WITH CHECK still requires the resulting row
// to belong to the caller) and records the change in audit_log.
export async function reassignOrderSalesman(orderId, newSalesmanId) {
  const { error } = await supabase.rpc('reassign_order_salesman', { p_order_id: orderId, p_new_salesman_id: newSalesmanId });
  if (error) throw error;
}

// Telegram link + order drafts (Sean, 2026-11-05; migration 0114). The salesman links his Telegram
// once with a code; the form bot then keeps a FORM ANUGERAH + Function Details he sends as a draft
// that New Order opens (?draft=<id>).
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function createTelegramLinkCode() {
  const { data, error } = await supabase.rpc('create_telegram_link_code');
  if (error) throw error;
  return data;
}

export async function isTelegramLinked() {
  const { data, error } = await supabase.from('telegram_links').select('telegram_user_id').maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function fetchOrderDraft(id) {
  const { data, error } = await supabase.from('order_drafts').select('id, fields, file_path, file_name').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function downloadDraftFile(path, name) {
  const { data, error } = await supabase.storage.from('order-imports').download(path);
  if (error) throw error;
  return new File([data], name || 'FORM ANUGERAH.xlsx', { type: XLSX_TYPE });
}
