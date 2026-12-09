// Behaviour check for js/paid.js: slips pay a customer's orders oldest first
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { paidOrders } = createRequire(import.meta.url)('../js/paid.js');

const O = (id, total, at, o) => ({ id, listId: 'L', customer: '@ann', total, createdAt: at, status: '', ...o });
const first = [O('a', 300, '2026-11-01T10:00Z'), O('g1', 0, '2026-11-01T10:00Z'), O('b', 200, '2026-11-01T10:00Z')];
const pay = (amount, o) => ({ listId: 'L', customer: 'ANN', amount, ...o });       // name: case and @ don't matter

assert.deepEqual(paidOrders(first, []), {});                                         // no slip: nothing paid
assert.deepEqual(Object.keys(paidOrders(first, [pay(500)])).sort(), ['a', 'b', 'g1']); // paid in full (gift line too)

// pays, then orders again: the new order is still owed
const later = first.concat([O('c', 150, '2026-11-05T09:00Z'), O('g2', 0, '2026-11-05T09:00Z')]);
const p1 = paidOrders(later, [pay(500)]);
assert.ok(p1.a && p1.b && !p1.c && !p1.g2);
const p2 = paidOrders(later, [pay(500), pay(150)]);                                  // second slip covers it
assert.ok(p2.c && p2.g2);

// cancelled lines, delivery-bill slips, POS sales and other rounds don't count
const mixed = [O('x', 100, '2026-11-01T00:00Z', { status: 'ยกเลิก' }), O('y', 100, '2026-11-02T00:00Z'),
  O('z', 50, '2026-11-02T00:00Z', { listId: 'L2' }), O('pos', 10, '2026-11-01T00:00Z', { remark: 'POS' })];
assert.deepEqual(paidOrders(mixed, [pay(100, { deliveryId: 'D1' })]), {});
assert.deepEqual(paidOrders(mixed, [pay(100)]), { y: true });
assert.deepEqual(paidOrders([O('t', 99.995, '2026-11-01T00:00Z')], [pay(99.99)]), { t: true }); // satang rounding
// A slip only pays orders that existed when it was sent; what it had left over is credit
const { state, customerCredit, billCredit, creditLeft } = createRequire(import.meta.url)('../js/paid.js');
const at = (s) => ({ createdAt: s });
const two = [O('a', 1050, '2026-12-08T09:00Z'), O('c', 400, '2026-12-09T16:00Z')];
const s1 = state(two, [pay(1450, at('2026-12-08T09:06Z'))]);
assert.ok(s1.paid.a && !s1.paid.c);                       // the later order waits for a new slip
assert.equal(s1.credit['L|ann'], 400);                    // ฿400 left from the first slip
assert.equal(s1.due['L|ann'], 400);                       // the new slip must cover the whole new order
assert.deepEqual(customerCredit(two, [pay(1450, at('2026-12-08T09:06Z'))]), { ann: 400 });
const s2 = state(two, [pay(1450, at('2026-12-08T09:06Z')), pay(400, at('2026-12-09T17:00Z'))]);
assert.ok(s2.paid.a && s2.paid.c && s2.credit['L|ann'] === 400 && s2.due['L|ann'] === 0); // credit stays for the bill
// marked ชำระแล้ว by hand: no slip needed, and it uses up the credit
const marked = [two[0], { ...two[1], status: 'ชำระแล้ว' }];
const s3 = state(marked, [pay(1450, at('2026-12-08T09:06Z'))]);
assert.ok(!s3.paid.c && s3.credit['L|ann'] === 0 && s3.due['L|ann'] === 0);
// a slip short of the order is a partial payment, not credit
const s4 = state([O('a', 500, '2026-12-08T09:00Z')], [pay(300, at('2026-12-08T10:00Z'))]);
assert.ok(!s4.paid.a && s4.credit['L|ann'] === 0 && s4.due['L|ann'] === 200);
// a cancelled order's deposit becomes credit
const s5 = state([O('a', 300, '2026-12-08T09:00Z', { status: 'ยกเลิก' }), O('b', 200, '2026-12-08T09:00Z')], [pay(500, at('2026-12-08T10:00Z'))]);
assert.ok(s5.paid.b && s5.credit['L|ann'] === 300);
// credit only comes off a bill holding that round's items
{
  const cr = { 'L|ann': 300, 'M|ann': 0 };
  const os = [O('a', 100, '2026-12-08T09:00Z', { deliveryId: 'D1' }), O('m', 100, '2026-12-08T09:00Z', { listId: 'M', deliveryId: 'D2' })];
  assert.equal(billCredit(cr, os, [], 'D1'), 300); // same round
  assert.equal(billCredit(cr, os, [], 'D2'), 0);   // another round: none
  // already used 120 on D1: a second bill of round L gets the rest
  os.push(O('b', 100, '2026-12-08T09:00Z', { deliveryId: 'D3' }));
  const ds = [{ id: 'D1', credit: 120, createdAt: '2026-12-09' }];
  assert.equal(billCredit(cr, os, ds, 'D3'), 180);
  assert.equal(creditLeft(cr, os, ds)['L|ann'], 180);
}
console.log('check-paid: ok');
