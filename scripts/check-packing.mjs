// Runs supabase/schema.sql on an in-process Postgres (PGlite) and checks packing:
// extra stock items packed into a bill come off the shelf, and go back when removed.
//   npm run test:db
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
  create or replace function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
  create or replace function auth.role() returns text language sql as $$ select 'anon' $$;
`);
try { await db.exec(schema); } catch (e) { console.error('SCHEMA FAILED:', e.message); process.exit(1); }
const q = async (sql, p) => (await db.query(sql, p)).rows;
const stock = async (id) => (await q(`select stock::float8 s from public.stock_items where id=$1`, [id]))[0].s;

const [{ id: S }] = await q(`insert into public.stock_items(code, name, stock) values ('885001','Sticker',5) returning id`);
const [{ id: U }] = await q(`insert into public.stock_items(code, name, stock) values ('885002','Postcard',null) returning id`);
const [{ id: B }] = await q(`insert into public.deliveries(customer, fee, sent_at) values ('@p', 40, now()) returning id`);
assert.deepEqual((await q(`select packed from public.deliveries where id=$1`, [B]))[0].packed, {}, 'nothing packed yet');

const [{ id: E }] = await q(`insert into public.delivery_extras(delivery_id, stock_item_id, name, qty) values ($1,$2,'Sticker',2) returning id`, [B, S]);
assert.equal(await stock(S), 3, 'packed extra comes off the shelf');
await q(`update public.delivery_extras set qty=3 where id=$1`, [E]); assert.equal(await stock(S), 2, 'one more');
await q(`delete from public.delivery_extras where id=$1`, [E]); assert.equal(await stock(S), 5, 'removed → back');
await q(`insert into public.delivery_extras(delivery_id, stock_item_id, name, qty) values ($1,$2,'Sticker',9)`, [B, S]);
assert.equal(await stock(S), 0, 'never below zero');
await q(`insert into public.delivery_extras(delivery_id, stock_item_id, name, qty) values ($1,$2,'Postcard',1)`, [B, U]);
assert.equal(await stock(U), null, 'unlimited stays unlimited');
await q(`delete from public.deliveries where id=$1`, [B]);
assert.equal(Number((await q(`select count(*) c from public.delivery_extras`))[0].c), 0, 'bill deleted → its extras too');

console.log('Packing check passed.');
