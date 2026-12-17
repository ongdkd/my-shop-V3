// status.js — customer order status + payment slip page (status.html)
(function () {
  'use strict';

  var JSQR_SRC = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
  var JSQR_SRI = 'sha384-hStSInNIZ8ljtOVrmrgf7zdHMapaLBWoSnPTtF0nzsybp4+LuhDz6sHuEVpWIX8o';
  var MAX_SLIP_CHARS = 600000; // the database accepts up to 700k

  var $ = function (id) { return document.getElementById(id); };
  var current = { name: '', listId: '', deliveryId: '', slip: '', ref: '', tab: '' };

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function call(fn) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (resolve) {
      var run = google.script.run.withSuccessHandler(function (r) {
        try { resolve(JSON.parse(r)); } catch (e) { resolve({ status: 'Error', message: 'เกิดข้อผิดพลาด' }); }
      }).withFailureHandler(function (e) { resolve({ status: 'Error', message: (e && e.message) || 'เชื่อมต่อไม่ได้' }); });
      run[fn].apply(run, args);
    });
  }
  var toastTimer;
  function toast(msg, type) {
    var t = $('stToast'); t.textContent = msg; t.className = type || ''; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3500);
  }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { return ''; } }
  function baht(n) { return '฿' + (Number(n) || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); }
  function day(d) { return d ? new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : ''; }

  // ── Status pill + tracking ────────────────────────────────
  function trackingLine(no, courier, status) {
    var line = h('div', 'st-track', 'เลขพัสดุ ' + (courier ? Couriers.name(courier) + ' ' : ''));
    var a = h('a', '', no);
    a.href = Couriers.trackUrl(courier, no);
    a.target = '_blank'; a.rel = 'noopener';
    line.appendChild(a);
    if (status) line.appendChild(h('div', 'st-track-status', status));
    return line;
  }
  function webStatus(o) {
    if (o.shippedAt) return { text: 'จัดส่งแล้ว ' + day(o.shippedAt), cls: 'shipped' };
    if (o.status === 'ยกเลิก') return { text: 'ยกเลิก', cls: 'cancel' };
    if (o.status) return { text: o.status, cls: 'custom' };
    return { text: 'รอจัดส่ง', cls: '' };
  }
  function sheetStatus(s) {
    var v = String(s || '').trim();
    if (/จัดส่งแล้ว/.test(v)) return { text: v, cls: 'shipped' };
    if (/cancel|cancle|ยกเลิก/i.test(v)) return { text: 'ยกเลิก', cls: 'cancel' };
    return { text: v || 'รอจัดส่ง', cls: v ? 'custom' : '' };
  }
  function itemRow(name, qty, st, tracking, note, courier, trackStatus) {
    var row = h('div', 'st-item');
    var main = h('div', 'st-item-main');
    main.appendChild(h('div', 'st-item-name', name));
    if (st) main.appendChild(h('span', 'st-pill ' + st.cls, st.text));
    if (tracking) main.appendChild(trackingLine(tracking, courier, trackStatus));
    if (note) main.appendChild(h('div', 'st-note-line', note));
    row.appendChild(main);
    row.appendChild(h('div', 'st-item-qty', '×' + qty));
    return row;
  }

  // ── Tabs: which stage each item is at ─────────────────────
  // A slip sent for the list pays it (deposit or full price). Once items
  // arrive the shop puts them in delivery bills (deliveryId), which the
  // customer pays — the rest of the price + delivery fee — in tab 3.
  var TABS = [
    { id: 'pay', label: 'รอชำระเงิน', empty: 'ไม่มีรายการที่รอชำระเงิน' },
    { id: 'arrive', label: 'รอสินค้าถึงไทย', empty: 'ไม่มีรายการที่รอสินค้าถึงไทย' },
    { id: 'balance', label: 'ชำระส่วนที่เหลือ / ค่าส่ง', empty: 'ยังไม่มีบิลค่าส่ง — ร้านจะสรุปยอดให้เมื่อสินค้าถึงไทย' },
    { id: 'ship', label: 'กำลังจัดส่ง', empty: 'ไม่มีพัสดุที่กำลังเดินทาง' },
    { id: 'done', label: 'สำเร็จแล้ว', empty: 'ยังไม่มีรายการที่ส่งถึงแล้ว' }
  ];
  var ARRIVED = /ถึงไทย/;
  // The shop can mark items paid without a slip ("ชำระแล้ว", e.g. paid in cash); arrived items are paid too
  var PAID = /ชำระแล้ว|ถึงไทย/;
  // Same rule as the admin's steps: a parcel of a bill stays "on the way" until
  // it's delivered (iShip says so, or the shop marks it); hand-shipped items are done
  var DELIVERED = /นำจ่ายสำเร็จ|จัดส่งสำเร็จ|ส่งสำเร็จ|ผู้รับได้รับ|เซ็นรับ/;
  function isDelivered(b) { return !!(b && (b.deliveredAt || DELIVERED.test(b.ishipStatus || ''))); }
  function webStage(o, paid, bills) {
    if (o.status === 'ยกเลิก') return 'done';
    if (o.shippedAt) {
      var b = o.deliveryId ? bills[o.deliveryId] : null;
      return b && (b.tracking || o.tracking) && !isDelivered(b) ? 'ship' : 'done';
    }
    if (o.deliveryId) return 'balance';
    return paid[o.id] || PAID.test(o.status || '') ? 'arrive' : 'pay';
  }
  // Old sheet rows carry no payment info; anything still open was ordered and paid for
  function legacyStage(s) {
    var v = String(s || '').trim();
    if (/จัดส่งแล้ว/.test(v) || /cancel|cancle|ยกเลิก/i.test(v)) return 'done';
    return ARRIVED.test(v) ? 'balance' : 'arrive';
  }
  function restOf(o) {
    return o.payType === 'Deposit' && Number(o.totalFull) > Number(o.total) ? Number(o.totalFull) - Number(o.total) : 0;
  }
  // One line per product: the same item ordered on two bills (or a gift earned on each)
  // shows once with the quantities added up, as long as it's at the same step and parcel
  function sameTogether(items) {
    var out = [], at = {};
    items.forEach(function (o) {
      var k = [o.product, o.payType, o.status || '', o.shippedAt ? 's' : '', o.tracking || '', o.deliveryId || '', o.courier || ''].join('|');
      if (at[k] === undefined) { at[k] = out.length; out.push(Object.assign({}, o)); }
      else out[at[k]].qty = (Number(out[at[k]].qty) || 0) + (Number(o.qty) || 0);
    });
    return out;
  }
  function itemName(o) {
    return o.product + (o.payType === 'Deposit' ? ' (' + depWord() + ')' : o.payType === 'Gift' ? ' (ของแถม)' : '');
  }
  // รอชำระเงิน: each item like the shop's order summary — photo, name, the chosen
  // option as a tag, qty × price, and the full price when only a deposit is due.
  // productName/image come with 2026-12-07-status-item-photos.sql (without it: no photo).
  function optionOf(o) {
    var base = o.productName || '';
    if (base && o.product.length > base.length + 3 && o.product.indexOf(base + ' (') === 0 && /\)$/.test(o.product)) {
      return { name: base, option: o.product.slice(base.length + 2, -1) };
    }
    return { name: o.product, option: '' };
  }
  // extra (tabs after paying): st = status pill instead of the shop's label, tracking line,
  // note under the price (e.g. what's left to pay), tag = the round's name on a bill
  function priceRow(o, extra) {
    var row = h('div', 'st-item st-pitem'), n = optionOf(o), qty = Number(o.qty) || 1;
    var gift = o.payType === 'Gift', dep = o.payType === 'Deposit';
    var pic = h('div', 'st-pthumb');
    if (/^https?:\/\//.test(o.image || '')) {
      var im = document.createElement('img'); im.src = o.image; im.alt = ''; im.loading = 'lazy';
      im.onerror = function () { im.remove(); pic.innerHTML = uiIcon(gift ? 'gift' : 'bag'); };
      pic.appendChild(im);
    } else pic.innerHTML = uiIcon(gift ? 'gift' : 'bag');
    row.appendChild(pic);
    var main = h('div', 'st-item-main');
    main.appendChild(h('div', 'st-pname', gift ? n.name.replace(/^ของแถม\s*:\s*/, '') : n.name));
    var tags = h('div', 'st-ptags');
    if (n.option) tags.appendChild(h('span', 'st-ptag', n.option));
    if (gift) tags.appendChild(h('span', 'st-ptag gift', 'ของแถม'));
    var plain = extra && extra.plain; // after paying: what and how many, no prices
    if (dep && !plain) tags.appendChild(h('span', 'st-ptag dep', depWord()));
    if (extra && extra.tag) tags.appendChild(h('span', 'st-ptag round', extra.tag));
    if (tags.children.length) main.appendChild(tags);
    var line = h('div', 'st-pline');
    if (plain) line.appendChild(document.createTextNode(qty + ' ชิ้น' + (gift ? ' · ฟรี' : '')));
    else if (gift) line.appendChild(document.createTextNode(qty + ' ชิ้น · ฟรี'));
    else {
      line.appendChild(document.createTextNode(qty + ' x ' + baht(Number(o.total) / qty) + ' = '));
      line.appendChild(h('strong', '', baht(o.total)));
    }
    main.appendChild(line);
    if (!plain && dep && Number(o.totalFull) > Number(o.total)) main.appendChild(h('div', 'st-pfull', 'ราคาเต็ม: ' + baht(Number(o.totalFull) / qty) + (qty > 1 ? ' / ชิ้น' : '')));
    if (extra) {
      if (extra.note) main.appendChild(h('div', 'st-note-line', extra.note));
      if (extra.st) main.appendChild(h('span', 'st-pill ' + extra.st.cls, extra.st.text));
      if (extra.tracking) main.appendChild(trackingLine(extra.tracking, extra.courier, extra.trackStatus));
    } else if (o.status && o.status !== 'ยกเลิก') main.appendChild(h('span', 'st-pill custom', o.status));
    row.appendChild(main);
    return row;
  }
  // The amount to pay, big, where the customer looks for it
  function amountBox(label, amount) {
    var box = h('div', 'st-due');
    box.appendChild(h('div', 'st-due-label', label));
    box.appendChild(h('div', 'st-due-amount', amount));
    return box;
  }
  // ตั้งค่าร้าน → หน้าสถานะลูกค้า: the shop can turn slip upload off; customers then send
  // slips in chat. quiet = no note in its place (the "edit address" button of a paid bill)
  function depWord() { return window.KagaShop ? KagaShop.payment.depositWord : 'มัดจำ'; } // the shop's word for a deposit
  function slipsOn() { return !window.KagaShop || KagaShop.status.slipUpload; }
  function slipButton(text, onClick, quiet) {
    if (slipsOn()) return payButton(text, onClick);
    return quiet ? document.createTextNode('') : h('div', 'st-slip-chat', 'โอนแล้ว ส่งสลิปให้ร้านทางแชทได้เลยนะคะ');
  }
  function payButton(text, onClick, ghost) {
    var btn = h('button', 'st-btn sm' + (ghost ? ' ghost' : ''), text);
    btn.type = 'button';
    btn.onclick = onClick;
    return btn;
  }

  // The sheet also lists orders placed on the website: each web order hides one
  // sheet row of the same product, so an order placed twice still shows twice
  function withoutWebOrders(legacy, orders) {
    function norm(v) { return String(v || '').toLowerCase().replace(/\s+/g, ''); }
    var web = {};
    orders.forEach(function (o) { var k = norm(o.product); web[k] = (web[k] || 0) + 1; });
    return legacy.filter(function (r) {
      var k = norm(r.product);
      if (!web[k]) return true;
      web[k]--;
      return false;
    });
  }

  // ── Results ───────────────────────────────────────────────
  // ?pay=<listId> (from the order-complete page): open the slip form for that order once
  var autoPay = new URLSearchParams(location.search).get('pay');
  if (autoPay) current.tab = 'pay';

  // New shop settings (tabs, slip upload) arrive after the first draw on a first visit
  var lastRes = null;
  document.addEventListener('kaga-shop', function () { if (lastRes) render(lastRes); });
  function render(res) {
    lastRes = res;
    var out = $('stResult'); out.textContent = '';
    var orders = res.orders || [], pays = res.payments || [];
    var legacy = withoutWebOrders(res.legacy || [], orders);
    if (!orders.length && !legacy.length) {
      out.appendChild(h('div', 'st-empty', 'ไม่พบคำสั่งซื้อของชื่อนี้ — ตรวจสอบตัวสะกดของชื่อ @ อีกครั้งนะคะ'));
      return;
    }

    // Slips pay this customer's orders oldest first, but only orders placed before the slip
    // (js/paid.js): what they order after paying — or what the shop adds later — waits in
    // รอชำระเงิน for a new slip. Money left over is credit for the delivery bill.
    var slipState = window.Paid ? Paid.state(orders, pays) : { paid: {}, due: {}, credit: {} };
    var paid = slipState.paid;
    var ctx = { pays: pays, bills: {}, trackStatus: {}, listDue: {} };
    // What is still owed per round (the slip check asks for exactly this)
    Object.keys(slipState.due).forEach(function (k) { ctx.listDue[k.slice(0, k.indexOf('|'))] = slipState.due[k]; });
    // Credit stays with its round: what each round has left after the bills that used it
    ctx.creditLeft = {};
    var pool = window.Paid && Paid.creditLeft ? Paid.creditLeft(slipState.credit, orders, res.deliveries || []) : {};
    Object.keys(pool).forEach(function (k) { var id = k.slice(0, k.indexOf('|')); ctx.creditLeft[id] = (ctx.creditLeft[id] || 0) + pool[k]; });
    (res.deliveries || []).forEach(function (d) {
      ctx.bills[d.id] = d;
      if (d.tracking && d.ishipStatus) ctx.trackStatus[d.tracking] = d.ishipStatus; // kept fresh by iShip
    });
    var groups = {};
    TABS.forEach(function (t) { groups[t.id] = { orders: [], legacy: [] }; });
    orders.forEach(function (o) { groups[webStage(o, paid, ctx.bills)].orders.push(o); });
    legacy.forEach(function (r) { groups[legacyStage(r.status)].legacy.push(r); });

    // One per checkout (its rows are written in one transaction, so they
    // share created_at); in the bills tab, one per bill
    function count(id) {
      var seen = {}, n = 0;
      groups[id].orders.forEach(function (o) {
        var k = id === 'balance' ? o.deliveryId : o.listId + '|' + o.createdAt;
        if (!seen[k]) { seen[k] = true; n++; }
      });
      return n + groups[id].legacy.length;
    }

    // ตั้งค่าร้าน → หน้าสถานะลูกค้า: the tabs in the shop's order, labels and empty text. A hidden
    // tab's items still show, under the shown tab before it (the first shown one if none is)
    var all = window.KagaShop ? KagaShop.status.tabs : TABS, shown = all.filter(function (t) { return t.show !== false; });
    var joins = {}, host = shown[0].id;
    all.forEach(function (t) { if (t.show !== false) host = t.id; (joins[host] = joins[host] || []).push(t); });
    function total(id) { return joins[id].reduce(function (n, t) { return n + count(t.id); }, 0); }
    function show(out, tab) {
      var busy = joins[tab.id].filter(function (t) { return count(t.id); });
      if (!busy.length) return renderTab(out, tab, groups[tab.id], ctx);
      out.textContent = '';
      busy.forEach(function (t) { var box = h('div', ''); renderTab(box, t, groups[t.id], ctx); out.appendChild(box); });
    }
    if (!shown.some(function (t) { return t.id === current.tab; })) {
      var first = shown.filter(function (t) { return total(t.id); })[0];
      current.tab = first ? first.id : shown[0].id;
    }

    var bar = h('div', 'st-tabs');
    if (shown.length !== 5) bar.style.setProperty('--st-tabs', shown.length);
    bar.setAttribute('role', 'tablist');
    var panel = h('div', 'st-panel');
    panel.setAttribute('role', 'tabpanel');
    shown.forEach(function (t) {
      var b = h('button', 'st-tab');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', t.id === current.tab ? 'true' : 'false');
      b.appendChild(h('span', 'st-tab-label', t.label));
      b.appendChild(h('span', 'st-tab-count', total(t.id)));
      b.onclick = function () {
        current.tab = t.id;
        Array.prototype.forEach.call(bar.children, function (c) { c.setAttribute('aria-selected', c === b ? 'true' : 'false'); });
        show(panel, t);
      };
      bar.appendChild(b);
    });
    out.appendChild(bar);
    out.appendChild(panel);
    show(panel, shown.filter(function (t) { return t.id === current.tab; })[0]);
  }

  function renderTab(out, tab, group, ctx) {
    out.textContent = '';
    var orders = group.orders, legacy = group.legacy;
    if (!orders.length && !legacy.length) { out.appendChild(h('div', 'st-empty', tab.empty)); return; }

    if (tab.id === 'balance') renderBills(out, orders, ctx);
    else renderLists(out, tab, orders, ctx, !!legacy.length);

    // Old orders from the status sheet, one card per quarter tab
    if (legacy.length) {
      out.appendChild(h('h2', 'st-section', 'ประวัติคำสั่งซื้อก่อนหน้า'));
      var rounds = [], byRound = {};
      legacy.forEach(function (r) {
        if (!byRound[r.round]) { byRound[r.round] = []; rounds.push(r.round); }
        byRound[r.round].push(r);
      });
      rounds.forEach(function (round) {
        var card = h('section', 'st-card');
        var head = h('div', 'st-card-head');
        head.appendChild(h('div', 'st-card-name', round));
        head.appendChild(h('div', 'st-card-meta', byRound[round].length + ' รายการ'));
        card.appendChild(head);
        byRound[round].forEach(function (r) { card.appendChild(itemRow(r.product, r.qty || '1', sheetStatus(r.status), r.tracking, r.note)); });
        out.appendChild(card);
      });
    }
  }

  // Tabs 1, 2, 4, 5: one card per order list (newest first)
  function renderLists(out, tab, orders, ctx, hasLegacy) {
    var lists = [], byList = {};
    orders.forEach(function (o) {
      if (!byList[o.listId]) { byList[o.listId] = { id: o.listId, name: o.listName, items: [] }; lists.push(byList[o.listId]); }
      byList[o.listId].items.push(o);
    });
    if (lists.length && hasLegacy) out.appendChild(h('h2', 'st-section', 'คำสั่งซื้อบนเว็บ'));
    lists.forEach(function (l) {
      var card = h('section', 'st-card');
      var head = h('div', 'st-card-head');
      head.appendChild(h('div', 'st-card-name', l.name));
      var pcs = 0, sum = 0, owed = 0;
      l.items.forEach(function (o) {
        if (o.payType !== 'Gift') pcs += Number(o.qty) || 0;
        sum += Number(o.total) || 0;
        owed += restOf(o);
      });
      var mine = ctx.pays.filter(function (p) { return p.listId === l.id && !p.deliveryId; });
      var sent = tab.id === 'pay' ? (mine.length ? 'รายการใหม่ · ยังไม่ได้ชำระ' : 'ยังไม่ได้ส่งสลิป')
        : mine.length ? '✓ ส่งสลิปแล้ว ' + mine.length + ' ครั้ง' : owed > 0 ? '✓ ชำระ' + depWord() + 'แล้ว' : '✓ ชำระแล้ว';
      head.appendChild(h('div', 'st-card-meta' + (tab.id !== 'pay' ? ' ok' : ''), tab.id === 'pay' ? sent : pcs + ' ชิ้น'));
      // A slip may have covered part of an order: ask for exactly what's still owed
      if (tab.id === 'pay' && ctx.listDue[l.id] > 0.009 && ctx.listDue[l.id] < sum) sum = Math.round(ctx.listDue[l.id] * 100) / 100;
      card.appendChild(head);
      // Money left from this round's slip (e.g. a cancelled item's deposit) comes off this
      // round's rest; the shop's bill takes it off the same way
      var cl = Math.round((ctx.creditLeft[l.id] || 0) * 100) / 100;
      // One parcel for the whole card: its status and tracking show once, under the items
      var parcels = {};
      l.items.forEach(function (o) { parcels[o.shippedAt ? o.tracking || '-' : ''] = true; });
      var keys = Object.keys(parcels), oneParcel = keys.length === 1 && keys[0] !== '' && keys[0] !== '-';
      sameTogether(l.items).forEach(function (o) {
        if (tab.id === 'pay') { card.appendChild(priceRow(o)); return; }
        var st = oneParcel ? null : webStatus(o);
        if (tab.id === 'arrive' && ARRIVED.test(o.status)) st = { text: 'ถึงไทยแล้ว · รอร้านสรุปค่าส่ง', cls: 'custom' };
        card.appendChild(priceRow(o, { plain: true, note: tab.id === 'arrive' && restOf(o) ? 'ส่วนที่เหลือ ' + baht(restOf(o)) : '', st: st, tracking: o.shippedAt && !oneParcel ? o.tracking : '', courier: o.courier, trackStatus: ctx.trackStatus[o.tracking] }));
      });
      if (oneParcel) {
        var o0 = l.items[0], parcel = h('div', 'st-parcel');
        parcel.appendChild(h('span', 'st-pill shipped', (tab.id === 'done' ? '✓ จัดส่งแล้ว ' : 'จัดส่งแล้ว ') + day(o0.shippedAt)));
        parcel.appendChild(trackingLine(o0.tracking, o0.courier, tab.id === 'ship' ? ctx.trackStatus[o0.tracking] || 'รอเข้ารับพัสดุ' : ''));
        card.appendChild(parcel);
      }

      var foot = h('div', 'st-card-foot');
      if (tab.id === 'pay') {
        var deposit = l.items.some(function (o) { return o.payType === 'Deposit'; });
        var due = amountBox('ยอดที่ต้องโอน · ' + pcs + ' ชิ้น', baht(sum) + (deposit ? ' (' + depWord() + ')' : ''));
        foot.appendChild(due);
        if (owed > 0) {
          var full = 0;
          l.items.forEach(function (o) { full += o.payType === 'Deposit' && Number(o.totalFull) > Number(o.total) ? Number(o.totalFull) : Number(o.total) || 0; });
          var later = h('div', 'st-later');
          later.appendChild(h('span', '', 'ราคาเต็ม ' + baht(full)));
          later.appendChild(h('span', '', 'จ่ายส่วนที่เหลือทีหลัง ' + baht(owed)));
          due.appendChild(later);
        }
        var btns = h('div', 'st-foot-btns');
        btns.appendChild(addIcon(payButton('ใบสั่งซื้อ', function () { openOrderSlip(l, sum, pcs); }, true), 'receipt'));
        btns.appendChild(slipButton('ส่งสลิป', function () { openPay({ listId: l.id, title: l.name, amount: sum }); }));
        if (autoPay && l.id === autoPay && slipsOn()) { autoPay = null; setTimeout(function () { openPay({ listId: l.id, title: l.name, amount: sum }); }, 0); }
        foot.appendChild(btns);
      } else if (tab.id === 'arrive') {
        // What's left to pay when the items arrive (with the delivery fee, on the shop's bill)
        var less = Math.min(cl, owed), left = Math.round((owed - less) * 100) / 100;
        var box = amountBox(left > 0 ? 'ส่วนที่เหลือ (ชำระเมื่อของถึงไทย) + ค่าส่ง' : 'ชำระครบแล้ว · รอค่าส่งเมื่อของถึงไทย',
          left > 0 ? baht(left) : '✓');
        if (less > 0) {
          var why = h('div', 'st-later');
          why.appendChild(h('span', '', baht(owed) + ' − ' + baht(less) + ' (' + depWord() + 'เกิน)'));
          box.appendChild(why);
        }
        foot.appendChild(box);
      } else { out.appendChild(card); return; } // shipped / done: no prices or slips
      card.appendChild(foot);
      out.appendChild(card);
    });
  }

  // ── Order slip: the unpaid order as a picture to save or send to the shop ──
  // Drawn straight on a canvas (no product photos), so it works in every browser.
  function wrapText(ctx, text, maxW) {
    var lines = [], line = '';
    Array.from(String(text)).forEach(function (ch) {
      if (line && ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ch === ' ' ? '' : ch; }
      else line += ch;
    });
    if (line) lines.push(line);
    return lines;
  }
  function drawOrderSlip(l, sum, pcs, bg) {
    var W = 720, P = bg ? 48 : 40, F = "'Noto Sans Thai', 'Sora', sans-serif";
    var c = document.createElement('canvas'), ctx = c.getContext('2d');
    var font = function (px, w) { ctx.font = (w || 400) + ' ' + px + 'px ' + F; };
    // The shop's colours and name (ตั้งค่าร้าน; today's pink and name by default)
    var css = getComputedStyle(document.documentElement), C = function (n) { return css.getPropertyValue('--' + n).trim(); };
    var shop = window.KagaShop.info, address = shop.address ? shop.address.split('\n') : [];
    // ตั้งค่าร้าน → การชำระเงิน; a field left empty leaves its line out
    var pay = window.KagaShop.payment, payLines = [pay.truemoney && 'TrueMoney: ' + pay.truemoney, pay.accountNo && pay.bank + ': ' + pay.accountNo,
      pay.accountName && 'ชื่อบัญชี: ' + pay.accountName, 'โอนแล้วส่งสลิปได้ที่หน้า "เช็คสถานะ / แจ้งโอน" นะคะ'].filter(Boolean);
    // the name in the largest size up to px that fits max wide
    var fit = function (px, w, max) { font(px, w); while (px > 18 && ctx.measureText(shop.name).width > max) font(px -= 2, w); };
    // Right-aligned text placed by its measured width: Safari on iPhone/iPad ignored
    // textAlign 'right' here, so prices ran off the right edge of the picture
    var right = function (t, x, y) { ctx.textAlign = 'left'; ctx.fillText(t, x - ctx.measureText(t).width, y); };
    // Measure first: each item is its wrapped name with qty and price on the right
    font(24, 500);
    var rows = l.items.map(function (o) {
      return { lines: wrapText(ctx, itemName(o), W - P * 2 - 210), qty: '×' + o.qty, price: o.payType === 'Gift' ? 'ฟรี' : baht(o.total), gift: o.payType === 'Gift' };
    });
    font(26, 600);
    var title = wrapText(ctx, l.name, W - P * 2);
    font(19, 400);
    var addr = [].concat.apply([], address.map(function (t) { return wrapText(ctx, t, W - P * 2); }));
    // With the shop picture: it fills the top and the mascot peeks over the white
    // card that holds the order. Without it (failed to load): a plain pink band.
    var top = bg ? 450 : 150;
    var H = top + 30 + 44 + title.length * 36 + 30;
    rows.forEach(function (r) { H += r.lines.length * 32 + 26; });
    H += 110 + 190 - (4 - payLines.length) * 32 + 30 + (bg ? 24 : 0) + (addr.length ? 20 + addr.length * 30 : 0);
    c.width = W; c.height = H;
    ctx.textBaseline = 'alphabetic';
    if (bg) {
      ctx.fillStyle = '#FFE3EE'; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(bg, 0, 0, W, W);
      var fade = ctx.createLinearGradient(0, W - 120, 0, W); // no hard edge where the picture ends
      fade.addColorStop(0, 'rgba(255,227,238,0)'); fade.addColorStop(1, '#FFE3EE');
      ctx.fillStyle = fade; ctx.fillRect(0, W - 120, W, 120);
      // Title on a soft white pill so it reads on sky and clouds alike
      ctx.fillStyle = 'rgba(255,255,255,0.86)'; ctx.beginPath(); ctx.roundRect(24, 24, 330, 104, 26); ctx.fill();
      ctx.fillStyle = C('primary-dark'); fit(34, 700, 286); ctx.fillText(shop.name, 46, 70);
      ctx.fillStyle = C('text-2'); font(21, 500); ctx.fillText('ใบสรุปคำสั่งซื้อ · ' + day(new Date()), 46, 106);
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.roundRect(20, top, W - 40, H - top - 20, 28); ctx.fill();
    } else {
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
      var grad = ctx.createLinearGradient(0, 0, W, 150);
      grad.addColorStop(0, C('primary-hi')); grad.addColorStop(1, C('primary-lo'));
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, 150);
      ctx.fillStyle = '#FFFFFF'; fit(38, 700, W - P * 2); ctx.fillText(shop.name, P, 70);
      font(24, 500); ctx.fillText('ใบสรุปคำสั่งซื้อ', P, 112);
      font(20, 400); right(day(new Date()), W - P, 112);
    }
    var y = top + 46;
    ctx.fillStyle = C('text-2'); font(22, 400); ctx.fillText('ลูกค้า: ' + current.name, P, y); y += 44;
    ctx.fillStyle = C('text'); font(26, 600);
    title.forEach(function (t) { ctx.fillText(t, P, y); y += 36; });
    y += 4;
    rows.forEach(function (r) {
      ctx.strokeStyle = C('border'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(P, y - 6); ctx.lineTo(W - P, y - 6); ctx.stroke();
      y += 30;
      ctx.fillStyle = r.gift ? C('primary-dark') : C('text'); font(24, 500);
      r.lines.forEach(function (t, i) { ctx.fillText(t, P, y + i * 32); });
      ctx.fillStyle = C('text-2'); font(22, 400); right(r.qty, W - P - 130, y);
      ctx.fillStyle = r.gift ? C('primary-dark') : C('text'); font(24, 600); right(r.price, W - P, y);
      y += r.lines.length * 32 - 4;
    });
    y += 14;
    ctx.fillStyle = C('primary-light'); ctx.fillRect(P, y, W - P * 2, 80);
    ctx.fillStyle = C('text-2'); font(22, 500); ctx.fillText('ยอดที่ต้องโอน · ' + pcs + ' ชิ้น', P + 20, y + 49);
    ctx.fillStyle = C('primary-dark'); font(36, 700); right(baht(sum), W - P - 20, y + 53);
    y += 80 + 44;
    ctx.fillStyle = C('text'); font(22, 600); ctx.fillText('ช่องทางการชำระเงิน', P, y); y += 34;
    ctx.fillStyle = C('text-2'); font(21, 400);
    payLines.forEach(function (t) { ctx.fillText(t, P, y); y += 32; });
    if (addr.length) { y += 20; font(19, 400); addr.forEach(function (t) { ctx.fillText(t, P, y); y += 30; }); }
    return c.toDataURL('image/png');
  }
  // iPhone/iPad and in-app browsers ignore <a download>: they save by long press or share
  function canDownloadFiles() {
    var ua = navigator.userAgent || '';
    var ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    return !ios && !/Line\/|FBAN|FBAV|FB_IAB|Instagram|TikTok/i.test(ua);
  }
  function openOrderSlip(l, sum, pcs) {
    var ready = document.fonts && document.fonts.load ? Promise.all([document.fonts.load("500 24px 'Noto Sans Thai'", 'ก'), document.fonts.load("700 24px 'Noto Sans Thai'", 'ก')]).catch(function () {}) : Promise.resolve();
    // The shop picture behind the slip (same origin, so the canvas stays readable)
    var pic = new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(im); }; im.onerror = function () { resolve(null); };
      im.src = 'img/slip-bg.jpg';
    });
    Promise.all([pic, ready]).then(function (got) {
      var url = drawOrderSlip(l, sum, pcs, CanvasRenderingContext2D.prototype.roundRect ? got[0] : null), fname = 'order_' + Date.now() + '.png';
      var old = $('slipDialog'); if (old) old.remove();
      var dlg = h('dialog', 'st-dialog st-slip'); dlg.id = 'slipDialog'; dlg.setAttribute('aria-labelledby', 'slipTitle');
      var title = h('h2', '', 'ใบสั่งซื้อ'); title.id = 'slipTitle'; dlg.appendChild(title);
      var down = canDownloadFiles();
      dlg.appendChild(h('p', 'st-dlg-list', down ? 'กดดาวน์โหลด หรือกดค้างที่รูปเพื่อบันทึก' : 'แตะค้างที่รูป แล้วเลือก “บันทึกลงในรูปภาพ”'));
      var img = document.createElement('img'); img.className = 'st-slip-img'; img.src = url; img.alt = 'ใบสั่งซื้อ ' + l.name; dlg.appendChild(img);
      var acts = h('div', 'st-dlg-actions');
      var close = h('button', 'st-btn ghost', 'ปิด'); close.type = 'button'; close.onclick = function () { dlg.close(); };
      acts.appendChild(close);
      var file = null;
      try {
        var bin = atob(url.split(',')[1]), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        file = new File([arr], fname, { type: 'image/png' });
      } catch (e) { file = null; }
      if (down) {
        var a = addIcon(h('a', 'st-btn', 'ดาวน์โหลด'), 'download'); a.href = url; a.download = fname; acts.appendChild(a);
      } else if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        var share = h('button', 'st-btn', 'บันทึก / แชร์รูป'); share.type = 'button';
        share.onclick = function () { navigator.share({ files: [file] }).catch(function () {}); };
        acts.appendChild(share);
      } else acts.style.gridTemplateColumns = '1fr';
      dlg.appendChild(acts);
      dlg.addEventListener('close', function () { dlg.remove(); });
      document.body.appendChild(dlg); dlg.showModal();
    });
  }

  // Tab 3: one card per delivery bill the shop made (may mix lists)
  function renderBills(out, orders, ctx) {
    var ids = [], byBill = {};
    orders.forEach(function (o) {
      if (!byBill[o.deliveryId]) { byBill[o.deliveryId] = []; ids.push(o.deliveryId); }
      byBill[o.deliveryId].push(o);
    });
    ids.forEach(function (id, i) {
      var items = byBill[id], bill = ctx.bills[id] || { fee: null };
      var paid = ctx.pays.filter(function (p) { return p.deliveryId === id; });
      var card = h('section', 'st-card');
      var head = h('div', 'st-card-head');
      head.appendChild(h('div', 'st-card-name', 'บิลค่าส่ง ' + (ids.length > 1 ? i + 1 : '') + (bill.createdAt ? ' · ' + day(bill.createdAt) : '')));
      head.appendChild(h('div', 'st-card-meta' + (paid.length || bill.paidMarkAt ? ' ok' : ''),
        paid.length ? '✓ โอนแล้ว ' + baht(paid[0].amount) : bill.paidMarkAt ? '✓ ชำระแล้ว' : 'ยังไม่ได้โอน'));
      card.appendChild(head);
      var rest = 0, pcs = 0;
      items.forEach(function (o) {
        rest += restOf(o);
        if (o.payType !== 'Gift') pcs += Number(o.qty) || 0;
        var row = priceRow(o, { tag: o.listName, note: restOf(o) ? 'ส่วนที่เหลือ ' + baht(restOf(o)) : '' });
        card.appendChild(row);
      });
      var foot = h('div', 'st-card-foot');
      // The shop keeps a paid bill to ship with the customer's next order (one delivery fee)
      if (bill.holdAt) foot.appendChild(addIcon(h('div', 'st-paid hold', 'ร้านพักไว้ จะส่งพร้อมออเดอร์ถัดไปของคุณ ไม่ต้องจ่ายค่าส่งซ้ำ'), 'pause'));
      if (bill.fee === null || bill.fee === undefined) {
        foot.appendChild(amountBox('ส่วนที่เหลือ ' + baht(rest) + ' + ค่าส่ง', 'รอร้านแจ้งค่าส่ง'));
      } else {
        // Credit from an earlier slip (e.g. a cancelled order's deposit) comes off the bill
        var credit = Math.min(Number(bill.credit) || 0, rest + Number(bill.fee));
        var total = Math.round((rest + Number(bill.fee) - credit) * 100) / 100;
        var paidSum = paid.reduce(function (s, p) { return s + (Number(p.amount) || 0); }, 0);
        var due = Math.round((total - paidSum) * 100) / 100;
        foot.appendChild(amountBox('ยอดที่ต้องโอน · ' + pcs + ' ชิ้น (ส่วนที่เหลือ ' + baht(rest) + ' + ค่าส่ง ' + baht(bill.fee) +
          (credit > 0 ? ' − ' + depWord() + 'เกิน ' + baht(credit) : '') + ')', baht(total)));
        if (total <= 0.009 && !paid.length) {
          foot.appendChild(h('div', 'st-paid ok', '✓ ' + depWord() + 'ที่โอนเกินมาครอบคลุมบิลนี้แล้ว ไม่ต้องโอนเพิ่ม'));
        } else if (bill.paidMarkAt && !paid.length) {
          // Paid to the shop another way (cash, …): nothing to send here
          foot.appendChild(h('div', 'st-paid ok', '✓ ร้านได้รับชำระแล้ว'));
        } else if (paid.length && due > 0) {
          // Items added after paying (sent together with a held bill): only the difference is due
          foot.appendChild(amountBox('โอนแล้ว ' + baht(paidSum) + ' · ต้องโอนเพิ่ม', baht(due)));
          foot.appendChild(slipButton('ส่งสลิปยอดเพิ่ม', function () { openPay({ deliveryId: id, listId: items[0].listId, title: 'บิลค่าส่ง (ยอดเพิ่ม)', amount: due, address: true }); }));
        } else if (paid.length) {
          foot.appendChild(slipButton('แก้ที่อยู่', function () { openPay({ deliveryId: id, listId: items[0].listId, title: 'บิลค่าส่ง', amount: paid[0].amount, address: true }); }, true));
        } else {
          foot.appendChild(slipButton('ส่งสลิป / ที่อยู่', function () { openPay({ deliveryId: id, listId: items[0].listId, title: 'บิลค่าส่ง', amount: total, address: true }); }));
        }
      }
      card.appendChild(foot);
      out.appendChild(card);
    });
  }

  function lookup(name) {
    var btn = $('stGo'); btn.disabled = true; btn.textContent = 'กำลังค้นหา...';
    $('stResult').textContent = '';
    return call('customerLookup', name).then(function (res) {
      btn.disabled = false; btn.textContent = 'ค้นหา';
      if (res.status !== 'Success') { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return; }
      if (name !== current.name) current.tab = ''; // a new name opens its first busy tab
      current.name = name; store('_custName', name);
      render(res);
    });
  }

  // ── Slip form ─────────────────────────────────────────────
  function localNow() {
    var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }
  // target: { listId, deliveryId?, title, amount, address? } — the address
  // is only asked for with the final payment (a delivery bill)
  function openPay(target) {
    current.listId = target.listId; current.deliveryId = target.deliveryId || '';
    current.slip = ''; current.ref = ''; current.payload = ''; current.due = target.amount || 0;
    $('payForm').reset();
    $('payAmount').readOnly = true; $('payTime').readOnly = true; // filled from the bill and the bank's slip check, never typed
    $('payTitle').textContent = target.address ? 'ส่งสลิป / ที่อยู่จัดส่ง' : 'ส่งสลิปโอนเงิน';
    $('payList').textContent = target.title + ' · ' + current.name;
    if (target.amount > 0) $('payAmount').value = Math.round(target.amount * 100) / 100;
    $('payTime').value = localNow();
    $('payAddrBox').hidden = !target.address;
    $('payPasteBox').hidden = true;
    var saved = {};
    try { saved = JSON.parse(store('stAddrParts') || '{}') || {}; } catch (e) { saved = {}; }
    setParts(target.address ? saved : {});
    if (target.address) ThaiAddress.load().catch(function () {});
    $('paySlipPreview').hidden = true;
    $('paySend').disabled = true; // until a slip with a readable QR is picked
    $('payDialog').showModal();
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('อ่านรูปไม่ได้')); };
      img.src = url;
    });
  }
  function draw(img, maxSide) {
    var k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    var c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  // Small JPEG for storage: shrink until it fits
  function compress(img) {
    var sides = [1400, 1100, 900], q = [0.72, 0.65, 0.6];
    for (var i = 0; i < sides.length; i++) {
      var data = draw(img, sides[i]).toDataURL('image/jpeg', q[i]);
      if (data.length <= MAX_SLIP_CHARS) return data;
    }
    return '';
  }

  var jsqrLoading = null;
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (jsqrLoading) return jsqrLoading;
    jsqrLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = JSQR_SRC; s.integrity = JSQR_SRI; s.crossOrigin = 'anonymous';
      s.onload = function () { resolve(window.jsQR); };
      s.onerror = function () { jsqrLoading = null; reject(new Error('jsQR')); };
      document.head.appendChild(s);
    });
    return jsqrLoading;
  }
  // A bank transaction reference: letters and digits only (same rule as the database)
  var REF_RE = /^[A-Za-z0-9]{8,64}$/;
  // Thai bank slips carry a mini QR: TLV with tag 00 holding the bank's
  // transaction reference in sub-tag 02. Falls back to the raw payload, which
  // only counts if it looks like a reference (not a PromptPay or web QR).
  function slipRef(payload) {
    function tlv(str) {
      var out = {}, i = 0;
      while (i + 4 <= str.length) {
        var tag = str.substr(i, 2), len = parseInt(str.substr(i + 2, 2), 10);
        if (isNaN(len)) break;
        out[tag] = str.substr(i + 4, len); i += 4 + len;
      }
      return out;
    }
    var top = tlv(payload);
    var ref = (top['00'] ? tlv(top['00'])['02'] || '' : '').trim();
    if (REF_RE.test(ref)) return ref;
    return REF_RE.test(payload.trim()) ? payload.trim() : '';
  }
  // Resolves to the reference, or '' when the image has no slip QR.
  // Rejects when the QR reader itself can't load.
  function readQR(img) {
    return loadJsQR().then(function (jsQR) {
      // Slip QRs are small; try a few sizes, the last pass also for light-on-dark codes
      var sizes = [1600, 1000, 2200, 700];
      for (var i = 0; i < sizes.length; i++) {
        var c = draw(img, sizes[i]);
        var d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        var code = jsQR(d.data, d.width, d.height, { inversionAttempts: i === sizes.length - 1 ? 'attemptBoth' : 'dontInvert' });
        var ref = code && code.data ? slipRef(code.data) : '';
        if (ref) { current.payload = code.data; return ref; }
      }
      return '';
    }, function () { throw new Error('โหลดตัวอ่าน QR ไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วเลือกรูปใหม่'); });
  }

  $('paySlip').addEventListener('change', function () {
    var f = this.files && this.files[0];
    current.slip = ''; current.ref = '';
    var prev = $('paySlipPreview');
    if (!f) { prev.hidden = true; return; }
    $('paySend').disabled = true;
    // A new slip starts over: the amount and time are open again until it is checked
    current.payload = '';
    $('payAmount').readOnly = true; $('payTime').readOnly = true; // filled from the bill and the bank's slip check, never typed
    if (current.due > 0) $('payAmount').value = Math.round(current.due * 100) / 100;
    $('payTime').value = localNow();
    $('payRef').textContent = 'กำลังอ่านสลิป...';
    loadImage(f).then(function (img) {
      current.slip = compress(img);
      prev.querySelector('img').src = current.slip || img.src;
      prev.hidden = false;
      if (!current.slip) throw new Error('รูปใหญ่เกินไป กรุณาครอปให้เหลือเฉพาะสลิป');
      return readQR(img).then(function (ref) {
        current.ref = ref;
        $('payRef').classList.remove('bad');
        if (ref) { $('payRef').textContent = 'กำลังตรวจสลิปกับธนาคาร...'; return checkSlip(ref); }
        // No bank QR the page can read (e.g. TrueMoney Wallet): the shop's checker reads the picture
        $('payRef').textContent = 'กำลังตรวจสลิป...';
        return checkSlipImage(current.slip);
      });
    }).catch(function (e) {
      $('payRef').textContent = '';
      toast(e.message || 'อ่านรูปไม่ได้', 'error');
    }).then(function () {
      // Every slip must carry its bank reference: it's how a slip used twice is caught
      $('paySend').disabled = !current.ref;
    });
  });

  // Ask the bank about the slip: the real amount and time fill the form and can't be
  // changed. A slip that is not a transfer to the shop, or is less than what is owed,
  // can't be sent. If the check itself can't run, the database has the last word.
  function bkkTime(iso) {
    var d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }
  // Slips already checked while this page is open: picking the same slip again
  // (another try, or to fix the address) uses the earlier answer
  var slipChecked = {};
  function checkSlip(ref) {
    var payload = current.payload;
    var ask = slipChecked[payload] ? Promise.resolve(slipChecked[payload]) : call('verifySlip', payload);
    return ask.then(function (res) {
      if (res.status === 'Success') slipChecked[payload] = res;
      if (current.ref !== ref) return; // another slip was picked meanwhile
      var note = $('payRef');
      if (res.code === 'unchecked') return uncheckedSlip(res);
      if (res.status !== 'Success') {
        if (res.code === 'slip') { current.ref = ''; note.textContent = '✗ ' + res.message; note.classList.add('bad'); }
        else { note.textContent = '✓ เลขอ้างอิง ' + ref; note.classList.remove('bad'); }
        return;
      }
      $('payAmount').value = Math.round(res.amount * 100) / 100; $('payAmount').readOnly = true;
      $('payTime').value = bkkTime(res.date); $('payTime').readOnly = true;
      var when = new Date(res.date).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      if (current.due > 0 && res.amount < current.due - 0.01) {
        current.ref = '';
        note.textContent = '✗ ยอดในสลิป ' + baht(res.amount) + ' น้อยกว่ายอดที่ต้องโอน ' + baht(current.due) + ' กรุณาโอนให้ครบแล้วส่งสลิปใหม่';
        note.classList.add('bad');
        return;
      }
      note.textContent = '✓ ตรวจกับธนาคารแล้ว · ' + baht(res.amount) + ' · ' + when + (res.sender ? ' · จาก ' + res.sender : '');
      note.classList.remove('bad');
    });
  }

  // SlipOK's package is used up: the slip can still be sent as what is owed; the shop checks it
  // by eye. The customer sets the transfer time from the slip.
  function uncheckedSlip(res) {
    current.ref = res.ref || '';
    var note = $('payRef');
    note.textContent = '\u26A0 ' + (res.message || 'ระบบตรวจสลิปอัตโนมัติไม่พร้อม ร้านจะตรวจสลิปนี้เอง') + ' — กรุณาใส่เวลาโอนตามสลิป';
    note.classList.remove('bad');
    $('payTime').readOnly = false;
  }

  function checkSlipImage(slip) {
    return call('verifySlipImage', slip).then(function (res) {
      if (current.slip !== slip) return; // another slip was picked meanwhile
      var note = $('payRef');
      if (res.code === 'unchecked') return uncheckedSlip(res);
      if (res.status !== 'Success') {
        current.ref = '';
        note.textContent = res.code === 'slip' ? '✗ ' + res.message
          : '✗ ไม่พบ QR ของสลิป — กรุณาใช้รูปสลิปจากแอปธนาคารหรือทรูมันนี่ (แคปหน้าจอเต็ม ไม่ครอป QR มุมสลิปออก)';
        note.classList.add('bad');
        return;
      }
      current.ref = res.ref;
      $('payAmount').value = Math.round(res.amount * 100) / 100;
      $('payTime').value = bkkTime(res.date);
      if (current.due > 0 && res.amount < current.due - 0.01) {
        current.ref = '';
        note.textContent = '✗ ยอดในสลิป ' + baht(res.amount) + ' น้อยกว่ายอดที่ต้องโอน ' + baht(current.due) + ' กรุณาโอนให้ครบแล้วส่งสลิปใหม่';
        note.classList.add('bad');
        return;
      }
      var when = new Date(res.date).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      note.textContent = '✓ ตรวจสลิปแล้ว · ' + baht(res.amount) + ' · ' + when + (res.sender ? ' · จาก ' + res.sender : '');
    });
  }

  $('payCancel').onclick = function () { $('payDialog').close(); };
  // Tap an account number to copy it (digits only, ready to paste in a bank app)
  Array.prototype.forEach.call(document.querySelectorAll('.st-copy'), function (b) {
    b.onclick = function () {
      var done = function () { b.classList.add('done'); setTimeout(function () { b.classList.remove('done'); }, 2000); };
      if (navigator.clipboard) navigator.clipboard.writeText(b.getAttribute('data-copy')).then(done, function () { toast('คัดลอกไม่สำเร็จ', 'error'); });
      else toast(b.getAttribute('data-copy'));
    };
  });

  // ── Delivery address fields ───────────────────────────────
  var ADDR = { name: 'payName', phone: 'payPhone', address: 'payLine', district: 'payDistrict', amphoe: 'payAmphoe', province: 'payProvince', zipcode: 'payZip' };
  function getParts() { var o = {}; Object.keys(ADDR).forEach(function (k) { o[k] = $(ADDR[k]).value.trim(); }); o.phone = o.phone.replace(/[\s-]/g, ''); return o; }
  function setParts(p) { Object.keys(ADDR).forEach(function (k) { $(ADDR[k]).value = (p && p[k]) || ''; }); }
  function addrProblem(p) {
    if (Object.keys(ADDR).some(function (k) { return !p[k]; })) return 'กรุณากรอกที่อยู่จัดส่งให้ครบทุกช่อง';
    if (!/^0\d{8,9}$/.test(p.phone)) return 'เบอร์โทรไม่ถูกต้อง';
    if (!/^\d{5}$/.test(p.zipcode)) return 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก';
    return '';
  }
  ThaiAddress.attach({ district: $('payDistrict'), amphoe: $('payAmphoe'), province: $('payProvince'), zipcode: $('payZip') });
  $('payPasteToggle').onclick = function () { $('payPasteBox').hidden = !$('payPasteBox').hidden; if (!$('payPasteBox').hidden) $('payPaste').focus(); };
  $('payPasteGo').onclick = function () {
    ThaiAddress.load().then(function () {
      var p = ThaiAddress.parse($('payPaste').value);
      Object.keys(ADDR).forEach(function (k) { if (p[k]) $(ADDR[k]).value = p[k]; });
      $('payPasteBox').hidden = true;
      toast(p.district ? 'แยกที่อยู่แล้ว กรุณาตรวจสอบอีกครั้ง' : 'หาตำบล/อำเภอไม่เจอ กรุณาพิมพ์แล้วเลือกจากรายการ', p.district ? 'success' : 'error');
    }, function () { toast('โหลดข้อมูลที่อยู่ไม่สำเร็จ กรุณากรอกเอง', 'error'); });
  };

  $('payForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!current.slip) { toast('กรุณาแนบรูปสลิป', 'error'); return; }
    if (!current.ref) { toast('ไม่พบ QR บนสลิป กรุณาเลือกรูปสลิปจากแอปธนาคาร', 'error'); return; }
    var amount = Number($('payAmount').value);
    if (!(amount > 0)) { toast('กรุณากรอกยอดโอน', 'error'); return; }
    var t = $('payTime').value ? new Date($('payTime').value) : null;
    var parts = $('payAddrBox').hidden ? null : getParts();
    var bad = parts ? addrProblem(parts) : '';
    if (bad) { toast(bad, 'error'); return; }
    var btn = $('paySend'); btn.disabled = true; btn.textContent = 'กำลังส่ง...';
    // The courier needs a real subdistrict / district / province / postcode;
    // if the address data can't load, don't block the payment over it
    var checked = parts ? ThaiAddress.load().then(function () { return ThaiAddress.valid(parts); }, function () { return true; }) : Promise.resolve(true);
    checked.then(function (ok) {
      if (!ok) { btn.disabled = false; btn.textContent = 'ส่ง'; toast('กรุณาเลือกตำบล / อำเภอ / จังหวัด / รหัสไปรษณีย์จากรายการ', 'error'); return null; }
      return call('customerSubmitPayment', current.name, current.listId, amount,
        t && !isNaN(t.getTime()) ? t.toISOString() : null, current.ref, parts ? ThaiAddress.format(parts) : '', current.slip, current.deliveryId, parts);
    }).then(function (res) {
        if (!res) return;
        btn.disabled = false; btn.textContent = 'ส่ง';
        if (res.status !== 'Success') { toast(res.message || 'ส่งไม่สำเร็จ', 'error'); return; }
        if (parts) store('stAddrParts', JSON.stringify(parts));
        $('payDialog').close();
        toast(res.addressUpdated ? 'แก้ที่อยู่จัดส่งเรียบร้อยค่ะ' : 'ส่งสลิปเรียบร้อย ขอบคุณค่ะ', 'success');
        lookup(current.name);
      });
  });

  $('stForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('stName').value.trim();
    if (name.replace(/^@+/, '').length < 2) { toast('กรุณากรอกชื่อ @ ของคุณ', 'error'); return; }
    lookup(name);
  });

  // ── Side menu: this page, the rounds open for ordering, back to the hub ──
  var menuLoaded = false;
  function openMenu(open) {
    $('sideMenu').classList.toggle('open', open);
    $('sideMenuOverlay').classList.toggle('open', open);
    $('stMenuBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) return;
    var nm = current.name || $('stName').value.trim();
    $('stMenuUser').hidden = !nm; $('stMenuName').textContent = nm;
    if (!menuLoaded) { menuLoaded = true; loadMenuLists(); }
  }
  function loadMenuLists() {
    var box = $('sideMenuList');
    box.appendChild(h('div', 'side-menu-section', 'กำลังโหลด…'));
    google.script.run.withSuccessHandler(function (r) {
      var lists = r;
      if (typeof r === 'string') { try { lists = JSON.parse(r); } catch (e) { lists = []; } }
      if (!Array.isArray(lists)) lists = (lists && lists.lists) || [];
      box.textContent = '';
      var open = lists.filter(function (l) { return l.status === 'Open'; });
      if (!open.length) { box.appendChild(h('div', 'side-menu-section', 'ตอนนี้ยังไม่มีรายการที่เปิดรับค่ะ')); return; }
      open.forEach(function (l) {
        var a = document.createElement('a'); a.className = 'side-menu-item';
        a.href = './?list=' + encodeURIComponent(l.sheetId);
        a.style.textDecoration = 'none';
        var im = document.createElement('img'); im.className = 'side-menu-item-img'; im.alt = ''; im.loading = 'lazy';
        im.src = /^https?:\/\//.test(l.image || '') ? (window.cdnThumb ? cdnThumb(l.image, 120) : l.image) : 'img/logo-256.webp';
        im.onerror = function () { im.onerror = null; im.src = 'img/logo-256.webp'; };
        a.appendChild(im);
        var t = h('div', '');
        t.appendChild(h('div', 'side-menu-item-name', l.name));
        t.appendChild(h('div', 'sms-open', '● เปิดรับอยู่'));
        a.appendChild(t);
        box.appendChild(a);
      });
    }).withFailureHandler(function () { box.textContent = ''; box.appendChild(h('div', 'side-menu-section', 'โหลดรายการไม่สำเร็จ')); }).getOrderLists();
  }
  $('stMenuBtn').onclick = function () { openMenu(true); };
  $('stMenuClose').onclick = function () { openMenu(false); };
  $('sideMenuOverlay').onclick = function () { openMenu(false); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('sideMenu').classList.contains('open')) openMenu(false); });

  // Same name the shop page remembered; ?name= works for shared links
  var start = new URLSearchParams(location.search).get('name') || store('_custName');
  if (start) { $('stName').value = start; lookup(start); }
})();
