// The customer name is an X / Instagram username, checked the same way on the order page
// (js/index.js) and in submit_order (supabase/migrations/2026-12-18-customer-name-rule.sql).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const index = read('js/index.js');
const grab = (name) => { const m = index.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}\\n')); assert.ok(m, name); return m[0]; };
const re = index.match(/var CUSTOMER_NAME_RE=(\/.*\/);/);
assert.ok(re, 'CUSTOMER_NAME_RE');
const ctx = {};
vm.runInNewContext('var CUSTOMER_NAME_RE=' + re[1] + ';' + grab('customerNameError') +
  'function normalizeCustomerName(v){v=String(v||"").trim();return v&&v.charAt(0)!=="@"?"@"+v:v;}' +
  'this.err = customerNameError; this.norm = normalizeCustomerName;', ctx);
assert.ok(index.includes('function normalizeCustomerName(v){v=String(v||\'\').trim();return v&&v.charAt(0)!==\'@\'?\'@\'+v:v;}'), 'normalize as tested');

// Same rule as the database
const sql = read('supabase/migrations/2026-12-18-customer-name-rule.sql');
assert.equal(sql.match(/!~ '(\^@[^']+\$)'/)[1], re[1].slice(1, -1), 'page and database use the same pattern');

const check = (typed) => ctx.err(ctx.norm(typed));
for (const ok of ['@kagayaku', '@Kaga_Yaku.99', '@a', ' @trim ', 'kagayaku', '@' + 'x'.repeat(30)]) assert.equal(check(ok), null, ok);
assert.equal(ctx.norm('kaga '), '@kaga', 'missing @ added, spaces at the ends dropped');
assert.match(check('@XXX XXX'), /เว้นวรรค/);
assert.match(check('@กาญจนา'), /X หรือ IG/);
assert.match(check('@kaga😀'), /X หรือ IG/);
assert.match(check('@@kaga'), /X หรือ IG/);
assert.match(check('@' + 'x'.repeat(31)), /30/);
assert.match(check('@'), /หลังเครื่องหมาย @/);
assert.match(check(''), /กรุณากรอกชื่อ/);
console.log('check-customer-name: ok');
