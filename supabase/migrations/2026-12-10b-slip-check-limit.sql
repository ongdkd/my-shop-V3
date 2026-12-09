-- Slip checks cost SlipOK quota: the verify-slip Edge Function writes one row per check it
-- sends to SlipOK and refuses more than a few per hour from the same internet address.
-- (Slips checked before are answered from slip_checks and are not counted.)
-- Only the Edge Function (service role) reads or writes this table.
create table if not exists public.slip_check_hits (
  id  bigserial primary key,
  ip  text not null,
  at  timestamptz not null default now()
);
create index if not exists slip_check_hits_ip_at_idx on public.slip_check_hits (ip, at);
create index if not exists slip_check_hits_at_idx on public.slip_check_hits (at);
alter table public.slip_check_hits enable row level security;
revoke all on public.slip_check_hits from public, anon, authenticated;
