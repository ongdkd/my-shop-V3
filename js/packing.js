// ── Packing mode (สถานะสินค้า → รอจัดส่ง → 📦 แพ็คของ) ──
// A full-screen sheet for one bill: scan (camera or a barcode gun) or type a name, and
// each bill item is ticked off as it goes in the box. A product that is not on the bill
// asks first, then goes in as an extra and comes off the warehouse count.
// Saved per bill: deliveries.packed { orderId: pieces } and delivery_extras rows
// (supabase/migrations/2026-12-14-packing.sql). Uses admin.js helpers (apiCall, toast, …).
(function () {
  var SCAN_LIB = 'https://cdn.jsdelivr.net/npm/barcode-detector@3.2.2/dist/iife/polyfill.js';
  var OLD_LIB = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';

  function norm(s) { return String(s || '').trim().toLowerCase(); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function thumb(url) { return url && window.cdnThumb ? window.cdnThumb(url, 120) : url || ''; }
  function beep(ok) {
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var ctx = beep.ctx || (beep.ctx = new C()), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = ok ? 1320 : 330; o.type = ok ? 'sine' : 'square';
      g.gain.setValueAtTime(0.12, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ok ? 0.12 : 0.3));
      o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.12 : 0.3));
    } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(ok ? 40 : [80, 60, 80]); } catch (e) {}
  }
  function loadScript(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
  }
  // iPhone Safari has no BarcodeDetector: the polyfill (zxing-cpp) adds one. If it can't
  // load, the older html5-qrcode scanner is used instead.
  var libs = null;
  function scannerLibs() {
    if (!libs) libs = window.BarcodeDetector ? Promise.resolve() : loadScript(SCAN_LIB).catch(function () {});
    return libs;
  }

  // The product (and option) an order line came from: "name" or "name (option)", like the database
  function productOf(o, products) {
    var best = null, opt = '';
    products.forEach(function (p) {
      if (p.listId !== o.listId) return;
      var n = p.name;
      if (o.product === n) { if (!best || opt || n.length > best.name.length) { best = p; opt = ''; } return; }
      if (o.product.indexOf(n + ' (') === 0 && o.product.slice(-1) === ')' && (!best || (opt && n.length > best.name.length))) {
        best = p; opt = o.product.slice(n.length + 2, -1);
      }
    });
    return best ? { p: best, opt: opt } : null;
  }

  // b: the bill (deliveries row as admin has it), items: its order lines, after(): redraw the card
  window.openPacking = function (b, items, title, after) {
    var lines = items.filter(function (o) { return !o.shippedAt && o.status !== 'ยกเลิก'; });
    if (!lines.length) { toast('ไม่มีสินค้าที่รอจัดส่งในบิลนี้', 'error'); return; }
    var packed = {}; Object.keys(b.packed || {}).forEach(function (k) { packed[k] = Number(b.packed[k]) || 0; });
    var extras = [], stock = [], stockById = {}, rows = [];
    var stopCam = null, closed = false, saveTimer = null, pendingExtra = null;

    // ── The sheet ──
    var sheet = el('div', 'pk-sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'แพ็คของ ' + title);
    var head = el('div', 'pk-head');
    var h = el('div', 'pk-title'); h.appendChild(addIcon(el('strong', '', 'แพ็คของ'), 'box')); h.appendChild(el('span', '', title));
    head.appendChild(h);
    var x = el('button', 'pk-close', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'ปิด'); x.onclick = close; head.appendChild(x);
    sheet.appendChild(head);
    var prog = el('div', 'pk-progress'); var bar = el('i'); prog.appendChild(bar); var progText = el('span'); prog.appendChild(progText);
    sheet.appendChild(prog);

    var find = el('div', 'pk-find');
    var cam = addIcon(el('button', 'pk-cam', 'สแกน'), 'camera'); cam.type = 'button'; cam.onclick = toggleCam;
    var input = el('input', 'pk-input'); input.type = 'search'; input.placeholder = 'สแกน หรือพิมพ์ชื่อสินค้า';
    input.setAttribute('aria-label', 'สแกนบาร์โค้ด หรือพิมพ์ชื่อสินค้า'); input.autocomplete = 'off'; input.enterKeyHint = 'search';
    find.appendChild(cam); find.appendChild(input);
    sheet.appendChild(find);
    var camBox = el('div', 'pk-camera'); camBox.hidden = true;
    var camView = el('div', 'pk-camview'); camBox.appendChild(camView); camBox.appendChild(el('div', 'pk-frame'));
    var camMsg = el('div', 'pk-cammsg', 'กำลังเปิดกล้อง...'); camBox.appendChild(camMsg);
    sheet.appendChild(camBox);
    var flash = el('div', 'pk-flash'); flash.hidden = true; flash.setAttribute('role', 'status'); sheet.appendChild(flash);

    var scroll = el('div', 'pk-body'); sheet.appendChild(scroll);
    var results = el('div', 'pk-results'); scroll.appendChild(results);
    var billBox = el('div'); scroll.appendChild(billBox);
    var extraBox = el('div'); scroll.appendChild(extraBox);
    scroll.appendChild(el('p', 'pk-hint', 'แตะรายการเพื่อนับ +1 · สแกนสินค้าที่ไม่อยู่ในบิลได้ ระบบจะถามก่อนเพิ่มลงกล่อง (ตัดสต็อกทันที)'));

    var foot = el('div', 'pk-foot');
    var done = el('button', 'btn btn-primary pk-done', 'เสร็จ'); done.type = 'button'; done.onclick = close;
    foot.appendChild(done); sheet.appendChild(foot);

    document.body.appendChild(sheet); document.body.classList.add('pk-open');
    billBox.appendChild(el('div', 'pk-loading', 'กำลังโหลดสินค้า...'));
    sheet.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

    var listIds = []; lines.forEach(function (o) { if (listIds.indexOf(o.listId) === -1) listIds.push(o.listId); });
    apiCall('adminPackLoad', b.id, listIds).then(function (res) {
      if (closed) return;
      if (res.status !== 'Success') { billBox.innerHTML = ''; billBox.appendChild(el('div', 'pk-error', res.message || 'โหลดไม่สำเร็จ')); return; }
      stock = res.stock || []; stock.forEach(function (k) { stockById[k.id] = k; });
      extras = res.extras || [];
      rows = lines.map(function (o) {
        var m = productOf(o, res.products || []), codes = [], img = '', name = String(o.product || '');
        if (m) {
          var p = m.p, od = m.opt ? p.options.filter(function (d) { return norm(d.name) === norm(m.opt); })[0] : null;
          if (m.opt) { if (od && od.code) codes.push(od.code); img = (od && od.image) || p.image; }
          else { if (p.code) codes.push(p.code); img = p.image; }
          var st = p.stockId && stockById[p.stockId];
          if (st) {
            if (m.opt) {
              var kid = stock.filter(function (k) { return k.parentId === st.id && ((od && od.code && norm(k.code) === norm(od.code)) || norm(k.name) === norm(m.opt)); })[0];
              if (kid) { if (kid.code) codes.push(kid.code); img = img || kid.image; }
            } else if (st.code) codes.push(st.code);
            img = img || st.image;
          }
        }
        return { o: o, name: name, img: img, codes: codes.map(norm).filter(Boolean), qty: Number(o.qty) || 0 };
      });
      draw();
      if (window.matchMedia && matchMedia('(pointer: fine)').matches) input.focus(); // desktop / barcode gun
    });

    // ── Drawing ──
    function got(r) { return Math.min(packed[r.o.id] || 0, r.qty); }
    function draw() {
      var need = 0, have = 0;
      rows.forEach(function (r) { need += r.qty; have += got(r); });
      bar.style.width = need ? Math.round(have / need * 100) + '%' : '0';
      progText.textContent = have >= need ? '✅ แพ็คครบแล้ว ' + have + '/' + need + ' ชิ้น' : 'แพ็คแล้ว ' + have + '/' + need + ' ชิ้น';
      prog.classList.toggle('full', have >= need);
      billBox.innerHTML = '';
      billBox.appendChild(el('h3', 'pk-sec', 'ในบิลนี้'));
      rows.forEach(function (r) { billBox.appendChild(billRow(r)); });
      extraBox.innerHTML = '';
      if (extras.length) {
        extraBox.appendChild(el('h3', 'pk-sec', 'ของเพิ่มในกล่อง (ไม่อยู่ในบิล)'));
        extras.forEach(function (e) { extraBox.appendChild(extraRow(e)); });
      }
      drawResults();
    }
    function pic(url) {
      var w = el('div', 'pk-pic');
      if (url) { var i = el('img'); i.src = thumb(url); i.alt = ''; i.loading = 'lazy'; w.appendChild(i); } else w.innerHTML = uiIcon('box');
      return w;
    }
    function billRow(r) {
      var n = got(r), full = n >= r.qty;
      var row = el('div', 'pk-row' + (full ? ' full' : ''));
      var tap = el('button', 'pk-tap'); tap.type = 'button';
      tap.setAttribute('aria-label', r.name + ' แพ็คแล้ว ' + n + ' จาก ' + r.qty + (full ? ' ครบแล้ว' : ' แตะเพื่อนับเพิ่ม'));
      tap.appendChild(pic(r.img));
      var t = el('div', 'pk-name'); t.appendChild(el('span', '', r.name));
      if (r.o.payType === 'Gift') t.appendChild(el('small', 'pk-tag', 'ของแถม'));
      tap.appendChild(t);
      tap.appendChild(el('div', 'pk-count', full ? '✓ ' + n + '/' + r.qty : n + '/' + r.qty));
      tap.onclick = function () { add(r, 1); };
      row.appendChild(tap);
      if (n > 0) {
        var minus = el('button', 'pk-minus', '−'); minus.type = 'button'; minus.setAttribute('aria-label', 'ลดจำนวน ' + r.name);
        minus.onclick = function () { add(r, -1); }; row.appendChild(minus);
      }
      return row;
    }
    function extraRow(e) {
      var k = stockById[e.stockId];
      var row = el('div', 'pk-row extra');
      var info = el('div', 'pk-tap static'); info.appendChild(pic(k && k.image));
      var t = el('div', 'pk-name'); t.appendChild(el('span', '', e.name));
      if (k && k.stock !== null) t.appendChild(el('small', 'pk-left', 'เหลือในสต็อก ' + k.stock));
      info.appendChild(t); row.appendChild(info);
      var step = el('div', 'pk-step');
      var m = el('button', '', '−'); m.type = 'button'; m.setAttribute('aria-label', 'ลด ' + e.name); m.onclick = function () { setExtra(e, e.qty - 1); };
      var q = el('span', '', String(e.qty));
      var p = el('button', '', '+'); p.type = 'button'; p.setAttribute('aria-label', 'เพิ่ม ' + e.name); p.onclick = function () { setExtra(e, e.qty + 1); };
      step.appendChild(m); step.appendChild(q); step.appendChild(p); row.appendChild(step);
      return row;
    }

    // Typing: the bill's items first, then warehouse items to add as extras
    input.addEventListener('input', drawResults);
    input.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var v = input.value.trim(); if (!v) return;
      // A barcode gun types the code and presses Enter; a typed name picks the only match
      if (codeHit(v)) { input.value = ''; drawResults(); return; }
      var m = matches(v);
      if (m.bill.length + m.stock.length === 1) { if (m.bill.length) add(m.bill[0], 1); else askExtra(m.stock[0]); input.value = ''; drawResults(); }
      else if (!m.bill.length && !m.stock.length) { beep(false); show('✗ ไม่พบ "' + v + '" ในบิลหรือในสต็อก', 'bad'); }
    });
    function matches(v) {
      var t = norm(v);
      if (!t) return { bill: [], stock: [] };
      var bill = rows.filter(function (r) { return norm(r.name).indexOf(t) !== -1 || r.codes.indexOf(t) !== -1; });
      var st = stock.filter(function (k) {
        if (k.parentId === '' && stock.some(function (c) { return c.parentId === k.id; })) return false; // pick a variant, not the group
        return norm(fullName(k)).indexOf(t) !== -1 || norm(k.code) === t;
      }).slice(0, 12);
      return { bill: bill, stock: st };
    }
    function fullName(k) {
      var p = k.parentId && stockById[k.parentId];
      return p ? p.name + ' (' + k.name + ')' : k.name;
    }
    function drawResults() {
      results.innerHTML = '';
      var v = input.value.trim(); if (!v) return;
      var m = matches(v);
      if (!m.bill.length && !m.stock.length) { results.appendChild(el('div', 'pk-none', 'ไม่พบ "' + v + '" ในบิลหรือในสต็อก')); return; }
      if (m.bill.length) {
        results.appendChild(el('h3', 'pk-sec', 'เจอในบิลนี้ · แตะเพื่อนับ'));
        m.bill.forEach(function (r) { results.appendChild(billRow(r)); });
      }
      if (m.stock.length) {
        results.appendChild(el('h3', 'pk-sec', 'จากสต็อก · แตะเพื่อเพิ่มลงกล่อง'));
        m.stock.forEach(function (k) {
          var b2 = el('button', 'pk-tap pk-stock'); b2.type = 'button';
          b2.appendChild(pic(k.image || (stockById[k.parentId] || {}).image));
          var t = el('div', 'pk-name'); t.appendChild(el('span', '', fullName(k)));
          t.appendChild(el('small', 'pk-left', k.stock === null ? 'ไม่จำกัดจำนวน' : 'เหลือ ' + k.stock));
          b2.appendChild(t); b2.appendChild(el('div', 'pk-count add', '+'));
          b2.onclick = function () { askExtra(k); };
          results.appendChild(b2);
        });
      }
    }

    // ── Counting ──
    function show(msg, kind) {
      flash.hidden = false; flash.className = 'pk-flash ' + kind; flash.textContent = msg;
      clearTimeout(show.t); show.t = setTimeout(function () { flash.hidden = true; }, kind === 'bad' ? 4000 : 2200);
    }
    function add(r, d) {
      var n = got(r) + d;
      if (n > r.qty) { beep(false); show('⚠ ' + r.name + ' ครบแล้ว (' + r.qty + ' ชิ้น) — ไม่ต้องใส่เพิ่ม', 'bad'); return; }
      if (n < 0) return;
      packed[r.o.id] = n; if (!n) delete packed[r.o.id];
      if (d > 0) { beep(true); show((n === r.qty ? '✓ ครบ ' : '+1 ') + r.name + ' (' + n + '/' + r.qty + ')', 'ok'); }
      draw(); savePacked();
    }
    function savePacked() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        saveTimer = null;
        var snap = JSON.parse(JSON.stringify(packed));
        apiCall('adminSetPacked', b.id, snap).then(function (res) {
          if (res.status !== 'Success') { toast(res.message || 'บันทึกการแพ็คไม่สำเร็จ', 'error'); return; }
          b.packed = snap;
        });
      }, 500);
    }
    // A scanned code: the bill's items first (one still missing pieces), then the warehouse
    function codeHit(code) {
      var c = norm(code);
      var hits = rows.filter(function (r) { return r.codes.indexOf(c) !== -1; });
      if (hits.length) {
        var open = hits.filter(function (r) { return got(r) < r.qty; })[0];
        add(open || hits[0], 1);
        return true;
      }
      var k = stock.filter(function (s) { return norm(s.code) === c; })[0];
      if (k) { askExtra(k); return true; }
      return false;
    }
    // Not on the bill: ask before it goes in (and off the shelf)
    function askExtra(k) {
      beep(false);
      var have = extras.filter(function (e) { return e.stockId === k.id; })[0];
      pendingExtra && pendingExtra.remove();
      var box = el('div', 'pk-ask'); pendingExtra = box;
      box.appendChild(pic(k.image || (stockById[k.parentId] || {}).image));
      var t = el('div', 'pk-name');
      t.appendChild(el('strong', '', '⚠ ไม่อยู่ในบิลนี้'));
      t.appendChild(el('span', '', fullName(k)));
      t.appendChild(el('small', 'pk-left', 'เพิ่มลงกล่องแล้วตัดสต็อก' + (k.stock === null ? '' : ' (เหลือ ' + k.stock + ')')));
      box.appendChild(t);
      var acts = el('div', 'pk-ask-acts');
      var yes = el('button', 'btn btn-primary btn-sm', 'เพิ่มลงกล่อง'); yes.type = 'button';
      var no = el('button', 'btn btn-ghost btn-sm', 'ไม่ใช่'); no.type = 'button';
      no.onclick = function () { box.remove(); pendingExtra = null; };
      yes.onclick = function () {
        box.remove(); pendingExtra = null;
        if (have) setExtra(have, have.qty + 1);
        else setExtra({ id: '', stockId: k.id, name: fullName(k), code: k.code, qty: 0 }, 1);
      };
      acts.appendChild(no); acts.appendChild(yes); box.appendChild(acts);
      sheet.insertBefore(box, scroll);
      yes.focus();
    }
    var extraQueue = Promise.resolve();
    function setExtra(e, qty) {
      if (qty < 0) return;
      var k = stockById[e.stockId], diff = qty - e.qty;
      if (diff > 0 && k && k.stock !== null && k.stock < diff) { beep(false); show('⚠ ' + e.name + ' ในสต็อกหมดแล้ว', 'bad'); return; }
      var prevQty = e.qty;
      e.qty = qty;
      if (k && k.stock !== null) k.stock = Math.max(0, k.stock - diff);
      if (!e.id && extras.indexOf(e) === -1) extras.push(e);
      if (!qty) extras = extras.filter(function (z) { return z !== e; });
      if (diff > 0) { beep(true); show('+1 ' + e.name + ' (ของเพิ่ม)', 'ok'); }
      draw();
      extraQueue = extraQueue.then(function () {
        return apiCall('adminSetPackExtra', b.id, e.id, e.stockId, e.name, e.code, e.qty).then(function (res) {
          if (res.status !== 'Success') {
            toast(res.message || 'บันทึกของเพิ่มไม่สำเร็จ', 'error');
            if (k && k.stock !== null) k.stock += diff;
            e.qty = prevQty; if (prevQty && extras.indexOf(e) === -1) extras.push(e);
            if (!prevQty) extras = extras.filter(function (z) { return z !== e; });
            draw(); return;
          }
          if (!e.id && res.id) e.id = res.id;
          if (!e.qty) e.id = '';
        });
      });
    }

    // ── Camera: keeps scanning; the same code counts again only after it leaves the frame ──
    function toggleCam() { if (stopCam) stopCamera(); else startCamera(); }
    function startCamera() {
      camBox.hidden = false; cam.innerHTML = uiIcon('stop') + ' ปิดกล้อง'; camMsg.textContent = 'กำลังเปิดกล้อง...';
      var last = '', lastAt = 0, seen = '', streak = 0;
      function onRead(text) {
        text = String(text || '').trim(); if (!text) return;
        var now = Date.now();
        if (text !== seen) { seen = text; streak = 1; } else streak++;
        if (streak < 2) return;                                       // two equal reads in a row: no misreads
        if (text === last && now - lastAt < 1800) { lastAt = now; return; } // still the same piece in view
        last = text; lastAt = now;
        if (pendingExtra) return; // answer the question first
        if (!codeHit(text)) { beep(false); show('✗ ไม่พบบาร์โค้ด ' + text + ' ในบิลหรือในสต็อก', 'bad'); }
      }
      scannerLibs().then(function () {
        if (closed || camBox.hidden) return;
        if (window.FastScan && FastScan.supported()) {
          stopCam = FastScan.start(camView, {
            box: function (w) { var bw = Math.min(300, Math.floor(w * 0.8)); return { width: bw, height: Math.floor(bw * 0.6) }; },
            onRead: onRead,
            onReady: function () { camMsg.textContent = 'ส่องบาร์โค้ดให้อยู่ในกรอบ · ห่าง ~15 ซม.'; },
            onCameraError: function () { stopCamera(); toast('เปิดกล้องไม่ได้ กรุณาอนุญาตการใช้กล้อง', 'error'); },
            onBroken: function () { stopCam = null; oldScanner(onRead); }
          });
        } else oldScanner(onRead);
      });
    }
    function oldScanner(onRead) {
      (window.Html5Qrcode ? Promise.resolve() : loadScript(OLD_LIB)).then(function () {
        if (closed || camBox.hidden) return;
        camView.id = camView.id || 'pkCam' + Date.now();
        var sc = new Html5Qrcode(camView.id);
        stopCam = function () { try { sc.stop().catch(function () {}); } catch (e) {} };
        sc.start({ facingMode: 'environment' }, { fps: 12, qrbox: function (w) { var bw = Math.min(300, Math.floor(w * 0.8)); return { width: bw, height: Math.floor(bw * 0.6) }; } },
          onRead, function () {}).then(function () { camMsg.textContent = 'ส่องบาร์โค้ดให้อยู่ในกรอบ'; })
          .catch(function () { stopCamera(); toast('เปิดกล้องไม่ได้ กรุณาอนุญาตการใช้กล้อง', 'error'); });
      }, function () { stopCamera(); toast('โหลดตัวสแกนไม่สำเร็จ กรุณาพิมพ์ชื่อหรือบาร์โค้ดแทน', 'error'); });
    }
    function stopCamera() {
      if (stopCam) { try { stopCam(); } catch (e) {} stopCam = null; }
      camView.innerHTML = ''; camBox.hidden = true; cam.innerHTML = uiIcon('camera') + ' สแกน';
    }

    function close() {
      if (closed) return; closed = true;
      stopCamera();
      if (saveTimer) {
        clearTimeout(saveTimer); saveTimer = null;
        var snap = JSON.parse(JSON.stringify(packed)); b.packed = snap;
        apiCall('adminSetPacked', b.id, snap).then(function (res) { if (res.status !== 'Success') toast(res.message || 'บันทึกการแพ็คไม่สำเร็จ', 'error'); });
      }
      sheet.remove(); document.body.classList.remove('pk-open');
      var need = 0, have = 0; rows.forEach(function (r) { need += r.qty; have += got(r); });
      if (rows.length && have >= need) toast('แพ็คครบแล้ว พร้อมจัดส่ง ✓', 'success');
      if (after) after();
    }
  };

  // For the bill card: "📦 แพ็คแล้ว 3/5" / "✅ แพ็คครบ", or '' before packing starts
  window.packingLabel = function (b, items) {
    var p = b.packed || {}, need = 0, have = 0;
    items.forEach(function (o) {
      if (o.shippedAt || o.status === 'ยกเลิก') return;
      var q = Number(o.qty) || 0; need += q; have += Math.min(Number(p[o.id]) || 0, q);
    });
    if (!need || !have) return '';
    return have >= need ? '✅ แพ็คครบแล้ว' : '📦 แพ็คแล้ว ' + have + '/' + need;
  };
})();
