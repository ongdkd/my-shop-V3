// Order page look: option buttons drop the text every option repeats (display only), and
// the phone's Back button returns from a round to the round list.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const index = fs.readFileSync(new URL('../js/index.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fn = index.match(/function optSharedPrefix\([\s\S]*?\n}\n/);
assert.ok(fn, 'optSharedPrefix');
const ctx = {};
vm.runInNewContext(fn[0] + 'this.p = optSharedPrefix;', ctx);
const cut = (labels) => labels.map((l) => l.slice(ctx.p(labels).length));

assert.deepEqual(cut(['ORV - อะคริลิค - ลายรวม', 'ORV - อะคริลิค - ลายจุงฮยอก']), ['ลายรวม', 'ลายจุงฮยอก']);
assert.deepEqual(cut(['Red - S', 'Red - M', 'Red - L']), ['S', 'M', 'L']);
assert.deepEqual(cut(['Set - A - 1', 'Set - B - 2']), ['A - 1', 'B - 2'], 'only up to the last shared " - "');
assert.deepEqual(cut(['แบบ 1', 'แบบ 2']), ['แบบ 1', 'แบบ 2'], 'no " - ": unchanged');
assert.deepEqual(cut(['ORV - a']), ['ORV - a'], 'a single option: unchanged');
assert.deepEqual(cut(['ORV - a', 'ORV - a b']), ['a', 'a b']);
assert.deepEqual(cut(['X - ', 'X - b']), ['X - ', 'X - b'], 'never leaves a button empty');
// the order still records the full option; only the button text is shortened
assert.ok(index.includes(`data-opt="'+escapeHtml(opts[oi])+'"`), 'data-opt keeps the full option');

// Back button: a history step per round, popped when the round is left with a button
assert.ok(index.includes("history.pushState({kagaRound:sheetId},'')"));
assert.ok(index.includes("if(history.state&&history.state.kagaRound) try{history.back();}catch(e){}"));
assert.ok(/addEventListener\('popstate'[\s\S]{0,200}confirmDiscardCart\(\)/.test(index), 'Back asks before dropping a cart');
// Option pictures: matched by code, else by name; none → the product's own picture
const pics = {};
const grab = (name) => { const m = index.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}\\n')); assert.ok(m, name); return m[0]; };
vm.runInNewContext('function safeImg(u){return String(u);}' + grab('optLabel') + grab('optionImage') + 'function pictureFor(p,opt){return optionImage(p,opt)||p.image;}' +
  'this.img = optionImage; this.pic = pictureFor;', pics);
const P = { image: 'main.jpg', optionDetails: [
  { code: '111', name: 'สีฟ้า', image: 'blue.jpg' },
  { code: '222', name: 'สีชมพู', image: '' },
  { code: '', name: 'Renamed', image: 'byname.jpg' }] };
assert.equal(pics.img(P, 'สีฟ้า:111'), 'blue.jpg', 'by code');
assert.equal(pics.img(P, 'ชื่อใหม่:111'), 'blue.jpg', 'code wins when the name changed');
assert.equal(pics.img(P, 'Renamed'), 'byname.jpg', 'by name when there is no code');
assert.equal(pics.pic(P, 'สีชมพู:222'), 'main.jpg', 'option without a picture: the product picture');
assert.equal(pics.pic(P, null), 'main.jpg', 'nothing chosen');
assert.equal(pics.pic({ image: 'x.jpg' }, 'A:1'), 'x.jpg', 'no option details');
assert.ok(index.includes('image:safeImg(pictureFor(product,option))'), 'the cart keeps the option picture');
console.log('check-look: ok');

// Every icon a page asks for exists in js/icons.js (a missing one would quietly show the "?" icon)
{
  const icons = fs.readFileSync('js/icons.js', 'utf8');
  const have = new Set([...icons.matchAll(/^\s+(\w+): '</gm)].map(m => m[1]));
  const used = new Set();
  for (const f of ['js/admin.js', 'js/settings.js', 'js/profile.js', 'js/pos.js', 'js/index.js', 'js/status.js', 'js/packing.js', 'admin.html', 'index.html', 'status.html', 'pos.html']) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/uiIcon\(((?:[^()]|\([^()]*\))*)\)/g)) for (const q of m[1].matchAll(/(?<!==\s?)'(\w+)'/g)) used.add(q[1]);
    for (const m of s.matchAll(/, '(\w+)'\);?$|\), '(\w+)'\)/gm)) if (/addIcon/.test(s.slice(Math.max(0, m.index - 300), m.index))) used.add(m[1] || m[2]);
    for (const m of s.matchAll(/data-icon="(\w+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/^\s+\['(\w+)', '/gm)) if (f === 'js/pos.js') used.add(m[1]); // POS guide rows
  }
  const missing = [...used].filter(n => !have.has(n));
  assert.deepEqual(missing, [], 'icons used but not in js/icons.js: ' + missing.join(', '));
  console.log('check-look: icons ok (' + used.size + ' used)');
}
