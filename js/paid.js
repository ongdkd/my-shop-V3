// Which orders a customer's slips have paid for — the same rule on the status page and in
// admin (จัดการสถานะ). Slips for a round pay that customer's orders oldest first, but a slip
// only pays orders that already existed when it was sent: what they order afterwards waits in
// รอชำระเงิน for a new slip. Money a slip had left over (e.g. a deposit for an order that was
// later cancelled) is the customer's credit (เครดิต); it comes off their delivery bill.
// Orders the shop marked ชำระแล้ว by hand use up credit first. Delivery-bill slips
// (remaining + shipping) don't count here. Mirrored in SQL by public.order_slip_state
// (supabase/schema.sql). Checked by scripts/check-paid.mjs.
(function (root) {
  var MARKED = /ชำระแล้ว|ถึงไทย/;
  function key(s) { return String(s || '').trim().toLowerCase().replace(/^@+/, ''); }
  function t(v) { var n = Date.parse(v || ''); return isNaN(n) ? null : n; }
  function when(o) { return t(o.createdAt || o.timestamp); }

  // orders: [{ id, listId, customer?, total, createdAt|timestamp, status, remark }]
  // payments: [{ listId, customer?, amount, deliveryId, createdAt }]
  // → { paid: { [orderId]: true }, credit: { [listId|customer]: amount }, due: { [listId|customer]: amount } }
  //   due = what a new slip for the round must cover
  function state(orders, payments) {
    var paid = {}, credit = {}, due = {}, pays = {}, rows = {};
    (payments || []).forEach(function (p) {
      if (p.deliveryId) return;
      var k = p.listId + '|' + key(p.customer);
      (pays[k] = pays[k] || []).push(p);
    });
    (orders || []).forEach(function (o) {
      if (o.status === 'ยกเลิก' || o.remark === 'POS') return;
      var k = o.listId + '|' + key(o.customer);
      (rows[k] = rows[k] || []).push(o);
    });
    Object.keys(rows).concat(Object.keys(pays)).forEach(function (k) {
      if (k in due) return;
      var list = (rows[k] || []).slice().sort(function (a, b) { return (when(a) || 0) - (when(b) || 0); });
      // A slip with no time (old data) counts as sent after everything
      var slips = (pays[k] || []).slice().sort(function (a, b) {
        var x = t(a.createdAt), y = t(b.createdAt);
        return (x === null ? Infinity : x) - (y === null ? Infinity : y);
      });
      var money = 0, i = 0, lastAt = -Infinity, open = [];
      slips.forEach(function (p) {
        money += Number(p.amount) || 0;
        var at = t(p.createdAt); at = at === null ? Infinity : at;
        lastAt = at;
        // orders placed up to this slip, oldest first, while the money lasts
        while (i < list.length && (when(list[i]) === null || when(list[i]) <= at)) { open.push(list[i]); i++; }
        while (open.length) {
          var o = open[0];
          if (MARKED.test(o.status || '')) { open.shift(); continue; } // paid by hand; settled below
          var amt = Number(o.total) || 0;
          if (amt > money + 0.01) break;
          money -= amt; paid[o.id] = true; open.shift();
        }
      });
      // Orders marked ชำระแล้ว by hand use up what is left first
      list.forEach(function (o) {
        if (paid[o.id] || !MARKED.test(o.status || '')) return;
        money -= Math.min(money, Number(o.total) || 0);
      });
      // Owed = every unpaid, unmarked order; money still in hand is a partial payment when an
      // order it could have paid is still open, otherwise it is credit
      var owe = 0, partial = false;
      list.forEach(function (o) {
        if (paid[o.id] || MARKED.test(o.status || '')) return;
        var amt = Number(o.total) || 0;
        owe += amt;
        if (amt > 0 && (when(o) === null || when(o) <= lastAt)) partial = true;
      });
      money = Math.max(0, Math.round(money * 100) / 100);
      if (partial) { due[k] = Math.max(0, Math.round((owe - money) * 100) / 100); credit[k] = 0; }
      else { due[k] = Math.round(owe * 100) / 100; credit[k] = money; }
    });
    return { paid: paid, credit: credit, due: due };
  }
  function paidOrders(orders, payments) { return state(orders, payments).paid; }
  // Credit per customer across rounds: { [customer key]: amount }
  function customerCredit(orders, payments) {
    var c = state(orders, payments).credit, out = {};
    Object.keys(c).forEach(function (k) { var n = k.slice(k.indexOf('|') + 1); if (c[k] > 0) out[n] = Math.round(((out[n] || 0) + c[k]) * 100) / 100; });
    return out;
  }
  // Credit stays with the round it came from: it only comes off a delivery bill that holds
  // items of that round. credit = state().credit; deliveries = [{ id, credit, createdAt }]
  // (credit already put on a bill). Returns what each round has left, leaving out bill
  // `exceptId` (the bill being worked out), and roundsOf(billId) = the rounds a bill holds.
  function roundKeys(orders, billId) {
    var out = [];
    orders.forEach(function (o) {
      if (o.deliveryId !== billId || o.status === 'ยกเลิก') return;
      var k = o.listId + '|' + key(o.customer);
      if (out.indexOf(k) === -1) out.push(k);
    });
    return out;
  }
  function creditLeft(credit, orders, deliveries, exceptId) {
    var pool = {};
    Object.keys(credit || {}).forEach(function (k) { if (credit[k] > 0) pool[k] = credit[k]; });
    (deliveries || []).filter(function (d) { return d.id !== exceptId && Number(d.credit) > 0; })
      .sort(function (a, b) { return (t(a.createdAt) || 0) - (t(b.createdAt) || 0); })
      .forEach(function (d) {
        var take = Number(d.credit);
        roundKeys(orders, d.id).forEach(function (k) {
          var use = Math.min(pool[k] || 0, take);
          if (use > 0) { pool[k] = Math.round((pool[k] - use) * 100) / 100; take -= use; }
        });
      });
    return pool;
  }
  // What a bill may take off: the credit left in the rounds it holds
  function billCredit(credit, orders, deliveries, billId) {
    var pool = creditLeft(credit, orders, deliveries, billId), sum = 0;
    roundKeys(orders, billId).forEach(function (k) { sum += pool[k] || 0; });
    return Math.round(sum * 100) / 100;
  }
  var api = { paidOrders: paidOrders, state: state, customerCredit: customerCredit, creditLeft: creditLeft, billCredit: billCredit, key: key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Paid = api;
})(typeof window !== 'undefined' ? window : globalThis);
