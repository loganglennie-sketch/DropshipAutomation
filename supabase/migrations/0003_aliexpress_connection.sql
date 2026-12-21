-- Step 2b: the AliExpress API connection.
-- One row per owner. The tokens are encrypted by the app before they are saved
-- (with TOKEN_ENCRYPTION_KEY, which only Vercel knows), so the database never holds them readable.

create table public.aliexpress_connections (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  account text,
  access_token_enc text not null,
  refresh_token_enc text,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger aliexpress_connections_updated_at
  before update on public.aliexpress_connections
  for each row execute function public.set_updated_at();

alter table public.aliexpress_connections enable row level security;

create policy "Owner only" on public.aliexpress_connections
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke all on public.aliexpress_connections from anon;
grant select, insert, update, delete on public.aliexpress_connections to authenticated;
