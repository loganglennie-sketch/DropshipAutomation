-- Step 3: each client's Shopify store connection.
-- The app's client secret and the access tokens are encrypted by the app (TOKEN_ENCRYPTION_KEY)
-- before they are saved, and are never sent to the browser.

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id uuid not null unique references public.clients (id) on delete cascade,
  shop_domain text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  app_client_id text not null,
  app_secret_enc text not null,
  access_token_enc text,
  refresh_token_enc text,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  scopes text,
  shop_name text,
  status text not null default 'waiting' check (status in ('waiting', 'connected', 'needs_reconnect')),
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, shop_domain)
);

create trigger stores_updated_at
  before update on public.stores
  for each row execute function public.set_updated_at();

alter table public.stores enable row level security;

create policy "Owner only" on public.stores
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.clients c where c.id = client_id and c.owner_id = (select auth.uid()))
  );

revoke all on public.stores from anon;
grant select, insert, update, delete on public.stores to authenticated;
