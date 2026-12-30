-- Alerts on the iPhone app when someone in one of your leagues makes a hundred.
-- Run after players.sql and before careers.sql, whose save_match calls tell_tons.
-- Safe to run again.
--
-- A hundred puts one row in `tons` for each phone that should hear about it. The function in
-- supabase/functions/tons takes them away and passes them to Apple.

create table if not exists public.devices (
  token text primary key, -- the address Apple gives an app on one phone
  player uuid not null references public.players (id) on delete cascade,
  sandbox boolean not null default false, -- a copy run from Xcode, which Apple keeps apart
  seen timestamptz not null default now()
);
create index if not exists devices_player on public.devices (player);

create table if not exists public.tons (
  id bigint generated always as identity primary key,
  device text not null references public.devices (token) on delete cascade,
  league uuid references public.leagues (id) on delete set null, -- the board to open
  title text not null,
  body text not null,
  at timestamptz not null default now()
);
create index if not exists tons_device on public.tons (device);

alter table public.devices enable row level security;
alter table public.tons enable row level security;
revoke all on public.devices, public.tons from anon, authenticated;

-- Turning alerts on. The app does this again each time it opens, as addresses can change.
create or replace function public.save_device(p_player uuid, p_token text, p_sandbox boolean default false) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.players where id = p_player for update;
  if not found then
    raise exception 'Log in again first';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64,200}$' then
    raise exception 'That isn''t a phone';
  end if;
  insert into public.devices (token, player, sandbox) values (p_token, p_player, coalesce(p_sandbox, false))
    on conflict (token) do update set player = excluded.player, sandbox = excluded.sandbox, seen = now();
  -- Ten phones each, dropping the ones not seen for longest.
  delete from public.devices where token in (
    select d.token from public.devices d where d.player = p_player order by (d.token = p_token) desc, d.seen desc offset 10);
  return true;
end $$;

-- Turning them off, or logging out.
create or replace function public.drop_device(p_player uuid, p_token text) returns boolean
language sql security definer set search_path = '' as $$
  with gone as (delete from public.devices where token = p_token and player = p_player returning 1)
  select exists (select 1 from gone);
$$;

-- Line up the alerts for a match, if it had a hundred in it. Never stops a match being saved.
create or replace function public.tell_tons(p_player uuid, p_name text, p_stage int, p_runs int, p_out boolean, p_runs2 int, p_out2 boolean) returns void
language plpgsql set search_path = '' as $$
declare
  best int := greatest(p_runs, coalesce(p_runs2, 0));
  one text := p_runs || case when p_out then '' else ' not out' end;
  two text := p_runs2 || case when p_out2 then '' else ' not out' end;
  title text;
  body text;
begin
  if p_player is null or best < 100 then
    return;
  end if;
  title := case
    when p_runs >= 100 and p_runs2 >= 100 then 'A hundred in each innings for '
    when best >= 300 then 'A triple hundred for '
    when best >= 200 then 'A double hundred for '
    else 'A hundred for ' end || p_name;
  body := case
    when p_runs >= 100 and p_runs2 >= 100 then one || ' and ' || two
    when p_runs = best then one
    else two end || (array[' for the local club', ' for District', ' for State', ' in a Test match'])[p_stage + 1];
  -- One alert for each phone, however many leagues they share.
  insert into public.tons (device, league, title, body)
    select distinct on (d.token) d.token, m.league, title, body
    from public.league_members me
      join public.league_members m on m.league = me.league and m.player <> p_player
      join public.devices d on d.player = m.player
    where me.player = p_player
      and not exists (select 1 from public.hidden_players h where h.player = m.player and h.hidden = p_player)
    order by d.token, me.joined_at;
exception when others then
  raise warning 'no alerts sent: %', sqlerrm;
end $$;

-- For the sender alone: what is waiting, which is then its job. Old news is thrown away.
create or replace function public.take_tons() returns table (device text, sandbox boolean, league uuid, title text, body text)
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.tons t where t.at < now() - interval '1 day';
  return query
    with next as (select t.id from public.tons t order by t.id limit 200 for update skip locked),
      taken as (delete from public.tons t using next where t.id = next.id returning t.*)
    select d.token, d.sandbox, k.league, k.title, k.body from taken k join public.devices d on d.token = k.device order by k.id;
end $$;

-- Apple says the app is gone from these phones.
create or replace function public.lose_devices(p_tokens text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.devices where token = any (p_tokens);
$$;

revoke all on function public.save_device(uuid, text, boolean), public.drop_device(uuid, text),
  public.tell_tons(uuid, text, int, int, boolean, int, boolean), public.take_tons(), public.lose_devices(text[]) from public, anon, authenticated;
grant execute on function public.save_device(uuid, text, boolean), public.drop_device(uuid, text) to anon, authenticated;
grant execute on function public.take_tons(), public.lose_devices(text[]) to service_role;
