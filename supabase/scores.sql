-- High scores for Sticky Wicket. Run after players.sql. Safe to run again.
--
-- The browser can only call the three functions at the bottom; it can't touch the
-- tables. An attempt is opened when an innings starts, so a score has to be
-- possible in the time that really passed and can be used once. That stops casual
-- cheating, not a determined programmer: the game itself runs in the browser.

create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  level text not null check (level in ('backyard', 'village', 'club', 'state', 'test')),
  started_at timestamptz not null default now(),
  used boolean not null default false
);
create index if not exists attempts_started on public.attempts (started_at);

create table if not exists public.scores (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 16),
  level text not null check (level in ('backyard', 'village', 'club', 'state', 'test')),
  runs int not null check (runs >= 0),
  balls int not null check (balls > 0),
  fours int not null default 0 check (fours >= 0),
  sixes int not null default 0 check (sixes >= 0),
  created_at timestamptz not null default now()
);
-- How far the longest six of the innings went, in metres.
alter table public.scores add column if not exists longest numeric(4, 1);
create index if not exists scores_best on public.scores (level, runs desc, balls, created_at);

alter table public.attempts enable row level security;
alter table public.scores enable row level security;
revoke all on public.attempts, public.scores from anon, authenticated;

create or replace function public.start_attempt(p_level text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  delete from public.attempts where started_at < now() - interval '7 days';
  if (select count(*) from public.attempts where started_at > now() - interval '1 minute') >= 120 then
    raise exception 'Too many innings starting at once, try again in a minute';
  end if;
  insert into public.attempts (level) values (p_level) returning id into new_id;
  return new_id;
end $$;

-- One row per name: that player's best at the level. Ties go to fewer balls. With a
-- player and a league they are in, only the people in that league.
drop function if exists public.leaderboard(text, int);
create or replace function public.leaderboard(p_level text, p_limit int default 10, p_player uuid default null, p_league uuid default null)
returns table (place bigint, name text, runs int, balls int, fours int, sixes int, made_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with best as (
    select distinct on (lower(s.name)) s.*
    from public.scores s
    where s.level = p_level and (p_league is null or lower(s.name) in (select n.name from public.league_names(p_player, p_league) n))
    order by lower(s.name), s.runs desc, s.balls, s.created_at
  )
  select row_number() over (order by b.runs desc, b.balls, b.created_at), b.name, b.runs, b.balls, b.fours, b.sixes, b.created_at
  from best b
  order by 1
  limit least(greatest(p_limit, 1), 100)
$$;

-- A distance only counts if a six was hit and the ball can really go that far.
create or replace function public.six_length(p_longest numeric, p_sixes int) returns numeric
language sql immutable set search_path = '' as $$
  select case when p_sixes > 0 and p_longest between 40 and 130 then round(p_longest, 1) end
$$;

-- A score goes to whoever is logged in. Pages from before logins send only a name,
-- which still works if nobody has that name.
drop function if exists public.submit_score(uuid, text, int, int, int, int, int);
drop function if exists public.submit_score(uuid, text, int, int, int, int, int, numeric);
create or replace function public.submit_score(
  p_attempt uuid, p_name text, p_runs int, p_balls int, p_wickets int, p_fours int, p_sixes int, p_longest numeric default null,
  p_player uuid default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  a public.attempts;
  who text := trim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
begin
  if p_player is not null then
    select p.name into who from public.players p where p.id = p_player;
    if not found then
      raise exception 'Log in again first';
    end if;
  elsif public.name_taken(who) then
    raise exception 'That name has a password. Save this under another name, then refresh the page to log in';
  end if;
  if char_length(who) not between 1 and 16 then
    raise exception 'Names need 1 to 16 characters';
  end if;
  if p_player is null and public.rude(who) then
    raise exception 'That name can''t be used. Pick another';
  end if;
  select * into a from public.attempts where id = p_attempt for update;
  if not found or a.used then
    raise exception 'That innings has already been saved';
  end if;
  if p_runs is null or p_balls is null or p_wickets is null or p_fours is null or p_sixes is null
    or p_runs < 0 or p_balls < 1 or p_fours < 0 or p_sixes < 0
    or p_fours + p_sixes > p_balls
    or 4 * p_fours + 6 * p_sixes > p_runs
    -- Anything that is not a boundary is worth four at most.
    or p_runs > 4 * p_fours + 6 * p_sixes + 4 * (p_balls - p_fours - p_sixes)
    or (a.level = 'backyard' and not (p_balls <= 30 and p_wickets between 0 and 3 and (p_balls = 30 or p_wickets = 3)))
    or (a.level <> 'backyard' and p_wickets not between 0 and 10) -- fewer than ten is a declaration
    -- Even hurrying the bowler, a ball takes about three seconds.
    or now() - a.started_at < p_balls * interval '2.5 seconds'
  then
    raise exception 'That score does not add up';
  end if;
  update public.attempts set used = true where id = p_attempt;
  insert into public.scores (name, level, runs, balls, fours, sixes, longest)
    values (who, a.level, p_runs, p_balls, p_fours, p_sixes, public.six_length(p_longest, p_sixes));
  return (select l.place from public.leaderboard(a.level, 100) l where lower(l.name) = lower(who));
end $$;

revoke all on function public.start_attempt(text), public.leaderboard(text, int, uuid, uuid),
  public.submit_score(uuid, text, int, int, int, int, int, numeric, uuid) from public;
revoke all on function public.six_length(numeric, int) from public, anon, authenticated;
grant execute on function public.start_attempt(text), public.leaderboard(text, int, uuid, uuid),
  public.submit_score(uuid, text, int, int, int, int, int, numeric, uuid) to anon, authenticated;
