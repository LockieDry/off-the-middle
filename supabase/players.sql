-- Players and private leagues for Sticky Wicket. Run this first, then scores.sql, then
-- careers.sql. Safe to run again.
--
-- A player is a name and a password. One login covers high scores, careers and leagues.
-- Only a scrambled (bcrypt) copy of the password is kept, so nobody can read it back.
-- A player's id is the key to their login: it is only given to a browser that has logged
-- in, and must never appear on a leaderboard or in a league. To reset a password:
--   update public.players set pass = extensions.crypt('new password', extensions.gen_salt('bf', 8)) where lower(name) = '...';

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 16),
  pass text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists players_name on public.players (lower(name));

create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 24),
  code text not null unique, -- what lets someone in
  owner uuid not null references public.players (id),
  created_at timestamptz not null default now()
);
create table if not exists public.league_members (
  league uuid not null references public.leagues (id) on delete cascade,
  player uuid not null references public.players (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (league, player)
);
create index if not exists league_members_player on public.league_members (player);

-- Wrong passwords and wrong league codes, so guessing can be slowed down.
create table if not exists public.career_misses (
  name text not null,
  at timestamptz not null default now()
);
create index if not exists career_misses_at on public.career_misses (at);

alter table public.players enable row level security;
alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.career_misses enable row level security;
revoke all on public.players, public.leagues, public.league_members, public.career_misses from anon, authenticated;

create or replace function public.career_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'))
$$;

create or replace function public.career_hash(p_password text) returns text
language plpgsql volatile set search_path = '' as $$
begin
  if p_password is null or char_length(p_password) not between 6 and 40 then
    raise exception 'Passwords need 6 to 40 characters';
  end if;
  return extensions.crypt(p_password, extensions.gen_salt('bf', 8));
end $$;

create or replace function public.name_taken(p_name text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.players p where lower(p.name) = lower(p_name))
$$;

-- ---- logging in -----------------------------------------------------------------
-- The leagues a player is in, oldest first. Members by name only, never by id.
create or replace function public.my_leagues(p_player uuid) returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('id', l.id, 'name', l.name, 'code', l.code, 'mine', l.owner = p_player, 'members', (
      select json_agg(p.name order by m.joined_at, lower(p.name)) from public.league_members m join public.players p on p.id = m.player where m.league = l.id
    )) order by me.joined_at, l.created_at, l.id), '[]'::json)
  from public.league_members me join public.leagues l on l.id = me.league where me.player = p_player
$$;

-- What a browser that is logged in needs to know. Null if there is no such player.
-- (plpgsql, because careers are only made in the next file but one.)
create or replace function public.my_player(p_player uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select json_build_object('id', p.id, 'name', p.name, 'leagues', public.my_leagues(p.id),
    'career', (select c.id from public.careers c where c.player = p.id and not c.retired))
    from public.players p where p.id = p_player);
end $$;

create or replace function public.sign_up(p_name text, p_password text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  who text := public.career_name(p_name);
  scrambled text := public.career_hash(p_password);
  new_id uuid;
begin
  if char_length(who) not between 1 and 16 then
    raise exception 'Names need 1 to 16 characters';
  end if;
  perform pg_advisory_xact_lock(hashtext(lower(who)));
  if public.name_taken(who)
    -- Someone is playing a career under this name that never had a password.
    or exists (select 1 from public.careers c where lower(c.name) = lower(who) and not c.retired and c.matches > 0) then
    raise exception 'That name is taken. If it is yours, log in. If not, pick another name';
  end if;
  if (select count(*) from public.players where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many people signing up at once, try again in a minute';
  end if;
  insert into public.players (name, pass) values (who, scrambled) returning id into new_id;
  return public.my_player(new_id);
end $$;

-- Whose name and password these are, or null. Notes a wrong guess, so whatever calls it
-- must answer rather than raise: an error would undo the note.
create or replace function public.check_password(p_name text, p_password text, out player uuid, out problem text)
language plpgsql set search_path = '' as $$
declare
  who text := lower(left(public.career_name(p_name), 16));
  p public.players;
begin
  perform pg_advisory_xact_lock(hashtext(who));
  delete from public.career_misses where at < now() - interval '1 day';
  if (select count(*) from public.career_misses m where m.name = who and m.at > now() - interval '15 minutes') >= 10
    or (select count(*) from public.career_misses m where m.at > now() - interval '1 minute') >= 60 then
    problem := 'Too many wrong passwords. Try again in 15 minutes';
    return;
  end if;
  select * into p from public.players where lower(name) = who;
  if p.id is null or char_length(coalesce(p_password, '')) > 40 or p.pass <> extensions.crypt(coalesce(p_password, ''), p.pass) then
    insert into public.career_misses (name) values (who);
    problem := 'That name and password don''t match';
    return;
  end if;
  player := p.id;
end $$;

create or replace function public.log_in(p_name text, p_password text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  got record;
begin
  select * into got from public.check_password(p_name, p_password);
  if got.player is null then
    return json_build_object('error', got.problem);
  end if;
  return json_build_object('player', public.my_player(got.player));
end $$;

-- From a browser that is already logged in.
create or replace function public.set_password(p_player uuid, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.players set pass = public.career_hash(p_password) where id = p_player;
  if not found then
    raise exception 'Log in again first';
  end if;
  return true;
end $$;

-- ---- leagues --------------------------------------------------------------------
-- Names of everyone in a league, for its own members only: anyone else gets nobody.
create or replace function public.league_names(p_player uuid, p_league uuid) returns table (name text)
language sql stable set search_path = '' as $$
  select lower(p.name) from public.league_members m join public.players p on p.id = m.player
  where m.league = p_league and exists (select 1 from public.league_members me where me.league = p_league and me.player = p_player)
$$;

-- Six letters and numbers, without the ones that look alike.
create or replace function public.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  made text;
begin
  loop
    select string_agg(substr(abc, 1 + (get_byte(b, i) % 31), 1), '') into made from (select extensions.gen_random_bytes(6) as b) r, generate_series(0, 5) i;
    exit when not exists (select 1 from public.leagues where code = made);
  end loop;
  return made;
end $$;

create or replace function public.league_title(p_name text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if char_length(public.career_name(p_name)) not between 1 and 24 then
    raise exception 'League names need 1 to 24 characters';
  end if;
  return public.career_name(p_name);
end $$;

create or replace function public.make_league(p_player uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then
    raise exception 'Log in again first';
  end if;
  if (select count(*) from public.league_members where player = p_player) >= 20 then
    raise exception 'You can be in 20 leagues at most';
  end if;
  insert into public.leagues (name, code, owner) values (public.league_title(p_name), public.new_code(), p_player) returning id into new_id;
  insert into public.league_members (league, player) values (new_id, p_player);
  return new_id;
end $$;

-- What an invitation is to, before joining.
create or replace function public.see_league(p_code text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('name', l.name, 'players', (select count(*) from public.league_members m where m.league = l.id))
  from public.leagues l where l.code = upper(trim(p_code))
$$;

-- Joining twice does no harm. A wrong code is an answer, so that it can be counted.
create or replace function public.join_league(p_player uuid, p_code text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  l public.leagues;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then
    raise exception 'Log in again first';
  end if;
  if (select count(*) from public.career_misses m where m.name = 'league ' || p_player and m.at > now() - interval '15 minutes') >= 20 then
    return json_build_object('error', 'Too many wrong codes. Try again in 15 minutes');
  end if;
  select * into l from public.leagues where code = upper(trim(p_code)) for update;
  if not found then
    insert into public.career_misses (name) values ('league ' || p_player);
    return json_build_object('error', 'No league has that code. Ask for a new link');
  end if;
  if not exists (select 1 from public.league_members where league = l.id and player = p_player) then
    if (select count(*) from public.league_members where player = p_player) >= 20 then
      raise exception 'You can be in 20 leagues at most';
    end if;
    if (select count(*) from public.league_members where league = l.id) >= 100 then
      raise exception 'That league is full';
    end if;
    insert into public.league_members (league, player) values (l.id, p_player);
  end if;
  return json_build_object('league', l.id);
end $$;

-- If the person running it leaves, whoever joined first takes over. The last one out
-- closes it.
create or replace function public.leave_league(p_player uuid, p_league uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l public.leagues;
  next_owner uuid;
begin
  select * into l from public.leagues where id = p_league for update;
  delete from public.league_members where league = p_league and player = p_player;
  if not found then
    return false;
  end if;
  select player into next_owner from public.league_members where league = p_league order by joined_at, player limit 1;
  if next_owner is null then
    delete from public.leagues where id = p_league;
  elsif l.owner = p_player then
    update public.leagues set owner = next_owner where id = p_league;
  end if;
  return true;
end $$;

-- Only whoever runs the league. The code changes, or the old link would let them back in.
create or replace function public.remove_member(p_player uuid, p_league uuid, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.leagues where id = p_league and owner = p_player for update;
  if not found then
    raise exception 'Only the person who runs the league can do that';
  end if;
  delete from public.league_members m using public.players p
    where m.league = p_league and p.id = m.player and lower(p.name) = lower(p_name) and p.id <> p_player;
  if not found then
    return false;
  end if;
  update public.leagues set code = public.new_code() where id = p_league;
  return true;
end $$;

create or replace function public.rename_league(p_player uuid, p_league uuid, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.leagues set name = public.league_title(p_name) where id = p_league and owner = p_player;
  if not found then
    raise exception 'Only the person who runs the league can do that';
  end if;
  return true;
end $$;

revoke all on function public.career_name(text), public.career_hash(text), public.name_taken(text), public.check_password(text, text),
  public.league_names(uuid, uuid), public.new_code(), public.league_title(text), public.my_leagues(uuid) from public, anon, authenticated;
revoke all on function public.my_player(uuid), public.sign_up(text, text), public.log_in(text, text), public.set_password(uuid, text),
  public.make_league(uuid, text), public.see_league(text), public.join_league(uuid, text), public.leave_league(uuid, uuid),
  public.remove_member(uuid, uuid, text), public.rename_league(uuid, uuid, text) from public;
grant execute on function public.my_player(uuid), public.sign_up(text, text), public.log_in(text, text), public.set_password(uuid, text),
  public.make_league(uuid, text), public.see_league(text), public.join_league(uuid, text), public.leave_league(uuid, uuid),
  public.remove_member(uuid, uuid, text), public.rename_league(uuid, uuid, text) to anon, authenticated;
