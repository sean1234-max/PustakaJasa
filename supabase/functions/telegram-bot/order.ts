// The order side of the bot: its plaques (the website's own builder, bundled — see
// scripts/telegram-bot/plaques-entry.js) and which of the proposed changes it can take.

// @ts-ignore a plain JS bundle
import { buildCsvRows, CSV_COLUMNS, resolveCategory } from './plaques.bundle.js';

const col = (name: string) => CSV_COLUMNS.indexOf(name);
// src/utils/urgentOrder.js SHIPMENT_EDITABLE_STATUSES
const SHIPMENT_EDITABLE = ['Reviewing Order', 'Salesman Approved', 'In Production'];
const CLOSED = ['Cancelled', 'Completed'];

type Item = Record<string, unknown> & { categoryKey: string; categoryLabel?: string; jenisPlak?: string; qty?: number };

// Each plaque the items make (one per CSV row): sheet, Jenis Plak, the TAJUK and the other engraved lines —
// "[red] " marks the red line. What a file is compared with (orderPlaquesText) and a reading graded on (exam.ts).
export function orderPlaques(items: Item[]) {
  return (items || []).flatMap((item) => {
    const sheet = item.categoryLabel || resolveCategory(item.categoryKey)?.label || item.categoryKey;
    return buildCsvRows({ items: [item] }, null, [item]).rows.map((r: unknown[]) => {
      const black = r[col('position_black')] === '1';
      const clean = (v: unknown) => String(v || '').replace(/\s+/g, ' ').trim();
      const lines = [black ? '' : `[red] ${clean(r[col('position')])}`, black ? r[col('position')] : '', r[col('event_line_1')], r[col('event_line_2')]]
        .map(clean).filter((v: string) => v && v !== '[red]');
      return { sheet: String(sheet), jenisPlak: String(item.jenisPlak), header: clean(r[col('event_header')]), lines };
    });
  });
}

// Each distinct plaque once, per sheet and Jenis Plak, with how many — what the model compares
export function orderPlaquesText(items: Item[]) {
  const lines = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const item of items || []) totals.set(String(item.jenisPlak), (totals.get(String(item.jenisPlak)) || 0) + (Number(item.qty) || 0));
  for (const p of orderPlaques(items)) {
    const key = `${p.sheet} | ${p.jenisPlak} | ${[p.header, ...p.lines].filter(Boolean).join(' / ')}`;
    lines.set(key, (lines.get(key) || 0) + 1);
  }
  return [
    'Totals per Jenis Plak:', ...[...totals].map(([code, n]) => `- ${code}: ${n}`),
    '', 'Plaques (sheet | Jenis Plak | lines, × how many):', ...[...lines].map(([k, n]) => `- ${k} × ${n}`),
  ].join('\n');
}

export type Order = { id: string; sekolah: string; status: string; shipment_date: string | null; function_date: string | null; remark: string | null };
export type Asked = { shipmentDate?: string | null; functionDate?: string | null; remarkAdd?: string | null };
export type Change = { field: 'shipmentDate' | 'functionDate' | 'remark'; from: string; to: string };

// Malaysia's calendar day of a stored date ("2026-11-17T00:00:00+08:00" → "2026-11-17")
const myDay = (v: string | null) => (v ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(v)) : '');
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// What the bot may propose for this order, and why the rest can't be
export function proposeChanges(order: Order, asked: Asked) {
  const changes: Change[] = [];
  const refused: string[] = [];
  if (CLOSED.includes(order.status)) return { changes, refused: [`${order.id} is ${order.status} — it can't be changed.`] };
  if (asked.shipmentDate) {
    if (!ISO_DAY.test(asked.shipmentDate)) refused.push(`Shipment Date "${asked.shipmentDate}" isn't a date.`);
    else if (!SHIPMENT_EDITABLE.includes(order.status)) refused.push(`Shipment Date can't be changed while the order is ${order.status}.`);
    else if (asked.shipmentDate !== myDay(order.shipment_date)) changes.push({ field: 'shipmentDate', from: myDay(order.shipment_date), to: asked.shipmentDate });
  }
  if (asked.functionDate) {
    if (!ISO_DAY.test(asked.functionDate)) refused.push(`Function Date "${asked.functionDate}" isn't a date.`);
    else if (asked.functionDate !== myDay(order.function_date)) changes.push({ field: 'functionDate', from: myDay(order.function_date), to: asked.functionDate });
  }
  if (asked.remarkAdd?.trim()) {
    const from = order.remark || '';
    changes.push({ field: 'remark', from, to: [from, asked.remarkAdd.trim()].filter(Boolean).join('\n') });
  }
  return { changes, refused };
}

// The day a "summary" message asks about, as YYYY-MM-DD (Sean 2026-11-05): "4/11", "4/11/2026",
// "2026-11-04", "4th November 2026", "Nov 4", "4 Ogos", "today" / "yesterday". Day before month; no year
// = this year. '' when it names no day.
const MONTHS = ['jan', 'feb', 'ma[rc]', 'apr', 'ma[yi]', 'jun', 'jul', 'aug|ogo', 'sep', 'o[ck]t', 'nov', 'de[cs]|dis'];
const monthOf = (word: string) => MONTHS.findIndex((m) => new RegExp(`^(${m})`, 'i').test(word)) + 1;
const MONTH_WORD = '([a-z]{3,9})\\.?';

export function askedDay(text: string, today: string) {
  const iso = (y: number, m: number, d: number) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return m >= 1 && m <= 12 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
  };
  const year = Number(today.slice(0, 4));
  const shift = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  let m;
  if ((m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text))) return iso(+m[1], +m[2], +m[3]);
  if ((m = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/.exec(text))) return iso(m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : year, +m[2], +m[1]);
  if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_WORD}(?:,?\\s+(\\d{4}))?`, 'i').exec(text)) && monthOf(m[2])) return iso(m[3] ? +m[3] : year, monthOf(m[2]), +m[1]);
  if ((m = new RegExp(`\\b${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'i').exec(text)) && monthOf(m[1])) return iso(m[3] ? +m[3] : year, monthOf(m[1]), +m[2]);
  if (/\b(today|hari ini)\b/i.test(text)) return today;
  if (/\b(yesterday|semalam)\b/i.test(text)) return shift(-1);
  return '';
}
