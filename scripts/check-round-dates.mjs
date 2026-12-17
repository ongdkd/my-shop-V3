// A round's optional closing date: shown on its card in Thailand time, display only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const grab = (src, name) => { const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}\\n')); assert.ok(m, name); return m[0]; };
const index = read('js/index.js'), admin = read('js/admin.js'), api = read('js/api.js');

// Card text (js/index.js closesText): Thailand time whatever this computer's time zone
const ctx = { Date, Object, Math, isNaN, uiIcon: (n) => '<svg data-i="' + n + '"></svg>', escapeHtml: (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';') };
vm.runInNewContext(grab(index, 'closesText') + grab(index, 'closesHtml') + 'this.closesText = closesText; this.closesHtml = closesHtml;', ctx);
const at = (s) => Date.parse(s);
const T = '2026-12-24T17:00:00+07:00';
assert.equal(ctx.closesText('', at('2026-12-20T00:00:00+07:00')), null, 'no date: nothing');
assert.equal(ctx.closesText('nonsense'), null);
assert.deepEqual({ ...ctx.closesText(T, at('2026-12-18T12:00:00+07:00')) }, { when: 'ปิดรับ 24 ธ.ค. 17:00', left: '' }, 'more than 3 days: date only');
assert.equal(ctx.closesText(T, at('2026-12-21T18:00:00+07:00')).left, 'เหลือ 3 วัน');
assert.equal(ctx.closesText(T, at('2026-12-23T23:30:00+07:00')).left, 'เหลือ 1 วัน', 'counts Thai calendar days');
assert.equal(ctx.closesText(T, at('2026-12-24T00:10:00+07:00')).left, 'ปิดวันนี้');
assert.equal(ctx.closesText(T, at('2026-12-24T16:20:00+07:00')).left, 'อีก 40 นาที');
assert.equal(ctx.closesText(T, at('2026-12-24T17:30:00+07:00')).left, '', 'past: date only, no countdown');
assert.equal(ctx.closesText('2026-12-24T23:30:00Z').when, 'ปิดรับ 25 ธ.ค. 06:30', 'shown in Thailand time');
assert.equal(ctx.closesHtml({ closesAt: T }, false), '', 'closed rounds show no date');
assert.equal(ctx.closesHtml({ closesAt: '' }, true), '');
assert.ok(ctx.closesHtml({ closesAt: T }, true).includes('ปิดรับ 24 ธ.ค. 17:00'));

// Admin form (js/admin.js bkkLocal / bkkIso): Thailand time in and out
const a = {};
vm.runInNewContext(grab(admin, 'bkkLocal') + grab(admin, 'bkkIso') + 'this.bkkLocal = bkkLocal; this.bkkIso = bkkIso;', Object.assign(a, { Date, isNaN }));
assert.equal(a.bkkLocal('2026-12-24T10:00:00.000Z'), '2026-12-24T17:00');
assert.equal(a.bkkLocal(''), '');
assert.equal(a.bkkIso('2026-12-24T17:00'), '2026-12-24T17:00:00+07:00');
assert.equal(Date.parse(a.bkkIso(a.bkkLocal('2026-12-24T10:00:00.000Z'))), Date.parse('2026-12-24T10:00:00.000Z'), 'round trip');
assert.equal(a.bkkIso(''), '');
assert.ok(admin.includes('closesNow === closesWas ? undefined'), 'the date is sent only when changed (works before the SQL is run)');

// Saving and copying (js/api.js)
assert.ok(api.includes('if (closesAt !== undefined) {'), 'undefined leaves the date alone');
assert.ok(api.includes("delete row.closes_at; // a new round gets its own closing date"));
assert.ok(/closesAt: row\.closes_at \|\| ''/.test(api), 'customers and admin get the date');

// Database: optional column, nothing closes a round by itself
const mig = read('supabase/migrations/2026-12-18-round-close-date.sql'), schema = read('supabase/schema.sql');
for (const sql of [mig, schema]) assert.ok(sql.includes('add column if not exists closes_at timestamptz;'));
assert.ok(!/closes_at[\s\S]{0,200}(trigger|cron|status\s*=\s*'Closed')/i.test(mig), 'display only');
console.log('check-round-dates: ok');
