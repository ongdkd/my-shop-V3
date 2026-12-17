// ═══════════════════════════════════════════════════════════
// api.js — Supabase backend + google.script.run compatibility shim
//
// Re-implements every server function from the old Apps Script
// code.gs on top of Supabase, and emulates the
//   google.script.run.withSuccessHandler(..).withFailureHandler(..).fn(args)
// call style so the original UI code keeps working unchanged.
// ═══════════════════════════════════════════════════════════
(function () {
  'use strict';

  // ── Staff pages pick up a new version by themselves ──────────
  // The installed app has no reload button and keeps the page open for days,
  // so it kept showing old screens after an update. On opening, and each time
  // the app comes back to the front, compare this page's ?v= file versions with
  // the copy on the server and reload once when they differ. Shop pages are
  // left alone: a reload there would empty a customer's cart.
  (function () {
    if (typeof location === 'undefined' || typeof document === 'undefined') return; // not in a browser (tests)
    if (!/\/(admin|admin-login|pos)(\.html)?$/.test(location.pathname)) return;
    function versions(html) { return (html.match(/\?v=\w+/g) || []).join(','); }
    var mine = versions(Array.prototype.map.call(document.querySelectorAll('script[src],link[href]'), function (n) {
      return n.getAttribute('src') || n.getAttribute('href');
    }).join(' '));
    var checking = false, lastCheck = 0;
    function busy() { // never reload over unsaved work
      var m = document.getElementById('modal');
      return (m && m.classList.contains('open')) || (window.POS_CART && window.POS_CART.length > 0) ||
        /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    }
    function check() {
      if (checking || Date.now() - lastCheck < 60000) return;
      checking = true; lastCheck = Date.now();
      fetch(location.pathname + '?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
        checking = false;
        var theirs = html && versions(html);
        if (!theirs || theirs === mine || busy()) return;
        var tried = '';
        try { tried = sessionStorage.getItem('_appVersion') || ''; sessionStorage.setItem('_appVersion', theirs); } catch (e) {}
        if (tried === theirs) return; // already reloaded for this version: don't loop
        location.reload();
      }).catch(function () { checking = false; });
    }
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
    setTimeout(check, 1500);
  })();

  var PLACEHOLDER_IMG = 'https://www.svgrepo.com/show/508699/landscape-placeholder.svg';

  // A smaller copy of a Cloudinary photo for lists and cards: uploads are
  // phone photos (4000px, ~3 MB), which made pages with many of them crawl.
  // w = displayed width × 2 for sharp screens. Other URLs pass through.
  window.cdnThumb = function (url, w) {
    var u = String(url || '');
    if (!/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(u)) return u;
    return u.replace('/image/upload/', '/image/upload/w_' + (w || 400) + ',c_limit,q_auto,f_auto/');
  };

  var CONFIGURED =
    typeof window.SUPABASE_URL === 'string' &&
    window.SUPABASE_URL.indexOf('YOUR_') === -1 &&
    typeof window.SUPABASE_ANON_KEY === 'string' &&
    window.SUPABASE_ANON_KEY.indexOf('YOUR_') === -1;

  var sb = null;
  var _adminVerified = false;
  if (CONFIGURED) {
    sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  } else {
    // Visible hint so a missing config is obvious
    document.addEventListener('DOMContentLoaded', function () {
      var bar = document.createElement('div');
      bar.style.cssText =
        'position:fixed;top:0;left:0;right:0;z-index:99999;background:#FF4757;color:#fff;' +
        'padding:10px 16px;font-family:sans-serif;font-size:0.85rem;text-align:center;';
      bar.textContent = '⚠️ ยังไม่ได้ตั้งค่า Supabase — กรุณาแก้ไขไฟล์ js/config.js (SUPABASE_URL / SUPABASE_ANON_KEY)';
      document.body.appendChild(bar);
    });
  }
  window.__sb = sb;

  // ── helpers ─────────────────────────────────────────────────
  var NOT_CONFIGURED_MSG = 'ยังไม่ได้ตั้งค่า Supabase — แก้ไขไฟล์ js/config.js ก่อนใช้งานค่ะ';

  function J(o) { return JSON.stringify(o); }
  function ok(extra) {
    var o = { status: 'Success' };
    if (extra) for (var k in extra) o[k] = extra[k];
    return J(o);
  }
  function err(m) { return J({ status: 'Error', message: String(m || 'เกิดข้อผิดพลาด') }); }
  function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }
  function numOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v); return isNaN(n) ? null : n;
  }
  function isHidden(display) {
    var d = String(display || '').trim().toLowerCase();
    return d === 'hidden' || d === 'hide' || d === 'false' || d === 'no';
  }
  function randomCode() {
    var s = '';
    for (var i = 0; i < 10; i++) s += Math.floor(Math.random() * 10);
    return s + '00';
  }

  // option_details (name, code, image, stock per option) renamed to follow the
  // "Name:code,…" options string: matched by code, or by position when an
  // option has no code and the count is unchanged. Returns null if nothing changed.
  function syncOptionNames(details, options) {
    if (!Array.isArray(details) || !details.length) return null;
    var opts = String(options || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).map(function (s) {
      var i = s.indexOf(':');
      return { name: i === -1 ? s : s.slice(0, i).trim(), code: i === -1 ? '' : s.slice(i + 1).trim() };
    });
    var changed = false;
    var out = details.map(function (d, i) {
      var code = String(d && d.code || '').trim(), hit = null;
      if (code) hit = opts.find(function (o) { return o.code === code; });
      else if (opts.length === details.length && !opts[i].code) hit = opts[i];
      if (!hit || !hit.name || hit.name === d.name) return d;
      changed = true;
      var c = {}; Object.keys(d).forEach(function (k) { c[k] = d[k]; });
      c.name = hit.name;
      return c;
    });
    return changed ? out : null;
  }

  function normalizeBarcode(value) {
    return String(value || '').trim().toLowerCase();
  }

  async function fetchStockBarcodeMatches(barcodes) {
    var wanted = {};
    (barcodes || []).forEach(function (code) {
      var key = normalizeBarcode(code);
      if (key) wanted[key] = true;
    });
    if (!Object.keys(wanted).length) return [];

    // Fetching the compact warehouse barcode index avoids wildcard escaping
    // problems and makes matching consistently trim/case-insensitive.
    var r = await sb.from('stock_items')
      .select('id,parent_id,code,name,image,stock')
      .neq('code', '');
    if (r.error) throw r.error;
    return (r.data || []).filter(function (row) {
      return !!wanted[normalizeBarcode(row.code)];
    });
  }

  function spreadsheetIdFromUrl(url) {
    var m = String(url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  function headerKey(value) {
    return String(value || '').trim().toLowerCase()
      .replace(/[._\-\/\\]+/g, ' ')
      .replace(/\s+/g, ' ');
  }

  function columnFinder(header) {
    var normalized = header.map(headerKey);
    return function (aliases, fallback) {
      for (var i = 0; i < aliases.length; i++) {
        var idx = normalized.indexOf(headerKey(aliases[i]));
        if (idx !== -1) return idx;
      }
      return fallback;
    };
  }

  function cell(row, idx) {
    return idx >= 0 && idx < row.length ? String(row[idx] || '').trim() : '';
  }

  function legacyNumber(value, rowLabel, allowNull) {
    value = String(value === null || value === undefined ? '' : value).trim();
    if (value === '' && allowNull) return null;
    var cleaned = value.replace(/[,฿¥\s]/g, '');
    var n = Number(cleaned || 0);
    if (!isFinite(n) || n < 0) throw new Error(rowLabel + ': ตัวเลขไม่ถูกต้อง ("' + value + '")');
    return n;
  }

  function legacyDate(value) {
    value = String(value || '').trim();
    if (!value) return null;
    var gv = value.match(/^Date\((\d{4}),(\d{1,2}),(\d{1,2})(?:,(\d{1,2}),(\d{1,2}),(\d{1,2}))?\)$/);
    if (gv) {
      return gv[1] + '-' + String(Number(gv[2]) + 1).padStart(2, '0') + '-' +
        String(Number(gv[3])).padStart(2, '0') + 'T' +
        String(Number(gv[4] || 0)).padStart(2, '0') + ':' +
        String(Number(gv[5] || 0)).padStart(2, '0') + ':' +
        String(Number(gv[6] || 0)).padStart(2, '0') + '+07:00';
    }
    var m = value.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      var year = Number(m[3]);
      if (year > 2400) year -= 543;
      return year + '-' + String(Number(m[2])).padStart(2, '0') + '-' +
        String(Number(m[1])).padStart(2, '0') + 'T' +
        String(Number(m[4] || 0)).padStart(2, '0') + ':' +
        String(Number(m[5] || 0)).padStart(2, '0') + ':' +
        String(Number(m[6] || 0)).padStart(2, '0') + '+07:00';
    }
    var parsed = new Date(value);
    return isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  // Read-only Google Sheets request, made by the sheets-sync function so the
  // Google key never ships in the page (secret GOOGLE_SHEETS_API_KEY there)
  async function googleSheetsRequest(path, params) {
    var r = await sb.functions.invoke('sheets-sync', { body: { action: 'read-sheet', path: path, params: params || [] } });
    if (r.error) {
      var st = r.error.context && r.error.context.status;
      if (st === 404) throw new Error('ยังไม่ได้ deploy ฟังก์ชัน sheets-sync');
      throw new Error('อ่าน Google Sheet ไม่สำเร็จ' + (st ? ' (' + st + ')' : '') + ' — ลองใหม่อีกครั้ง');
    }
    var d = r.data || {};
    if (d.error) throw new Error(d.error);
    return d;
  }

  async function fetchGoogleSpreadsheet(spreadsheetId) {
    var encodedId = encodeURIComponent(spreadsheetId);
    var responses = await Promise.all([
      googleSheetsRequest('spreadsheets/' + encodedId, [
        ['fields', 'properties.title,sheets.properties.title']
      ]),
      googleSheetsRequest('spreadsheets/' + encodedId + '/values:batchGet', [
        ['ranges', 'Products'],
        ['ranges', 'Orders'],
        ['majorDimension', 'ROWS'],
        ['valueRenderOption', 'FORMATTED_VALUE']
      ])
    ]);
    var metadata = responses[0], values = responses[1];
    var titles = (metadata.sheets || []).map(function (sheet) {
      return sheet && sheet.properties ? sheet.properties.title : '';
    });
    if (titles.indexOf('Products') === -1 || titles.indexOf('Orders') === -1) {
      throw new Error('Spreadsheet ต้องมีแท็บชื่อ Products และ Orders (ตัวพิมพ์ต้องตรงกัน)');
    }
    var valueRanges = values.valueRanges || [];
    return {
      title: String(metadata.properties && metadata.properties.title || '').trim(),
      products: valueRanges[0] && valueRanges[0].values ? valueRanges[0].values : [],
      orders: valueRanges[1] && valueRanges[1].values ? valueRanges[1].values : []
    };
  }

  // ── Old status sheet (one tab per quarter, kept by hand) ──
  // Imported into legacy_orders from admin. Columns move between tabs, so
  // they are found by header text; the tracking number is whatever cell
  // looks like one (some tabs swap the เลขพัสดุ / หมายเหตุ headers).
  var STATUS_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1tXcsJ-qNRGLXsPCSu4srsmuibxhYZZTRrALn5BVeIx8/edit';
  var TRACKING_RE = /^[A-Z]{2}\d{9}[A-Z]{2}$/;

  function normName(n) { return String(n || '').trim().toLowerCase().replace(/^@+/, ''); }

  async function fetchStatusSheet(spreadsheetId) {
    var id = encodeURIComponent(spreadsheetId);
    var meta = await googleSheetsRequest('spreadsheets/' + id, [['fields', 'sheets.properties.title']]);
    var titles = (meta.sheets || []).map(function (s) { return s.properties.title; });
    if (!titles.length) return [];
    var vals = await googleSheetsRequest('spreadsheets/' + id + '/values:batchGet',
      titles.map(function (t) { return ['ranges', "'" + t.replace(/'/g, "''") + "'"]; })
        .concat([['valueRenderOption', 'FORMATTED_VALUE']]));
    return (vals.valueRanges || []).map(function (vr, i) { return { title: titles[i].trim(), rows: vr.values || [] }; });
  }

  function parseStatusTab(tab) {
    var head = (tab.rows[0] || []).map(function (h) { return String(h || ''); });
    function col(word) { for (var i = 0; i < head.length; i++) if (head[i].indexOf(word) !== -1) return i; return -1; }
    var c = { name: col('ชื่อแอค'), product: col('ชื่อสินค้า'), qty: col('จำนวน'), pay: col('สถานะชำระ'), status: col('สถานะของ'), note: col('หมายเหตุ'), channel: col('ช่องทาง'), web: col('รหัสเว็บ') };
    if (c.name < 0) return [];
    function at(row, i) { return i >= 0 ? String(row[i] || '').trim() : ''; }
    var out = [], last = '';
    for (var r = 1; r < tab.rows.length; r++) {
      // Rows written by sheets-sync are website orders already in the database
      if (at(tab.rows[r], c.web)) continue;
      var row = tab.rows[r], customer = at(row, c.name), product = at(row, c.product);
      // Merged name cells only fill their first row: a row with no name and
      // no channel continues the order above. A new order without a name is skipped.
      if (!customer && product && c.channel >= 0 && !at(row, c.channel)) customer = last;
      if (customer) last = customer;
      if (!customer || !product) continue;
      var tracking = '';
      for (var k = 0; k < row.length && !tracking; k++) {
        var v = String(row[k] || '').trim();
        if (TRACKING_RE.test(v)) tracking = v;
      }
      var status = at(row, c.status);
      if (/^(cancle|cancel|ยกเลิก)/i.test(status)) status = 'ยกเลิก';
      var note = at(row, c.note);
      out.push({ round: tab.title, customer: customer, product: product, qty: at(row, c.qty),
        pay: at(row, c.pay), status: status, tracking: tracking, note: TRACKING_RE.test(note) ? '' : note });
    }
    return out;
  }

  function legacyProducts(rows) {
    if (!rows.length) throw new Error('ชีต Products ว่างเปล่า');
    var find = columnFinder(rows[0]);
    var c = {
      code: find(['id', 'product id', 'code', 'barcode', 'รหัส', 'รหัสสินค้า'], 0),
      name: find(['name', 'product', 'product name', 'สินค้า', 'ชื่อสินค้า'], 1),
      image: find(['image', 'image url', 'รูป', 'รูปภาพ'], 2),
      price: find(['price', 'full price', 'ราคา', 'ราคาเต็ม'], 3),
      deposit: find(['deposit', 'มัดจำ'], 4),
      remaining: find(['remaining', 'stock', 'คงเหลือ', 'จำนวนคงเหลือ'], 5),
      status: find(['status', 'สถานะ'], 6),
      yuan: find(['yuan', 'price yuan', 'หยวน', 'ราคาหยวน'], 7),
      options: find(['options', 'option', 'ตัวเลือก'], 8)
    };
    var out = [], seen = {};
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i], name = cell(row, c.name);
      if (!name) continue;
      var code = cell(row, c.code) || ('legacy-' + (i + 1));
      if (seen[code]) throw new Error('Products แถว ' + (i + 1) + ': รหัสสินค้าซ้ำ ' + code);
      seen[code] = true;
      out.push({
        code: code, name: name, image: cell(row, c.image),
        price: legacyNumber(cell(row, c.price), 'Products แถว ' + (i + 1), false),
        deposit: legacyNumber(cell(row, c.deposit), 'Products แถว ' + (i + 1), false),
        remaining: legacyNumber(cell(row, c.remaining), 'Products แถว ' + (i + 1), true),
        status: cell(row, c.status) || 'Open',
        yuan: legacyNumber(cell(row, c.yuan), 'Products แถว ' + (i + 1), false),
        options: cell(row, c.options)
      });
    }
    return out;
  }

  function legacyOrders(rows) {
    if (!rows.length) return [];
    var find = columnFinder(rows[0]);
    var c = {
      timestamp: find(['timestamp', 'date', 'วันที่', 'วันเวลา'], 0),
      customer: find(['customer', 'customer name', 'ลูกค้า', 'ชื่อลูกค้า'], 1),
      product: find(['product', 'product name', 'สินค้า', 'ชื่อสินค้า'], 2),
      qty: find(['qty', 'quantity', 'จำนวน'], 3),
      payType: find(['pay type', 'payment type', 'ประเภทการชำระ', 'ประเภท'], 4),
      price: find(['price', 'ราคา'], 5), total: find(['total', 'รวม'], 6),
      yuan: find(['yuan', 'หยวน'], 7), totalYuan: find(['total yuan', 'รวมหยวน'], 8),
      fullPrice: find(['full price', 'ราคาเต็ม'], 9), totalFull: find(['total full', 'รวมราคาเต็ม'], 10),
      remark: find(['remark', 'phone', 'หมายเหตุ', 'เบอร์', 'เบอร์โทร'], 11)
    };
    var out = [];
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i], customer = cell(row, c.customer), product = cell(row, c.product);
      if (!customer && !product) continue;
      var imported = {
        customer: customer, product: product,
        qty: legacyNumber(cell(row, c.qty) || '1', 'Orders แถว ' + (i + 1), false),
        pay_type: cell(row, c.payType) || 'Full Price',
        price: legacyNumber(cell(row, c.price), 'Orders แถว ' + (i + 1), false),
        total: legacyNumber(cell(row, c.total), 'Orders แถว ' + (i + 1), false),
        yuan: legacyNumber(cell(row, c.yuan), 'Orders แถว ' + (i + 1), false),
        total_yuan: legacyNumber(cell(row, c.totalYuan), 'Orders แถว ' + (i + 1), false),
        full_price: legacyNumber(cell(row, c.fullPrice), 'Orders แถว ' + (i + 1), false),
        total_full: legacyNumber(cell(row, c.totalFull), 'Orders แถว ' + (i + 1), false),
        remark: cell(row, c.remark)
      };
      var created = legacyDate(cell(row, c.timestamp));
      if (created) imported.created_at = created;
      out.push(imported);
    }
    return out;
  }

  // New display order without a schema change: the rows swap their own seq
  // numbers (seq only decides the order lists/products are shown in)
  async function reorderRows(table, ids) {
    if (!ids.length || ids.some(function (id) { return !id; })) throw new Error('ข้อมูลไม่ตรงกับหน้าจอ กรุณารีเฟรชแล้วลองใหม่');
    var r = await sb.from(table).select('id,seq').in('id', ids);
    if (r.error) throw r.error;
    if ((r.data || []).length !== ids.length) throw new Error('ข้อมูลไม่ตรงกับหน้าจอ กรุณารีเฟรชแล้วลองใหม่');
    var cur = {};
    r.data.forEach(function (x) { cur[x.id] = Number(x.seq); });
    var seqs = r.data.map(function (x) { return Number(x.seq); }).sort(function (a, b) { return a - b; });
    var jobs = [];
    ids.forEach(function (id, i) {
      if (cur[id] !== seqs[i]) jobs.push(sb.from(table).update({ seq: seqs[i] }).eq('id', id));
    });
    var res = await Promise.all(jobs);
    res.forEach(function (x) { if (x.error) throw x.error; });
    return jobs.length;
  }

  function requireSb() { if (!sb) throw new Error(NOT_CONFIGURED_MSG); }

  // "admin" → "admin@orderhub.local"; real e-mail addresses pass through
  function toAdminEmail(username) {
    username = String(username || '').trim().toLowerCase();
    if (username && username.indexOf('@') === -1) {
      username += (window.ADMIN_USERNAME_DOMAIN || '@orderhub.local');
    }
    return username;
  }

  // Profile rules, shared with the profile window (window.KagaProfileRules) and
  // scripts/check-profile.mjs. name → trimmed 1–30 characters or null.
  // user_metadata can be set by its owner through the API directly, so pages
  // re-check what they read too (profileOf) rather than trust it.
  var PROFILE_RULES = {
    // Letters as people see them: a Thai letter with its vowel/tone marks counts once
    count: function (s) {
      s = String(s || '');
      if (typeof Intl !== 'undefined' && Intl.Segmenter) return Array.from(new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)).length;
      return Array.from(s).length;
    },
    name: function (v) {
      var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
      var n = PROFILE_RULES.count(s);
      return n >= 1 && n <= 30 && s.length <= 120 ? s : null;
    },
    avatar: function (u) { return /^https:\/\/res\.cloudinary\.com\/[a-z0-9_-]+\/image\/upload\/[^\s"'<>()\\]+$/i.test(String(u || '')); }
  };
  window.KagaProfileRules = PROFILE_RULES;

  // ตั้งค่าร้าน — app_settings 'shop'. Every field: type + default; the defaults are
  // what the shop looks like today, so an empty record changes nothing. clean() keeps
  // only known fields of the right type, so nothing else can be saved or shown.
  // Shared with the admin page (window.KagaShopRules) and scripts/check-shop-settings.mjs.
  // Public to customers through public_shop_settings(), except PRIVATE fields.
  var SHOP_RULES = (function () {
    var COLOR = /^#[0-9a-f]{6}$/i;
    // a picture: Cloudinary upload, or one of the site's own files (img/...)
    var PIC = /^(https:\/\/res\.cloudinary\.com\/[a-z0-9_-]+\/image\/upload\/[^\s"'<>()\\]+|img\/[a-z0-9._-]+(\?v=[a-z0-9]+)?)$/i;
    var LINK = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>\\]*)?$/i;
    function text(v, max, lines) {
      var s = String(v == null ? '' : v).replace(/\r\n?/g, '\n');
      s = lines ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
      s = s.replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, '').trim();
      return PROFILE_RULES.count(s) <= max && s.length <= max * 4 ? s : null;
    }
    // text up to max letters; need = can't be left empty
    var T = function (d, max, lines, need) { return { d: d, ok: function (v) { v = text(v, max, lines); return need && !v ? null : v; } }; };
    var B = function (d) { return { d: d, ok: function (v) { return typeof v === 'boolean' ? v : null; } }; };
    var C = function (d) { return { d: d, ok: function (v) { return COLOR.test(String(v)) ? String(v).toUpperCase() : null; } }; };
    var E = function (d, of) { return { d: d, ok: function (v) { return of.indexOf(v) >= 0 ? v : null; } }; };
    var R = function (d, re) { return { d: d, ok: function (v) { v = String(v == null ? '' : v).trim(); return v === '' || re.test(v) ? v : null; } }; };
    // a picture field: empty = back to the shop's own default picture
    var P = function (d) { return { d: d, ok: function (v) { v = String(v == null ? '' : v).trim(); return v === '' ? d : PIC.test(v) ? v : null; } }; };
    var N = function (d, lo, hi) { return { d: d, ok: function (v) { return typeof v === 'number' && v >= lo && v <= hi ? Math.round(v) : null; } }; };
    var TAB_IDS = ['pay', 'arrive', 'balance', 'ship', 'done'];
    var TABS = {
      d: [
        { id: 'pay', show: true, label: 'รอชำระเงิน', empty: 'ไม่มีรายการที่รอชำระเงิน' },
        { id: 'arrive', show: true, label: 'รอสินค้าถึงไทย', empty: 'ไม่มีรายการที่รอสินค้าถึงไทย' },
        { id: 'balance', show: true, label: 'ชำระส่วนที่เหลือ / ค่าส่ง', empty: 'ยังไม่มีบิลค่าส่ง — ร้านจะสรุปยอดให้เมื่อสินค้าถึงไทย' },
        { id: 'ship', show: true, label: 'กำลังจัดส่ง', empty: 'ไม่มีพัสดุที่กำลังเดินทาง' },
        { id: 'done', show: true, label: 'สำเร็จแล้ว', empty: 'ยังไม่มีรายการที่ส่งถึงแล้ว' }
      ],
      // every tab once, in the chosen order; at least one shown
      ok: function (v) {
        if (!Array.isArray(v) || v.length !== TAB_IDS.length) return null;
        var seen = {}, out = [];
        for (var i = 0; i < v.length; i++) {
          var t = v[i] || {}, label = text(t.label, 30), empty = text(t.empty, 120);
          if (TAB_IDS.indexOf(t.id) < 0 || seen[t.id] || typeof t.show !== 'boolean' || !label || empty === null) return null;
          seen[t.id] = 1; out.push({ id: t.id, show: t.show, label: label, empty: empty });
        }
        return out.some(function (t) { return t.show; }) ? out : null;
      }
    };
    var SPEC = {
      info: {
        name: T('Kagayaku Shop', 40, false, true), shortName: T('Order Hub', 12, false, true), tagline: T('', 80),
        logo: P('img/logo-256.webp'), icon: P('img/logo-512.png'),
        line: R('', LINK), facebook: R('', LINK), instagram: R('', LINK), tiktok: R('', LINK),
        phone: R('', /^0[0-9]{8,9}$/), address: T('', 200, true)
      },
      theme: {
        preset: E('pink', ['pink', 'sky', 'mint', 'lavender', 'peach', 'mono', 'custom']), primary: C('#E4639B'), accent: C('#FF8FB8'),
        bg: C('#FFF3F8'), text: C('#4A2E3D'), radius: N(18, 0, 28),
        font: E('Noto Sans Thai', ['Noto Sans Thai', 'Prompt', 'Sarabun'])
      },
      order: {
        announceOn: B(false), announce: T('', 200, true), announceColor: C('#E4639B'),
        needPhone: B(true), cartNote: T('', 300, true), showYuan: B(false), soldOut: E('show', ['show', 'hide'])
      },
      status: { tabs: TABS, slipUpload: B(true) },
      payment: {
        bank: T('ธนาคารกสิกร', 40), accountName: T('ปิยธิดา ก.', 60), accountNo: R('094-8-44664-2', /^[0-9][0-9-]{5,19}$/),
        truemoney: R('0802927553', /^0[0-9]{9}$/), qr: P('img/pay-qr.png?v=2'),
        howTo: T('ขอบคุณลูกค้ามากนะคะที่มารับน้องๆไปอยู่ด้วย\nโอนแล้วกรุณาแจ้งสลิป พร้อมชื่อที่อยู่ เบอร์โทรศัพท์ได้เลยนะคะ\nเมื่อเสร็จแล้วกรุณาทำใจให้สบายรอน้องๆเดินทางไปหาลูกค้านะคะ', 300, true),
        depositWord: T('มัดจำ', 20, false, true)
      },
      season: {
        xmas: E('auto', ['auto', 'on', 'off']), xmasFrom: R('12-01', /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/),
        xmasTo: R('01-06', /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/), xmasIntro: B(true)
      },
      faye: {
        on: B(true), onIndex: B(false), onStatus: B(false), onAdmin: B(true), onPos: B(false),
        name: T('Faye', 20, false, true), greeting: T('', 120), size: E('m', ['s', 'm', 'l']), corner: E('br', ['br', 'bl']),
        note: T('', 500, true)
      }
    };
    var PRIVATE = { faye: ['note'] }; // never sent to customers (faye-chat reads it server-side)
    function defaults(section) {
      var o = {}, spec = SPEC[section];
      for (var k in spec) o[k] = JSON.parse(JSON.stringify(spec[k].d));
      return o;
    }
    // A section from the admin → { value } with only known, valid fields, or { error: field }
    function clean(section, v) {
      var spec = SPEC[section];
      if (!spec) return { error: section };
      v = v && typeof v === 'object' ? v : {};
      var out = {};
      for (var k in spec) {
        if (!(k in v)) { out[k] = JSON.parse(JSON.stringify(spec[k].d)); continue; }
        var c = spec[k].ok(v[k]);
        if (c === null) return { error: k };
        out[k] = c;
      }
      return { value: out };
    }
    // What a page uses: saved values over defaults, anything invalid falls back to the default
    function merged(saved) {
      var out = {};
      for (var s in SPEC) {
        var d = defaults(s), v = (saved && saved[s]) || {};
        for (var k in SPEC[s]) {
          var c = k in v ? SPEC[s][k].ok(v[k]) : null;
          if (c !== null) d[k] = c;
        }
        out[s] = d;
      }
      return out;
    }
    // ── สีและธีม: presets, and the CSS variables the pages use, made from 4 colours ──
    var PRESETS = {
      pink: { label: 'ชมพู (ค่าเริ่มต้น)', primary: '#E4639B', accent: '#FF8FB8', bg: '#FFF3F8', text: '#4A2E3D' },
      sky: { label: 'ฟ้า', primary: '#2F80D0', accent: '#7CC4FF', bg: '#F2F8FF', text: '#1F3247' },
      mint: { label: 'มิ้นต์', primary: '#17876A', accent: '#5CD6B0', bg: '#F0FAF6', text: '#1D3A31' },
      lavender: { label: 'ลาเวนเดอร์', primary: '#8257CC', accent: '#B79CF2', bg: '#F6F2FE', text: '#33284A' },
      peach: { label: 'พีช', primary: '#D0592B', accent: '#FFB08A', bg: '#FFF5F0', text: '#4A3028' },
      mono: { label: 'ขาวดำ', primary: '#333333', accent: '#888888', bg: '#F7F7F7', text: '#1A1A1A' }
    };
    function rgb(c) { return [1, 3, 5].map(function (i) { return parseInt(c.slice(i, i + 2), 16); }); }
    function mix(a, b, t) {
      var x = rgb(a), y = rgb(b);
      return '#' + x.map(function (v, i) { var n = Math.round(v + (y[i] - v) * t).toString(16); return n.length < 2 ? '0' + n : n; }).join('').toUpperCase();
    }
    // WCAG contrast ratio (1–21): text needs 4.5, white on a button 3 (large bold text)
    function contrast(a, b) {
      var L = function (c) { var v = rgb(c).map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      var p = L(a), q = L(b);
      return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
    }
    // → { vars (every page), shopVars (customer pages: roundness, font), font }; empty = today's look.
    // all = make every variable even where it matches today (the admin's preview)
    function themeVars(t, all) {
      var d = all ? {} : defaults('theme'), out = { vars: {}, shopVars: {}, font: '' };
      if (t.primary !== d.primary || t.accent !== d.accent || t.bg !== d.bg || t.text !== d.text) {
        var p = t.primary, dark = mix(p, '#000000', 0.13), a = function (c, o) { return 'rgba(' + rgb(c).join(', ') + ', ' + o + ')'; };
        out.vars = {
          '--primary': p, '--primary-light': mix(p, '#FFFFFF', 0.86), '--primary-dark': dark,
          '--primary-hi': mix(p, '#FFFFFF', 0.2), '--primary-lo': mix(p, '#000000', 0.06),
          '--primary-rgb': rgb(p).join(', '), '--primary-dark-rgb': rgb(dark).join(', '),
          '--accent': t.accent, '--bg': t.bg, '--surface-2': mix(t.bg, '#FFFFFF', 0.5),
          '--text': t.text, '--text-2': mix(t.text, t.bg, 0.35), '--text-3': mix(t.text, t.bg, 0.58),
          '--border': mix(p, t.bg, 0.84), '--border-strong': mix(p, t.bg, 0.72),
          '--shadow-sm': '0 4px 14px ' + a(p, 0.1), '--shadow-md': '0 12px 30px ' + a(p, 0.18),
          '--pink-grad': 'linear-gradient(135deg, ' + mix(p, '#FFFFFF', 0.2) + ' 0%, ' + p + ' 55%, ' + mix(p, '#000000', 0.06) + ' 100%)',
          // the Christmas decorations (css/theme-xmas.css): card tint, badge stripe, glow of the lights
          '--xmas-card': mix(p, '#FFFFFF', 0.97), '--xmas-stripe': mix(p, '#FFFFFF', 0.2), '--xmas-glow': rgb(mix(p, '#FFFFFF', 0.4)).join(', ')
        };
      }
      if (t.radius !== d.radius) out.shopVars = { '--radius-sm': Math.round(t.radius * 2 / 3) + 'px', '--radius-md': t.radius + 'px', '--radius-lg': Math.round(t.radius * 13 / 9) + 'px' };
      if (t.font !== d.font) { out.shopVars['--font'] = "'" + t.font + "', 'Sora', sans-serif"; out.font = t.font; }
      return out;
    }
    // Warnings for the colours card (Thai, shown under the colours)
    function themeWarnings(t) {
      var w = [];
      if (contrast(t.text, t.bg) < 4.5) w.push('สีตัวอักษรกับสีพื้นหลังใกล้กันเกินไป อ่านยาก (ควรต่างกันอย่างน้อย 4.5 เท่า ตอนนี้ ' + contrast(t.text, t.bg).toFixed(1) + ')');
      if (contrast('#FFFFFF', t.primary) < 3) w.push('ตัวอักษรสีขาวบนปุ่มสีหลักอ่านยาก (ควรต่างกันอย่างน้อย 3 เท่า ตอนนี้ ' + contrast('#FFFFFF', t.primary).toFixed(1) + ') ลองใช้สีหลักที่เข้มขึ้น');
      return w;
    }
    return { SPEC: SPEC, PRIVATE: PRIVATE, sections: Object.keys(SPEC), defaults: defaults, clean: clean, merged: merged,
      PRESETS: PRESETS, themeVars: themeVars, themeWarnings: themeWarnings, contrast: contrast, mix: mix };
  })();
  window.KagaShopRules = SHOP_RULES;

  // Each page: the cached copy now (the inline <head> script already applied its
  // colours before first paint), then the server's copy; 'kaga-shop' fires on change.
  var SHOP_CACHE = 'kaga-shop';
  function shopCache() { try { return JSON.parse(localStorage.getItem(SHOP_CACHE) || '{}') || {}; } catch (e) { return {}; } }
  window.KagaShop = SHOP_RULES.merged(shopCache().s);
  async function refreshShop() {
    if (!sb) return window.KagaShop;
    var r = await sb.rpc('public_shop_settings');
    if (r.error) throw new Error(r.error.message);
    var pub = r.data && typeof r.data === 'object' ? r.data : {};
    if (JSON.stringify(shopCache().s || {}) === JSON.stringify(pub)) return window.KagaShop;
    window.KagaShop = SHOP_RULES.merged(pub);
    var cache = Object.assign({ s: pub }, SHOP_RULES.themeVars(window.KagaShop.theme));
    try { localStorage.setItem(SHOP_CACHE, JSON.stringify(cache)); } catch (e) { /* private mode: no cache */ }
    if (window.KagaShopPaint) window.KagaShopPaint(cache); // the <head> script's painter: colours now, not next visit
    applyShop(window.KagaShop);
    document.dispatchEvent(new CustomEvent('kaga-shop', { detail: window.KagaShop }));
    return window.KagaShop;
  }

  // ข้อมูลร้าน on the page: elements marked data-shop-text (name / shortName / tagline),
  // data-shop-img (logo), data-shop-contacts; the tab title, icons and home-screen app.
  // Text goes in as text only. With nothing saved this leaves the page as it is.
  function applyShop(s) {
    if (typeof document === 'undefined' || !document.documentElement) return; // (loaded by the scripts/ checks)
    var D = SHOP_RULES.merged({}), info = s.info, de = document.documentElement;
    var all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
    var square = function (u, n) { return /^https:\/\/res\.cloudinary\.com\//.test(u) ? u.replace('/image/upload/', '/image/upload/c_fill,w_' + n + ',h_' + n + ',f_png/') : u; };
    if (!de.hasAttribute('data-title0')) de.setAttribute('data-title0', document.title);
    document.title = de.getAttribute('data-title0').split(D.info.name).join(info.name).split(D.info.shortName).join(info.shortName);
    // data-shop-text="name" = info.name; "order.cartNote" = another section's field
    all('[data-shop-text]').forEach(function (el) {
      var k = el.getAttribute('data-shop-text').split('.'), v = (k.length > 1 ? s[k[0]][k[1]] : info[k[0]]) || '';
      if (el.textContent !== v) el.textContent = v;
      el.hidden = !v;
    });
    all('img[data-shop-img]').forEach(function (img) {
      var u = info.logo === D.info.logo ? D.info.logo : window.cdnThumb(info.logo, 256);
      if (img.getAttribute('src') !== u) img.setAttribute('src', u);
      if (img.alt) img.alt = info.name;
    });
    all('[data-shop-contacts]').forEach(function (box) {
      box.textContent = '';
      [['line', 'LINE'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['phone', 'โทร ' + info.phone]].forEach(function (c) {
        if (!info[c[0]]) return;
        var a = document.createElement('a');
        a.className = 'shop-contact'; a.textContent = c[1];
        a.href = c[0] === 'phone' ? 'tel:' + info.phone : info[c[0]];
        if (c[0] !== 'phone') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        box.appendChild(a);
      });
      box.hidden = !box.children.length;
    });
    // การชำระเงิน: data-shop-pay="{bank}: {accountNo}" (hidden when a field in it is empty),
    // copy buttons, the QR picture and its download link, the instructions
    var pay = s.payment, fill = function (t) { var gap = false; var out = t.replace(/\{(\w+)\}/g, function (m, k) { if (!pay[k]) gap = true; return pay[k] || ''; }); return gap ? '' : out; };
    all('[data-shop-pay]').forEach(function (el) { var v = fill(el.getAttribute('data-shop-pay')); if (el.textContent !== v) el.textContent = v; el.hidden = !v; });
    all('[data-shop-pay-copy]').forEach(function (b) {
      var k = b.getAttribute('data-shop-pay-copy'), v = pay[k] || '';
      var shown = k === 'truemoney' && /^0\d{9}$/.test(v) ? v.slice(0, 3) + '-' + v.slice(3, 6) + '-' + v.slice(6) : v;
      b.textContent = (k === 'truemoney' ? 'TrueMoney' : pay.bank) + ' ';
      b.appendChild(document.createElement('b')).textContent = shown;
      b.setAttribute('data-copy', v.replace(/\D/g, ''));
      b.hidden = !v;
    });
    var qr = pay.qr === D.payment.qr ? D.payment.qr : window.cdnThumb(pay.qr, 900);
    all('img[data-shop-qr]').forEach(function (img) { if (img.getAttribute('src') !== qr) img.setAttribute('src', qr); });
    all('a[data-shop-qr]').forEach(function (a) { a.setAttribute('href', pay.qr); });
    all('[data-shop-howto]').forEach(function (box) {
      if (pay.howTo === D.payment.howTo && !box.hasAttribute('data-shop-done')) return; // today's lines are in the page already
      box.setAttribute('data-shop-done', '');
      box.textContent = '';
      pay.howTo.split('\n').forEach(function (t) { if (t.trim()) box.appendChild(document.createElement('p')).textContent = t; });
    });
    all('[data-shop-dep]').forEach(function (el) { el.textContent = pay.depositWord; });
    // หน้าสั่งซื้อ: the announcement bar, in its colour with readable text
    all('[data-shop-announce]').forEach(function (bar) {
      var o = s.order;
      bar.hidden = !(o.announceOn && o.announce);
      bar.textContent = o.announce;
      bar.style.background = o.announceColor;
      bar.style.color = SHOP_RULES.contrast('#FFFFFF', o.announceColor) >= 3 ? '#FFFFFF' : '#2A1F25';
    });
    var meta = function (name, v) { var m = document.querySelector('meta[name="' + name + '"]'); if (m && v) m.setAttribute('content', v); };
    if (s.theme.primary !== D.theme.primary) meta('theme-color', s.theme.primary);
    if (info.shortName !== D.info.shortName) meta('apple-mobile-web-app-title', info.shortName);
    if (info.icon !== D.info.icon) {
      all('link[rel="icon"]').forEach(function (l) { l.href = square(info.icon, 64); });
      all('link[rel="apple-touch-icon"]').forEach(function (l) { l.href = square(info.icon, 180); });
    }
    // The home-screen app (admin / POS): made here when anything in it differs from admin.webmanifest
    var man = document.querySelector('link[rel="manifest"]');
    if (man && (info.name !== D.info.name || info.shortName !== D.info.shortName || info.icon !== D.info.icon || s.theme.primary !== D.theme.primary || s.theme.bg !== D.theme.bg)) {
      var abs = function (u) { return new URL(u, location.href).href; };
      man.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify({
        id: abs('admin.html'), name: info.shortName + ' Admin', short_name: info.shortName, description: 'จัดการระบบสั่งซื้อ ' + info.name,
        lang: 'th', start_url: abs('admin.html'), scope: abs('./'), display: 'standalone',
        background_color: s.theme.bg, theme_color: s.theme.primary,
        icons: [192, 512].map(function (n) { return { src: abs(info.icon === D.info.icon ? 'img/logo-' + n + '.png' : square(info.icon, n)), sizes: n + 'x' + n, type: 'image/png' }; })
      }));
    }
  }
  // The cached settings right away (this script runs at the end of <body>), then the server's
  applyShop(window.KagaShop);
  // Before the migration is run the call fails: the pages just keep today's look
  if (sb) refreshShop().catch(function () {});
  function profileOf(u) {
    var m = (u && u.user_metadata) || {};
    var email = String((u && u.email) || '');
    var d = window.ADMIN_USERNAME_DOMAIN || '@orderhub.local';
    return {
      email: email,
      username: email.slice(-d.length) === d ? email.slice(0, -d.length) : email,
      displayName: PROFILE_RULES.name(m.display_name) || '',
      avatarUrl: PROFILE_RULES.avatar(m.avatar_url) ? m.avatar_url : ''
    };
  }

  async function getSession() {
    if (!sb) return null;
    var r = await sb.auth.getSession();
    return (r && r.data && r.data.session) || null;
  }

  // Admin functions return the same JSON error string the old
  // backend produced when not authorised.
  async function requireAdmin() {
    var s = await getSession();
    if (!s) throw { __json: err('Unauthorised — กรุณาเข้าสู่ระบบใหม่') };
    if (!_adminVerified) {
      var check = await sb.rpc('is_admin');
      if (check.error || check.data !== true) {
        throw { __json: err('Forbidden — บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ') };
      }
      _adminVerified = true;
    }
    return s;
  }

  // Which pages this login may use: 'admin' (everything), 'pos' (POS only) or null.
  // Before supabase/migrations/2026-11-22-staff-roles.sql is run, only admins exist.
  var _myRole;
  async function myRole() {
    if (_myRole !== undefined) return _myRole;
    var r = await sb.rpc('my_role');
    if (r.error) {
      var a = await sb.rpc('is_admin');
      _myRole = !a.error && a.data === true ? 'admin' : null;
    } else _myRole = r.data || null;
    if (_myRole === 'admin') _adminVerified = true;
    return _myRole;
  }
  // POS calls: admins and POS staff
  async function requireStaff() {
    var s = await getSession();
    if (!s) throw { __json: err('Unauthorised — กรุณาเข้าสู่ระบบใหม่') };
    var role = await myRole();
    if (role !== 'admin' && role !== 'pos') throw { __json: err('Forbidden — บัญชีนี้ไม่มีสิทธิ์ใช้งาน POS') };
    return s;
  }

  // rowIndex ↔ database-id maps (the old sheet UI addresses rows by
  // sheet row number; we fabricate stable indexes per fetch)
  var _listRowMap = {};              // rowIndex -> order_lists.id
  var _prodRowMap = {};              // listId -> { rowIndex -> products.id }
  var _orderRowMap = {};             // listId -> { rowIndex(seq) -> orders.id }
  var _stockRowMap = {};             // rowIndex -> stock_items.id

  function listIdFromRow(rowIndex) { return _listRowMap[rowIndex] || null; }

  // admin_remove_orders (supabase/migrations/2026-11-15-gifts-every-edit-orders.sql); before that file is run, a plain delete as before
  async function removeOrders(ids) {
    var r = await sb.rpc('admin_remove_orders', { p_ids: ids, p_restock: true });
    if (r.error && r.error.code === 'PGRST202') {
      var d = await sb.from('orders').delete().in('id', ids).select('id');
      if (d.error) return err(d.error.message);
      return ok({ deleted: (d.data || []).length, restocked: false });
    }
    if (r.error) return err(r.error.message);
    if (!r.data || r.data.status !== 'Success') return err((r.data && r.data.message) || 'ลบไม่สำเร็จ');
    return ok({ deleted: r.data.deleted, restocked: true });
  }

  // Free-gift rules of a list, cleaned for the UI (submit_order re-checks them)
  function giftRulesOf(row) {
    return (Array.isArray(row && row.gift_rules) ? row.gift_rules : []).filter(function (g) {
      return g && String(g.name || '').trim() && isFinite(Number(g.min));
    }).map(function (g) {
      return {
        id: String(g.id || ''), name: String(g.name).trim(), min: Number(g.min),
        currency: g.currency === 'CNY' ? 'CNY' : 'THB',
        stock: g.stock === null || g.stock === undefined || g.stock === '' ? null : Math.max(0, Math.floor(Number(g.stock)) || 0),
        every: g.every === true // one gift per every `min` spent, not just one
      };
    });
  }

  async function fetchLists() {
    // '*' (not a column list) so the optional gift_rules / gift_mode columns are
    // picked up once schema.sql has been run, and nothing breaks before that
    var r = await sb.from('order_lists')
      .select('*')
      .order('seq', { ascending: true });
    if (r.error) throw r.error;
    return r.data || [];
  }

  // listId → photo of its first product (screen order), used as the list's cover.
  // list_covers() (2026-10-31-iship.sql) also covers closed lists, whose products
  // customers can't read. all: admins also read the products themselves, which
  // adds hidden lists. Paged: one request returns at most 1000 rows.
  // The round's own cover picture (set in its edit form), if it has a real one
  function ownCover(row) {
    var img = String(row.image || '').trim();
    return /^https?:\/\//.test(img) ? img : '';
  }
  async function firstProductImages(all) {
    var first = {};
    var c = await sb.rpc('list_covers');
    if (!c.error && c.data) Object.keys(c.data).forEach(function (k) { first[k] = c.data[k]; });
    if (!c.error && !all) return first;
    for (var from = 0; ; from += 1000) {
      var r = await sb.from('products').select('list_id,image').neq('image', '')
        .order('seq', { ascending: true }).range(from, from + 999);
      if (r.error) return first; // covers are cosmetic: fall back to the lists' own images
      (r.data || []).forEach(function (p) { if (!first[p.list_id] && /^https?:\/\//.test(p.image)) first[p.list_id] = p.image; });
      if (!r.data || r.data.length < 1000) return first;
    }
  }

  async function fetchProducts(listId) {
    var r = await sb.from('products')
      // `*` keeps this client compatible while the optional option_details
      // migration is being rolled out. Older databases simply omit it.
      .select('*')
      .eq('list_id', listId)
      .order('seq', { ascending: true });
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function fetchOrders(listId) {
    var r = await sb.from('orders')
      // `*` keeps this working before the shipped_at/tracking migration runs
      .select('*')
      .eq('list_id', listId)
      .order('seq', { ascending: true });
    if (r.error) throw r.error;
    return r.data || [];
  }

  // Customer slips without the photo. Empty before the payments migration.
  async function fetchPayments(listId) {
    var cols = 'id,list_id,customer,amount,paid_at,bank_ref,address,created_at,has_slip';
    function query(c) {
      var q = sb.from('payments').select(c).order('created_at', { ascending: false });
      return listId ? q.eq('list_id', listId) : q;
    }
    var r = await query(cols + ',delivery_id,kind,unchecked');
    // unchecked comes from 2026-12-13-unchecked-slips.sql
    if (r.error && /unchecked/.test(String(r.error.message || ''))) r = await query(cols + ',delivery_id,kind');
    // Delivery-bill columns come from 2026-10-29c-delivery-bills.sql
    if (r.error && /delivery_id|kind/.test(String(r.error.message || ''))) r = await query(cols);
    if (r.error) { console.warn('[api] payments:', r.error.message); return []; }
    return (r.data || []).map(function (p) {
      return { id: p.id, listId: p.list_id, customer: p.customer, amount: num(p.amount), paidAt: p.paid_at || '',
        bankRef: p.bank_ref || '', address: p.address || '', createdAt: p.created_at, hasSlip: !!p.has_slip,
        deliveryId: p.delivery_id || '', kind: p.kind || '', unchecked: !!p.unchecked };
    });
  }

  async function invokeCloudinary(action, payload) {
    var r = await sb.functions.invoke('cloudinary', { body: Object.assign({ action: action }, payload || {}) });
    if (r.error) {
      var st = r.error.context && r.error.context.status;
      if (st === 404) return err('ยังไม่ได้ deploy ฟังก์ชัน cloudinary');
      return err('Cloudinary ไม่ตอบ' + (st ? ' (' + st + ')' : '') + ' — ลองใหม่อีกครั้ง');
    }
    var d = r.data || {};
    return d.error ? err(d.error) : ok(d);
  }
  // Photo URLs of stock items and their options, read before they're deleted
  async function stockPhotos(ids) {
    var out = [];
    for (var i = 0; i < ids.length; i += 100) {
      // Only real ids go into the filter text (it is built as a string)
      var list = ids.slice(i, i + 100).filter(function (x) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(x)); }).join(',');
      if (!list) continue;
      var r = await sb.from('stock_items').select('image').or('id.in.(' + list + '),parent_id.in.(' + list + ')');
      (r.data || []).forEach(function (x) { if (x.image) out.push(x.image); });
    }
    return out;
  }
  // After a delete: removes those photos from Cloudinary unless something still
  // shows them. Never fails the delete itself; the result only says what happened.
  async function cleanupPhotos(urls) {
    if (!urls.length) return { deleted: 0 };
    try {
      var res = await invokeCloudinary('cleanup', { urls: urls });
      return res.status === 'Success' ? res : { deleted: 0, error: res.message };
    } catch (e) { return { deleted: 0, error: String(e.message || e) }; }
  }

  function mapOrder(r) {
    return {
      rowIndex: r.seq,
      timestamp: r.created_at || '',
      customer: r.customer || '',
      product: r.product || '',
      qty: num(r.qty),
      payType: r.pay_type || '',
      price: num(r.price),
      total: num(r.total),
      yuan: num(r.yuan),
      totalYuan: num(r.total_yuan),
      fullPrice: num(r.full_price),
      totalFull: num(r.total_full),
      remark: r.remark || '',
      billNo: Number(r.bill_no) || 1,   // gift count / bill (2026-11-22c-gift-bills.sql)
      checkoutId: r.checkout_id || '',  // groups the items of one checkout
      id: r.id,
      listId: r.list_id || '',
      status: r.status || '',           // '' waiting · 'ยกเลิก' · custom label
      shippedAt: r.shipped_at || '',
      tracking: r.tracking || '',
      deliveryId: r.delivery_id || '', // delivery bill (arrived items grouped for one fee)
      courier: r.courier || '',         // iShip courier code of the parcel
      adminNote: r.admin_note || ''     // admin's own note (2026-12-07b-order-admin-note.sql)
    };
  }

  // ── Option-aware stock return, shared by the single / bulk / clear-list
  // paths. Single products credit their linked warehouse row; option
  // products give each option's unsold units back to the matching
  // warehouse CHILD row (matched by barcode, then name). Options with no
  // matching child are left untouched so their counts are never lost.
  // Pieces on the shelf already spoken for, by warehouse row id: what rounds still
  // offer + what is sold and not yet shipped (supabase: admin_stock_reserved)
  async function stockReserved() {
    var r = await sb.rpc('admin_stock_reserved');
    if (r.error) throw { __json: err('ยังไม่ได้รันไฟล์ supabase/migrations/2026-11-16b-ship-stock.sql ใน SQL Editor (' + r.error.message + ')') };
    return r.data || {};
  }
  async function performStockReturn(prods) {
    var singles = [], optionProds = [];
    (prods || []).forEach(function (p) {
      if (!p.source_stock_item_id) return;
      var det = Array.isArray(p.option_details) ? p.option_details : [];
      if (det.length) {
        if (det.some(function (o) { return Number(o.remaining) > 0; })) optionProds.push(p);
      } else if (p.remaining !== null && p.remaining !== undefined && Number(p.remaining) > 0) {
        singles.push(p);
      }
    });
    if (!singles.length && !optionProds.length) return { returned: 0, count: 0 };

    // Load the warehouse rows involved: parents for singles, children for options
    var stockById = {}, kidsByParent = {};
    var parentIds = singles.map(function (p) { return p.source_stock_item_id; });
    if (parentIds.length) {
      var sr = await sb.from('stock_items').select('id,stock').in('id', parentIds);
      if (sr.error) throw { __json: err(sr.error.message) };
      (sr.data || []).forEach(function (s) { stockById[s.id] = s; });
    }
    var srcIds = optionProds.map(function (p) { return p.source_stock_item_id; });
    if (srcIds.length) {
      var kr = await sb.from('stock_items').select('id,parent_id,code,name,stock').in('parent_id', srcIds);
      if (kr.error) throw { __json: err(kr.error.message) };
      (kr.data || []).forEach(function (k) {
        stockById[k.id] = k;
        (kidsByParent[k.parent_id] = kidsByParent[k.parent_id] || []).push(k);
      });
    }
    function matchChild(kids, opt) {
      var code = String(opt.code || '').trim().toLowerCase();
      var name = String(opt.name || '').trim().toLowerCase();
      var hit = null;
      if (code) hit = kids.find(function (k) { return String(k.code || '').trim().toLowerCase() === code; });
      if (!hit && name) hit = kids.find(function (k) { return String(k.name || '').trim().toLowerCase() === name; });
      return hit || null;
    }

    // Work out every credit BEFORE touching the list, so an option that
    // cannot be matched keeps its count instead of being zeroed into thin air
    var addById = {}, total = 0, count = 0;
    var singleIds = [], optionPatches = []; // {id, remaining, option_details}
    singles.forEach(function (p) {
      var q = Number(p.remaining);
      addById[p.source_stock_item_id] = (addById[p.source_stock_item_id] || 0) + q;
      total += q; count++;
      singleIds.push(p.id);
    });
    optionProds.forEach(function (p) {
      var kids = kidsByParent[p.source_stock_item_id] || [];
      var matchedAny = false, hasUnlimited = false, leftover = 0;
      var newDet = p.option_details.map(function (o) {
        var c = {};
        Object.keys(o).forEach(function (k2) { c[k2] = o[k2]; });
        var q = Number(o.remaining);
        if (o.remaining === null || o.remaining === undefined) { hasUnlimited = true; return c; }
        if (q > 0) {
          var child = matchChild(kids, o);
          if (child) {
            addById[child.id] = (addById[child.id] || 0) + q;
            total += q; matchedAny = true;
            c.remaining = 0;
            return c;
          }
          leftover += q; // unmatched — keep its count in the list
        }
        return c;
      });
      if (matchedAny) {
        count++;
        optionPatches.push({ id: p.id, remaining: hasUnlimited ? null : leftover, option_details: newDet });
      }
    });
    if (!count) return { returned: 0, count: 0 };

    // Zero the list stock first so a mid-way failure can only
    // under-count the warehouse, never double-count sellable stock
    if (singleIds.length) {
      var z = await sb.from('products').update({ remaining: 0 }).in('id', singleIds);
      if (z.error) throw { __json: err(z.error.message) };
    }
    for (var i = 0; i < optionPatches.length; i++) {
      var op = optionPatches[i];
      var zo = await sb.from('products')
        .update({ remaining: op.remaining, option_details: op.option_details })
        .eq('id', op.id);
      if (zo.error) throw { __json: err(zo.error.message) };
    }

    // The warehouse count is what is on the shelf (it only goes down when an order
    // ships), so giving pieces back just frees them: zeroing the list stock is all
    return { returned: total, count: count };
  }

  // ════════════════════════════════════════════════════════════
  // API — one function per old code.gs server function
  // ════════════════════════════════════════════════════════════
  var API = {

    // ── URLs ──────────────────────────────────────────────────
    getWebAppUrl: async function () {
      return location.origin + location.pathname.replace(/[^\/]*$/, '');
    },

    // ── Auth ──────────────────────────────────────────────────
    // Plain usernames are allowed: "admin" becomes the Supabase user
    // "admin@orderhub.local" (domain configurable in config.js)
    adminVerifyLogin: async function (username, password) {
      if (!sb) return { ok: false, message: NOT_CONFIGURED_MSG };
      username = toAdminEmail(username);
      password = String(password || '').trim();
      if (!username || !password) return { ok: false };
      var r = await sb.auth.signInWithPassword({ email: username, password: password });
      if (r.error) return { ok: false };
      _myRole = undefined;
      var role = await myRole();
      if (role !== 'admin' && role !== 'pos') {
        await sb.auth.signOut();
        return { ok: false, message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานระบบ' };
      }
      return { ok: true, role: role };
    },

    // Legacy shim kept for compatibility — reports whether a Supabase
    // session exists. Passwords are never accepted here (they used to
    // ride along in POS URLs, which is unsafe).
    adminSetSessionToken: async function () {
      if (!sb) return false;
      var s = await getSession();
      return !!s;
    },

    getAdminEmail: async function () {
      var s = await getSession();
      return (s && s.user && s.user.email) || '';
    },

    // ── My profile: picture + display name in the login's own Supabase Auth
    // user_metadata. updateUser only ever changes the signed-in user, so nobody
    // can edit someone else's. Shown with textContent / checked URLs only.
    getMyProfile: async function () {
      try {
        requireSb();
        var r = await sb.auth.getUser();
        var u = r && r.data && r.data.user;
        if (!u) return err('กรุณาเข้าสู่ระบบใหม่');
        return ok(Object.assign(profileOf(u), { role: await myRole() }));
      } catch (e) { return err(e.message || e); }
    },
    // { displayName, avatarUrl } — avatarUrl '' removes the picture. The old picture
    // goes to the Cloudinary cleanup (which skips it if anything still shows it).
    saveMyProfile: async function (p) {
      try {
        requireSb();
        p = p || {};
        var name = PROFILE_RULES.name(p.displayName);
        if (name === null) return err('ชื่อที่แสดงต้องยาว 1–30 ตัวอักษร');
        var pic = String(p.avatarUrl || '');
        if (pic && !PROFILE_RULES.avatar(pic)) return err('ลิงก์รูปโปรไฟล์ไม่ถูกต้อง');
        var cur = await sb.auth.getUser();
        if (!cur || !cur.data || !cur.data.user) return err('กรุณาเข้าสู่ระบบใหม่');
        var old = profileOf(cur.data.user).avatarUrl;
        var r = await sb.auth.updateUser({ data: { display_name: name, avatar_url: pic } });
        if (r.error) return err(r.error.message);
        if (old && old !== pic) invokeCloudinary('avatar_cleanup', { urls: [old] }).catch(function () {});
        return ok(profileOf(r.data.user));
      } catch (e) { return err(e.message || e); }
    },
    // A square JPEG data URL (already cropped and shrunk by the page) → Cloudinary URL
    uploadMyAvatar: async function (dataUrl) {
      try {
        requireSb();
        if (!/^data:image\/(jpeg|png|webp);base64,/.test(String(dataUrl || ''))) return err('ไฟล์รูปไม่ถูกต้อง');
        if (String(dataUrl).length > 400000) return err('รูปใหญ่เกินไป');
        return await invokeCloudinary('avatar', { file: dataUrl });
      } catch (e) { return err(e.message || e); }
    },
    // The current password is checked by signing in with it first
    changeMyPassword: async function (current, next) {
      try {
        requireSb();
        next = String(next || '');
        if (next.length < 8) return err('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัว');
        if (next.length > 72) return err('รหัสผ่านยาวเกิน 72 ตัว');
        var s = await getSession();
        var email = s && s.user && s.user.email;
        if (!email) return err('กรุณาเข้าสู่ระบบใหม่');
        var chk = await sb.auth.signInWithPassword({ email: email, password: String(current || '') });
        if (chk.error) return err('รหัสผ่านปัจจุบันไม่ถูกต้อง');
        var r = await sb.auth.updateUser({ password: next });
        if (r.error) return err(/different|same/i.test(r.error.message) ? 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม' : r.error.message);
        return ok();
      } catch (e) { return err(e.message || e); }
    },

    // true for the shop owner (admin_users), false for staff logins; owner if unsure
    isShopOwner: async function () {
      try {
        var s = await getSession();
        var email = s && s.user && s.user.email;
        if (!email) return true;
        var r = await sb.from('admin_users').select('email').eq('email', email.toLowerCase()).maybeSingle();
        return r.error ? true : !!r.data;
      } catch (e) { return true; }
    },

    // ── Customer status page (public, by @name) ─────────────
    // Web orders, slips already sent, and imported old-sheet rows.
    customerLookup: async function (name) {
      try {
        requireSb();
        name = String(name || '').trim();
        if (normName(name).length < 2) return err('กรุณากรอกชื่อ @ ของคุณ');
        var r = await sb.rpc('customer_orders', { p_name: name });
        if (r.error) {
          if (r.error.code === 'PGRST202') return err('ระบบเช็คสถานะยังไม่พร้อม กรุณาติดต่อร้าน');
          return err(r.error.message);
        }
        var d = r.data || {};
        return ok({ orders: d.orders || [], payments: d.payments || [], legacy: d.legacy || [], deliveries: d.deliveries || [] });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Status page: ask the bank about a slip (verify-slip Edge Function → SlipOK).
    // { amount, date, sender } when it is a real transfer to the shop; an error with
    // code 'slip' when the slip is not acceptable, 'service' when the check can't run.
    verifySlip: async function (payload) {
      try {
        requireSb();
        var r = await sb.functions.invoke('verify-slip', { body: { payload: String(payload || '') } });
        if (r.error || !r.data) return JSON.stringify({ status: 'Error', code: 'service', message: 'ตรวจสลิปไม่ได้ในขณะนี้' });
        if (!r.data.ok) return JSON.stringify({ status: 'Error', code: r.data.code || 'slip', message: r.data.message || 'สลิปไม่ผ่านการตรวจ', ref: r.data.ref || '' });
        return ok({ amount: r.data.amount, date: r.data.date, sender: r.data.sender || '', ref: r.data.ref });
      } catch (e) { return JSON.stringify({ status: 'Error', code: 'service', message: String(e.message || e) }); }
    },

    // A slip with no bank QR the page can read (e.g. TrueMoney Wallet): SlipOK reads the picture
    verifySlipImage: async function (dataUrl) {
      try {
        requireSb();
        var r = await sb.functions.invoke('verify-slip', { body: { image: String(dataUrl || '') } });
        if (r.error || !r.data) return JSON.stringify({ status: 'Error', code: 'service', message: 'ตรวจสลิปไม่ได้ในขณะนี้' });
        if (!r.data.ok) return JSON.stringify({ status: 'Error', code: r.data.code || 'slip', message: r.data.message || 'สลิปไม่ผ่านการตรวจ', ref: r.data.ref || '' });
        return ok({ amount: r.data.amount, date: r.data.date, sender: r.data.sender || '', ref: r.data.ref });
      } catch (e) { return JSON.stringify({ status: 'Error', code: 'service', message: String(e.message || e) }); }
    },

    // Admin: SlipOK checks left in the package (verify-slip, action quota)
    adminSlipQuota: async function () {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.functions.invoke('verify-slip', { body: { action: 'quota' } });
        if (r.error || !r.data) return err('อ่านโควต้าไม่ได้ — deploy ฟังก์ชัน verify-slip ล่าสุดก่อน');
        if (!r.data.ok) return err(r.data.message || 'อ่านโควต้าไม่สำเร็จ');
        return ok({ quota: r.data.quota, overQuota: r.data.overQuota });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // What this customer already ordered in a list (¥ and full ฿), so the cart can
    // count gifts on the whole round. Zeros when unknown.
    customerListTotals: async function (sheetId, name) {
      try {
        requireSb();
        var r = await sb.rpc('customer_list_totals', { p_list_id: sheetId, p_name: String(name || '').trim() });
        var d = (!r.error && r.data) || {};
        return ok({ yuan: Number(d.yuan) || 0, full: Number(d.full) || 0 });
      } catch (e) { return ok({ yuan: 0, full: 0 }); }
    },

    // deliveryId: pay the rest + delivery fee for one bill instead of a list
    // addressParts: { name, phone, address, district, amphoe, province, zipcode }
    customerSubmitPayment: async function (name, listId, amount, paidAt, bankRef, address, slip, deliveryId, addressParts) {
      try {
        requireSb();
        var params = {
          p_name: String(name || '').trim(), p_list_id: listId || null, p_amount: Number(amount),
          p_paid_at: paidAt || null, p_bank_ref: bankRef || '', p_address: address || '', p_slip: slip
        };
        if (deliveryId) params.p_delivery_id = deliveryId;
        if (addressParts) params.p_address_parts = addressParts;
        var r = await sb.rpc('customer_submit_payment', params);
        // Database without the iShip migration: send the address as text only
        if (r.error && r.error.code === 'PGRST202' && params.p_address_parts) {
          delete params.p_address_parts;
          r = await sb.rpc('customer_submit_payment', params);
        }
        if (r.error) {
          // Duplicate bank ref racing past the check hits the unique index
          if (r.error.code === '23505') return err('สลิปนี้ถูกส่งมาแล้ว');
          return err(r.error.message);
        }
        return ok({ addressUpdated: !!(r.data && r.data.addressUpdated) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Order lists (public) ─────────────────────────────────
    // The tag dictionary for the shop's filter chips. Empty until the public-read
    // policy exists (supabase/migrations/2026-11-13-tags-shop.sql): the shop then just shows no chips.
    getTagTerms: async function () {
      try {
        requireSb();
        var r = await sb.from('tag_terms').select('kind,tag,aliases,minus');
        return ok({ terms: r.error ? [] : (r.data || []) });
      } catch (e) { return ok({ terms: [] }); }
    },

    getOrderLists: async function () {
      requireSb();
      // Both at once: the rounds and their cover pictures don't depend on each other
      var both = await Promise.all([fetchLists(), firstProductImages()]);
      var data = both[0], covers = both[1];
      var out = [];
      for (var i = 0; i < data.length; i++) {
        var row = data[i];
        if (isHidden(row.display)) continue;
        out.push({
          index: i,
          url: '',
          status: String(row.status || 'Open').trim(),
          name: String(row.name || '').trim() || 'รายการสั่งซื้อ',
          description: String(row.description || '').trim(),
          // Cover = the first product's photo; the list's own image only when no product has one
          image: ownCover(row) || covers[row.id] || PLACEHOLDER_IMG, // the round's own cover first, else its first product's photo
          sheetId: row.id,
          giftRules: giftRulesOf(row),
          giftMode: row.gift_mode === 'best' ? 'best' : 'all',
          closesAt: row.closes_at || '' // optional closing date for the card ('' = none)
        });
      }
      return out;
    },

    // ── Products (public) ────────────────────────────────────
    getProductsFromSheet: async function (sheetId) {
      try {
        requireSb();
        var data = await fetchProducts(sheetId);
        var products = data.map(function (r) {
          return {
            id: r.code,
            name: r.name,
            image: r.image ? String(r.image) : PLACEHOLDER_IMG,
            price: num(r.price),
            priceBefore: r.price_before === null || r.price_before === undefined ? null : num(r.price_before), // normal price while on discount
            deposit: num(r.deposit),
            yuan: num(r.yuan), // for the cart's free-gift progress (¥ thresholds)
            remaining: r.remaining === null || r.remaining === undefined ? null : Number(r.remaining),
            status: r.status || 'Open',
            options: r.options
              ? String(r.options).split(',').map(function (o) { return o.trim(); }).filter(Boolean)
              : [],
            optionDetails: Array.isArray(r.option_details) ? r.option_details : []
          };
        });
        return ok({ products: products });
      } catch (e) { return err(e.message || e); }
    },

    // ── Submit order (public, atomic via RPC) ────────────────
    submitOrderToSheet: async function (sheetId, customerName, customerPhone, orderItems, checkoutId) {
      try {
        requireSb();
        if (!orderItems || !orderItems.length) return err('No order items received');
        var params = {
          p_list_id: sheetId,
          p_customer: String(customerName || ''),
          p_phone: String(customerPhone || ''),
          p_items: orderItems
        };
        // checkout id makes retries idempotent (no duplicate orders)
        if (checkoutId) params.p_checkout_id = checkoutId;
        var r = await sb.rpc('submit_order', params);
        if (r.error && r.error.code === 'PGRST202' && params.p_checkout_id) {
          // Database not migrated yet (old 4-arg signature) — degrade
          // gracefully so customer checkout never breaks.
          delete params.p_checkout_id;
          r = await sb.rpc('submit_order', params);
        }
        if (r.error) return err(r.error.message);
        return J(r.data);
      } catch (e) { return err(e.message || e); }
    },

    // ── Image proxy for receipt rendering (CORS-safe) ────────
    proxyImageAsBase64: async function (url) {
      try {
        if (!url || String(url).indexOf('http') !== 0) return null;
        var resp = null;
        try { resp = await fetch(url, { mode: 'cors' }); } catch (e) { resp = null; }
        if (!resp || !resp.ok) {
          var prox = 'https://images.weserv.nl/?url=' +
            encodeURIComponent(String(url).replace(/^https?:\/\//, ''));
          try { resp = await fetch(prox); } catch (e2) { resp = null; }
        }
        if (!resp || !resp.ok) return null;
        var buf = await resp.arrayBuffer();
        var bytes = new Uint8Array(buf);
        var bin = '';
        var CHUNK = 0x8000;
        for (var i = 0; i < bytes.length; i += CHUNK) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
        }
        return btoa(bin);
      } catch (e) { return null; }
    },

    // ════════════════════════════════════════════════════════
    // ADMIN — order lists
    // ════════════════════════════════════════════════════════
    adminGetOrderLists: async function () {
      try {
        requireSb(); await requireStaff(); // POS staff too
        var data = await fetchLists();
        var covers = await firstProductImages(true);
        _listRowMap = {};
        var rows = data.map(function (row, i) {
          var rowIndex = i + 2;
          _listRowMap[rowIndex] = row.id;
          var sourceId = String(row.source_spreadsheet_id || '').trim();
          return {
            rowIndex: rowIndex,
            url: sourceId ? 'https://docs.google.com/spreadsheets/d/' + sourceId + '/edit' : '',
            sheetId: row.id,
            sourceSpreadsheetId: sourceId,
            name: String(row.name || 'รายการสั่งซื้อ').trim(),
            desc: String(row.description || '').trim(),
            image: String(row.image || '').trim(), // the list's own image (edit form)
            cover: ownCover(row) || covers[row.id] || '', // what the cards show: the round's own cover first
            status: String(row.status || 'Open').trim(),
            display: String(row.display || '').trim(),
            giftRules: giftRulesOf(row),
            giftMode: row.gift_mode === 'best' ? 'best' : 'all',
            giftsReady: Object.prototype.hasOwnProperty.call(row, 'gift_rules'), // schema.sql has been run
            closesAt: row.closes_at || '', // optional closing date shown on the card (ISO, '' = none)
            closesReady: Object.prototype.hasOwnProperty.call(row, 'closes_at') // 2026-12-18-round-close-date.sql has been run
          };
        });
        return ok({ rows: rows });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminAddOrderList: async function (spreadsheetUrl, status, desc, image, display) {
      try {
        requireSb(); await requireAdmin();
        var spreadsheetId = spreadsheetIdFromUrl(spreadsheetUrl);
        if (!spreadsheetId) return err('URL Google Spreadsheet ไม่ถูกต้อง');
        var spreadsheet = await fetchGoogleSpreadsheet(spreadsheetId);
        var importName = spreadsheet.title;
        if (!importName) return err('Google Sheets API ไม่ได้ส่งชื่อ Spreadsheet กลับมา');
        var products = legacyProducts(spreadsheet.products);
        var orders = legacyOrders(spreadsheet.orders);
        var imported = await sb.rpc('import_legacy_order_list', {
          p_name: importName,
          p_description: String(desc || '').trim(),
          p_image: String(image || '').trim(),
          p_status: String(status || 'Closed').trim(),
          p_display: String(display || 'Show').trim(),
          p_products: products,
          p_orders: orders
        });
        if (imported.error) {
          var importError = String(imported.error.message || '');
          if (imported.error.code === 'PGRST202' || importError.indexOf('import_legacy_order_list') !== -1) {
            return err('Supabase ยังไม่ได้ติดตั้งฟังก์ชันนำเข้า — เปิด SQL Editor แล้วรันไฟล์ supabase/schema.sql เวอร์ชันล่าสุดทั้งหมด จากนั้นลองใหม่');
          }
          throw imported.error;
        }
        // Remember the source sheet so products can be re-synced later.
        // Non-fatal: on an older schema (missing column) the sync button
        // simply will not appear for this list.
        var newListId = imported.data && imported.data.sheetId;
        if (newListId) {
          var saved = await sb.from('order_lists')
            .update({ source_spreadsheet_id: spreadsheetId })
            .eq('id', newListId);
          if (saved.error) console.warn('[api] could not save source spreadsheet id:', saved.error.message);
        }
        return J(imported.data);
      } catch (e) {
        return e.__json || err(e.message || e);
      }
    },

    // Re-reads the Products tab of the list's source spreadsheet.
    // Matches by product code: updates existing rows, inserts new ones.
    // Never deletes web products that disappeared from the sheet.
    // Stock (remaining) is only overwritten when updateStock is true,
    // because the web deducts stock in Supabase as customers order.
    adminSyncProductsFromSheet: async function (rowIndex, updateStock) {
      try {
        requireSb(); await requireAdmin();
        var listId = listIdFromRow(rowIndex);
        if (!listId) return err('ไม่พบรายการ (กรุณารีเฟรชหน้า)');

        var lr = await sb.from('order_lists').select('source_spreadsheet_id').eq('id', listId).single();
        if (lr.error) return err(lr.error.message);
        var spreadsheetId = String(lr.data.source_spreadsheet_id || '').trim();
        if (!spreadsheetId) return err('รายการนี้ไม่ได้นำเข้าจาก Google Sheets จึงซิงก์ไม่ได้');

        var spreadsheet = await fetchGoogleSpreadsheet(spreadsheetId);
        var sheetProducts = legacyProducts(spreadsheet.products);

        var existing = await fetchProducts(listId);
        var byCode = {};
        existing.forEach(function (p) { byCode[String(p.code || '').trim()] = p; });

        function normStatus(s) {
          var v = String(s || '').trim().toLowerCase();
          return (v === 'closed' || v === 'close' || v === 'ปิด') ? 'Closed' : 'Open';
        }
        function normRemaining(v) {
          return v === null || v === undefined || v === '' ? null : Number(v);
        }

        var inserts = [], updates = [];
        sheetProducts.forEach(function (sp) {
          var row = {
            list_id: listId,
            code: sp.code,
            name: sp.name,
            image: String(sp.image || ''),
            price: num(sp.price),
            deposit: num(sp.deposit),
            yuan: num(sp.yuan),
            options: String(sp.options || ''),
            status: normStatus(sp.status)
          };
          var cur = byCode[String(sp.code || '').trim()];
          if (!cur) {
            row.remaining = normRemaining(sp.remaining);
            inserts.push(row);
          } else {
            row.id = cur.id;
            if (updateStock) row.remaining = normRemaining(sp.remaining);
            updates.push(row);
          }
        });

        if (inserts.length) {
          var ri = await sb.from('products').insert(inserts);
          if (ri.error) return err(ri.error.message);
        }
        if (updates.length) {
          var ru = await sb.from('products').upsert(updates, { onConflict: 'id' });
          if (ru.error) return err(ru.error.message);
        }
        return ok({ updated: updates.length, added: inserts.length, total: sheetProducts.length });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminCreateNewOrderList: async function (name, desc, image, status) {
      try {
        requireSb(); await requireAdmin();
        name = String(name || '').trim();
        if (!name) return err('กรุณากรอกชื่อรายการ');
        var r = await sb.from('order_lists').insert({
          name: name,
          description: String(desc || '').trim(),
          image: String(image || '').trim(),
          status: String(status || 'Open').trim(),
          display: 'Show'
        }).select().single();
        if (r.error) return err(r.error.message);
        return ok({ sheetId: r.data.id, name: name, url: '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // A new round of an existing list: same settings, gifts and products, no orders.
    // Products linked to warehouse stock are copied unlinked with 0 left (push stock again)
    // so the same pieces are not sold twice.
    adminDuplicateOrderList: async function (rowIndex, newName) {
      try {
        requireSb(); await requireAdmin();
        var id = listIdFromRow(rowIndex);
        if (!id) return err('ไม่พบรายการ กรุณารีเฟรชแล้วลองใหม่');
        newName = String(newName || '').trim();
        if (!newName) return err('กรุณากรอกชื่อรายการ');
        var src = await sb.from('order_lists').select('*').eq('id', id).single();
        if (src.error) return err(src.error.message);
        var row = Object.assign({}, src.data);
        delete row.id; delete row.seq; delete row.created_at;
        row.name = newName; row.status = 'Open'; row.display = 'Show';
        delete row.closes_at; // a new round gets its own closing date
        var made = await sb.from('order_lists').insert(row).select('id').single();
        if (made.error) return err(made.error.message);
        var newId = made.data.id;
        var prods = await sb.from('products').select('*').eq('list_id', id).order('seq', { ascending: true });
        if (prods.error) { await sb.from('order_lists').delete().eq('id', newId); return err(prods.error.message); }
        var linked = 0;
        var rows = (prods.data || []).map(function (p) {
          var x = Object.assign({}, p);
          delete x.id; delete x.seq; delete x.created_at;
          x.list_id = newId;
          if (x.source_stock_item_id) {
            linked++; x.source_stock_item_id = null; x.remaining = 0;
            if (Array.isArray(x.option_details)) x.option_details = x.option_details.map(function (o) { return Object.assign({}, o, { remaining: o.remaining === null || o.remaining === undefined ? o.remaining : 0 }); });
          }
          return x;
        });
        for (var i = 0; i < rows.length; i += 200) {
          var ins = await sb.from('products').insert(rows.slice(i, i + 200));
          if (ins.error) { await sb.from('order_lists').delete().eq('id', newId); return err('คัดลอกสินค้าไม่สำเร็จ: ' + ins.error.message); }
        }
        return ok({ sheetId: newId, name: newName, products: rows.length, linked: linked });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    refreshOrderListNames: async function () { return ok({ updated: 0 }); },
    adminRefreshOrderListName: async function () { return ok({}); },

    adminToggleStatus: async function (rowIndex) {
      try {
        requireSb(); await requireAdmin();
        var id = listIdFromRow(rowIndex);
        if (!id) return err('ไม่พบรายการ');
        var cur = await sb.from('order_lists').select('status').eq('id', id).single();
        if (cur.error) return err(cur.error.message);
        var next = String(cur.data.status).trim() === 'Open' ? 'Closed' : 'Open';
        var r = await sb.from('order_lists').update({ status: next }).eq('id', id);
        if (r.error) return err(r.error.message);
        return ok({ newStatus: next });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminToggleDisplay: async function (rowIndex) {
      try {
        requireSb(); await requireAdmin();
        var id = listIdFromRow(rowIndex);
        if (!id) return err('ไม่พบรายการ');
        var cur = await sb.from('order_lists').select('display').eq('id', id).single();
        if (cur.error) return err(cur.error.message);
        var next = String(cur.data.display || '').trim().toLowerCase() === 'hidden' ? 'Show' : 'Hidden';
        var r = await sb.from('order_lists').update({ display: next }).eq('id', id);
        if (r.error) return err(r.error.message);
        return ok({ newDisplay: next });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // closesAt: undefined = leave the closing date as it is, '' = remove it, else an ISO time
    adminUpdateOrderListRow: async function (rowIndex, desc, image, name, closesAt) {
      try {
        requireSb(); await requireAdmin();
        var id = listIdFromRow(rowIndex);
        if (!id) return err('ไม่พบรายการ');
        var changes = { description: String(desc || ''), image: String(image || '') };
        if (closesAt !== undefined) {
          if (closesAt && isNaN(Date.parse(closesAt))) return err('วันปิดรับไม่ถูกต้อง');
          changes.closes_at = closesAt ? new Date(closesAt).toISOString() : null;
        }
        // Only web-created lists can be renamed here. Imported list names stay
        // tied to their source spreadsheet title.
        if (name !== null && name !== undefined) {
          var nextName = String(name || '').trim();
          if (!nextName) return err('กรุณากรอกชื่อรายการ');
          var current = await sb.from('order_lists')
            .select('source_spreadsheet_id')
            .eq('id', id)
            .single();
          if (current.error) return err(current.error.message);
          if (String(current.data.source_spreadsheet_id || '').trim()) {
            return err('รายการนี้เชื่อมกับ Google Sheet จึงเปลี่ยนชื่อจากหน้านี้ไม่ได้');
          }
          changes.name = nextName;
        }
        var r = await sb.from('order_lists')
          .update(changes)
          .eq('id', id);
        if (r.error) {
          if (/closes_at/.test(String(r.error.message || ''))) return err('กรุณารัน supabase/migrations/2026-12-18-round-close-date.sql ใน SQL Editor ก่อนตั้งวันปิดรับ');
          return err(r.error.message);
        }
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Save a list's free-gift rules: rules = [{id,name,min,currency,stock}], mode = 'all' | 'best'
    adminSaveListGifts: async function (rowIndex, rules, mode) {
      try {
        requireSb(); await requireAdmin();
        var id = listIdFromRow(rowIndex);
        if (!id) return err('ไม่พบรายการ');
        var clean = [];
        for (var i = 0; i < (rules || []).length; i++) {
          var g = rules[i] || {};
          var name = String(g.name || '').trim();
          var min = Number(g.min);
          if (!name) return err('ของแถมข้อ ' + (i + 1) + ': กรุณาใส่ชื่อของแถม');
          if (!(min > 0)) return err('ของแถมข้อ ' + (i + 1) + ': ยอดขั้นต่ำต้องมากกว่า 0');
          var stock = g.stock === null || g.stock === undefined || g.stock === '' ? null : Math.floor(Number(g.stock));
          if (stock !== null && !(stock >= 0)) return err('ของแถมข้อ ' + (i + 1) + ': จำนวนต้องเป็น 0 ขึ้นไป');
          clean.push({ id: String(g.id || randomCode()), name: name, min: min, currency: g.currency === 'CNY' ? 'CNY' : 'THB', stock: stock, every: g.every === true });
        }
        var r = await sb.from('order_lists')
          .update({ gift_rules: clean, gift_mode: mode === 'best' ? 'best' : 'all' })
          .eq('id', id);
        if (r.error) {
          if (/gift_(rules|mode)/.test(String(r.error.message || ''))) return err('กรุณาอัปเดตฐานข้อมูลด้วยไฟล์ supabase/schema.sql ก่อนใช้ของแถม');
          return err(r.error.message);
        }
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminDeleteOrderList: async function (rowIndex) {
      try {
        requireSb(); await requireAdmin();
        var id = listIdFromRow(rowIndex);
        if (!id) return err('ไม่พบรายการ');
        var r = await sb.from('order_lists').delete().eq('id', id);
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminCreateOrderList: async function () {
      return API.adminAddOrderList();
    },

    // ════════════════════════════════════════════════════════
    // ADMIN — orders / products
    // ════════════════════════════════════════════════════════
    adminGetOrders: async function (sheetId) {
      try {
        requireSb(); await requireAdmin();
        var both = await Promise.all([fetchOrders(sheetId), fetchPayments(sheetId)]);
        var data = both[0];
        var omap = {};
        data.forEach(function (r) { omap[r.seq] = r.id; });
        _orderRowMap[sheetId] = omap;
        var orders = data.map(mapOrder);
        return ok({ orders: orders, payments: both[1] });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Deletes selected order rows (test/mistake cleanup). Stock that the
    // orders deducted is NOT restored automatically — adjust it in the
    // products panel if needed.
    adminDeleteOrders: async function (sheetId, rowIndexes) {
      try {
        requireSb(); await requireAdmin();
        var omap = _orderRowMap[sheetId] || {};
        var ids = (rowIndexes || []).map(function (ri) { return omap[ri]; }).filter(Boolean);
        if (!ids.length) return err('ไม่พบคำสั่งซื้อ (กรุณารีเฟรชหน้า)');
        return await removeOrders(ids);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Delete orders by id (a bill the customer never paid): their stock goes back
    // to the products and gifts the customer no longer earns are taken back
    adminRemoveOrders: async function (orderIds) {
      try {
        requireSb(); await requireAdmin();
        if (!orderIds || !orderIds.length) return err('ไม่พบคำสั่งซื้อ');
        return await removeOrders(orderIds);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Sets the status of order rows (by id). 'shipped' stamps shipped_at
    // with an optional tracking number; any other value ('' = waiting,
    // 'ยกเลิก', or a custom label) clears shipping.
    // courier: iShip courier code of the parcel (gives the customer the right tracking link)
    adminSetOrderStatus: async function (orderIds, status, tracking, courier) {
      try {
        requireSb(); await requireAdmin();
        if (!orderIds || !orderIds.length) return err('ไม่พบคำสั่งซื้อ');
        var patch = status === 'shipped'
          ? { shipped_at: new Date().toISOString(), tracking: String(tracking || '').trim(), status: '', courier: String(courier || '') }
          : { shipped_at: null, tracking: '', status: String(status || '').trim().slice(0, 40), courier: '' };
        var r = await sb.from('orders').update(patch).in('id', orderIds).select('id');
        // Before the iShip migration there is no courier column
        if (r.error && /courier/.test(String(r.error.message || ''))) {
          delete patch.courier;
          r = await sb.from('orders').update(patch).in('id', orderIds).select('id');
        }
        if (r.error) {
          if (/shipped_at|tracking|status/.test(String(r.error.message || ''))) {
            return err('Supabase ยังไม่มีคอลัมน์สถานะ — รันไฟล์ supabase/migrations/2026-10-29-order-status-payments.sql ใน SQL Editor แล้วลองใหม่');
          }
          return err(r.error.message);
        }
        return ok({ updated: (r.data || []).length, shippedAt: patch.shipped_at, tracking: patch.tracking, orderStatus: patch.status, courier: patch.courier || '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Re-imports the old status sheet: every tab, replacing what was
    // imported before (status changes made in admin are overwritten).
    // The shop's sheet is app_settings 'sheets'.url (also where sheets-sync
    // writes); importing from a new link makes that link the shop's sheet.
    adminImportStatusSheet: async function (sheetUrl) {
      try {
        requireSb(); await requireAdmin();
        var set = await sb.from('app_settings').select('value').eq('key', 'sheets').maybeSingle();
        var saved = (set.data && set.data.value) || {};
        var id = spreadsheetIdFromUrl(sheetUrl || saved.url || STATUS_SHEET_URL);
        if (!id) return err('URL Google Spreadsheet ไม่ถูกต้อง');
        var tabs = await fetchStatusSheet(id);
        var rows = [], perTab = [];
        tabs.forEach(function (t) { var r = parseStatusTab(t); perTab.push({ title: t.title, rows: r.length }); rows = rows.concat(r); });
        if (!rows.length) return err('ไม่พบข้อมูลในชีต (ต้องมีหัวคอลัมน์ "ชื่อแอคลูกค้า" และ "ชื่อสินค้า")');
        var r = await sb.rpc('admin_import_legacy', { p_rows: rows });
        if (r.error) {
          if (r.error.code === 'PGRST202') return err('Supabase ยังไม่มีฟังก์ชันนำเข้า — รันไฟล์ supabase/migrations/2026-10-29b-legacy-status.sql ก่อน');
          return err(r.error.message);
        }
        var url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
        if (saved.url !== url && !set.error) {
          await sb.from('app_settings').upsert({ key: 'sheets', value: Object.assign({}, saved, { url: url }), updated_at: new Date().toISOString() });
        }
        return ok({ imported: r.data, tabs: perTab, url: url });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminGetLegacy: async function () {
      try {
        requireSb(); await requireAdmin();
        var data = [], from = 0, pageSize = 1000;
        while (true) {
          var r = await sb.from('legacy_orders').select('id,sort,round,customer,product,qty,pay,status,tracking,note')
            .order('sort', { ascending: true }).range(from, from + pageSize - 1);
          if (r.error) {
            if (/legacy_orders/.test(r.error.message || '')) return ok({ rows: [], missing: true });
            return err(r.error.message);
          }
          data = data.concat(r.data || []);
          if (!r.data || r.data.length < pageSize) break;
          from += pageSize;
        }
        return ok({ rows: data });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Same contract as adminSetOrderStatus. Old rows have no shipped date,
    // so "shipped" is stored as the label จัดส่งแล้ว.
    adminSetLegacyStatus: async function (ids, status, tracking) {
      try {
        requireSb(); await requireAdmin();
        if (!ids || !ids.length) return err('ไม่พบรายการ');
        var patch = status === 'shipped'
          ? { status: 'จัดส่งแล้ว', tracking: String(tracking || '').trim() }
          : { status: String(status || '').trim().slice(0, 40), tracking: '' };
        var r = await sb.from('legacy_orders').update(patch).in('id', ids).select('id');
        if (r.error) return err(r.error.message);
        return ok({ updated: (r.data || []).length, shippedAt: null, tracking: patch.tracking, orderStatus: patch.status });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Admin notifications: new web orders and slips since `since` ──
    // One event per checkout (its rows share checkout_id, or customer +
    // list + minute for older rows) and one per slip, newest first.
    adminGetNotifications: async function (since) {
      try {
        requireSb(); await requireAdmin();
        var from = since || new Date(Date.now() - 7 * 864e5).toISOString();
        var o = await sb.from('orders').select('customer,list_id,created_at,checkout_id,qty,pay_type,total,remark,order_lists(name)')
          .gt('created_at', from).neq('remark', 'POS').order('created_at', { ascending: false }).limit(500);
        if (o.error) return err(o.error.message);
        var events = [], byKey = {};
        (o.data || []).forEach(function (r) {
          var key = r.checkout_id || r.list_id + '|' + normName(r.customer) + '|' + String(r.created_at).slice(0, 16);
          var e = byKey[key];
          if (!e) {
            e = byKey[key] = { type: 'order', at: r.created_at, customer: r.customer, listId: r.list_id,
              listName: r.order_lists && r.order_lists.name ? r.order_lists.name : '', pieces: 0, total: 0, deposit: false };
            events.push(e);
          }
          if (r.pay_type !== 'Gift') e.pieces += num(r.qty);
          e.total += num(r.total);
          if (r.pay_type === 'Deposit') e.deposit = true;
        });
        var cols = 'id,customer,amount,list_id,created_at,address,order_lists(name)';
        var pq = function (c) { return sb.from('payments').select(c).gt('created_at', from).order('created_at', { ascending: false }).limit(200); };
        var p = await pq(cols + ',kind,delivery_id');
        if (p.error && /kind|delivery_id/.test(String(p.error.message || ''))) p = await pq(cols);
        if (p.error && !/payments/.test(String(p.error.message || ''))) return err(p.error.message);
        (p.error ? [] : p.data || []).forEach(function (r) {
          events.push({ type: 'slip', at: r.created_at, id: r.id, customer: r.customer, listId: r.list_id,
            listName: r.order_lists && r.order_lists.name ? r.order_lists.name : '', total: num(r.amount),
            kind: r.kind || '', hasAddress: !!r.address, deliveryId: r.delivery_id || '' });
        });
        // Parcels iShip reported delivered (delivered_at exists after 2026-10-31-iship.sql)
        var d = await sb.from('deliveries').select('id,customer,courier,tracking,delivered_at')
          .gt('delivered_at', from).order('delivered_at', { ascending: false }).limit(100);
        (d.error ? [] : d.data || []).forEach(function (r) {
          events.push({ type: 'delivered', at: r.delivered_at, id: r.id, customer: r.customer,
            courier: r.courier || '', tracking: r.tracking || '' });
        });
        // Purchase orders iCargo reported at its Thai warehouse (sheets-sync keeps this)
        var pt = await sb.from('app_settings').select('value').eq('key', 'po_tracking').maybeSingle();
        var parcels = (!pt.error && pt.data && pt.data.value) || {};
        Object.keys(parcels).forEach(function (no) {
          var t = parcels[no];
          if (t.arrivedAt && new Date(t.arrivedAt) > new Date(from)) {
            events.push({ type: 'po_arrived', at: t.arrivedAt, id: no, tracking: no, product: t.product || '' });
          }
        });
        events.sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
        return ok({ events: events.slice(0, 60), now: new Date().toISOString() });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Drag-and-drop reordering ─────────────────────────────
    // rowIndexes in the new display order (all rows shown on the page)
    adminReorderOrderLists: async function (rowIndexes) {
      try {
        requireSb(); await requireAdmin();
        return ok({ moved: await reorderRows('order_lists', (rowIndexes || []).map(function (r) { return _listRowMap[r]; })) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminReorderProducts: async function (sheetId, rowIndexes) {
      try {
        requireSb(); await requireAdmin();
        var map = _prodRowMap[sheetId] || {};
        return ok({ moved: await reorderRows('products', (rowIndexes || []).map(function (r) { return map[r]; })) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Moves order items into another customer's checkout in the same list:
    // they take that order's customer, phone, checkout and date, and leave
    // any delivery bill. Slips already sent stay with the old customer.
    adminMoveOrderItems: async function (orderIds, targetOrderId) {
      try {
        requireSb(); await requireAdmin();
        if (!orderIds || !orderIds.length) return err('ไม่พบรายการสินค้า');
        var t = await sb.from('orders').select('id,list_id,customer,remark,checkout_id,created_at').eq('id', targetOrderId).single();
        if (t.error) return err(t.error.message);
        var src = await sb.from('orders').select('id,list_id,remark').in('id', orderIds);
        if (src.error) return err(src.error.message);
        if ((src.data || []).length !== orderIds.length) return err('ไม่พบบางรายการ');
        if (t.data.remark === 'POS' || src.data.some(function (o) { return o.remark === 'POS'; })) return err('ย้ายรายการหน้าร้าน (POS) ไม่ได้');
        if (src.data.some(function (o) { return o.list_id !== t.data.list_id; })) return err('ย้ายได้เฉพาะภายในรายการสั่งซื้อเดียวกัน');
        var patch = { customer: t.data.customer, remark: t.data.remark, checkout_id: t.data.checkout_id, created_at: t.data.created_at };
        var r = await sb.from('orders').update(Object.assign({ delivery_id: null }, patch)).in('id', orderIds).select('id');
        // Before the delivery-bills migration there is no delivery_id column
        if (r.error && /delivery_id/.test(String(r.error.message || ''))) r = await sb.from('orders').update(patch).in('id', orderIds).select('id');
        if (r.error) return err(r.error.message);
        return ok({ moved: (r.data || []).length, customer: patch.customer, remark: patch.remark || '',
          checkoutId: patch.checkout_id || '', timestamp: patch.created_at });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Re-files a slip under another order list or delivery bill (and that
    // order's customer). kind follows: balance for a bill, else deposit /
    // full from the customer's items in the list.
    adminLinkPayment: async function (paymentId, listId, deliveryId, customer) {
      try {
        requireSb(); await requireAdmin();
        var patch = { customer: String(customer || '').trim(), delivery_id: deliveryId || null };
        if (!patch.customer) return err('ไม่พบชื่อลูกค้า');
        if (deliveryId) {
          var b = await sb.from('orders').select('list_id').eq('delivery_id', deliveryId).limit(1);
          if (b.error) return err(b.error.message);
          if (!b.data || !b.data.length) return err('บิลนี้ไม่มีสินค้า');
          patch.list_id = b.data[0].list_id; patch.kind = 'balance';
        } else {
          var d = await sb.from('orders').select('pay_type,customer').eq('list_id', listId);
          if (d.error) return err(d.error.message);
          var mine = (d.data || []).filter(function (o) { return normName(o.customer) === normName(patch.customer); });
          if (!mine.length) return err('ลูกค้าคนนี้ไม่มีคำสั่งซื้อในรายการนี้');
          patch.list_id = listId;
          patch.kind = mine.some(function (o) { return o.pay_type === 'Deposit'; }) ? 'deposit' : 'full';
        }
        var r = await sb.from('payments').update(patch).eq('id', paymentId).select('id');
        if (r.error) {
          if (/delivery_id|kind/.test(String(r.error.message || ''))) return err('รันไฟล์ supabase/migrations/2026-10-29c-delivery-bills.sql ใน SQL Editor ก่อน');
          return err(r.error.message);
        }
        if (!r.data || !r.data.length) return err('ไม่พบสลิปนี้');
        return ok({ listId: patch.list_id, deliveryId: patch.delivery_id || '', kind: patch.kind, customer: patch.customer });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Ids of bills already paid: a slip sent for the bill, or marked paid by the shop
    adminGetPaidBillIds: async function () {
      try {
        requireSb(); await requireAdmin();
        var res = await Promise.all([
          sb.from('payments').select('delivery_id').not('delivery_id', 'is', null).range(0, 9999),
          sb.from('deliveries').select('id').not('paid_mark_at', 'is', null).range(0, 9999)
        ]);
        var ids = {};
        (res[0].data || []).forEach(function (p) { if (p.delivery_id) ids[p.delivery_id] = true; });
        (res[1].data || []).forEach(function (d) { ids[d.id] = true; });
        // Before the bill migrations: no bill is paid, so nothing is skipped
        return ok({ ids: Object.keys(ids) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Delivery bills: arrived items grouped for one delivery fee ──
    adminGetDeliveries: async function () {
      try {
        requireSb(); await requireAdmin();
        // '*': the iShip columns exist only after 2026-10-31-iship.sql
        var r = await sb.from('deliveries').select('*').order('created_at', { ascending: true });
        if (r.error) {
          if (/deliveries/.test(r.error.message || '')) return ok({ deliveries: [], missing: true });
          return err(r.error.message);
        }
        return ok({ deliveries: (r.data || []).map(function (d) {
          return { id: d.id, customer: d.customer, fee: d.fee === null ? null : num(d.fee), createdAt: d.created_at, sentAt: d.sent_at || '',
            courier: d.courier || '', tracking: d.tracking || '', ishipStatus: d.iship_status_text || '', ishipStatusAt: d.iship_status_at || '',
            ishipCode: d.iship_status || '', deliveredAt: d.delivered_at || '', holdAt: d.hold_at || '',
            paidMarkAt: d.paid_mark_at || '', credit: num(d.credit), packed: d.packed && typeof d.packed === 'object' ? d.packed : {} };
        }) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Packing (รอจัดส่ง → 📦 แพ็คของ) — 2026-12-14-packing.sql ──
    // What the packing pop-up needs: the bill's products (barcodes, photos), every warehouse
    // item (to scan or search extras), and the extras already in this bill's box
    adminPackLoad: async function (deliveryId, listIds) {
      try {
        requireSb(); await requireAdmin();
        var ids = (listIds || []).filter(Boolean);
        var res = await Promise.all([
          ids.length ? sb.from('products').select('id,list_id,name,code,image,option_details,source_stock_item_id').in('list_id', ids)
                     : Promise.resolve({ data: [] }),
          sb.from('stock_items').select('id,parent_id,code,name,image,stock').order('seq', { ascending: true }).range(0, 4999),
          sb.from('delivery_extras').select('id,stock_item_id,name,code,qty,created_at').eq('delivery_id', deliveryId).order('created_at', { ascending: true })
        ]);
        if (res[2].error && /delivery_extras|packed/.test(String(res[2].error.message || ''))) return err('รันไฟล์ supabase/migrations/2026-12-14-packing.sql ใน SQL Editor ก่อน');
        for (var i = 0; i < 3; i++) if (res[i].error) return err(res[i].error.message);
        return ok({
          products: (res[0].data || []).map(function (p) {
            return { id: p.id, listId: p.list_id, name: p.name || '', code: p.code || '', image: p.image || '',
              options: Array.isArray(p.option_details) ? p.option_details : [], stockId: p.source_stock_item_id || '' };
          }),
          stock: (res[1].data || []).map(function (k) {
            return { id: k.id, parentId: k.parent_id || '', code: k.code || '', name: k.name || '', image: k.image || '', stock: k.stock === null ? null : num(k.stock) };
          }),
          extras: (res[2].data || []).map(function (x) { return { id: x.id, stockId: x.stock_item_id || '', name: x.name, code: x.code, qty: num(x.qty) }; })
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    // { "<order id>": pieces in the box }
    adminSetPacked: async function (deliveryId, packed) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('deliveries').update({ packed: packed || {} }).eq('id', deliveryId).select('id');
        if (r.error) return err(/packed/.test(String(r.error.message || '')) ? 'รันไฟล์ supabase/migrations/2026-12-14-packing.sql ใน SQL Editor ก่อน' : r.error.message);
        if (!r.data || !r.data.length) return err('ไม่พบบิลนี้');
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },
    // An extra stock item in the box: qty 0 removes it. The database moves the shelf count.
    adminSetPackExtra: async function (deliveryId, extraId, stockId, name, code, qty) {
      try {
        requireSb(); await requireAdmin();
        qty = Math.max(0, Math.min(999, Math.round(Number(qty) || 0)));
        var r;
        if (extraId && !qty) r = await sb.from('delivery_extras').delete().eq('id', extraId).select('id');
        else if (extraId) r = await sb.from('delivery_extras').update({ qty: qty }).eq('id', extraId).select('id');
        else if (qty) r = await sb.from('delivery_extras').insert({ delivery_id: deliveryId, stock_item_id: stockId || null,
          name: String(name || '').slice(0, 200), code: String(code || '').slice(0, 100), qty: qty }).select('id');
        else return ok({ id: '' });
        if (r.error) return err(r.error.message);
        return ok({ id: qty && r.data && r.data[0] ? r.data[0].id : '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Bill paid without a slip (cash, another transfer): counts as paid, moves to รอจัดส่ง
    adminMarkDeliveryPaid: async function (deliveryId, on) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('deliveries').update({ paid_mark_at: on ? new Date().toISOString() : null }).eq('id', deliveryId).select('id,paid_mark_at');
        if (r.error) {
          if (/paid_mark_at/.test(r.error.message || '')) return err('รันไฟล์ supabase/migrations/2026-10-31-iship.sql ใน SQL Editor อีกครั้งก่อน');
          return err(r.error.message);
        }
        if (!r.data || !r.data.length) return err('ไม่พบบิลนี้');
        return ok({ paidMarkAt: r.data[0].paid_mark_at || '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Paid bill the customer wants shipped with their next order: on = hold it
    // Parcels iShip can't report on: the shop says when they arrived
    adminSetDeliveryDelivered: async function (deliveryId) {
      try {
        requireSb(); await requireAdmin();
        var at = new Date().toISOString();
        var r = await sb.from('deliveries').update({ delivered_at: at }).eq('id', deliveryId).select('id');
        if (r.error) return err(r.error.message);
        if (!r.data || !r.data.length) return err('ไม่พบบิลนี้');
        return ok({ deliveredAt: at });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminSetDeliveryHold: async function (deliveryId, on) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('deliveries').update({ hold_at: on ? new Date().toISOString() : null }).eq('id', deliveryId).select('id,hold_at');
        if (r.error) {
          if (/hold_at/.test(r.error.message || '')) return err('รันไฟล์ supabase/migrations/2026-10-31-iship.sql ใน SQL Editor อีกครั้งก่อน');
          return err(r.error.message);
        }
        if (!r.data || !r.data.length) return err('ไม่พบบิลนี้');
        return ok({ holdAt: r.data[0].hold_at || '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Edit a shipped parcel / finished checkout: its tracking number and courier
    // (shipped rows only; shipped_at stays) and admin's own note (every row).
    // deliveryId: the bill whose number is changing too; its iShip status is
    // cleared when the number changes, since it was about the old number.
    // tracking === null leaves numbers alone (note only).
    adminSetShipInfo: async function (orderIds, shippedIds, deliveryId, tracking, courier, note) {
      try {
        requireSb(); await requireAdmin();
        if (!orderIds || !orderIds.length) return err('ไม่พบคำสั่งซื้อ');
        var n = await sb.from('orders').update({ admin_note: String(note || '').trim().slice(0, 500) }).in('id', orderIds).select('id');
        if (n.error) {
          if (/admin_note/.test(String(n.error.message || ''))) return err('รันไฟล์ supabase/migrations/2026-12-07b-order-admin-note.sql ใน SQL Editor ก่อน');
          return err(n.error.message);
        }
        if (tracking === null || tracking === undefined) return ok({});
        tracking = String(tracking || '').trim(); courier = String(courier || '');
        if (shippedIds && shippedIds.length) {
          var r = await sb.from('orders').update({ tracking: tracking, courier: courier }).in('id', shippedIds).select('id');
          if (r.error) return err(r.error.message);
        }
        if (deliveryId) {
          var cur = await sb.from('deliveries').select('tracking').eq('id', deliveryId).maybeSingle();
          if (cur.error) return err(cur.error.message);
          if (cur.data && (cur.data.tracking || '') !== tracking) {
            var d = await sb.from('deliveries').update({ tracking: tracking, courier: courier, iship_status: '', iship_status_text: '', iship_status_at: null })
              .eq('id', deliveryId).select('id');
            if (d.error) return err(d.error.message);
          }
        }
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // isNew → a new bill; deliveryId → that bill; neither → out of any bill
    adminSetDelivery: async function (orderIds, deliveryId, isNew) {
      try {
        requireSb(); await requireAdmin();
        if (!orderIds || !orderIds.length) return err('ไม่พบรายการสินค้า');
        var r = await sb.rpc('admin_set_delivery', { p_order_ids: orderIds, p_delivery: deliveryId || null, p_new: !!isNew });
        if (r.error) {
          if (r.error.code === 'PGRST202') return err('รันไฟล์ supabase/migrations/2026-10-29c-delivery-bills.sql ใน SQL Editor ก่อน');
          return err(r.error.message);
        }
        return ok({ deliveryId: r.data || '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // send = true shows the bill to the customer (its items move to tab 3
    // "pay the rest / delivery fee"); false takes it back to a draft
    // credit: the customer's leftover slip money taken off this bill (0 when taken back)
    adminSendDelivery: async function (deliveryId, send, credit) {
      try {
        requireSb(); await requireAdmin();
        var c = send ? Math.max(0, Math.round((Number(credit) || 0) * 100) / 100) : 0;
        function run(withCredit) {
          var patch = { sent_at: send ? new Date().toISOString() : null };
          if (withCredit) patch.credit = c;
          var q = sb.from('deliveries').update(patch).eq('id', deliveryId);
          if (send) q = q.not('fee', 'is', null); // a bill goes out with its delivery fee
          return q.select('id,sent_at');
        }
        var r = await run(true);
        // Before 2026-12-10-slip-credit.sql there is no credit column
        if (r.error && /credit/.test(r.error.message || '')) {
          if (c > 0) return err('รันไฟล์ supabase/migrations/2026-12-10-slip-credit.sql ใน SQL Editor ก่อน เพื่อหักเครดิตในบิล');
          r = await run(false);
        }
        if (r.error) return err(r.error.message);
        if (!r.data || !r.data.length) return err(send ? 'ใส่ค่าส่งก่อนส่งบิล' : 'ไม่พบบิลนี้ (อาจถูกลบไปแล้ว)');
        return ok({ sentAt: r.data[0].sent_at || '', credit: c });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Take credit off a bill that was already sent (before credit existed)
    adminSetBillCredit: async function (deliveryId, credit) {
      try {
        requireSb(); await requireAdmin();
        var c = Math.max(0, Math.round((Number(credit) || 0) * 100) / 100);
        var r = await sb.from('deliveries').update({ credit: c }).eq('id', deliveryId).select('id,credit');
        if (r.error) {
          if (/credit/.test(r.error.message || '')) return err('รันไฟล์ supabase/migrations/2026-12-10-slip-credit.sql ใน SQL Editor ก่อน');
          return err(r.error.message);
        }
        if (!r.data || !r.data.length) return err('ไม่พบบิลนี้');
        return ok({ credit: num(r.data[0].credit) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // fee: number, or null = not decided yet (customer can't pay the bill)
    adminSetDeliveryFee: async function (deliveryId, fee) {
      try {
        requireSb(); await requireAdmin();
        var v = fee === null || fee === '' ? null : Number(fee);
        if (v !== null && !(v >= 0 && v <= 100000)) return err('ค่าส่งไม่ถูกต้อง');
        var r = await sb.from('deliveries').update({ fee: v }).eq('id', deliveryId).select('id');
        if (r.error) return err(r.error.message);
        if (!r.data || !r.data.length) return err('ไม่พบบิลนี้ (อาจถูกลบไปแล้ว)');
        return ok({ fee: v });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Every slip sent, newest first (no photos)
    adminGetPayments: async function () {
      try {
        requireSb(); await requireAdmin();
        return ok({ payments: await fetchPayments(null) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Removes a slip for good, photo included
    // A slip let through while SlipOK's package was used up: the shop checked it by eye
    adminMarkSlipChecked: async function (paymentId) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('payments').update({ unchecked: false }).eq('id', paymentId).select('id');
        if (r.error) return err(r.error.message);
        if (!r.data || !r.data.length) return err('ไม่พบสลิปนี้');
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminDeletePayment: async function (paymentId) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('payments').delete().eq('id', paymentId).select('id');
        if (r.error) return err(r.error.message);
        if (!r.data || !r.data.length) return err('ไม่พบสลิปนี้');
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Full slip photo for one payment (the list call leaves it out)
    adminGetPaymentSlip: async function (paymentId) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('payments').select('slip_image').eq('id', paymentId).single();
        if (r.error) return err(r.error.message);
        return ok({ slip: r.data.slip_image || '' });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Records an in-person POS sale through the atomic submit_pos_sale
    // RPC (validates stock, deducts, inserts order rows in one
    // transaction). items: [{ id, quantity, selectedOption }]
    adminSubmitPosSale: async function (sheetId, items, checkoutId) {
      try {
        requireSb(); await requireStaff(); // POS staff too
        if (!items || !items.length) return err('ไม่มีสินค้าในตะกร้า');
        var params = { p_list_id: sheetId, p_items: items };
        if (checkoutId) params.p_checkout_id = checkoutId;
        var r = await sb.rpc('submit_pos_sale', params);
        if (r.error && r.error.code === 'PGRST202' && params.p_checkout_id) {
          // Old 2-arg signature still installed — retry without the id
          delete params.p_checkout_id;
          r = await sb.rpc('submit_pos_sale', params);
        }
        if (r.error) {
          var msg = String(r.error.message || '');
          if (r.error.code === 'PGRST202' || msg.indexOf('submit_pos_sale') !== -1) {
            return err('Supabase ยังไม่ได้ติดตั้งฟังก์ชันบันทึกการขาย POS — เปิด SQL Editor แล้วรันไฟล์ supabase/schema.sql เวอร์ชันล่าสุดทั้งหมด แล้วลองใหม่');
          }
          return err(msg);
        }
        return J(r.data);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // POS-only sales history for one order list. Order rows are grouped by
    // checkout_id so a basket with several products appears as one sale.
    adminGetPosHistory: async function (sheetId) {
      try {
        requireSb(); await requireStaff(); // POS staff too
        var rows = [], from = 0, pageSize = 1000, truncated = false;
        while (true) {
          var r = await sb.from('orders')
            .select('id,checkout_id,product,qty,total,created_at')
            .eq('list_id', sheetId)
            .eq('remark', 'POS')
            .order('created_at', { ascending: false })
            .range(from, from + pageSize - 1);
          if (r.error) return err(r.error.message);
          rows = rows.concat(r.data || []);
          if (!r.data || r.data.length < pageSize) break;
          from += pageSize;
          if (from >= 100000) { truncated = true; break; }
        }

        var sales = [], byCheckout = {};
        var totalSales = 0, totalItems = 0, todaySales = 0, todayItems = 0, todayBills = {};
        var today = new Date();
        var todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
        var tomorrowStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime();

        rows.forEach(function (row) {
          var createdAt = row.created_at || '';
          // now() is stable within one PostgreSQL transaction, so legacy POS
          // rows without checkout_id can still be grouped by exact timestamp.
          var key = row.checkout_id || ('legacy:' + createdAt);
          var sale = byCheckout[key];
          if (!sale) {
            sale = byCheckout[key] = {
              id: key,
              checkoutId: row.checkout_id || '',
              createdAt: createdAt,
              total: 0,
              quantity: 0,
              items: []
            };
            sales.push(sale);
          }
          var lineTotal = num(row.total);
          var qty = num(row.qty);
          sale.total += lineTotal;
          sale.quantity += qty;
          sale.items.push({ product: row.product || '', qty: qty, total: lineTotal });
          totalSales += lineTotal;
          totalItems += qty;
          var stamp = new Date(createdAt).getTime();
          if (stamp >= todayStart && stamp < tomorrowStart) { todaySales += lineTotal; todayItems += qty; todayBills[key] = true; }
        });

        return ok({
          sales: sales.slice(0, 100),
          totalSales: totalSales,
          todaySales: todaySales,
          todayItems: todayItems,
          todayCount: Object.keys(todayBills).length,
          transactionCount: sales.length,
          totalItems: totalItems,
          historyLimited: sales.length > 100,
          truncated: truncated
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Full data export for backups — the Supabase free tier has no
    // point-in-time recovery, so this download is the shop's safety net.
    // Snapshots kept inside Supabase (public.backups, filled nightly by pg_cron)
    adminListBackups: async function () {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('backups').select('id, created_at, summary').order('id', { ascending: false });
        if (r.error) return err(/backups/.test(r.error.message)
          ? 'ยังไม่ได้เปิดระบบสำรองอัตโนมัติ — รัน supabase/migrations/2026-10-28-auto-backup.sql ใน SQL Editor ก่อนค่ะ'
          : r.error.message);
        return ok({ backups: r.data || [] });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    adminTakeBackup: async function () {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.rpc('take_backup');
        if (r.error) return err(r.error.message);
        return ok({ id: r.data });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    adminGetBackup: async function (id) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('backups').select('created_at, data').eq('id', id).single();
        if (r.error) return err(r.error.message);
        return ok({ exportedAt: r.data.created_at, data: r.data.data });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminExportAllData: async function () {
      try {
        requireSb(); await requireAdmin();
        async function fetchAll(table) {
          var out = [], from = 0, page = 1000;
          while (true) {
            var r = await sb.from(table).select('*')
              .order('seq', { ascending: true })
              .range(from, from + page - 1);
            if (r.error) throw new Error(table + ': ' + r.error.message);
            out = out.concat(r.data || []);
            if (!r.data || r.data.length < page) break;
            from += page;
            if (from >= 100000) break;
          }
          return out;
        }
        var results = await Promise.all([
          fetchAll('order_lists'),
          fetchAll('products'),
          fetchAll('orders'),
          fetchAll('stock_items'),
          sb.from('notify_emails').select('*')
        ]);
        return ok({
          exportedAt: new Date().toISOString(),
          data: {
            order_lists: results[0],
            products: results[1],
            orders: results[2],
            stock_items: results[3],
            notify_emails: results[4].error ? [] : (results[4].data || [])
          }
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Distinct customer names for one list — the summary dropdown only
    // needs names, not full order payloads.
    adminGetCustomers: async function (sheetId) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('orders').select('customer').eq('list_id', sheetId);
        if (r.error) return err(r.error.message);
        var seen = {};
        (r.data || []).forEach(function (row) {
          var name = String(row.customer || '').trim();
          if (name) seen[name] = true;
        });
        return ok({ customers: Object.keys(seen).sort() });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminGetAllOrders: async function () {
      try {
        requireSb(); await requireAdmin();
        var data = [], from = 0, pageSize = 1000, truncated = false;
        while (true) {
          var r = await sb.from('orders')
            .select('*,order_lists(name)')
            .order('created_at', { ascending: false })
            .range(from, from + pageSize - 1);
          if (r.error) return err(r.error.message);
          data = data.concat(r.data || []);
          if (!r.data || r.data.length < pageSize) break;
          from += pageSize;
          if (from >= 10000) { truncated = true; break; }
        }
        var orders = data.map(function (row) {
          var out = mapOrder(row);
          out.shopName = row.order_lists && row.order_lists.name ? row.order_lists.name : '';
          return out;
        });
        return ok({ orders: orders, payments: await fetchPayments(null), truncated: truncated });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminGetProducts: async function (sheetId) {
      try {
        requireSb(); await requireStaff(); // POS staff too
        var data = await fetchProducts(sheetId);
        var map = {};
        var products = data.map(function (r, i) {
          var rowIndex = i + 2;
          map[rowIndex] = r.id;
          return {
            rowIndex: rowIndex,
            id: r.code,
            name: r.name,
            image: r.image || '',
            price: num(r.price),
            priceBefore: r.price_before === null || r.price_before === undefined ? null : num(r.price_before), // normal price while on discount
            deposit: num(r.deposit),
            remaining: r.remaining === null || r.remaining === undefined ? null : Number(r.remaining),
            status: r.status || 'Open',
            yuan: num(r.yuan),
            options: r.options ? String(r.options) : '',
            optionDetails: Array.isArray(r.option_details) ? r.option_details.map(function (opt) {
              return {
                name: String(opt.name || ''),
                code: String(opt.code || opt.barcode || ''),
                image: String(opt.image || ''),
                remaining: opt.remaining === null || opt.remaining === undefined || opt.remaining === ''
                  ? null : Number(opt.remaining)
              };
            }) : [],
            sourceStockItemId: r.source_stock_item_id || ''
          };
        });
        _prodRowMap[sheetId] = map;
        return ok({ products: products });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Moves a linked product's unsold units back into the warehouse
    // (reverse of "push"): product remaining -> 0, warehouse stock += N.
    adminReturnProductStock: async function (sheetId, productRowIndex) {
      try {
        requireSb(); await requireAdmin();
        var pid = (_prodRowMap[sheetId] || {})[productRowIndex];
        if (!pid) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');

        var pr = await sb.from('products')
          .select('id,name,remaining,option_details,source_stock_item_id')
          .eq('id', pid).single();
        if (pr.error) return err(pr.error.message);
        var p = pr.data;
        if (!p.source_stock_item_id) return err('สินค้านี้ไม่ได้ลิงก์กับคลัง จึงคืนสต็อกไม่ได้');
        var det = Array.isArray(p.option_details) ? p.option_details : [];
        if (!det.length) {
          if (p.remaining === null || p.remaining === undefined) return err('สินค้านี้ไม่จำกัดจำนวน ไม่มีสต็อกให้คืน');
          if (!(Number(p.remaining) > 0)) return err('ไม่มีสต็อกเหลือให้คืนค่ะ');
        }

        var res = await performStockReturn([p]);
        if (!res.count) {
          return err(det.length
            ? 'ไม่มีสต็อกตัวเลือกที่คืนได้ (ตัวเลือกอาจไม่ตรงกับคลัง)'
            : 'ไม่มีสต็อกเหลือให้คืนค่ะ');
        }
        return ok({ returned: res.returned });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Bulk version of the return above: zero the selected linked
    // products' remaining and add the units back to their warehouse rows.
    adminReturnProductsBulk: async function (sheetId, rowIndexes) {
      try {
        requireSb(); await requireAdmin();
        var map = _prodRowMap[sheetId] || {};
        var ids = (rowIndexes || []).map(function (ri) { return map[ri]; }).filter(Boolean);
        if (!ids.length) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');

        var pr = await sb.from('products')
          .select('id,name,remaining,option_details,source_stock_item_id')
          .in('id', ids);
        if (pr.error) return err(pr.error.message);

        var res = await performStockReturn(pr.data || []);
        if (!res.count) return err('ในรายการที่เลือก ไม่มีสินค้าที่คืนได้ (ต้องลิงก์คลังและมีสต็อกเหลือ)');
        return ok({ returned: res.returned, count: res.count });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminDeleteProductsBulk: async function (sheetId, rowIndexes) {
      try {
        requireSb(); await requireAdmin();
        var map = _prodRowMap[sheetId] || {};
        var ids = (rowIndexes || []).map(function (ri) { return map[ri]; }).filter(Boolean);
        if (!ids.length) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');
        var r = await sb.from('products').delete().in('id', ids).select('id');
        if (r.error) return err(r.error.message);
        return ok({ deleted: (r.data || []).length });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // "Clear list": return every linked product's unsold units to the
    // warehouse, then delete ALL products in the list.
    adminClearListProducts: async function (sheetId) {
      try {
        requireSb(); await requireAdmin();
        var pr = await sb.from('products')
          .select('id,name,remaining,option_details,source_stock_item_id')
          .eq('list_id', sheetId);
        if (pr.error) return err(pr.error.message);
        var all = pr.data || [];
        if (!all.length) return err('รายการนี้ไม่มีสินค้าอยู่แล้วค่ะ');

        var res = await performStockReturn(all);

        var d = await sb.from('products').delete().eq('list_id', sheetId).select('id');
        if (d.error) return err('คืนสต็อกแล้ว แต่ลบสินค้าไม่สำเร็จ: ' + d.error.message);
        return ok({ returned: res.returned, deleted: (d.data || []).length });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminCreateProduct: async function (sheetId, id, name, image, price, deposit, remaining, yuan, options) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('products').insert({
          list_id: sheetId,
          code: String(id || '').trim() || randomCode(),
          name: String(name || ''),
          image: String(image || ''),
          price: num(price),
          deposit: num(deposit),
          remaining: numOrNull(remaining),
          status: 'Open',
          yuan: num(yuan),
          options: String(options || '')
        });
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminUpdateProduct: async function (sheetId, rowIndex, id, name, image, price, deposit, remaining, yuan, options) {
      try {
        requireSb(); await requireAdmin();
        id = String(id || '').trim();
        if (!id) return err('กรุณากรอกรหัสสินค้า');
        var pid = (_prodRowMap[sheetId] || {})[rowIndex];
        if (!pid) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');
        var patch = {
          code: id,
          name: String(name || ''),
          image: String(image || ''),
          price: num(price),
          deposit: num(deposit),
          remaining: numOrNull(remaining),
          yuan: num(yuan),
          options: String(options || '')
        };
        // The order check reads option names from option_details, so a renamed
        // option must be renamed there too (matched by its barcode, keeping stock)
        var cur = await sb.from('products').select('option_details').eq('id', pid).maybeSingle();
        if (cur.error) return err(cur.error.message);
        var synced = syncOptionNames(cur.data && cur.data.option_details, patch.options);
        if (synced) patch.option_details = synced;
        var r = await sb.from('products').update(patch).eq('id', pid);
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Discount: price = what customers pay now, priceBefore = the normal price
    // (null takes the discount off). A deposit can't be more than the new price.
    adminSetDiscount: async function (sheetId, rowIndex, price, priceBefore, deposit) {
      try {
        requireSb(); await requireAdmin();
        var pid = (_prodRowMap[sheetId] || {})[rowIndex];
        if (!pid) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');
        var row = { price: num(price), price_before: priceBefore === null || priceBefore === undefined ? null : num(priceBefore) };
        if (deposit !== undefined && deposit !== null) row.deposit = Math.min(num(deposit), row.price);
        var r = await sb.from('products').update(row).eq('id', pid);
        if (r.error) {
          if (/price_before/.test(r.error.message)) return err('ยังไม่ได้รันไฟล์ supabase/migrations/2026-11-22-discount.sql ใน SQL Editor');
          return err(r.error.message);
        }
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminUpdateStock: async function (sheetId, productRowIndex, newRemaining) {
      try {
        requireSb(); await requireAdmin();
        var pid = (_prodRowMap[sheetId] || {})[productRowIndex];
        if (!pid) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');
        var r = await sb.from('products').update({ remaining: numOrNull(newRemaining) }).eq('id', pid);
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Saves many stock values in one round trip (the old sheet code
    // needed one write per cell). changes: [{rowIndex, remaining}]
    adminUpdateStockBulk: async function (sheetId, changes) {
      try {
        requireSb(); await requireAdmin();
        if (!changes || !changes.length) return ok({ saved: 0 });
        var map = _prodRowMap[sheetId] || {};
        var byId = {};
        changes.forEach(function (c) {
          var pid = map[c.rowIndex];
          if (pid) byId[pid] = numOrNull(c.remaining);
        });
        var ids = Object.keys(byId);
        if (!ids.length) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');

        // Confirm the rows still exist so the upsert can never
        // insert ghost products for stale ids.
        var existing = await sb.from('products').select('id').in('id', ids);
        if (existing.error) return err(existing.error.message);
        var payload = (existing.data || []).map(function (row) {
          return { id: row.id, list_id: sheetId, remaining: byId[row.id] };
        });
        if (!payload.length) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');

        var r = await sb.from('products').upsert(payload, { onConflict: 'id' });
        if (r.error) return err(r.error.message);
        return ok({ saved: payload.length });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminDeleteProduct: async function (sheetId, productRowIndex) {
      try {
        requireSb(); await requireAdmin();
        var pid = (_prodRowMap[sheetId] || {})[productRowIndex];
        if (!pid) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');
        var r = await sb.from('products').delete().eq('id', pid);
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminToggleProductStatus: async function (sheetId, productRowIndex) {
      try {
        requireSb(); await requireAdmin();
        var pid = (_prodRowMap[sheetId] || {})[productRowIndex];
        if (!pid) return err('ไม่พบสินค้า (กรุณารีเฟรชหน้า)');
        var cur = await sb.from('products').select('status').eq('id', pid).single();
        if (cur.error) return err(cur.error.message);
        var next = String(cur.data.status).trim() === 'Open' ? 'Closed' : 'Open';
        var r = await sb.from('products').update({ status: next }).eq('id', pid);
        if (r.error) return err(r.error.message);
        return ok({ newStatus: next });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Customer summary ──────────────────────────────────────
    adminGenerateCustomerSummary: async function (sheetId, customerName, startDate, endDate) {
      try {
        requireSb(); await requireAdmin();
        var target = String(customerName || '').trim();
        var q = sb.from('orders')
          .select('product,qty,total,total_yuan,full_price,total_full,created_at')
          .eq('list_id', sheetId)
          .eq('customer', target);
        if (startDate) {
          q = q.gte('created_at', new Date(startDate + 'T00:00:00').toISOString());
        }
        if (endDate) {
          var exclusiveEnd = new Date(endDate + 'T00:00:00');
          exclusiveEnd.setDate(exclusiveEnd.getDate() + 1);
          q = q.lt('created_at', exclusiveEnd.toISOString());
        }
        var qr = await q.order('created_at', { ascending: true });
        if (qr.error) return err(qr.error.message);
        var customerOrders = qr.data || [];

        if (!customerOrders.length) return err('ไม่พบรายการสั่งซื้อในช่วงวันที่เลือก');

        var totalFull = 0, totalDeposit = 0, totalYuan = 0, lines = [];
        customerOrders.forEach(function (r, idx) {
          totalFull += num(r.total_full);
          totalDeposit += num(r.total);
          totalYuan += num(r.total_yuan);
          lines.push((idx + 1) + '. ' + r.product + ' (' + num(r.full_price) + ' x ' + (num(r.qty) || 1) + ')');
        });

        return ok({
          customerName: customerName,
          orderLines: lines,
          totalFull: totalFull,
          totalDeposit: totalDeposit,
          totalYuan: totalYuan,
          remaining: totalFull - totalDeposit
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Image upload (Cloudinary, signed by supabase/functions/cloudinary) ──
    // The function holds the account keys and falls back to the next account
    // when one refuses (e.g. its storage is full).
    adminUploadImage: async function (base64Image) {
      try {
        requireSb(); await requireAdmin();
        var res = JSON.parse(await invokeCloudinary('upload', { file: base64Image }));
        if (res.status === 'Success' && res.fallback) {
          var note = 'อัปโหลดรูปไปบัญชีสำรอง ' + res.cloud + ' — บัญชีหลักไม่รับ: ' + res.fallback;
          console.warn('[upload] ' + note);
          if (typeof window.toast === 'function') window.toast(note, 'error');
        }
        return J(res);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // AI product lookup — Supabase Edge Function "identify-product" (holds
    // the Google keys server-side). Returns { name, imageUrl, pageUrl }.
    // opts.variant + opts.product: name one variant of that product instead
    adminIdentifyProduct: async function (image, opts) {
      try {
        requireSb(); await requireAdmin();
        opts = opts || {};
        var r = await sb.functions.invoke('identify-product', {
          body: { image: image, variant: !!opts.variant, product: String(opts.product || '') }
        });
        if (r.error) {
          var st = r.error.context && r.error.context.status;
          if (st === 404) return err('AI ใช้งานไม่ได้ — ยังไม่ได้ deploy ฟังก์ชัน identify-product');
          // 504 / 546 = Supabase stopped a request that ran too long
          return err('AI ไม่ตอบ' + (st ? ' (' + st + ')' : '') + ' — อาจใช้เวลานานเกินไปหรือเน็ตหลุด ลองใหม่อีกครั้ง');
        }
        var d = r.data || {};
        if (d.error) return err(d.error);
        return ok({ name: String(d.name || ''), imageUrl: String(d.imageUrl || ''), imageData: String(d.imageData || ''), pageUrl: String(d.pageUrl || '') });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Ask Faye — Supabase Edge Function "faye-chat" turns a typed sentence into one
    // action ({ do, say, customer, item, qty, panel, from, to, query }); see the function.
    // 'admin', 'pos' or null for the signed-in login (pages use it to pick where to go)
    getMyRole: async function () {
      try {
        requireSb();
        if (!(await getSession())) return ok({ role: null });
        return ok({ role: await myRole() });
      } catch (e) { return ok({ role: null }); }
    },

    // Admin adds items to a customer's bill (gifts recounted on that bill). items like
    // submit_order: [{ id, quantity, isDeposit, selectedOption }]. Returns added + owed.
    adminAddItems: async function (listId, customer, bill, items) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.rpc('admin_add_items', { p_list_id: listId, p_customer: String(customer || ''), p_bill: Number(bill) || 1, p_items: items || [] });
        if (r.error) {
          if (/admin_add_items/.test(r.error.message)) return err('ยังไม่ได้รันไฟล์ supabase/migrations/2026-11-22c-gift-bills.sql ใน SQL Editor');
          return err(r.error.message);
        }
        var d = r.data || {};
        if (d.status !== 'Success') return err(d.message || 'เพิ่มสินค้าไม่สำเร็จ');
        return ok({ added: Number(d.added) || 0, owed: Number(d.owed) || 0, gifts: d.gifts || [], customer: d.customer || customer });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // POS: this login's role and the rounds it may sell from (rounds: null = every round)
    getMyPosRounds: async function () {
      try {
        requireSb();
        if (!(await getSession())) return ok({ role: null, rounds: [] });
        var role = await myRole();
        if (role === 'admin') return ok({ role: role, rounds: null });
        var r = await sb.rpc('my_pos_lists');
        return ok({ role: role, rounds: r.error ? null : (r.data || []) });
      } catch (e) { return ok({ role: null, rounds: [] }); }
    },

    // admin → ทีมงาน: list | create | rounds | role | password | remove (staff-users function)
    adminStaff: async function (action, data) {
      try {
        requireSb(); await requireAdmin();
        var body = Object.assign({ action: action }, data || {});
        if (body.email) body.email = toAdminEmail(body.email);
        var r = await sb.functions.invoke('staff-users', { body: body });
        if (r.error) {
          var st = r.error.context && r.error.context.status;
          return err(st === 404 ? 'ยังไม่ได้ deploy ฟังก์ชัน staff-users' : 'ติดต่อเซิร์ฟเวอร์ไม่ได้' + (st ? ' (' + st + ')' : ''));
        }
        var d = r.data || {};
        if (!d.ok) return err(d.message || 'ทำรายการไม่สำเร็จ');
        return ok(d);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ตั้งค่าร้าน → ระบบอัตโนมัติ: switches and last runs from app_settings, and from the
    // shop-status Edge Function whether each one's secrets are set (yes / no only).
    // secrets: null = shop-status isn't deployed yet (the card says so).
    adminAutomation: async function () {
      try {
        requireSb(); await requireAdmin();
        var keys = ['slip_verify', 'sheets', 'sheets_last', 'iship'];
        var res = await Promise.all([
          sb.functions.invoke('shop-status', { body: {} }).catch(function (e) { return { error: e }; }),
          sb.from('app_settings').select('key, value').in('key', keys)
        ]);
        if (res[1].error) return err(res[1].error.message);
        var v = {};
        (res[1].data || []).forEach(function (r) { v[r.key] = r.value || {}; });
        var st = !res[0].error && res[0].data && res[0].data.ok ? res[0].data : null;
        var last = v.sheets_last || {}, sender = v.iship || {};
        return ok({
          secrets: st && { slip: !!st.slip, sheets: !!st.sheets, iship: !!st.iship, ishipHook: !!st.ishipHook, gemini: !!st.gemini },
          slipOn: !!(v.slip_verify && v.slip_verify.on),
          sheet: !!(v.sheets && v.sheets.url),
          sheetsLast: last.at ? { at: String(last.at), auto: last.by === 'auto', error: last.error ? String(last.error).slice(0, 200) : '' } : null,
          ishipSender: Object.keys(sender).length > 0
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    // The slip check switch (app_settings 'slip_verify'.on, read by the slip RPCs); other fields kept
    adminSetSlipVerify: async function (on) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('app_settings').select('value').eq('key', 'slip_verify').maybeSingle();
        if (r.error) return err(r.error.message);
        var value = Object.assign({}, (r.data && r.data.value) || {}, { on: !!on });
        var w = await sb.from('app_settings').upsert({ key: 'slip_verify', value: value, updated_at: new Date().toISOString() });
        if (w.error) return err(w.error.message);
        return ok({ on: value.on });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    adminFayeAsk: async function (text, ctx) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.functions.invoke('faye-chat', { body: Object.assign({ text: String(text || '') }, ctx || {}) });
        if (r.error) {
          console.error('faye-chat', r.error.context && r.error.context.status, r.error);
          return err('ขอโทษครับ ตอนนี้หัวผมตื้อไปแป๊บ… ลองถามใหม่อีกทีนะ');
        }
        var d = r.data || {};
        if (!d.ok) return err(d.message || 'ขอโทษครับ ตอนนี้หัวผมตื้อไปแป๊บ… ลองถามใหม่อีกทีนะ');
        return ok({ action: d });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // iShip shipping — Supabase Edge Function "iship" (holds the iShip token).
    // action: couriers | quote | create | trace | pickup; see the function.
    adminIship: async function (action, payload) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.functions.invoke('iship', { body: Object.assign({ action: action }, payload || {}) });
        if (r.error) {
          var st = r.error.context && r.error.context.status;
          if (st === 404) return err('iShip ใช้งานไม่ได้ — ยังไม่ได้ deploy ฟังก์ชัน iship');
          return err('iShip ไม่ตอบ' + (st ? ' (' + st + ')' : '') + ' — ลองใหม่อีกครั้ง');
        }
        var d = r.data || {};
        if (d.error) return err(d.error);
        return ok(d);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Website orders → status Google Sheet (supabase/functions/sheets-sync)
    // action: 'sync' (default) or 'preview' (lists the changes, writes nothing)
    adminSheetsSync: async function (action) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.functions.invoke('sheets-sync', { body: { action: action || 'sync' } });
        if (r.error) {
          var st = r.error.context && r.error.context.status;
          if (st === 404) return err('ยังไม่ได้ deploy ฟังก์ชัน sheets-sync');
          return err('อัปเดตชีตไม่สำเร็จ' + (st ? ' (' + st + ')' : '') + ' — ลองใหม่อีกครั้ง');
        }
        var d = r.data || {};
        return d.error ? err(d.error) : ok(d);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ── Tags dictionary (supabase/migrations/2026-11-11-tags.sql, js/tags.js) ──
    adminGetTagTerms: async function () {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('tag_terms').select('id,kind,tag,aliases,minus').order('tag');
        if (r.error) {
          if (/tag_terms/.test(r.error.message || '')) return err('ต้องรันไฟล์ supabase/migrations/2026-11-11-tags.sql ใน SQL Editor ก่อน');
          return err(r.error.message);
        }
        return ok({ terms: r.data || [] });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    adminSaveTagTerm: async function (t) {
      try {
        requireSb(); await requireAdmin();
        var clean = function (a) { return (a || []).map(function (x) { return String(x).trim(); }).filter(Boolean).slice(0, 50); };
        var row = { kind: t.kind, tag: String(t.tag || '').trim().slice(0, 80), aliases: clean(t.aliases), minus: clean(t.minus), updated_at: new Date().toISOString() };
        if (!row.tag) return err('กรุณาใส่ชื่อแท็ก');
        var q = t.id ? sb.from('tag_terms').update(row).eq('id', t.id) : sb.from('tag_terms').insert(row);
        var r = await q.select('id,kind,tag,aliases,minus').single();
        if (r.error && /kind_check|check constraint/i.test(r.error.message || '')) return err('ต้องรันไฟล์ supabase/migrations/2026-11-13-tags-shop.sql ใน SQL Editor ก่อน');
        if (r.error) return err(/duplicate|unique/i.test(r.error.message || '') ? 'มีคำนี้ในประเภทนี้แล้ว' : r.error.message);
        return ok({ term: r.data });
      } catch (e) { return e.__json || err(e.message || e); }
    },
    adminDeleteTagTerm: async function (id) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('tag_terms').delete().eq('id', id).select('id');
        if (r.error) return err(r.error.message);
        if (!r.data || !r.data.length) return err('ไม่พบแท็กนี้');
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Purchase Orders LOG (supabase/functions/sheets-sync): the Google Sheet is the record
    // action: list · add · update · pictures · track
    adminPurchaseOrders: async function (action, po) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.functions.invoke('sheets-sync', { body: { action: 'po-' + action, po: po } });
        if (r.error) {
          var st = r.error.context && r.error.context.status;
          return err('เชื่อมต่อชีตไม่สำเร็จ' + (st ? ' (' + st + ')' : ''));
        }
        var d = r.data || {};
        return d.error ? err(d.error) : ok(d);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Cloudinary photo cleanup (supabase/functions/cloudinary): scan / delete
    adminCloudinary: async function (action, payload) {
      try {
        requireSb(); await requireAdmin();
        return await invokeCloudinary(action, payload);
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // A6 label PDF for one or more tracking numbers (comma-separated). The
    // function returns the PDF itself, which invoke() would read as text, so
    // fetch it directly; the page opens the blob URL.
    // size: '' (A6) or one of iShip's own layouts — 'a7', '100', 'a5'
    adminIshipLabel: async function (tracking, size) {
      try {
        requireSb(); await requireAdmin();
        var s = await getSession();
        var r = await fetch(window.SUPABASE_URL + '/functions/v1/iship', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: window.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + s.access_token },
          body: JSON.stringify({ action: 'label', tracking: tracking, size: size || '' })
        });
        if (r.status === 404) return err('iShip ใช้งานไม่ได้ — ยังไม่ได้ deploy ฟังก์ชัน iship');
        if (!/pdf/.test(r.headers.get('content-type') || '')) {
          var j = {}; try { j = await r.json(); } catch (x) {}
          return err(j.error || 'โหลดใบปะหน้าไม่สำเร็จ (' + r.status + ')');
        }
        return ok({ url: URL.createObjectURL(await r.blob()) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Shop settings stored in app_settings (e.g. 'iship': sender address + parcel defaults)
    adminGetSetting: async function (key) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('app_settings').select('value').eq('key', key).maybeSingle();
        if (r.error) {
          if (/app_settings/.test(r.error.message || '')) return err('รันไฟล์ supabase/migrations/2026-10-31-iship.sql ใน SQL Editor ก่อน');
          return err(r.error.message);
        }
        return ok({ value: (r.data && r.data.value) || {} });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminSaveSetting: async function (key, value) {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('app_settings').upsert({ key: key, value: value || {}, updated_at: new Date().toISOString() }).select('key');
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ตั้งค่าร้าน (app_settings 'shop'). Admin: the whole record, saved values only.
    adminGetShopSettings: async function () {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('app_settings').select('value').eq('key', 'shop').maybeSingle();
        if (r.error) return err(r.error.message);
        var saved = (r.data && r.data.value) || {};
        return ok({ saved: saved, settings: SHOP_RULES.merged(saved) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // One section at a time (each card has its own Save); null = back to the defaults
    adminSaveShopSettings: async function (section, value) {
      try {
        requireSb(); await requireAdmin();
        var c = value === null ? { value: null } : SHOP_RULES.clean(section, value);
        if (c.error) return err('ค่าไม่ถูกต้อง: ' + c.error);
        var r = await sb.rpc('admin_save_shop_section', { p_section: section, p_value: c.value });
        if (r.error) {
          if (/admin_save_shop_section/.test(r.error.message || '')) return err('รันไฟล์ supabase/migrations/2026-12-16-shop-settings.sql ใน SQL Editor ก่อน');
          return err(r.error.message);
        }
        await refreshShop();
        return ok({ settings: window.KagaShop });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Anyone (customer pages too): the public part, merged over the defaults
    getPublicShopSettings: async function () {
      try { await refreshShop(); return ok({ settings: window.KagaShop }); }
      catch (e) { return err(e.message || e); }
    },

    // ════════════════════════════════════════════════════════
    // RESTOCK NOTIFY
    // ════════════════════════════════════════════════════════
    adminGetNotifyEmails: async function () {
      try {
        requireSb();
        var s = await requireAdmin();
        var emails = [];
        if (s.user && s.user.email) emails.push(s.user.email.toLowerCase());
        var r = await sb.from('notify_emails').select('email');
        if (!r.error && r.data) {
          r.data.forEach(function (row) {
            var e2 = String(row.email || '').trim().toLowerCase();
            if (e2 && e2.indexOf('@') !== -1 && emails.indexOf(e2) === -1) emails.push(e2);
          });
        }
        return ok({ emails: emails });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Aggregates orders per product (replaces the old "Summary Order"
    // sheet which was computed by spreadsheet formulas)
    adminGetSummaryOrder: async function (sheetId) {
      try {
        requireSb(); await requireAdmin();
        var data = await fetchOrders(sheetId);
        var byName = {}, orderKeys = [];
        data.forEach(function (r) {
          var name = String(r.product || '').trim();
          if (!name) return;
          if (!byName[name]) {
            byName[name] = { name: name, qty: 0, priceYuan: 0, totalYuan: 0, priceTHB: 0, totalTHB: 0 };
            orderKeys.push(name);
          }
          var g = byName[name];
          g.qty += num(r.qty);
          g.totalYuan += num(r.total_yuan);
          g.totalTHB += num(r.total_full);
          if (num(r.yuan)) g.priceYuan = num(r.yuan);
          if (num(r.full_price)) g.priceTHB = num(r.full_price);
        });
        var rows = orderKeys.map(function (k) { return byName[k]; });
        return ok({ rows: rows });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Web version: opens the user's e-mail client (mailto:) with the
    // restock summary, and a Google Calendar event template.
    // (Browsers cannot send e-mail silently — see README.)
    adminSendRestockNotify: async function (sheetId, shopName, buyDate, note, toEmails, addCalendar) {
      try {
        requireSb(); await requireAdmin();
        var sumJson = JSON.parse(await API.adminGetSummaryOrder(sheetId));
        if (sumJson.status !== 'Success') return err(sumJson.message || 'โหลดข้อมูลไม่สำเร็จ');

        var items = (sumJson.rows || []).filter(function (r) { return r.name && r.qty > 0; });
        var grandTotalYuan = 0, grandTotalTHB = 0;
        items.forEach(function (it) { grandTotalYuan += it.totalYuan; grandTotalTHB += it.totalTHB; });

        var d = new Date(buyDate);
        var dateStr = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });

        var lines = items.map(function (it, i) {
          return (i + 1) + '. ' + it.name + ' x' + it.qty +
            '  (¥' + it.priceYuan + ' / ฿' + it.priceTHB.toLocaleString() + ')' +
            '  รวม ¥' + it.totalYuan + ' / ฿' + it.totalTHB.toLocaleString();
        });

        var body =
          '🛒 แจ้งเตือนสั่งของ: ' + shopName + '\n' +
          'ต้องซื้อวันที่ ' + dateStr + '\n\n' +
          (note ? '📝 ' + note + '\n\n' : '') +
          lines.join('\n') + '\n\n' +
          'รวมทั้งหมด: ¥' + grandTotalYuan + ' / ฿' + grandTotalTHB.toLocaleString() + '\n\n' +
          'ส่งจากระบบ Order Hub Admin • ' + new Date().toLocaleString('th-TH');

        var subject = '🛒 สั่งของ: ' + shopName + ' — ' + dateStr;
        var mailto = 'mailto:' + toEmails.join(',') +
          '?subject=' + encodeURIComponent(subject) +
          '&body=' + encodeURIComponent(body);
        window.open(mailto, '_blank');

        if (addCalendar) {
          if (!toEmails || !toEmails.length) return err('กรุณาเลือกอีเมลผู้เข้าร่วมก่อนเพิ่มลงปฏิทิน');
          function ymd(dt) {
            return dt.getFullYear() +
              String(dt.getMonth() + 1).padStart(2, '0') +
              String(dt.getDate()).padStart(2, '0');
          }
          var dEnd = new Date(d); dEnd.setDate(dEnd.getDate() + 1);
          var desc = 'สั่งของ: ' + shopName + '\n\nรายการ:\n' +
            items.map(function (it) { return '• ' + it.name + ' x' + it.qty + ' (฿' + it.totalTHB + ')'; }).join('\n') +
            '\n\nรวม: ¥' + grandTotalYuan + ' / ฿' + grandTotalTHB +
            (note ? '\n\n📝 ' + note : '');
          var calUrl = 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
            '&text=' + encodeURIComponent('🛒 สั่งของ — ' + shopName) +
            '&dates=' + ymd(d) + '/' + ymd(dEnd) +
            '&details=' + encodeURIComponent(desc) +
            '&add=' + encodeURIComponent(toEmails.join(','));
          window.open(calUrl, '_blank');
        }

        return ok({ sent: toEmails.length, calendar: !!addCalendar });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // ════════════════════════════════════════════════════════
    // STOCK / WAREHOUSE
    // ════════════════════════════════════════════════════════
    adminGetStockProducts: async function () {
      try {
        requireSb(); await requireAdmin();
        var r = await sb.from('stock_items')
          .select('id,seq,parent_id,code,name,image,price,deposit,yuan,stock,status')
          .order('seq', { ascending: true });
        if (r.error) return err(r.error.message);
        var data = r.data || [];
        var reserved = await stockReserved();

        var linked = await sb.from('products')
          .select('source_stock_item_id,list_id')
          .not('source_stock_item_id', 'is', null);
        if (linked.error) return err(linked.error.message);
        var linkedListsByStock = {};
        (linked.data || []).forEach(function (row) {
          var sourceId = row.source_stock_item_id;
          if (!sourceId) return;
          var lists = linkedListsByStock[sourceId] || (linkedListsByStock[sourceId] = {});
          lists[row.list_id] = true;
        });

        var parents = data.filter(function (x) { return !x.parent_id; });
        var childrenByParent = {};
        data.forEach(function (x) {
          if (x.parent_id) {
            (childrenByParent[x.parent_id] = childrenByParent[x.parent_id] || []).push(x);
          }
        });

        _stockRowMap = {};
        var nextRow = 2;
        var products = parents.map(function (p) {
          var pRow = nextRow++;
          _stockRowMap[pRow] = p.id;
          var kids = (childrenByParent[p.id] || []).map(function (c) {
            var cRow = nextRow++;
            _stockRowMap[cRow] = c.id;
            return {
              stockItemId: c.id,
              parentStockItemId: p.id,
              rowIndex: cRow,
              id: c.code || '',
              name: c.name || '',
              image: c.image || '',
              stock: c.stock === null || c.stock === undefined ? null : Number(c.stock),
              reserved: num(reserved[c.id])
            };
          });
          return {
            stockItemId: p.id,
            rowIndex: pRow,
            id: p.code || '',
            name: p.name || '',
            image: p.image || '',
            price: num(p.price),
            deposit: num(p.deposit),
            yuan: num(p.yuan),
            stock: p.stock === null || p.stock === undefined ? null : Number(p.stock),
            reserved: num(reserved[p.id]),
            status: p.status || 'Open',
            linkedListCount: Object.keys(linkedListsByStock[p.id] || {}).length,
            linkedListIds: Object.keys(linkedListsByStock[p.id] || {}),
            children: kids
          };
        });
        return ok({ products: products });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminFindStockByBarcode: async function (barcode) {
      try {
        requireSb(); await requireAdmin();
        var code = String(barcode || '').trim();
        if (!code) return err('กรุณากรอกบาร์โค้ด');
        var matches = await fetchStockBarcodeMatches([code]);
        if (!matches.length) return ok({ found: false, barcode: code });

        var match = matches[0];
        var parent = null;
        if (match.parent_id) {
          var pr = await sb.from('stock_items')
            .select('id,code,name,image,stock')
            .eq('id', match.parent_id)
            .single();
          if (pr.error) return err(pr.error.message);
          parent = pr.data;
        }
        return ok({
          found: true,
          barcode: code,
          item: {
            id: match.id,
            code: match.code || '',
            name: match.name || '',
            image: match.image || '',
            stock: match.stock === null || match.stock === undefined ? null : Number(match.stock),
            isOption: !!match.parent_id,
            parentId: match.parent_id || '',
            parentName: parent ? String(parent.name || '') : ''
          }
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminCreateStockProduct: async function (product, opts) {
      try {
        requireSb(); await requireAdmin();
        var pr = num(product.price), dep = num(product.deposit), yu = num(product.yuan);
        var st = product.status || 'Open';

        var requestedCodes = (!opts || !opts.length)
          ? [String(product.id || '').trim()]
          : opts.map(function (o) { return String(o.id || '').trim(); });
        var seenCodes = {};
        for (var ci = 0; ci < requestedCodes.length; ci++) {
          var codeKey = normalizeBarcode(requestedCodes[ci]);
          if (!codeKey) return err('กรุณากรอกบาร์โค้ดสินค้าให้ครบ');
          if (seenCodes[codeKey]) return err('บาร์โค้ดซ้ำในแบบฟอร์ม: ' + requestedCodes[ci]);
          seenCodes[codeKey] = true;
        }
        var existingCodes = await fetchStockBarcodeMatches(requestedCodes);
        if (existingCodes.length) {
          return err('บาร์โค้ด ' + existingCodes[0].code + ' มีอยู่ในคลังแล้ว (' + existingCodes[0].name + ')');
        }

        if (!opts || !opts.length) {
          var r1 = await sb.from('stock_items').insert({
            parent_id: null,
            code: String(product.id || ''),
            name: String(product.name || ''),
            image: String(product.image || ''),
            price: pr, deposit: dep, yuan: yu,
            stock: numOrNull(product.stock),
            status: st
          });
          if (r1.error) return err(r1.error.message);
        } else {
          var rp = await sb.from('stock_items').insert({
            parent_id: null,
            code: '',
            name: String(product.name || ''),
            image: String(product.image || ''),
            price: pr, deposit: dep, yuan: yu,
            stock: null,
            status: st
          }).select().single();
          if (rp.error) return err(rp.error.message);
          var kidRows = opts.map(function (o) {
            return {
              parent_id: rp.data.id,
              code: String(o.id || ''),
              name: String(o.name || ''),
              image: String(o.image || ''),
              price: pr, deposit: dep, yuan: yu,
              stock: numOrNull(o.stock),
              status: st
            };
          });
          var rc = await sb.from('stock_items').insert(kidRows);
          if (rc.error) return err(rc.error.message);
        }
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminUpdateStockRow: async function (rowIndex, isChild, id, name, image, price, deposit, yuan, stock, status) {
      try {
        requireSb(); await requireAdmin();
        var sid = _stockRowMap[rowIndex];
        if (!sid) return err('ไม่พบสินค้าในคลัง (กรุณารีเฟรช)');
        var r = await sb.from('stock_items').update({
          code: String(id || ''),
          name: String(name || ''),
          image: String(image || ''),
          price: num(price), deposit: num(deposit), yuan: num(yuan),
          stock: numOrNull(stock),
          status: status || 'Open'
        }).eq('id', sid);
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Copies warehouse catalog fields to products that were previously pushed
    // into order lists. The per-list `remaining` value is intentionally not
    // touched because each shop tracks its own sellable quantity.
    adminSyncStockProductToLinked: async function (parentRowIndex) {
      try {
        requireSb(); await requireAdmin();
        var parentId = _stockRowMap[parentRowIndex];
        if (!parentId) return err('ไม่พบสินค้าในคลัง (กรุณารีเฟรช)');

        var parentResult = await sb.from('stock_items')
          .select('id,parent_id,code,name,image,price,deposit,yuan,status')
          .eq('id', parentId)
          .single();
        if (parentResult.error) return err(parentResult.error.message);
        if (parentResult.data.parent_id) return err('กรุณาซิงก์จากสินค้าหลัก');

        var childrenResult = await sb.from('stock_items')
          .select('id,seq,code,name')
          .eq('parent_id', parentId)
          .order('seq', { ascending: true });
        if (childrenResult.error) return err(childrenResult.error.message);

        var parent = parentResult.data;
        var children = childrenResult.data || [];
        var payload = {
          name: String(parent.name || ''),
          image: String(parent.image || ''),
          price: num(parent.price),
          deposit: num(parent.deposit),
          yuan: num(parent.yuan),
          status: parent.status || 'Open',
          options: children.map(function (child) {
            return String(child.name || '') + ':' + String(child.code || '');
          }).join(',')
        };
        // Option products use an independent parent code. For single products,
        // the warehouse barcode remains the product barcode in every shop.
        if (!children.length) payload.code = String(parent.code || '');

        var updated = await sb.from('products')
          .update(payload)
          .eq('source_stock_item_id', parentId)
          .select('id,list_id');
        if (updated.error) return err(updated.error.message);

        var listIds = {};
        (updated.data || []).forEach(function (row) { listIds[row.list_id] = true; });
        return ok({
          updatedProducts: (updated.data || []).length,
          updatedLists: Object.keys(listIds).length
        });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminAppendStockChild: async function (parentRowIndex, childObj) {
      try {
        requireSb(); await requireAdmin();
        var pid = _stockRowMap[parentRowIndex];
        if (!pid) return err('ไม่พบสินค้าหลัก (กรุณารีเฟรช)');
        var pr = await sb.from('stock_items').select('*').eq('id', pid).single();
        if (pr.error) return err(pr.error.message);
        var p = pr.data;
        var r = await sb.from('stock_items').insert({
          parent_id: pid,
          code: String(childObj.id || ''),
          name: String(childObj.name || ''),
          image: String(childObj.image || ''),
          price: num(p.price), deposit: num(p.deposit), yuan: num(p.yuan),
          stock: numOrNull(childObj.stock),
          status: p.status || 'Open'
        });
        if (r.error) return err(r.error.message);
        return ok({});
      } catch (e) { return e.__json || err(e.message || e); }
    },

    adminDeleteStockProduct: async function (parentRowIndex, childRowIndexes) {
      try {
        requireSb(); await requireAdmin();
        var pid = _stockRowMap[parentRowIndex];
        if (!pid) return err('ไม่พบสินค้าในคลัง (กรุณารีเฟรช)');
        var photos = await stockPhotos([pid]);
        // Children are removed automatically (ON DELETE CASCADE)
        var r = await sb.from('stock_items').delete().eq('id', pid);
        if (r.error) return err(r.error.message);
        return ok({ photos: await cleanupPhotos(photos) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Delete many warehouse products at once (children cascade; linked
    // listings in order lists stay, just unlinked via ON DELETE SET NULL).
    adminDeleteStockProductsBulk: async function (parentRowIndexes) {
      try {
        requireSb(); await requireAdmin();
        var ids = (parentRowIndexes || []).map(function (ri) { return _stockRowMap[ri]; }).filter(Boolean);
        if (!ids.length) return err('ไม่พบสินค้าในคลัง (กรุณารีเฟรช)');
        var photos = await stockPhotos(ids);
        var deleted = 0;
        // Chunked so a huge warehouse doesn't overflow the request URL
        for (var i = 0; i < ids.length; i += 100) {
          var r = await sb.from('stock_items').delete().in('id', ids.slice(i, i + 100)).select('id');
          if (r.error) return err(r.error.message + (deleted ? ' (ลบไปแล้ว ' + deleted + ' รายการ)' : ''));
          deleted += (r.data || []).length;
        }
        return ok({ deleted: deleted, photos: await cleanupPhotos(photos) });
      } catch (e) { return e.__json || err(e.message || e); }
    },

    // Import warehouse stock into an order list.
    // items: [{ parentRowIndex, qty, childQty: { childRowIndex: qty } }]
    //   • single product      → moves `qty` (unlimited stays unlimited)
    //   • product w/ variants → moves only the chosen per-variant amounts;
    //                           an unlimited variant is included as unlimited
    // Anything already in the target list is ADDED to that listing (stock is
    // summed, new variants appended) instead of failing or making a copy.
    adminPushStockToShop: async function (targetSheetId, items) {
      try {
        requireSb(); await requireAdmin();
        items = items || [];
        var wantedIds = [];
        function want(id) { if (id && wantedIds.indexOf(id) === -1) wantedIds.push(id); }
        items.forEach(function (item) {
          want(_stockRowMap[item.parentRowIndex]);
          Object.keys(item.childQty || {}).forEach(function (ri) { want(_stockRowMap[ri]); });
        });
        if (!wantedIds.length) return err('ไม่มีสินค้าที่นำเข้าได้');
        var all = await sb.from('stock_items')
          .select('id,seq,parent_id,code,name,image,price,deposit,yuan,stock,status')
          .in('id', wantedIds);
        if (all.error) return err(all.error.message);
        var byId = {};
        (all.data || []).forEach(function (row) { byId[row.id] = row; });

        // Listings already in the target list: linked by warehouse id, or —
        // for single products imported before linking existed — same barcode
        var parentIds = items.map(function (it) { return _stockRowMap[it.parentRowIndex]; }).filter(Boolean);
        var exBySource = {}, exByCode = {};
        var exr = await sb.from('products')
          .select('id,code,remaining,options,option_details,source_stock_item_id')
          .eq('list_id', targetSheetId).in('source_stock_item_id', parentIds);
        if (exr.error) return err(exr.error.message);
        (exr.data || []).forEach(function (x) { if (!exBySource[x.source_stock_item_id]) exBySource[x.source_stock_item_id] = x; });
        var singleCodes = items.filter(function (it) { return !Object.keys(it.childQty || {}).length; })
          .map(function (it) { var p = byId[_stockRowMap[it.parentRowIndex]]; return p && p.code ? String(p.code) : ''; })
          .filter(Boolean);
        if (singleCodes.length) {
          var exc = await sb.from('products')
            .select('id,code,remaining,options,option_details,source_stock_item_id')
            .eq('list_id', targetSheetId).in('code', singleCodes);
          if (exc.error) return err(exc.error.message);
          (exc.data || []).forEach(function (x) { exByCode[String(x.code)] = x; });
        }

        function isTracked(v) { return v !== null && v !== undefined && v !== ''; }
        function sameKey(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
        // Older listings may only have the "Name:code,…" string — rebuild details from it
        function detailsOf(x) {
          if (Array.isArray(x.option_details) && x.option_details.length) {
            return x.option_details.map(function (o) { var c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; });
          }
          return String(x.options || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).map(function (s) {
            var i = s.indexOf(':');
            return { name: i === -1 ? s : s.slice(0, i).trim(), code: i === -1 ? '' : s.slice(i + 1).trim(), image: '', remaining: null };
          });
        }
        function totalOf(det) {
          return det.every(function (d) { return isTracked(d.remaining); })
            ? det.reduce(function (s, d) { return s + Number(d.remaining); }, 0) : null;
        }
        function optionsOf(det) { return det.map(function (d) { return d.code ? d.name + ':' + d.code : d.name; }).join(','); }

        // Validate everything and plan every write BEFORE touching the database,
        // so a bad item never leaves a half-done import
        // Moving pieces into a round reserves them; the warehouse count itself only
        // goes down when an order ships. Free = on the shelf − already reserved.
        var held = await stockReserved();
        function free(x) { return Math.max(0, Number(x.stock) - num(held[x.id])); }
        var inserts = [], updates = [];
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          var pid = _stockRowMap[item.parentRowIndex];
          var p = pid && byId[pid];
          if (!p || !p.name) continue;
          var childRows = Object.keys(item.childQty || {});

          if (!childRows.length) {
            var qty = Math.floor(Number(item.qty));
            if (!(qty >= 1)) return err('จำนวนต้องมากกว่า 0 ("' + p.name + '")');
            var tracked = isTracked(p.stock);
            if (tracked && free(p) < qty) {
              return err('สต็อกในคลังไม่พอสำหรับ "' + p.name + '" (ว่าง ' + free(p) + ' ชิ้น)');
            }
            var ex1 = exBySource[pid] || (p.code ? exByCode[String(p.code)] : null);
            if (ex1) {
              // Add to what is left in the list. Unlimited warehouse stock keeps
              // the listing unlimited; a tracked import onto an unlimited listing
              // makes it exactly `qty` (the units now reserved for it).
              updates.push({ id: ex1.id, patch: {
                remaining: tracked ? (isTracked(ex1.remaining) ? Number(ex1.remaining) : 0) + qty : null,
                source_stock_item_id: p.id
              } });
            } else {
              inserts.push({
                list_id: targetSheetId, source_stock_item_id: p.id,
                code: p.code || randomCode(), name: p.name, image: p.image || '',
                price: num(p.price), deposit: num(p.deposit), remaining: tracked ? qty : null,
                status: p.status || 'Open', yuan: num(p.yuan), options: '',
                // Keep every row of the bulk insert on the same JSON shape
                option_details: []
              });
            }
            continue;
          }

          var chosen = [];
          for (var c = 0; c < childRows.length; c++) {
            var k = byId[_stockRowMap[childRows[c]]];
            if (!k || !k.name || k.parent_id !== p.id) continue;
            var kTracked = isTracked(k.stock);
            var q = Math.floor(Number(item.childQty[childRows[c]]));
            if (kTracked) {
              if (!(q >= 1)) continue;
              if (free(k) < q) {
                return err('สต็อกในคลังไม่พอสำหรับ "' + p.name + ' — ' + k.name + '" (ว่าง ' + free(k) + ' ชิ้น)');
              }
            }
            chosen.push({ k: k, q: kTracked ? q : null });
          }
          if (!chosen.length) continue;
          chosen.sort(function (a, b) { return Number(a.k.seq) - Number(b.k.seq); });

          var ex2 = exBySource[pid];
          if (ex2) {
            var det = detailsOf(ex2);
            chosen.forEach(function (ch) {
              var hit = null;
              if (ch.k.code) hit = det.find(function (d) { return sameKey(d.code, ch.k.code); });
              if (!hit) hit = det.find(function (d) { return sameKey(d.name, ch.k.name); });
              if (hit) {
                hit.remaining = ch.q === null ? null : (isTracked(hit.remaining) ? Number(hit.remaining) : 0) + ch.q;
                if (!hit.image && ch.k.image) hit.image = ch.k.image;
                if (!hit.code && ch.k.code) hit.code = ch.k.code;
              } else {
                det.push({ name: String(ch.k.name), code: String(ch.k.code || ''), image: String(ch.k.image || ''), remaining: ch.q });
              }
            });
            updates.push({ id: ex2.id, patch: { remaining: totalOf(det), options: optionsOf(det), option_details: det } });
          } else {
            var newDet = chosen.map(function (ch) {
              return { name: String(ch.k.name), code: String(ch.k.code || ''), image: String(ch.k.image || ''), remaining: ch.q };
            });
            inserts.push({
              list_id: targetSheetId, source_stock_item_id: p.id,
              code: randomCode(), name: p.name, image: p.image || '',
              price: num(p.price), deposit: num(p.deposit), remaining: totalOf(newDet),
              status: p.status || 'Open', yuan: num(p.yuan),
              options: optionsOf(newDet), option_details: newDet
            });
          }
        }
        if (!inserts.length && !updates.length) return err('ไม่มีสินค้าที่นำเข้าได้');

        if (inserts.length) {
          var r = await sb.from('products').insert(inserts);
          if (r.error) {
            var insertMessage = String(r.error.message || '');
            var insertDetails = String(r.error.details || '');
            var insertText = (insertMessage + ' ' + insertDetails).toLowerCase();
            if (r.error.code === 'PGRST204' && insertText.indexOf('option_details') !== -1) {
              return err('กรุณาอัปเดตฐานข้อมูลด้วยไฟล์ supabase/schema.sql ก่อนนำเข้าสินค้าที่มีตัวเลือก');
            }
            return err(insertMessage || insertDetails || 'นำสินค้าเข้าไม่สำเร็จ');
          }
        }
        for (var u = 0; u < updates.length; u++) {
          var up = await sb.from('products').update(updates[u].patch).eq('id', updates[u].id);
          if (up.error) return err('เพิ่มสต็อกให้สินค้าที่มีอยู่ไม่สำเร็จ: ' + up.error.message + ' — กรุณาตรวจสต็อกคลังและรายการ');
        }

        return ok({ pushed: inserts.length + updates.length, added: inserts.length, merged: updates.length });
      } catch (e) { return e.__json || err(e.message || e); }
    }
  };

  // Checkout ids make order submission retries idempotent
  window.__newCheckoutId = function () {
    try {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  };

  window.__api = API;
  window.__sbSignOut = function () {
    _adminVerified = false; _myRole = undefined;
    return sb ? sb.auth.signOut() : Promise.resolve();
  };

  // ════════════════════════════════════════════════════════════
  // google.script.run emulation
  // ════════════════════════════════════════════════════════════
  // How many server calls are waiting; pages can listen for "apibusy" (Faye thinks).
  var _busy = 0;
  function apiBusy(step) {
    _busy = Math.max(0, _busy + step);
    try { window.dispatchEvent(new CustomEvent('apibusy', { detail: _busy })); } catch (e) {}
  }
  function makeRunner() {
    var onSuccess = null, onFailure = null;
    var chain = {};
    var proxy = new Proxy(chain, {
      get: function (t, prop) {
        if (prop === 'withSuccessHandler') return function (fn) { onSuccess = fn; return proxy; };
        if (prop === 'withFailureHandler') return function (fn) { onFailure = fn; return proxy; };
        if (prop === 'withUserObject') return function () { return proxy; };
        if (typeof prop !== 'string') return undefined;
        return function () {
          var args = Array.prototype.slice.call(arguments);
          apiBusy(1);
          Promise.resolve()
            .then(function () {
              var fn = API[prop];
              if (!fn) throw new Error('Unknown server function: ' + prop);
              return fn.apply(API, args);
            })
            .then(function (res) {
              if (onSuccess) { try { onSuccess(res); } catch (e) { console.error(e); } }
            })
            .catch(function (e) {
              console.error('[api] ' + prop + ':', e);
              if (onFailure) { try { onFailure(e); } catch (e2) { console.error(e2); } }
            })
            .then(function () { apiBusy(-1); });
        };
      }
    });
    return proxy;
  }

  window.google = window.google || {};
  window.google.script = {
    run: new Proxy({}, {
      get: function (t, prop) { return makeRunner()[prop]; }
    }),
    host: { close: function () {} }
  };

  // Repeat visits: sw.js keeps the versioned files and the shop pages (see its comments).
  // Registered after the page has loaded so it never competes with the first visit.
  // Off on this PC's test server unless localStorage 'kaga-sw' = 'on'.
  try {
    var local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
    if ('serviceWorker' in navigator && (!local || localStorage.getItem('kaga-sw') === 'on')) {
      window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
    }
  } catch (e) { /* no service worker: the site works as before */ }
})();
