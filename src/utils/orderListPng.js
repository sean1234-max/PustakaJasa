// A school's orders as one picture, as the salesman dashboard lists them (the Telegram agent's "which order?",
// amend.ts). orders: [{ n, id, cikgu, function, shipment, invoice, total, stage }]
const COLUMNS = [
  ['n', '#', 36], ['id', 'Order', 110], ['cikgu', 'Cikgu', 200], ['function', 'Function', 110],
  ['shipment', 'Shipment', 110], ['invoice', 'Invoice', 140], ['total', 'RM', 100], ['stage', 'Stage', 320],
];
const ROW_H = 44;
const PAD = 24;
const TITLE_H = 56;
const SCALE = 2;

const fit = (ctx, text, width) => {
  let s = String(text ?? '');
  while (s && ctx.measureText(s).width > width - 12) s = s.slice(0, -2);
  return s === String(text ?? '') ? s : `${s}…`;
};

/** @returns {Promise<Blob>} */
export function orderListPng({ title, orders }) {
  const width = PAD * 2 + COLUMNS.reduce((n, c) => n + c[2], 0);
  const height = PAD * 2 + TITLE_H + ROW_H * (orders.length + 1);
  const canvas = document.createElement('canvas');
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#1d2733';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(fit(ctx, title, width - PAD * 2), PAD, PAD + 30);
  const rows = [Object.fromEntries(COLUMNS.map(([k, label]) => [k, label])), ...orders];
  rows.forEach((row, r) => {
    const y = PAD + TITLE_H + r * ROW_H;
    ctx.fillStyle = r === 0 ? '#e8eef5' : r % 2 ? '#fff' : '#f7f9fb';
    ctx.fillRect(PAD, y, width - PAD * 2, ROW_H);
    let x = PAD;
    for (const [key, , w] of COLUMNS) {
      ctx.fillStyle = key === 'n' && r ? '#b0392e' : '#1d2733';
      ctx.font = `${r === 0 || key === 'n' || key === 'id' ? 'bold ' : ''}16px system-ui, sans-serif`;
      ctx.fillText(fit(ctx, row[key], w), x + 6, y + 28);
      x += w;
    }
  });
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw the orders picture'))), 'image/png'));
}
