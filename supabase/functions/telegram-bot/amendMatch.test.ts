import { assert, assertEquals } from 'jsr:@std/assert@1';
import { AMEND_RE, CANCEL_RE, orderScore, rankOrders } from './amendMatch.ts';

const orders = [
  { id: 'ORD-0700', sekolah: 'SK TAMAN PUTERI', pic_name: 'PN AISYAH', invoice_id: 'DWI-26111377' },
  { id: 'ORD-0650', sekolah: 'SK TAMAN MELATI', pic_name: 'EN RAZAK', invoice_id: null },
  { id: 'ORD-0600', sekolah: 'SK TAMAN PUTERI', pic_name: 'CIKGU LIM', invoice_id: null },
];

Deno.test('intent words in Malay, English and Chinese', () => {
  for (const t of ['nak tambah 5 plak', 'Tambahan SK Taman Puteri', 'amend order', '我要改单', '这个要加单', 'pinda nama']) assert(AMEND_RE.test(t), t);
  for (const t of ['sk taman puteri order baru', 'ini kertas kerja', '查单']) assert(!AMEND_RE.test(t), t);
  assert(CANCEL_RE.test(' batal ') && !CANCEL_RE.test('batal plak johan'));
});

Deno.test('an order number or invoice number names the order', () => {
  assertEquals(orderScore('tambahan ORD-0650 please', orders[1]), 10);
  assertEquals(orderScore('invoice 26111377 nak tambah', orders[0]), 10);
});

Deno.test('the school words pick the school, the teacher breaks the tie', () => {
  assertEquals(rankOrders('tambahan taman puteri', orders).map((o) => o.id), ['ORD-0700', 'ORD-0600']);
  assertEquals(rankOrders('tambahan taman puteri cikgu lim', orders)[0].id, 'ORD-0600');
  assertEquals(rankOrders('tambah melati', orders).map((o) => o.id), ['ORD-0650']);
  assertEquals(rankOrders('nak tambah plak', orders), []);
});
