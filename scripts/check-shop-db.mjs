// Runs supabase/schema.sql on an in-process Postgres (PGlite) and checks ตั้งค่าร้าน:
// public_shop_settings() gives customers the shop's public settings and nothing private,
// and only admins can save.   npm run test:db
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const schema = fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8')
  .replace('create extension if not exists pgcrypto;', '-- (pgcrypto skipped: gen_random_uuid is built in)');
const db = new PGlite();
await db.exec(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
  end $$;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql as $$ select null::uuid $$;
  create or replace function auth.jwt() returns jsonb language sql as $$
    select coalesce(nullif(current_setting('test.jwt', true), ''), '{}')::jsonb $$;
  create or replace function auth.role() returns text language sql as $$ select 'authenticated' $$;
`);
try { await db.exec(schema); } catch (e) { console.error('SCHEMA FAILED:', e.message); process.exit(1); }
// the migration on its own runs again cleanly over a database that already has it
await db.exec(fs.readFileSync(new URL('../supabase/migrations/2026-12-16-shop-settings.sql', import.meta.url), 'utf8'));

const q = async (sql, p) => (await db.query(sql, p)).rows;
const as = (email) => q(`select set_config('test.jwt', $1, false)`, [email ? JSON.stringify({ email }) : '']);
const pub = async () => { await q('set role anon'); try { return (await q('select public.public_shop_settings() as s'))[0].s; } finally { await q('reset role'); } };

assert.deepEqual(await pub(), {}, 'nothing saved yet = {} (the pages use their defaults)');

// Private things all over app_settings, and inside 'shop' too
await q(`insert into public.app_settings(key, value) values
  ('sheets', '{"url":"https://docs.google.com/spreadsheets/d/SECRET-SHEET"}'),
  ('po_tracking', '{"token":"SECRET-PO"}'), ('iship', '{"sender":"SECRET-ADDRESS"}')
  on conflict (key) do update set value = excluded.value`);
await q(`update public.app_settings set value = $1 where key = 'shop'`, [JSON.stringify({
  info: { name: 'ร้านทดสอบ' }, theme: { primary: '#123456' }, payment: { accountNo: '123-4-56789-0' },
  faye: { on: true, name: 'Faye', note: 'SECRET-PERSONALITY' },
  automation: { key: 'SECRET-AUTOMATION' }, sheets: { url: 'SECRET-NESTED' },
})]);
const s = await pub();
const text = JSON.stringify(s);
assert.ok(!/SECRET/.test(text), 'nothing private reaches customers: ' + text);
assert.deepEqual(Object.keys(s).sort(), ['faye', 'info', 'payment', 'theme'], 'only the settings sections, only those saved');
assert.deepEqual(s.faye, { on: true, name: 'Faye' }, 'Faye without her personality note');
assert.equal(s.info.name, 'ร้านทดสอบ');

// Saving: admins only, one section at a time
await as('');
await assert.rejects(q(`select public.admin_save_shop_section('info', '{"name":"x"}')`), /แอดมิน/, 'signed out: refused');
await q(`insert into public.staff_roles(email, role) values ('staff@kagashop.admin','pos') on conflict do nothing`);
await as('staff@kagashop.admin');
await assert.rejects(q(`select public.admin_save_shop_section('info', '{"name":"x"}')`), /แอดมิน/, 'POS staff: refused');
await as('admin@kagashop.admin');
await q(`select public.admin_save_shop_section('theme', '{"primary":"#654321"}')`);
assert.equal((await pub()).theme.primary, '#654321', 'admin saves a section');
assert.equal((await pub()).info.name, 'ร้านทดสอบ', 'other sections stay');
await q(`select public.admin_save_shop_section('theme', null)`);
assert.ok(!('theme' in (await pub())), 'null = back to the defaults');
await assert.rejects(q(`select public.admin_save_shop_section('sheets', '{"url":"x"}')`), /unknown section/, 'only settings sections');
await assert.rejects(q(`select public.admin_save_shop_section('info', '"x"')`), /object/);
assert.equal((await q(`select value->>'url' as u from public.app_settings where key='sheets'`))[0].u.includes('SECRET-SHEET'), true, 'other settings untouched');

// Customers can't read app_settings directly or save
await q('set role anon');
await assert.rejects(q(`select public.admin_save_shop_section('info', '{}')`), /permission denied/);
await q('reset role');
console.log('shop settings db checks passed');
