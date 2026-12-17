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
console.log('check-look: ok');
