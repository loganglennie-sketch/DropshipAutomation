-- Adds the current clients: Zander, Josh and Brodie.
-- Run this ONCE, after you have created your login (Supabase -> Authentication -> Users).
-- It gives the clients to the only user in the project, which is you.
-- Running it twice would add them twice.

do $$
declare
  me uuid := (select id from auth.users order by created_at limit 1);
  c  uuid;
  r  record;
begin
  if me is null then
    raise exception 'Create your login first (Authentication -> Users -> Add user), then run this again.';
  end if;
  if (select count(*) from auth.users) > 1 then
    raise exception 'More than one user exists. Delete the extra users first, so the clients go to the right one.';
  end if;

  for r in
    select * from (values
      ('Zander', null::text),
      ('Josh',   'Already has a Shopify store. Josh tried building it himself first and it didn''t work out. Review what''s there before rebuilding.'),
      ('Brodie', null::text)
    ) as t(name, notes)
  loop
    insert into public.clients (owner_id, name, build_notes, build_fee, deal, created_at)
    values (me, r.name, r.notes, 500, 'undecided', clock_timestamp())
    returning id into c;

    -- b3 = "Build fee paid"
    insert into public.checklist_items (owner_id, client_id, key, done, done_at)
    values (me, c, 'b3', true, now());
  end loop;
end $$;
