// ตั้งค่าร้าน (admin → ⚙️ ตั้งค่าร้าน): one card per section of app_settings 'shop', each with
// its own บันทึก, ค่าเริ่มต้น (back to today's shop) and a live preview. The rules, defaults and
// colour maths are KagaShopRules in js/api.js; the server checks them again on save.
// Everything typed here goes onto the page as text (textContent), never as HTML.
(function () {
  var R = window.KagaShopRules;
  var TIER = { Basic: 'tier-basic', Advanced: 'tier-adv', Premium: 'tier-prem' };

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function field(label, control, hint) {
    var l = h('label', 'set-field');
    l.appendChild(h('span', 'set-label', label));
    l.appendChild(control);
    if (hint) l.appendChild(h('small', 'set-hint', hint));
    return l;
  }
  // A text box bound to v[key]; changed() runs on every keystroke
  function box(v, key, opts, changed) {
    opts = opts || {};
    var i = h(opts.lines ? 'textarea' : 'input', 'set-input');
    if (!opts.lines) i.type = opts.type || 'text';
    if (opts.lines) i.rows = opts.lines;
    if (opts.placeholder) i.placeholder = opts.placeholder;
    if (opts.max) i.maxLength = opts.max * 4; // letters as people see them are checked on save
    if (opts.inputmode) i.inputMode = opts.inputmode;
    i.autocomplete = 'off';
    i.value = v[key] || '';
    i.oninput = function () { v[key] = i.value; changed(); };
    return i;
  }

  // Card frame: title + tier badge, body, then ค่าเริ่มต้น / บันทึก
  function card(section, icon, title, tier, desc, read, reload) {
    var c = h('section', 'section-card set-card');
    c.id = 'set-' + section;
    var head = h('div', 'section-card-header');
    var t = h('div', 'section-card-title');
    t.appendChild(addIcon(h('span', '', title + ' '), icon));
    t.appendChild(h('span', 'set-tier ' + TIER[tier], tier));
    head.appendChild(t);
    c.appendChild(head);
    if (desc) c.appendChild(h('p', 'set-desc', desc));
    var body = h('div', 'set-body');
    c.appendChild(body);
    var foot = h('div', 'set-foot');
    var msg = h('span', 'set-msg');
    msg.setAttribute('role', 'status');
    var reset = makeBtn('btn btn-ghost btn-sm', 'ค่าเริ่มต้น');
    reset.type = 'button';
    var save = makeBtn('btn btn-primary btn-sm', 'บันทึก');
    save.type = 'button';
    reset.onclick = function () {
      askConfirm('กลับไปใช้ “' + title + '” แบบเดิมของร้าน (ค่าเริ่มต้น)? ค่าที่ตั้งไว้ในส่วนนี้จะหายไป', 'ใช้ค่าเริ่มต้น').then(function (yes) {
        if (!yes) return;
        go(null, 'กลับเป็นค่าเริ่มต้นแล้ว');
      });
    };
    save.onclick = function () {
      var value = read();
      var c = R.clean(section, value);
      if (c.error) { msg.textContent = 'ตรวจช่องที่ขึ้นสีแดงอีกครั้ง'; mark(c.error); return; }
      go(c.value, 'บันทึกแล้ว — ลูกค้าจะเห็นเมื่อเปิดหน้าร้านครั้งถัดไป');
    };
    function mark(key) {
      var bad = body.querySelector('[data-key="' + key + '"]');
      if (bad) { bad.classList.add('set-bad'); bad.scrollIntoView({ block: 'center', behavior: 'smooth' }); var i = bad.querySelector('input,textarea,select'); if (i) i.focus(); }
    }
    function go(value, done) {
      save.disabled = reset.disabled = true;
      msg.textContent = 'กำลังบันทึก...';
      apiCall('adminSaveShopSettings', section, value).then(function (res) {
        save.disabled = reset.disabled = false;
        if (res.status !== 'Success') { msg.textContent = ''; toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
        msg.textContent = '';
        toast(done, 'success');
        reload(res.settings[section]);
      });
    }
    body.addEventListener('input', function (e) { var f = e.target.closest('[data-key]'); if (f) f.classList.remove('set-bad'); });
    foot.appendChild(msg); foot.appendChild(reset); foot.appendChild(save);
    c.appendChild(foot);
    return { el: c, body: body };
  }
  function keyed(key, node) { node.setAttribute('data-key', key); return node; }
  // An on/off switch bound to v[key]
  function check(v, key, label, changed) {
    var l = keyed(key, h('label', 'set-check'));
    var i = h('input'); i.type = 'checkbox'; i.checked = !!v[key];
    i.onchange = function () { v[key] = i.checked; if (changed) changed(); };
    l.appendChild(i); l.appendChild(h('span', '', label));
    return l;
  }
  // A drop-down bound to v[key]; opts = [[value, label], ...]
  function choose(v, key, opts, changed) {
    var sel = h('select', 'set-input');
    opts.forEach(function (o) { var e = h('option', '', o[1]); e.value = o[0]; e.selected = v[key] === o[0]; sel.appendChild(e); });
    sel.onchange = function () { v[key] = sel.value; if (changed) changed(); };
    return sel;
  }

  // At most 512px wide or tall; PNG stays PNG so a see-through logo keeps its see-through background
  function shrinkPic(dataUrl, png, done) {
    var img = new Image();
    img.onload = function () {
      var k = Math.min(1, 512 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      done(png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = function () { done(null); };
    img.src = dataUrl;
  }
  // A picture: preview, upload (shrunk to 512px, then Cloudinary) and back to the shop's own
  function picture(v, key, label, hint, changed, section) {
    var d = R.defaults(section || 'info')[key];
    var wrap = keyed(key, h('div', 'set-field set-pic'));
    wrap.appendChild(h('span', 'set-label', label));
    var row = h('div', 'set-pic-row');
    var img = h('img', 'set-pic-img');
    img.alt = '';
    var show = function () { img.src = v[key] === d ? d : window.cdnThumb(v[key], 160); };
    show();
    var file = h('input');
    file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.hidden = true;
    var up = makeBtn('btn btn-ghost btn-sm', uiIcon('camera') + ' อัปโหลดรูป'); up.type = 'button';
    var back = makeBtn('btn btn-ghost btn-sm', 'ใช้รูปเดิมของร้าน'); back.type = 'button';
    up.onclick = function () { file.click(); };
    back.onclick = function () { v[key] = d; show(); changed(); };
    file.onchange = function () {
      var f = file.files && file.files[0];
      file.value = '';
      if (!f) return;
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { toast('ใช้รูป PNG, JPG หรือ WEBP', 'error'); return; }
      var rd = new FileReader();
      rd.onload = function () {
        up.disabled = true; up.textContent = 'กำลังอัปโหลด...';
        shrinkPic(rd.result, f.type !== 'image/jpeg', function (small) {
          if (!small) { up.disabled = false; up.textContent = 'อัปโหลดรูป'; addIcon(up, 'camera'); toast('เปิดรูปนี้ไม่ได้ ลองรูปอื่น', 'error'); return; }
          apiCall('adminUploadImage', small).then(function (res) {
            up.disabled = false; up.textContent = 'อัปโหลดรูป'; addIcon(up, 'camera');
            if (res.status !== 'Success' || !res.url) { toast(res.message || 'อัปโหลดไม่สำเร็จ', 'error'); return; }
            v[key] = res.url; show(); changed();
          });
        });
      };
      rd.readAsDataURL(f);
    };
    row.appendChild(img); row.appendChild(up); row.appendChild(back); row.appendChild(file);
    wrap.appendChild(row);
    if (hint) wrap.appendChild(h('small', 'set-hint', hint));
    return wrap;
  }

  // ── 1. ข้อมูลร้าน ──
  function infoCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('info', 'store', 'ข้อมูลร้าน', 'Basic', 'ชื่อ โลโก้ และช่องทางติดต่อ ใช้กับหัวหน้าร้าน แท็บเบราว์เซอร์ ใบสรุปคำสั่งซื้อ ไอคอนบนหน้าจอโทรศัพท์ และหน้าเข้าสู่ระบบ',
      function () { return v; }, function (now) { c.el.replaceWith(infoCard(now)); });
    var grid = h('div', 'set-grid');
    var pv = preview();
    grid.appendChild(keyed('name', field('ชื่อร้าน *', box(v, 'name', { max: 40 }, pv.draw), 'ไม่เกิน 40 ตัวอักษร')));
    grid.appendChild(keyed('shortName', field('ชื่อสั้น', box(v, 'shortName', { max: 12 }, pv.draw), 'ใต้ไอคอนบนหน้าจอโทรศัพท์ และหัวหน้าแอดมิน (ไม่เกิน 12)')));
    grid.appendChild(keyed('tagline', field('คำโปรยใต้ชื่อร้าน', box(v, 'tagline', { max: 80, placeholder: 'เช่น ของสะสมจากญี่ปุ่น ส่งไว ของแท้' }, pv.draw), 'เว้นว่างได้')));
    grid.appendChild(picture(v, 'logo', 'โลโก้', 'รูปสี่เหลี่ยมจัตุรัสดูดีที่สุด ระบบย่อให้เอง', pv.draw));
    grid.appendChild(picture(v, 'icon', 'ไอคอนแอป / แท็บเบราว์เซอร์', 'ใช้รูปสี่เหลี่ยมจัตุรัส พื้นไม่โปร่งใส', pv.draw));
    var links = [['line', 'LINE OA', 'https://lin.ee/...'], ['facebook', 'Facebook', 'https://facebook.com/...'], ['instagram', 'Instagram', 'https://instagram.com/...'], ['tiktok', 'TikTok', 'https://tiktok.com/@...']];
    links.forEach(function (l) { grid.appendChild(keyed(l[0], field(l[1], box(v, l[0], { type: 'url', placeholder: l[2], inputmode: 'url' }, pv.draw), 'ลิงก์ที่ขึ้นต้นด้วย https://'))); });
    grid.appendChild(keyed('phone', field('เบอร์โทรร้าน', box(v, 'phone', { type: 'tel', placeholder: '0812345678', inputmode: 'numeric' }, pv.draw), 'ตัวเลขล้วน 9–10 หลัก')));
    grid.appendChild(keyed('address', field('ที่อยู่ร้าน (บนใบสรุปคำสั่งซื้อ)', box(v, 'address', { lines: 3, max: 200 }, pv.draw), 'เว้นว่างได้')));
    c.body.appendChild(grid);
    c.body.appendChild(pv.el);

    // Preview: the top of the order page
    function preview() {
      var el = h('div', 'set-preview');
      el.appendChild(h('div', 'set-preview-label', 'ตัวอย่างหัวหน้าร้าน'));
      var top = h('div', 'set-pv-hub');
      el.appendChild(top);
      return {
        el: el,
        draw: function () {
          top.textContent = '';
          var brand = h('div', 'set-pv-brand');
          var img = h('img', 'set-pv-logo'); img.alt = '';
          img.src = v.logo === R.defaults('info').logo ? v.logo : window.cdnThumb(v.logo, 120);
          var t = h('div');
          t.appendChild(h('div', 'set-pv-name', v.name || 'ชื่อร้าน'));
          if (v.tagline) t.appendChild(h('div', 'set-pv-tag', v.tagline));
          brand.appendChild(img); brand.appendChild(t);
          top.appendChild(brand);
          var cs = h('div', 'set-pv-contacts');
          links.forEach(function (l) { if (v[l[0]]) cs.appendChild(h('span', 'set-pv-pill', l[1])); });
          if (v.phone) cs.appendChild(h('span', 'set-pv-pill', 'โทร ' + v.phone));
          if (cs.children.length) top.appendChild(cs);
        }
      };
    }
    pv.draw();
    return c.el;
  }

  // ── 2. สีและธีม ──
  var FONTS = { 'Noto Sans Thai': 'Noto Sans Thai (ค่าเริ่มต้น)', 'Prompt': 'Prompt', 'Sarabun': 'Sarabun' };
  function loadFont(name) {
    if (name === 'Noto Sans Thai' || document.getElementById('set-font-' + name)) return;
    var l = document.createElement('link');
    l.id = 'set-font-' + name; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=' + name.replace(/ /g, '+') + ':wght@400;600;700&display=swap';
    document.head.appendChild(l);
  }
  function themeCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('theme', 'palette', 'สีและธีม', 'Basic', 'สีของหน้าสั่งซื้อ หน้าเช็คสถานะ และหน้าแอดมิน/POS ความโค้งของมุมและฟอนต์ใช้กับหน้าลูกค้า',
      function () { return v; }, function (now) { c.el.replaceWith(themeCard(now)); });
    var pv = preview();

    // Presets
    var pre = keyed('preset', h('div', 'set-field'));
    pre.appendChild(h('span', 'set-label', 'ชุดสีสำเร็จรูป'));
    var chips = h('div', 'set-presets');
    Object.keys(R.PRESETS).forEach(function (k) {
      var p = R.PRESETS[k];
      var b = h('button', 'set-preset');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(v.preset === k));
      var sw = h('span', 'set-swatch');
      sw.style.background = 'linear-gradient(135deg, ' + p.primary + ' 0 50%, ' + p.bg + ' 50%)';
      b.appendChild(sw); b.appendChild(document.createTextNode(p.label));
      b.onclick = function () {
        v.preset = k; v.primary = p.primary; v.accent = p.accent; v.bg = p.bg; v.text = p.text;
        colours.forEach(function (x) { x.sync(); });
        pv.draw();
      };
      chips.appendChild(b);
    });
    pre.appendChild(chips);
    c.body.appendChild(pre);

    // The 4 colours
    var grid = h('div', 'set-grid');
    var colours = [['primary', 'สีหลัก (ปุ่ม หัวข้อ)'], ['accent', 'สีรอง'], ['bg', 'สีพื้นหลัง'], ['text', 'สีตัวอักษร']].map(function (x) {
      var key = x[0];
      var wrap = keyed(key, h('div', 'set-field'));
      wrap.appendChild(h('span', 'set-label', x[1]));
      var row = h('div', 'set-color');
      var pick = h('input'); pick.type = 'color'; pick.setAttribute('aria-label', x[1]);
      var hex = h('input', 'set-input set-hex'); hex.type = 'text'; hex.maxLength = 7; hex.setAttribute('aria-label', x[1] + ' (รหัสสี)'); hex.spellcheck = false;
      function set(val) { v[key] = val.toUpperCase(); v.preset = 'custom'; markPreset(); pv.draw(); }
      pick.oninput = function () { hex.value = pick.value.toUpperCase(); set(pick.value); };
      hex.oninput = function () { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { pick.value = hex.value; set(hex.value); } };
      row.appendChild(pick); row.appendChild(hex);
      wrap.appendChild(row);
      grid.appendChild(wrap);
      var sync = function () { pick.value = v[key].toLowerCase(); hex.value = v[key]; markPreset(); };
      sync();
      return { sync: sync };
    });
    function markPreset() {
      Array.prototype.forEach.call(chips.children, function (b, i) { b.setAttribute('aria-pressed', String(Object.keys(R.PRESETS)[i] === v.preset)); });
    }
    // Roundness and font
    var range = h('input', 'set-range'); range.type = 'range'; range.min = 0; range.max = 28; range.step = 1; range.value = v.radius;
    var rv = h('span', 'set-range-val', v.radius + 'px');
    range.oninput = function () { v.radius = Number(range.value); rv.textContent = v.radius + 'px'; pv.draw(); };
    var rr = h('div', 'set-color'); rr.appendChild(range); rr.appendChild(rv);
    grid.appendChild(keyed('radius', field('ความโค้งของมุม', rr, '0 = เหลี่ยม · 18 = ค่าเริ่มต้น')));
    var sel = h('select', 'set-input');
    Object.keys(FONTS).forEach(function (f) { var o = h('option', '', FONTS[f]); o.value = f; o.selected = v.font === f; sel.appendChild(o); });
    sel.onchange = function () { v.font = sel.value; loadFont(v.font); pv.draw(); };
    grid.appendChild(keyed('font', field('ฟอนต์', sel, 'หัวข้อใหญ่ยังใช้ฟอนต์ Mitr ตามเดิม')));
    c.body.appendChild(grid);
    c.body.appendChild(pv.el);

    // Preview: a product card, a button and the status tabs, in the chosen colours
    function preview() {
      var el = h('div', 'set-preview');
      el.appendChild(h('div', 'set-preview-label', 'ตัวอย่างหน้าร้าน'));
      var warn = h('div', 'set-warn');
      warn.setAttribute('role', 'status');
      var stage = h('div', 'set-pv-stage');
      var prod = h('div', 'set-pv-card');
      prod.appendChild(h('div', 'set-pv-thumb'));
      var info = h('div', 'set-pv-info');
      info.appendChild(h('div', 'set-pv-pname', 'โมเดลฟิกเกอร์ตัวอย่าง'));
      info.appendChild(h('div', 'set-pv-price', '฿1,290'));
      info.appendChild(h('div', 'set-pv-sub', 'มัดจำ ฿500 · เปิดรับอยู่'));
      var btn = h('span', 'set-pv-btn', 'ซื้อเลย');
      info.appendChild(btn);
      prod.appendChild(info);
      var tabs = h('div', 'set-pv-tabs');
      ['รอชำระเงิน', 'รอสินค้าถึงไทย', 'กำลังจัดส่ง'].forEach(function (t, i) { tabs.appendChild(h('span', 'set-pv-tab' + (i === 0 ? ' on' : ''), t)); });
      stage.appendChild(prod); stage.appendChild(tabs);
      el.appendChild(stage); el.appendChild(warn);
      return {
        el: el,
        draw: function () {
          var t = R.themeVars(v, true), all = Object.assign({}, t.vars, t.shopVars);
          Object.keys(all).forEach(function (k) { stage.style.setProperty(k, all[k]); });
          warn.textContent = '';
          R.themeWarnings(v).forEach(function (w) { warn.appendChild(addIcon(h('p', '', w), 'warn')); });
          warn.hidden = !warn.children.length;
        }
      };
    }
    loadFont(v.font);
    pv.draw();
    return c.el;
  }

  // ── 3. หน้าสั่งซื้อ ──
  function orderCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('order', 'cart', 'หน้าสั่งซื้อ', 'Basic', 'ประกาศบนหน้าสั่งซื้อ ช่องที่ลูกค้าต้องกรอก ข้อความใต้ตะกร้า ราคาหยวน และสินค้าที่หมดแล้ว',
      function () { return v; }, function (now) { c.el.replaceWith(orderCard(now)); });
    var bar = h('div', 'shop-announce');
    function draw() {
      bar.hidden = !(v.announceOn && v.announce);
      bar.textContent = v.announce;
      if (/^#[0-9A-F]{6}$/i.test(v.announceColor)) {
        bar.style.background = v.announceColor;
        bar.style.color = R.contrast('#FFFFFF', v.announceColor) >= 3 ? '#FFFFFF' : '#2A1F25';
      }
    }
    var grid = h('div', 'set-grid');
    grid.appendChild(check(v, 'announceOn', 'แสดงประกาศบนหน้าสั่งซื้อ', draw));
    grid.appendChild(keyed('announce', field('ข้อความประกาศ / ต้อนรับ', box(v, 'announce', { lines: 3, max: 200, placeholder: 'เช่น ปิดรอบวันศุกร์ 20:00 น. ค่ะ' }, draw), 'ไม่เกิน 200 ตัวอักษร')));
    var col = keyed('announceColor', h('div', 'set-field'));
    col.appendChild(h('span', 'set-label', 'สีแถบประกาศ'));
    var row = h('div', 'set-color');
    var pick = h('input'); pick.type = 'color'; pick.value = v.announceColor.toLowerCase(); pick.setAttribute('aria-label', 'สีแถบประกาศ');
    var hex = h('input', 'set-input set-hex'); hex.type = 'text'; hex.maxLength = 7; hex.value = v.announceColor; hex.spellcheck = false; hex.setAttribute('aria-label', 'สีแถบประกาศ (รหัสสี)');
    pick.oninput = function () { v.announceColor = hex.value = pick.value.toUpperCase(); draw(); };
    hex.oninput = function () { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { v.announceColor = hex.value.toUpperCase(); pick.value = hex.value.toLowerCase(); draw(); } };
    row.appendChild(pick); row.appendChild(hex); col.appendChild(row);
    grid.appendChild(col);
    grid.appendChild(check(v, 'needPhone', 'ลูกค้าต้องกรอกเบอร์โทร'));
    grid.appendChild(keyed('cartNote', field('ข้อความใต้ตะกร้า', box(v, 'cartNote', { lines: 3, max: 300, placeholder: 'เช่น สินค้าพรีออเดอร์รอประมาณ 2–3 สัปดาห์' }), 'เว้นว่าง = ไม่แสดง')));
    grid.appendChild(check(v, 'showYuan', 'แสดงราคาหยวน (¥) ใต้ราคาบาท'));
    grid.appendChild(keyed('soldOut', field('สินค้าที่หมดแล้ว', choose(v, 'soldOut', [['show', 'แสดงว่า “หมดแล้ว” (ค่าเริ่มต้น)'], ['hide', 'ซ่อนจากหน้าสั่งซื้อ']]))));
    c.body.appendChild(grid);
    c.body.appendChild(h('p', 'set-hint', 'ชื่อ @ ยังต้องกรอกเสมอ ร้านใช้ชื่อนี้ค้นหาคำสั่งซื้อ · ถ้าไม่บังคับเบอร์โทร ลูกค้าที่ไม่ได้ใส่เบอร์จะลบรายการเองที่หน้าเช็คสถานะไม่ได้ ต้องแจ้งร้าน'));
    var pv = h('div', 'set-preview');
    pv.appendChild(h('div', 'set-preview-label', 'ตัวอย่างแถบประกาศ'));
    pv.appendChild(bar);
    c.body.appendChild(pv);
    draw();
    return c.el;
  }

  // ── 4. หน้าสถานะลูกค้า ──
  function statusCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('status', 'box', 'หน้าสถานะลูกค้า', 'Basic', 'แท็บบนหน้าเช็คสถานะ: เลือกแท็บที่แสดง เรียงลำดับ เปลี่ยนชื่อ และข้อความตอนแท็บว่าง',
      function () { return v; }, function (now) { c.el.replaceWith(statusCard(now)); });
    var list = keyed('tabs', h('div', 'set-field set-tabs'));
    function draw() {
      list.textContent = '';
      list.appendChild(h('span', 'set-label', 'แท็บ (บนลงล่าง = ซ้ายไปขวา)'));
      v.tabs.forEach(function (t, i) {
        var row = h('div', 'set-tab-row');
        var top = h('div', 'set-tab-top');
        var on = h('input'); on.type = 'checkbox'; on.checked = t.show; on.setAttribute('aria-label', 'แสดงแท็บ ' + t.label);
        on.onchange = function () { t.show = on.checked; };
        var name = h('input', 'set-input'); name.value = t.label; name.maxLength = 120; name.setAttribute('aria-label', 'ชื่อแท็บ');
        name.oninput = function () { t.label = name.value; };
        var up = makeBtn('btn btn-ghost btn-sm', '↑'); up.type = 'button'; up.disabled = i === 0; up.setAttribute('aria-label', 'เลื่อนขึ้น');
        var dn = makeBtn('btn btn-ghost btn-sm', '↓'); dn.type = 'button'; dn.disabled = i === v.tabs.length - 1; dn.setAttribute('aria-label', 'เลื่อนลง');
        up.onclick = function () { v.tabs.splice(i - 1, 0, v.tabs.splice(i, 1)[0]); draw(); };
        dn.onclick = function () { v.tabs.splice(i + 1, 0, v.tabs.splice(i, 1)[0]); draw(); };
        top.appendChild(on); top.appendChild(name); top.appendChild(up); top.appendChild(dn);
        row.appendChild(top);
        var empty = h('input', 'set-input'); empty.value = t.empty; empty.maxLength = 480; empty.placeholder = 'ข้อความตอนแท็บนี้ว่าง';
        empty.setAttribute('aria-label', 'ข้อความตอนแท็บว่าง');
        empty.oninput = function () { t.empty = empty.value; };
        row.appendChild(empty);
        list.appendChild(row);
      });
      list.appendChild(h('small', 'set-hint', 'ต้องแสดงอย่างน้อย 1 แท็บ · รายการในแท็บที่ซ่อนจะไปอยู่ในแท็บที่แสดงก่อนหน้า ไม่หายไปไหน'));
    }
    draw();
    c.body.appendChild(list);
    c.body.appendChild(check(v, 'slipUpload', 'ลูกค้าส่งสลิปได้ที่หน้าเช็คสถานะ'));
    c.body.appendChild(h('p', 'set-hint', 'ปิดแล้ว: ปุ่มส่งสลิป / ที่อยู่จะหายไป และขึ้นข้อความให้ลูกค้าส่งสลิปทางแชทแทน'));
    return c.el;
  }

  // ── 5. การชำระเงิน ──
  function paymentCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('payment', 'card', 'การชำระเงิน', 'Basic', 'บัญชีรับโอน QR พร้อมเพย์ และข้อความวิธีชำระ ใช้กับหน้ายืนยันคำสั่งซื้อ หน้าส่งสลิป ใบสรุปคำสั่งซื้อ และหน้าจ่ายเงินของ POS',
      function () { return v; }, function (now) { c.el.replaceWith(paymentCard(now)); });
    var pv = h('div', 'set-pv-pay');
    function draw() {
      pv.textContent = '';
      [v.truemoney && 'TrueMoney: ' + v.truemoney, v.accountNo && v.bank + ': ' + v.accountNo, v.accountName && 'ชื่อบัญชี: ' + v.accountName]
        .forEach(function (t) { if (t) pv.appendChild(h('div', 'set-pv-payline', t)); });
      String(v.howTo || '').split('\n').forEach(function (t) { if (t.trim()) pv.appendChild(h('p', 'set-pv-howto', t)); });
      pv.appendChild(h('span', 'set-pv-pill', (v.depositWord || 'มัดจำ') + ' ฿500'));
    }
    var grid = h('div', 'set-grid');
    grid.appendChild(keyed('bank', field('ธนาคาร', box(v, 'bank', { max: 40 }, draw))));
    grid.appendChild(keyed('accountNo', field('เลขบัญชี', box(v, 'accountNo', { inputmode: 'numeric', placeholder: '094-8-44664-2' }, draw), 'ตัวเลข ใส่ขีดได้ · เว้นว่าง = ไม่แสดงบรรทัดนี้')));
    grid.appendChild(keyed('accountName', field('ชื่อบัญชี', box(v, 'accountName', { max: 60 }, draw))));
    grid.appendChild(keyed('truemoney', field('TrueMoney', box(v, 'truemoney', { type: 'tel', inputmode: 'numeric', placeholder: '0812345678' }, draw), 'เบอร์ 10 หลัก · เว้นว่าง = ไม่แสดง')));
    grid.appendChild(picture(v, 'qr', 'รูป QR พร้อมเพย์', 'รูป QR จากแอปธนาคาร ลองสแกนหลังบันทึกทุกครั้ง', draw, 'payment'));
    grid.appendChild(keyed('howTo', field('ข้อความวิธีชำระเงิน', box(v, 'howTo', { lines: 4, max: 300 }, draw), 'ใต้ช่องทางชำระเงินบนหน้ายืนยันคำสั่งซื้อ บรรทัดละย่อหน้า')));
    grid.appendChild(keyed('depositWord', field('คำเรียกเงินมัดจำ', box(v, 'depositWord', { max: 20 }, draw), 'เช่น มัดจำ · จอง · ชำระก่อน')));
    c.body.appendChild(grid);
    c.body.appendChild(h('p', 'set-hint', 'ข้อความสรุปบิลใน “ถึงไทย / ส่งบิล” ใช้ {ช่องทางโอน} แทนเลขบัญชีได้ ถ้าเคยพิมพ์เลขบัญชีไว้ในข้อความ ให้แก้ที่ ⚙️ ตั้งค่าบิล ด้วย'));
    var wrap = h('div', 'set-preview');
    wrap.appendChild(h('div', 'set-preview-label', 'ตัวอย่างช่องทางชำระเงิน'));
    wrap.appendChild(pv);
    c.body.appendChild(wrap);
    draw();
    return c.el;
  }

  // ── 6. ธีมตามเทศกาล ──
  var MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  // A day of the year (MM-DD) as day + month drop-downs, bound to v[key]
  function dayOfYear(v, key, label, changed) {
    var wrap = keyed(key, h('div', 'set-field'));
    wrap.appendChild(h('span', 'set-label', label));
    var row = h('div', 'set-color');
    var day = h('select', 'set-input'), mon = h('select', 'set-input');
    day.setAttribute('aria-label', label + ' (วันที่)'); mon.setAttribute('aria-label', label + ' (เดือน)');
    for (var i = 1; i <= 31; i++) { var o = h('option', '', String(i)); o.value = ('0' + i).slice(-2); day.appendChild(o); }
    MONTHS.forEach(function (m, i) { var o = h('option', '', m); o.value = ('0' + (i + 1)).slice(-2); mon.appendChild(o); });
    mon.value = v[key].slice(0, 2); day.value = v[key].slice(3);
    day.onchange = mon.onchange = function () { v[key] = mon.value + '-' + day.value; changed(); };
    row.appendChild(day); row.appendChild(mon);
    wrap.appendChild(row);
    return wrap;
  }
  function seasonCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('season', 'calendar', 'ธีมตามเทศกาล', 'Advanced', 'ธีมพิเศษบนหน้าสั่งซื้อ หน้าเช็คสถานะ และหน้าแอดมิน (ชุดของ Faye ด้วย) ตอนนี้มีคริสต์มาส',
      function () { return v; }, function (now) { c.el.replaceWith(seasonCard(now)); });
    var now = h('p', 'set-hint');
    function draw() {
      var d = new Date(), md = ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      var inDates = v.xmasFrom <= v.xmasTo ? md >= v.xmasFrom && md <= v.xmasTo : md >= v.xmasFrom || md <= v.xmasTo;
      var on = v.xmas === 'on' || (v.xmas === 'auto' && inDates);
      now.textContent = 'ตอนนี้ (' + d.getDate() + ' ' + MONTHS[d.getMonth()] + '): ธีมคริสต์มาส' + (on ? 'เปิดอยู่' : 'ปิดอยู่') + ' · ลูกค้าเห็นเมื่อเปิดหน้าร้านครั้งถัดไป';
      dates.hidden = v.xmas !== 'auto';
    }
    c.body.appendChild(h('div', 'set-sub', '🎅 คริสต์มาส'));
    var grid = h('div', 'set-grid');
    grid.appendChild(keyed('xmas', field('เปิดธีม', choose(v, 'xmas', [['auto', 'อัตโนมัติตามวันที่ (ค่าเริ่มต้น)'], ['on', 'เปิดตลอด'], ['off', 'ปิด']], function () { draw(); }))));
    var dates = h('div', 'set-grid set-span');
    dates.appendChild(dayOfYear(v, 'xmasFrom', 'เริ่ม', function () { draw(); }));
    dates.appendChild(dayOfYear(v, 'xmasTo', 'ถึง', function () { draw(); }));
    grid.appendChild(dates);
    c.body.appendChild(grid);
    c.body.appendChild(check(v, 'xmasIntro', 'เปิดม่านต้อนรับครั้งแรกของปี (ลูกค้าเห็นครั้งเดียวต่อปี)'));
    c.body.appendChild(now);
    var look = addIcon(h('a', 'set-link', 'ดูตัวอย่างธีมคริสต์มาสบนหน้าร้าน (แท็บใหม่)'), 'eye');
    look.href = 'index.html?theme=xmas&xmasIntro=1'; look.target = '_blank'; look.rel = 'noopener';
    c.body.appendChild(look);
    draw();
    return c.el;
  }

  // ── 7. ผู้ช่วย (Faye) ──
  function fayeCard(start) {
    var v = JSON.parse(JSON.stringify(start));
    var c = card('faye', 'message', 'ผู้ช่วย (Faye)', 'Premium', 'ตัวการ์ตูนผู้ช่วยมุมจอ หน้าไหนที่ปิดไว้จะไม่โหลดตัวและรูปของเขาเลย แชทถามข้อมูลร้านมีในหน้าแอดมินเท่านั้น',
      function () { return v; }, function (now) { c.el.replaceWith(fayeCard(now)); });
    var pages = h('div', 'set-sub-box');
    function draw() {
      pages.hidden = !v.on;
      screen.className = 'set-pv-screen ' + (v.corner === 'bl' ? 'bl' : 'br');
      dot.className = 'set-pv-faye ' + v.size;
      dot.textContent = (v.name || 'Faye').slice(0, 1);
      say.textContent = v.greeting || 'สวัสดีครับ ผม ' + (v.name || 'Faye') + ' เองครับ';
    }
    c.body.appendChild(check(v, 'on', 'เปิดใช้ผู้ช่วย', draw));
    pages.appendChild(h('span', 'set-label', 'แสดงที่หน้า'));
    [['onIndex', 'หน้าสั่งซื้อ'], ['onStatus', 'หน้าเช็คสถานะ'], ['onAdmin', 'หน้าแอดมิน (มีแชท)'], ['onPos', 'หน้า POS']].forEach(function (p) {
      pages.appendChild(check(v, p[0], p[1]));
    });
    c.body.appendChild(pages);
    var grid = h('div', 'set-grid');
    grid.appendChild(keyed('name', field('ชื่อที่แสดง *', box(v, 'name', { max: 20 }, draw), 'ไม่เกิน 20 ตัวอักษร ใช้ในหน้าแอดมินและในแชท')));
    grid.appendChild(keyed('greeting', field('คำทักทาย', box(v, 'greeting', { max: 120, placeholder: 'เช่น ยินดีต้อนรับค่ะ สั่งของได้เลยนะ' }, draw), 'หน้าร้าน: พูดตอนเข้าเว็บครั้งแรกและตอนแตะ · แอดมิน: ตอนเปิดแชท · เว้นว่าง = แบบเดิม')));
    grid.appendChild(keyed('size', field('ขนาด', choose(v, 'size', [['s', 'เล็ก'], ['m', 'กลาง (ค่าเริ่มต้น)'], ['l', 'ใหญ่']], draw))));
    grid.appendChild(keyed('corner', field('มุมจอ', choose(v, 'corner', [['br', 'ขวาล่าง (ค่าเริ่มต้น)'], ['bl', 'ซ้ายล่าง']], draw), 'ในหน้าแอดมินลากย้ายเองได้ และกด “กลับมุม” เพื่อกลับมาที่นี่')));
    c.body.appendChild(grid);
    c.body.appendChild(keyed('note', field('บุคลิก / สิ่งที่อยากให้รู้ (ส่งให้ AI ตอนแชท)', box(v, 'note', { lines: 4, max: 500, placeholder: 'เช่น ร้านเราขายของสะสมอนิเมะ พูดสุภาพหน่อย เรียกเจ้าของว่าพี่' }), 'ใช้ในแชทหน้าแอดมินเท่านั้น ลูกค้าไม่เห็น · ไม่เกิน 500 ตัวอักษร')));
    var pv = h('div', 'set-preview');
    pv.appendChild(h('div', 'set-preview-label', 'ตัวอย่างตำแหน่งและขนาด'));
    var screen = h('div', 'set-pv-screen'), dot = h('span', 'set-pv-faye'), say = h('span', 'set-pv-say');
    screen.appendChild(say); screen.appendChild(dot);
    pv.appendChild(screen);
    c.body.appendChild(pv);
    draw();
    return c.el;
  }

  // ── 8. ระบบอัตโนมัติ (not part of 'shop': each switch is its own app_settings key) ──
  function autoCard() {
    var c = h('section', 'section-card set-card');
    c.id = 'set-auto';
    var head = h('div', 'section-card-header');
    var t = h('div', 'section-card-title');
    t.appendChild(addIcon(h('span', '', 'ระบบอัตโนมัติ '), 'settings'));
    t.appendChild(h('span', 'set-tier ' + TIER.Advanced, 'Advanced'));
    head.appendChild(t); c.appendChild(head);
    c.appendChild(h('p', 'set-desc', 'สถานะของระบบที่ต่อกับบริการภายนอก รหัสลับ (secret) อยู่ใน Supabase เท่านั้น หน้านี้บอกแค่ว่าตั้งแล้วหรือยัง'));
    var body = h('div', 'set-body');
    body.appendChild(makeSpinner());
    c.appendChild(body);
    apiCall('adminAutomation').then(function (res) {
      body.textContent = '';
      if (res.status !== 'Success') { body.appendChild(addIcon(h('p', 'set-warn', res.message || 'โหลดไม่สำเร็จ'), 'warn')); return; }
      var sec = res.secrets;
      if (!sec) body.appendChild(addIcon(h('p', 'set-warn', 'ยังเช็กรหัสลับไม่ได้: ต้อง deploy Edge Function “shop-status” ก่อน'), 'warn'));
      function row(icon, name, ok, lines, control) {
        var r = h('div', 'set-auto-row');
        var top = h('div', 'set-auto-top');
        top.appendChild(addIcon(h('span', 'set-auto-name', name), icon));
        top.appendChild(h('span', 'set-pill ' + (ok === true ? 'ok' : ok === false ? 'bad' : 'unk'), ok === true ? 'พร้อมใช้' : ok === false ? 'ยังไม่ได้ตั้งค่า' : 'ไม่ทราบ'));
        r.appendChild(top);
        lines.forEach(function (l) { if (l) r.appendChild(h('div', 'set-hint', l)); });
        if (control) r.appendChild(control);
        body.appendChild(r);
      }
      var known = function (k) { return sec ? sec[k] : null; };
      // 1. Slip check: the one with a switch in the code (app_settings 'slip_verify')
      var sw = { on: res.slipOn };
      var slip = check(sw, 'on', 'ตรวจสลิปอัตโนมัติเมื่อลูกค้าส่งสลิป', function () {
        var box = slip.querySelector('input');
        box.disabled = true;
        apiCall('adminSetSlipVerify', sw.on).then(function (r) {
          box.disabled = false;
          if (r.status !== 'Success') { sw.on = !sw.on; box.checked = sw.on; toast(r.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
          toast(r.on ? 'เปิดตรวจสลิปอัตโนมัติแล้ว' : 'ปิดตรวจสลิปอัตโนมัติแล้ว — สลิปใหม่รอแอดมินตรวจเอง', 'success');
        });
      });
      row('receipt', 'ตรวจสลิปอัตโนมัติ (SlipOK)', known('slip'),
        ['ใช้ SLIPOK_API_KEY และ SLIPOK_BRANCH_ID', sec && !sec.slip && res.slipOn ? '⚠️ เปิดอยู่แต่ยังไม่มีรหัส สลิปจะตรวจไม่ผ่าน ต้องตรวจเอง' : ''], slip);
      // 2. Status sheet
      var L = res.sheetsLast, when = L && new Date(L.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      row('chart', 'อัปเดตชีตสถานะ (Google Sheets)', known('sheets'), [
        'ใช้ GOOGLE_SERVICE_ACCOUNT และ SHEETS_SYNC_KEY · ' + (res.sheet ? 'ผูกชีตแล้ว' : 'ยังไม่ได้ผูกชีต (ปุ่ม “อัปเดตชีตสถานะ” ในหน้าคำสั่งซื้อ)'),
        L ? 'ครั้งล่าสุด ' + when + (L.auto ? ' (อัตโนมัติ)' : ' (กดเอง)') + (L.error ? ' · ไม่สำเร็จ: ' + L.error : ' · สำเร็จ') : 'ยังไม่เคยอัปเดต',
        'อัปเดตอัตโนมัติทุก 15 นาทีด้วยตัวตั้งเวลาใน Supabase (เปิด/ปิดที่นั่น)'
      ]);
      // 3. iShip
      row('truck', 'iShip (ใบปะหน้า / เรียกขนส่ง)', known('iship'), [
        'ใช้ ISHIP_TOKEN · ' + (res.ishipSender ? 'ตั้งที่อยู่ผู้ส่งแล้ว' : 'ยังไม่ได้ตั้งที่อยู่ผู้ส่ง'),
        sec ? (sec.ishipHook ? 'รับสถานะพัสดุจาก iShip อัตโนมัติ (ISHIP_WEBHOOK_KEY) แล้ว' : 'ยังไม่ได้ตั้ง ISHIP_WEBHOOK_KEY: สถานะพัสดุจะไม่อัปเดตเอง') : ''
      ]);
      // 4. Faye's chat
      row('message', 'แชทกับผู้ช่วย (Gemini)', known('gemini'), ['ใช้ GEMINI_API_KEY (ตัวเดียวกับระบบจำสินค้าจากรูป)']);
    });
    return c;
  }

  window.renderSettingsPanel = function () {
    setTopbar('ตั้งค่าร้าน', 'ปรับหน้าร้านเองได้ ไม่ต้องแก้โค้ด');
    el('topbarActions').innerHTML = '';
    var content = el('content');
    content.innerHTML = '';
    content.appendChild(makeSpinner());
    apiCall('adminGetShopSettings').then(function (res) {
      if (currentPanel !== 'settings') return;
      content.innerHTML = '';
      if (res.status !== 'Success') {
        var e = div('state-empty');
        e.textContent = res.message || 'โหลดไม่สำเร็จ'; addIcon(e, 'warn');
        content.appendChild(e);
        return;
      }
      var wrap = h('div', 'set-wrap');
      wrap.appendChild(infoCard(res.settings.info));
      wrap.appendChild(themeCard(res.settings.theme));
      wrap.appendChild(orderCard(res.settings.order));
      wrap.appendChild(statusCard(res.settings.status));
      wrap.appendChild(paymentCard(res.settings.payment));
      wrap.appendChild(seasonCard(res.settings.season));
      wrap.appendChild(fayeCard(res.settings.faye));
      wrap.appendChild(autoCard());
      content.appendChild(wrap);
    });
  };
})();
