// โปรไฟล์ของฉัน — picture + display name of the signed-in login (admin and POS).
// Stored in the login's own Supabase Auth user_metadata through js/api.js
// (getMyProfile / saveMyProfile / uploadMyAvatar / changeMyPassword).
// Any element with data-profile-chip shows the login: picture (or first letter),
// display name and username; clicking it, or anything with data-profile-open,
// opens the window. Everything shown is set with textContent.
(function () {
  var ROLE_TEXT = { admin: 'แอดมิน', pos: 'พนักงาน POS' };
  var me = null;

  function call(fn) {
    var args = [].slice.call(arguments, 1);
    return new Promise(function (resolve) {
      var run = google.script.run.withSuccessHandler(function (r) {
        try { resolve(JSON.parse(r)); } catch (e) { resolve({ status: 'Error', message: 'เกิดข้อผิดพลาด' }); }
      }).withFailureHandler(function (e) { resolve({ status: 'Error', message: (e && e.message) || 'เชื่อมต่อไม่ได้' }); });
      run[fn].apply(run, args);
    });
  }
  function h(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function shown(p) { return (p && (p.displayName || p.username || p.email)) || '?'; }

  // Round picture, or the first letter on the theme colour
  function avatar(p, size) {
    var a = h('span', 'kp-avatar');
    if (size) { a.style.width = a.style.height = size + 'px'; a.style.fontSize = Math.round(size * 0.42) + 'px'; }
    if (p && p.avatarUrl && window.KagaProfileRules && KagaProfileRules.avatar(p.avatarUrl)) {
      var img = h('img'); img.alt = ''; img.src = p.avatarUrl; img.decoding = 'async';
      img.onerror = function () { a.textContent = Array.from(shown(p))[0].toUpperCase(); };
      a.appendChild(img);
    } else {
      a.textContent = Array.from(shown(p))[0].toUpperCase();
    }
    return a;
  }

  function renderChips() {
    document.querySelectorAll('[data-profile-chip]').forEach(function (chip) {
      chip.textContent = '';
      chip.appendChild(avatar(me));
      if (chip.hasAttribute('data-profile-compact')) {
        chip.setAttribute('aria-label', 'โปรไฟล์ของฉัน: ' + shown(me));
        chip.title = shown(me);
        return;
      }
      var t = h('span', 'kp-chip-text');
      t.appendChild(h('span', 'kp-chip-name', shown(me)));
      if (me && me.displayName) t.appendChild(h('span', 'kp-chip-user', me.username || me.email));
      chip.appendChild(t);
      chip.setAttribute('aria-label', 'โปรไฟล์ของฉัน: ' + shown(me));
    });
  }

  function load() {
    return call('getMyProfile').then(function (r) {
      if (r.status === 'Success') { me = r; renderChips(); }
      return me;
    });
  }

  // ── Crop: drag to move, slider to zoom; the square becomes a 256px JPEG ──
  function cropper(file, box) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดรูปนี้ไม่ได้ ลองเลือกรูปอื่น')); };
      img.onload = function () {
        var V = 240, c = h('canvas', 'kp-crop'); c.width = c.height = V * 2; // sharp on phones
        c.style.width = c.style.height = V + 'px';
        c.setAttribute('aria-label', 'ลากเพื่อเลื่อนรูป');
        var ctx = c.getContext('2d');
        var base = Math.max(V / img.naturalWidth, V / img.naturalHeight), zoom = 1, x = 0, y = 0;
        function clamp() {
          var s = base * zoom, w = img.naturalWidth * s, hh = img.naturalHeight * s;
          x = Math.min(0, Math.max(V - w, x)); y = Math.min(0, Math.max(V - hh, y));
        }
        function draw() {
          clamp();
          var s = base * zoom;
          ctx.setTransform(2, 0, 0, 2, 0, 0);
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, V, V);
          ctx.drawImage(img, x, y, img.naturalWidth * s, img.naturalHeight * s);
        }
        x = (V - img.naturalWidth * base) / 2; y = (V - img.naturalHeight * base) / 2;
        var drag = null;
        c.onpointerdown = function (e) { drag = { x: e.clientX - x, y: e.clientY - y }; c.setPointerCapture(e.pointerId); };
        c.onpointermove = function (e) { if (!drag) return; x = e.clientX - drag.x; y = e.clientY - drag.y; draw(); };
        c.onpointerup = c.onpointercancel = function () { drag = null; };
        var range = h('input', 'kp-zoom'); range.type = 'range'; range.min = '1'; range.max = '3'; range.step = '0.01'; range.value = '1';
        range.setAttribute('aria-label', 'ขยายรูป');
        range.oninput = function () {
          var cx = V / 2, cy = V / 2, old = base * zoom;
          zoom = Number(range.value);
          var s = base * zoom;
          x = cx - (cx - x) * s / old; y = cy - (cy - y) * s / old; draw();
        };
        box.textContent = ''; box.appendChild(c); box.appendChild(range);
        box.appendChild(h('div', 'kp-hint', 'ลากเพื่อเลื่อน · เลื่อนแถบเพื่อขยาย'));
        draw();
        resolve(function result() {
          var out = h('canvas'); out.width = out.height = 256;
          var o = out.getContext('2d'), s = base * zoom, k = 256 / V;
          o.fillStyle = '#fff'; o.fillRect(0, 0, 256, 256);
          o.drawImage(img, x * k, y * k, img.naturalWidth * s * k, img.naturalHeight * s * k);
          URL.revokeObjectURL(url);
          return out.toDataURL('image/jpeg', 0.85);
        });
      };
      img.src = url;
    });
  }

  function field(label, input, note) {
    var l = h('label', 'kp-field');
    l.appendChild(h('span', 'kp-label', label));
    l.appendChild(input);
    if (note) l.appendChild(note);
    return l;
  }
  function input(type, attrs) {
    var i = h('input', 'kp-input'); i.type = type;
    for (var k in attrs) i.setAttribute(k, attrs[k]);
    return i;
  }

  function open() {
    var dlg = document.getElementById('kpDialog');
    if (dlg) dlg.remove();
    dlg = h('dialog', 'kp-dialog'); dlg.id = 'kpDialog';
    dlg.setAttribute('aria-labelledby', 'kpTitle');
    var wrap = h('div', 'kp-body');
    var title = addIcon(h('h2', 'kp-title', 'โปรไฟล์ของฉัน'), 'user'); title.id = 'kpTitle';
    var close = h('button', 'kp-close', '✕'); close.type = 'button'; close.setAttribute('aria-label', 'ปิด');
    close.onclick = function () { dlg.close(); };
    var head = h('div', 'kp-head'); head.appendChild(title); head.appendChild(close);
    wrap.appendChild(head);

    var p = me || {};
    var pic = p.avatarUrl || '', crop = null, busy = false;

    // Picture
    var picBox = h('div', 'kp-pic');
    var picView = h('div', 'kp-pic-view');
    var picBtns = h('div', 'kp-pic-btns');
    var file = input('file', { accept: 'image/*' }); file.hidden = true;
    var choose = addIcon(h('button', 'kp-btn', 'เปลี่ยนรูป'), 'camera'); choose.type = 'button';
    var remove = h('button', 'kp-btn kp-btn-ghost', 'ลบรูป'); remove.type = 'button';
    function showPic() {
      picView.textContent = '';
      picView.appendChild(avatar({ avatarUrl: pic, displayName: nameIn.value.trim() || p.username }, 96));
      remove.hidden = !pic;
    }
    choose.onclick = function () { file.click(); };
    remove.onclick = function () { pic = ''; crop = null; showPic(); };
    file.onchange = function () {
      var f = file.files && file.files[0];
      file.value = '';
      if (!f) return;
      if (!/^image\//.test(f.type)) { msg.textContent = 'เลือกไฟล์รูปภาพเท่านั้น'; return; }
      msg.textContent = '';
      cropper(f, picView).then(function (get) { crop = get; remove.hidden = false; })
        .catch(function (e) { msg.textContent = e.message; });
    };
    picBtns.appendChild(choose); picBtns.appendChild(remove); picBtns.appendChild(file);
    picBox.appendChild(picView); picBox.appendChild(picBtns);
    wrap.appendChild(picBox);

    // Name + read-only login and role
    var nameIn = input('text', { maxlength: '120', autocomplete: 'nickname', spellcheck: 'false' }); // 30 letters as seen (Thai marks included) is checked by the rule
    nameIn.value = p.displayName || '';
    nameIn.placeholder = p.username || '';
    var count = h('span', 'kp-count');
    function counted() { count.textContent = KagaProfileRules.count(nameIn.value.trim()) + '/30'; }
    nameIn.oninput = function () { counted(); if (!crop) showPic(); };
    counted();
    wrap.appendChild(field('ชื่อที่แสดง', nameIn, count));
    var info = h('dl', 'kp-info');
    info.appendChild(h('dt', null, 'ชื่อผู้ใช้')); info.appendChild(h('dd', null, p.username || p.email || '—'));
    info.appendChild(h('dt', null, 'สิทธิ์')); info.appendChild(h('dd', null, ROLE_TEXT[p.role] || '—'));
    wrap.appendChild(info);

    var msg = h('p', 'kp-msg'); msg.setAttribute('role', 'alert');
    wrap.appendChild(msg);
    var save = h('button', 'kp-btn kp-btn-primary kp-save', 'บันทึกโปรไฟล์'); save.type = 'button';
    save.onclick = function () {
      if (busy) return;
      var name = KagaProfileRules.name(nameIn.value);
      if (name === null) { msg.textContent = 'ชื่อที่แสดงต้องยาว 1–30 ตัวอักษร'; nameIn.focus(); return; }
      busy = true; save.disabled = true; msg.textContent = '';
      save.textContent = crop ? 'กำลังอัปโหลดรูป...' : 'กำลังบันทึก...';
      var up = crop ? call('uploadMyAvatar', crop()) : Promise.resolve({ status: 'Success', url: pic });
      up.then(function (r) {
        if (r.status !== 'Success') throw new Error(r.message || 'อัปโหลดรูปไม่สำเร็จ');
        save.textContent = 'กำลังบันทึก...';
        return call('saveMyProfile', { displayName: name, avatarUrl: r.url || '' });
      }).then(function (r) {
        if (r.status !== 'Success') throw new Error(r.message || 'บันทึกไม่สำเร็จ');
        me = Object.assign({}, me, r); renderChips();
        document.dispatchEvent(new CustomEvent('kaga-profile', { detail: me }));
        dlg.close();
        if (typeof window.toast === 'function') window.toast('บันทึกโปรไฟล์แล้ว', 'success');
      }).catch(function (e) {
        msg.textContent = e.message; // picture and name stay as picked, so Save can be tried again
      }).then(function () { busy = false; save.disabled = false; save.textContent = 'บันทึกโปรไฟล์'; });
    };
    wrap.appendChild(save);

    // Password
    var pw = h('details', 'kp-pw');
    pw.appendChild(addIcon(h('summary', null, 'เปลี่ยนรหัสผ่าน'), 'lock'));
    var cur = input('password', { autocomplete: 'current-password', maxlength: '72' });
    var nw = input('password', { autocomplete: 'new-password', minlength: '8', maxlength: '72' });
    var again = input('password', { autocomplete: 'new-password', minlength: '8', maxlength: '72' });
    var pmsg = h('p', 'kp-msg'); pmsg.setAttribute('role', 'alert');
    var pbtn = h('button', 'kp-btn kp-btn-primary', 'เปลี่ยนรหัสผ่าน'); pbtn.type = 'button';
    pbtn.onclick = function () {
      pmsg.classList.remove('ok');
      if (!cur.value) { pmsg.textContent = 'ใส่รหัสผ่านปัจจุบันก่อน'; return; }
      if (nw.value.length < 8) { pmsg.textContent = 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัว'; return; }
      if (nw.value !== again.value) { pmsg.textContent = 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน'; return; }
      pbtn.disabled = true; pmsg.textContent = 'กำลังเปลี่ยน...';
      call('changeMyPassword', cur.value, nw.value).then(function (r) {
        pbtn.disabled = false;
        if (r.status !== 'Success') { pmsg.textContent = r.message || 'เปลี่ยนรหัสผ่านไม่สำเร็จ'; return; }
        cur.value = nw.value = again.value = '';
        pmsg.classList.add('ok'); pmsg.textContent = 'เปลี่ยนรหัสผ่านแล้ว ครั้งหน้าเข้าระบบด้วยรหัสใหม่';
      });
    };
    pw.appendChild(field('รหัสผ่านปัจจุบัน', cur));
    pw.appendChild(field('รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)', nw));
    pw.appendChild(field('ยืนยันรหัสผ่านใหม่', again));
    pw.appendChild(pmsg); pw.appendChild(pbtn);
    wrap.appendChild(pw);

    dlg.appendChild(wrap);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); }); // tap outside
    dlg.addEventListener('close', function () { dlg.remove(); });
    document.body.appendChild(dlg);
    showPic();
    dlg.showModal();
    if (!me) load().then(function () { if (dlg.open) { dlg.close(); open(); } });
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-profile-chip],[data-profile-open]');
    if (t) { e.preventDefault(); open(); }
  });

  window.KagaProfile = { load: load, open: open, avatar: avatar, get me() { return me; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();
