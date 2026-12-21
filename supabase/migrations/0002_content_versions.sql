-- Step 2: AI store content.
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Every generation is saved as a new version. You can edit a version, and one per client can be approved.

create table public.content_versions (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id     uuid not null references public.clients (id) on delete cascade,
  version       integer not null check (version > 0),
  -- What the AI was given: the brief, supplier cost, delivery cost and supplier facts.
  inputs        jsonb not null,
  -- What the AI returned. Never changed, so you can always go back to it.
  generated     jsonb not null,
  -- Your copy, which you edit. Starts as a copy of generated.
  content       jsonb not null,
  approved      boolean not null default false,
  approved_at   timestamptz,
  model         text not null,
  input_tokens  integer,
  output_tokens integer,
  cost_usd      numeric(10, 4),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (client_id, version)
);

-- Only one approved version per client.
create unique index content_versions_one_approved on public.content_versions (client_id) where approved;
create index content_versions_owner_idx on public.content_versions (owner_id);

create trigger content_versions_updated_at
  before update on public.content_versions
  for each row execute function public.set_updated_at();

alter table public.content_versions enable row level security;

create policy "Owner only" on public.content_versions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.clients c where c.id = client_id and c.owner_id = (select auth.uid()))
  );

revoke all on public.content_versions from anon;
grant select, insert, update, delete on public.content_versions to authenticated;

-- Approve one version and un-approve the client's others, in one go.
-- Runs as the signed-in user, so the owner-only rule still applies.
create or replace function public.approve_content_version(version_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cid uuid;
begin
  select client_id into cid from public.content_versions where id = version_id;
  if cid is null then
    raise exception 'Version not found';
  end if;
  update public.content_versions set approved = false, approved_at = null
    where client_id = cid and approved and id <> version_id;
  update public.content_versions set approved = true, approved_at = now()
    where id = version_id;
end;
$$;

revoke all on function public.approve_content_version(uuid) from public, anon;
grant execute on function public.approve_content_version(uuid) to authenticated;
