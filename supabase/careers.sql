-- Careers for Sticky Wicket. Run after players.sql, alerts.sql and scores.sql. Safe to run again.
--
-- The browser sends each finished match in order. The rules for being picked and
-- dropped are applied here too, so nobody can just claim to be a Test player. They
-- are the same numbers as STAGES in js/career.js: change both together.
-- The career id is only known to the player's own browser.

create table if not exists public.careers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 16),
  country text not null,
  stage int not null default 0 check (stage between 0 and 3),
  since int not null default 0, -- matches played before getting to this level
  matches int not null default 0,
  created_at timestamptz not null default now(),
  played_at timestamptz not null default now()
);
create index if not exists careers_started on public.careers (created_at);

create table if not exists public.career_innings (
  career uuid not null references public.careers (id) on delete cascade,
  match int not null,
  stage int not null,
  runs int not null,
  balls int not null,
  is_out boolean not null,
  fours int not null,
  sixes int not null,
  won boolean not null,
  primary key (career, match)
);
alter table public.career_innings add column if not exists longest numeric(4, 1); -- the longest six, in metres
alter table public.career_innings add column if not exists played_at timestamptz; -- null for those from before this was kept
alter table public.career_innings add column if not exists sponsors int not null default 0; -- what sponsors paid, in dollars
-- Tests and State matches are two innings and can be drawn. The second innings is empty if there wasn't one.
alter table public.career_innings add column if not exists drawn boolean not null default false;
alter table public.career_innings add column if not exists runs2 int;
alter table public.career_innings add column if not exists balls2 int;
alter table public.career_innings add column if not exists is_out2 boolean;
alter table public.career_innings add column if not exists fours2 int;
alter table public.career_innings add column if not exists sixes2 int;

alter table public.careers enable row level security;
alter table public.career_innings enable row level security;
revoke all on public.careers, public.career_innings from anon, authenticated;

-- Whose career it is. Empty for one that never had a password.
alter table public.careers add column if not exists player uuid references public.players (id);
alter table public.careers add column if not exists retired boolean not null default false;
alter table public.careers add column if not exists titles int not null default 0; -- Test Championships won, playing in the final
create unique index if not exists careers_one_each on public.careers (player) where not retired;

-- Passwords used to be kept with each career. Move them to the player, once.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'careers' and column_name = 'pass') then
    insert into public.players (name, pass, created_at)
      select c.name, c.pass, c.created_at from public.careers c where c.pass is not null and not c.retired
      on conflict do nothing;
    update public.careers c set player = p.id from public.players p where c.pass is not null and p.pass = c.pass and lower(p.name) = lower(c.name);
    if exists (select 1 from public.careers where pass is not null and player is null) then
      raise exception 'A career did not get its player';
    end if;
    alter table public.careers drop column pass;
  end if;
end $$;

create or replace function public.new_career(p_name text, p_country text) returns uuid
language plpgsql set search_path = '' as $$
declare
  new_id uuid;
begin
  if p_country is null or p_country not in ('Afghanistan', 'Australia', 'Bangladesh', 'England', 'India', 'Ireland',
    'New Zealand', 'Pakistan', 'South Africa', 'Sri Lanka', 'West Indies', 'Zimbabwe') then
    raise exception 'Unknown country';
  end if;
  if (select count(*) from public.careers where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many careers starting at once, try again in a minute';
  end if;
  insert into public.careers (name, country) values (p_name, p_country) returning id into new_id;
  return new_id;
end $$;
revoke all on function public.new_career(text, text) from public, anon, authenticated;

-- For whoever is logged in, one career at a time.
create or replace function public.begin_career(p_player uuid, p_country text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
  new_id uuid;
begin
  select * into p from public.players where id = p_player for update;
  if not found then
    raise exception 'Log in again first';
  end if;
  if exists (select 1 from public.careers where player = p.id and not retired) then
    raise exception 'You already have a career. Log out and in again to carry it on';
  end if;
  new_id := public.new_career(p.name, p_country);
  update public.careers set player = p.id where id = new_id;
  return new_id;
end $$;

-- Without a login. Only for careers begun before there were passwords.
create or replace function public.start_career(p_name text, p_country text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  who text := trim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
begin
  if char_length(who) not between 1 and 16 then
    raise exception 'Names need 1 to 16 characters';
  end if;
  if public.rude(who) then
    raise exception 'That name can''t be used. Pick another';
  end if;
  if public.name_taken(who) then
    raise exception 'That name is taken';
  end if;
  new_id := public.new_career(who, p_country);
  return new_id;
end $$;

-- Could an innings have gone like that?
create or replace function public.innings_ok(p_runs int, p_balls int, p_out boolean, p_fours int, p_sixes int, p_most int) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_out is not null and p_runs >= 0 and p_fours >= 0 and p_sixes >= 0
    and p_balls between 1 and p_most
    and p_fours + p_sixes <= p_balls
    and 4 * p_fours + 6 * p_sixes <= p_runs
    and p_runs <= 4 * p_fours + 6 * p_sixes + 4 * (p_balls - p_fours - p_sixes), false)
$$;
revoke all on function public.innings_ok(int, int, boolean, int, int, int) from public, anon, authenticated;

-- Where in the order a player batted in a match at this level: order() in js/career.js,
-- with `up` and `down` from STAGES. It goes by the matches before that one.
create or replace function public.career_spot(p_career uuid, p_match int, p_stage int) returns int
language plpgsql stable security definer set search_path = '' as $$
declare
  m record;
  spot int := 5;
  was int;
  seen int[] := '{}';
  kept int[] := '{}'; -- without low not outs, which never count against you
  par int;
  total int;
  more numeric;
begin
  for m in select i.match, i.stage, i.runs, i.is_out, i.runs2, i.is_out2 from public.career_innings i where i.career = p_career and i.match < p_match order by i.match loop
    if m.stage is distinct from was then
      seen := '{}';
      kept := '{}';
      spot := 5;
    end if;
    was := m.stage;
    par := (array[16, 20, 25, 30])[m.stage + 1];
    seen := seen || m.runs;
    if m.is_out or m.runs >= par then
      kept := kept || m.runs;
    end if;
    if m.runs2 is not null then
      seen := seen || m.runs2;
      if m.is_out2 or m.runs2 >= par then
        kept := kept || m.runs2;
      end if;
    end if;
    seen := seen[greatest(1, cardinality(seen) - 3):];
    kept := kept[greatest(1, cardinality(kept) - 3):];
    if cardinality(seen) = 4 then
      -- Over four innings, so four times the runs an innings in STAGES. Ten more runs from
      -- five innings for each year from 35 is eight from four.
      more := 8 * greatest(0, 17 + m.match / 10 - 34);
      total := greatest((select sum(x) from unnest(seen) x), (select sum(x) from unnest(kept) x));
      if total >= 4 * par + more then
        if spot > 2 then
          spot := spot - 1;
          seen := '{}';
          kept := '{}';
        end if;
      elsif cardinality(kept) = 4 and total < 4 * (array[6, 9, 12, 14])[m.stage + 1] + more and spot < 6 then
        spot := spot + 1;
        seen := '{}';
        kept := '{}';
      end if;
    end if;
  end loop;
  return case when was is distinct from p_stage then 5 else spot end;
end $$;
revoke all on function public.career_spot(uuid, int, int) from public, anon, authenticated;

-- Returns the level the player is at afterwards.
drop function if exists public.save_match(uuid, int, int, int, boolean, int, int, boolean);
drop function if exists public.save_match(uuid, int, int, int, boolean, int, int, boolean, numeric);
drop function if exists public.save_match(uuid, int, int, int, boolean, int, int, boolean, numeric, int);
create or replace function public.save_match(
  p_career uuid, p_match int, p_runs int, p_balls int, p_out boolean, p_fours int, p_sixes int, p_won boolean,
  p_longest numeric default null, p_sponsors int default 0,
  p_drawn boolean default false, p_runs2 int default null, p_balls2 int default null, p_out2 boolean default null,
  p_fours2 int default null, p_sixes2 int default null
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  c public.careers;
  faced bigint;
  form int;
  innings int;
  played int;
  span int; -- how many innings they look at before picking you
  chase int; -- runs that count towards the next level
  fifties int;
  top int;
  more int; -- extra runs the selectors want from an older player
begin
  select * into c from public.careers where id = p_career for update;
  if not found then
    raise exception 'No such career';
  end if;
  if p_match <= c.matches then
    return c.stage; -- already have it
  end if;
  if p_match is distinct from c.matches + 1 then
    raise exception 'A match is missing';
  end if;
  -- An innings in a Test or a State match can be as long as there is time for; the check below is what stops
  -- anyone making one up.
  if p_won is null or p_drawn is null
    or not public.innings_ok(p_runs, p_balls, p_out, p_fours, p_sixes, (array[48, 60, 1500, 1500])[c.stage + 1])
    or (c.stage < 2 and (p_drawn or p_balls2 is not null))
    or (p_drawn and p_won)
    or (p_balls2 is not null and not public.innings_ok(p_runs2, p_balls2, p_out2, p_fours2, p_sixes2, 1500))
  then
    raise exception 'That innings does not add up';
  end if;
  -- Every ball of the career has to fit in the time since it began. Matches played
  -- without a connection can arrive together.
  select coalesce(sum(balls + coalesce(balls2, 0)), 0) + p_balls + coalesce(p_balls2, 0) into faced from public.career_innings where career = c.id;
  if now() - c.created_at < faced * interval '2.5 seconds' then
    raise exception 'Too soon for that many balls';
  end if;
  -- Three sponsors as big as the highest level reached, all paying a bonus, is the most
  -- there can be: 7.8 times PAY in js/sponsors.js.
  select greatest(c.stage, coalesce(max(stage), 0)) into top from public.career_innings where career = c.id;
  insert into public.career_innings (career, match, stage, runs, balls, is_out, fours, sixes, won, longest, sponsors, drawn, runs2, balls2, is_out2, fours2, sixes2)
    values (c.id, p_match, c.stage, p_runs, p_balls, p_out, p_fours, p_sixes, p_won, public.six_length(p_longest, p_sixes + case when p_balls2 is null then 0 else p_sixes2 end),
      least(greatest(coalesce(p_sponsors, 0), 0), (array[780, 3900, 31200, 195000])[top + 1]), p_drawn,
      case when p_balls2 is not null then p_runs2 end, p_balls2, case when p_balls2 is not null then p_out2 end,
      case when p_balls2 is not null then p_fours2 end, case when p_balls2 is not null then p_sixes2 end);
  -- The last five innings at this level, with and without low not outs (under `up` in
  -- STAGES): the better of the two, so that being left not out never counts against you.
  with f as (
    select e.runs, e.is_out or e.runs >= (array[16, 20, 25, 30])[c.stage + 1] as kept, i.match, e.nth
    from public.career_innings i, lateral (values (1, i.runs, i.is_out), (2, i.runs2, i.is_out2)) e(nth, runs, is_out)
    where i.career = c.id and i.match > c.since and e.runs is not null
  ), a as (
    select sum(x.runs) as runs from (select f.runs from f order by f.match desc, f.nth desc limit 5) x
  ), b as (
    select sum(x.runs) as runs, count(*) as n from (select f.runs from f where f.kept order by f.match desc, f.nth desc limit 5) x
  )
  select greatest(a.runs, b.runs), b.n into form, innings from a, b;
  -- Careers start at 17 and ten matches are a year: DEBUT, YEAR, DOUBT and MORE in js/career.js.
  -- Being dropped by the local club ends a career in the browser; here it just stays there.
  more := 10 * greatest(0, 17 + p_match / 10 - 34);
  -- To go up: `need` runs from the last `over` innings, `fifties` of them fifty or more, having
  -- played that many. Low not outs are left out in the same way.
  select (array[5, 5, 10])[c.stage + 1] into span;
  with f as (
    select e.runs, e.is_out or e.runs >= (array[16, 20, 25, 30])[c.stage + 1] as kept, i.match, e.nth
    from public.career_innings i, lateral (values (1, i.runs, i.is_out), (2, i.runs2, i.is_out2)) e(nth, runs, is_out)
    where i.career = c.id and i.match > c.since and e.runs is not null
  ), a as (
    select sum(x.runs) as runs from (select f.runs from f order by f.match desc, f.nth desc limit span) x
  ), b as (
    -- Every fifty in the other list is in this one too.
    select sum(x.runs) as runs, count(*) filter (where x.runs >= 50) as tall from (select f.runs from f where f.kept order by f.match desc, f.nth desc limit span) x
  )
  select greatest(a.runs, b.runs), b.tall, (select count(*) from f) into chase, fifties, played from a, b;
  if c.stage < 3 and played >= span and chase >= (array[90, 115, 250])[c.stage + 1] + more * span / 5
    and fifties >= (array[0, 0, 2])[c.stage + 1] then
    c.stage := c.stage + 1;
    c.since := p_match;
  elsif c.stage > 0 and innings >= 5 and form < (array[0, 25, 35, 45])[c.stage + 1] + more
    and public.career_spot(c.id, p_match, c.stage) >= 5 then -- not from a place they have earned higher up
    c.stage := c.stage - 1;
    c.since := p_match;
  end if;
  update public.careers set stage = c.stage, since = c.since, matches = p_match, played_at = now() where id = c.id;
  perform public.tell_tons(c.player, c.name, (select i.stage from public.career_innings i where i.career = c.id and i.match = p_match),
    p_runs, p_out, case when p_balls2 is not null then p_runs2 end, p_out2); -- alerts.sql
  return c.stage;
end $$;

-- One row per name: that player's best career. Most runs in Tests first. Those yet to make
-- any come after, highest level first and then most runs. `runs` is at every level.
-- `levels` is the record at each level played, highest first. With a player and a league
-- they are in, only the people in that league. `p_current`: only careers still being played.
drop function if exists public.career_board(int);
drop function if exists public.career_board(int, uuid, uuid);
create or replace function public.career_board(p_limit int default 10, p_player uuid default null, p_league uuid default null, p_current boolean default false)
returns table (place bigint, name text, country text, stage int, matches int, runs bigint, average numeric, best int, fifties bigint, hundreds bigint, levels json, retired boolean, titles int)
language sql stable security definer set search_path = '' as $$
  with t as (
    select c.id, c.name, c.country, c.stage, c.matches, c.created_at, c.retired, c.titles,
      sum(e.runs) as runs,
      coalesce(sum(e.runs) filter (where i.stage = 3), 0) as tests,
      round(sum(e.runs)::numeric / nullif(count(*) filter (where e.is_out), 0), 2) as average,
      max(e.runs) as best,
      count(*) filter (where e.runs between 50 and 99) as fifties,
      count(*) filter (where e.runs >= 100) as hundreds
    from public.careers c join public.career_innings i on i.career = c.id,
      lateral (values (i.runs, i.is_out), (i.runs2, i.is_out2)) e(runs, is_out)
    where e.runs is not null and not (p_current and c.retired) and (p_league is null or lower(c.name) in (select n.name from public.league_names(p_player, p_league) n))
    group by c.id
  ), one as (
    select distinct on (lower(t.name)) t.* from t order by lower(t.name), t.tests desc, t.stage desc, t.runs desc, t.created_at
  )
  select row_number() over (order by o.tests desc, o.stage desc, o.runs desc, o.created_at), o.name, o.country, o.stage, o.matches, o.runs, o.average, o.best, o.fifties, o.hundreds, (
    select json_agg(l order by l.stage desc) from (
      select i.stage, count(distinct i.match) as matches, sum(e.runs) as runs,
        round(sum(e.runs)::numeric / nullif(count(*) filter (where e.is_out), 0), 2) as average,
        max(e.runs) as best,
        coalesce(max(e.runs) filter (where not e.is_out) = max(e.runs), false) as best_not_out,
        round(100.0 * sum(e.runs) / nullif(sum(e.balls), 0), 1) as rate,
        count(*) filter (where e.runs between 50 and 99) as fifties,
        count(*) filter (where e.runs >= 100) as hundreds
      from public.career_innings i, lateral (values (i.runs, i.balls, i.is_out), (i.runs2, i.balls2, i.is_out2)) e(runs, balls, is_out)
      where i.career = o.id and e.runs is not null
      group by i.stage
    ) l), o.retired, o.titles
  from one o
  order by 1
  limit least(greatest(p_limit, 1), 100)
$$;

revoke all on function public.start_career(text, text), public.career_board(int, uuid, uuid, boolean),
  public.save_match(uuid, int, int, int, boolean, int, int, boolean, numeric, int, boolean, int, int, boolean, int, int) from public;
grant execute on function public.start_career(text, text), public.career_board(int, uuid, uuid, boolean),
  public.save_match(uuid, int, int, int, boolean, int, int, boolean, numeric, int, boolean, int, int, boolean, int, int) to anon, authenticated;

-- The longest six each name has hit, at any level or in a career. `stage` is set for
-- careers, `level` for high score innings. Started afresh when sixes stopped going so far
-- (`FLAT_OUT` in js/batting.js). Nobody can hit one past 105 m now, so further than that is
-- from a copy of the game that hasn't updated. Older sixes stay in each player's own record.
drop function if exists public.longest_sixes(int);
create or replace function public.longest_sixes(p_limit int default 10, p_player uuid default null, p_league uuid default null)
returns table (place bigint, name text, metres numeric, level text, stage int)
language sql stable security definer set search_path = '' as $$
  with hits as (
    select s.name, s.longest as metres, s.level, null::int as stage, s.created_at from public.scores s
    where s.longest <= 105 and s.created_at >= '2027-01-02 03:50:00+00'
    union all
    select c.name, i.longest, null, i.stage, c.created_at
    from public.career_innings i join public.careers c on c.id = i.career
    where i.longest <= 105 and i.played_at >= '2027-01-02 03:50:00+00'
  ), one as (
    select distinct on (lower(h.name)) h.* from hits h where (p_league is null or lower(h.name) in (select n.name from public.league_names(p_player, p_league) n))
    order by lower(h.name), h.metres desc, h.created_at
  )
  select row_number() over (order by o.metres desc, o.created_at), o.name, o.metres, o.level, o.stage
  from one o
  order by 1
  limit least(greatest(p_limit, 1), 100)
$$;
revoke all on function public.longest_sixes(int, uuid, uuid) from public;
grant execute on function public.longest_sixes(int, uuid, uuid) to anon, authenticated;

-- Who has earned the most: match fees by level (`fee` in js/career.js) plus sponsors.
drop function if exists public.top_earners(int);
drop function if exists public.top_earners(int, uuid, uuid);
create or replace function public.top_earners(p_limit int default 10, p_player uuid default null, p_league uuid default null)
returns table (place bigint, name text, country text, stage int, matches int, earned bigint, sponsors bigint, retired boolean)
language sql stable security definer set search_path = '' as $$
  with t as (
    select c.name, c.country, c.stage, c.matches, c.created_at, c.retired,
      sum((array[50, 250, 2000, 15000])[i.stage + 1] + i.sponsors) as earned, sum(i.sponsors) as sponsors
    from public.careers c join public.career_innings i on i.career = c.id
    where (p_league is null or lower(c.name) in (select n.name from public.league_names(p_player, p_league) n))
    group by c.id
  ), one as (
    select distinct on (lower(t.name)) t.* from t order by lower(t.name), t.earned desc, t.created_at
  )
  select row_number() over (order by o.earned desc, o.created_at), o.name, o.country, o.stage, o.matches, o.earned, o.sponsors, o.retired
  from one o
  order by 1
  limit least(greatest(p_limit, 1), 100)
$$;
revoke all on function public.top_earners(int, uuid, uuid) from public;
grant execute on function public.top_earners(int, uuid, uuid) to anon, authenticated;

-- ---- carrying a career on -------------------------------------------------------
-- Sponsors signed: see js/sponsors.js. Only for show, so the rules aren't checked here.
alter table public.careers add column if not exists deals jsonb not null default '[]'::jsonb;
-- Bats left-handed.
alter table public.careers add column if not exists left_handed boolean not null default false;
-- Everything a browser needs to carry a career on. The id is only given to someone who
-- has it already or is logged in.
create or replace function public.load_career(p_career uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('id', c.id, 'name', c.name, 'country', c.country, 'pass', c.player is not null, 'deals', c.deals, 'left', c.left_handed, 'stage', c.stage, 'since', c.since, 'log', coalesce((
    select json_agg(json_build_object('s', i.stage, 'r', i.runs, 'b', i.balls, 'o', case when i.is_out then 'out' else '' end,
      'f', i.fours, 'x', i.sixes, 'w', i.won, 'e', i.sponsors, 'y', i.drawn,
      't', case when i.balls2 is not null then json_build_object('r', i.runs2, 'b', i.balls2, 'o', case when i.is_out2 then 'out' else '' end, 'f', i.fours2, 'x', i.sixes2) end) order by i.match)
    from public.career_innings i where i.career = c.id), '[]'::json))
  from public.careers c where c.id = p_career
$$;

-- Who a career belongs to, for a browser that had it before there were logins.
create or replace function public.career_player(p_career uuid) returns json
language sql stable security definer set search_path = '' as $$
  select public.my_player(c.player) from public.careers c where c.id = p_career and not c.retired and c.player is not null
$$;

-- Set or change the password, from a browser that already has the career.
create or replace function public.set_career_password(p_career uuid, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  c public.careers;
  owner uuid;
begin
  select * into c from public.careers where id = p_career and not retired for update;
  if not found then
    raise exception 'No such career';
  end if;
  if c.player is not null then
    return public.set_password(c.player, p_password);
  end if;
  perform pg_advisory_xact_lock(hashtext(lower(c.name)));
  if public.name_taken(c.name) then
    raise exception 'Another player with this name already has a password';
  end if;
  insert into public.players (name, pass) values (c.name, public.career_hash(p_password)) returning id into owner;
  update public.careers set player = owner where id = c.id;
  return true;
end $$;

-- The record stays on the leaderboard, and the player can start another.
create or replace function public.retire_career(p_career uuid) returns boolean
language sql security definer set search_path = '' as $$
  update public.careers set retired = true where id = p_career returning true
$$;

-- For pages from before logins: a career and a password in one go.
create or replace function public.open_career(p_name text, p_country text, p_password text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  return public.begin_career((public.sign_up(p_name, p_password) ->> 'id')::uuid, p_country);
end $$;
create or replace function public.join_career(p_name text, p_password text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  got record;
  mine uuid;
begin
  select * into got from public.check_password(p_name, p_password);
  if got.player is null then
    return json_build_object('error', got.problem);
  end if;
  select id into mine from public.careers where player = got.player and not retired;
  if mine is null then
    return json_build_object('error', 'You have no career yet. Refresh the page and log in to start one');
  end if;
  return json_build_object('career', public.load_career(mine));
end $$;

create or replace function public.save_deals(p_career uuid, p_deals jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_deals is null or jsonb_typeof(p_deals) <> 'array' or length(p_deals::text) > 1000 then
    raise exception 'Those deals can''t be saved';
  end if;
  update public.careers set deals = p_deals where id = p_career;
  return found;
end $$;
create or replace function public.save_hand(p_career uuid, p_left boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.careers set left_handed = coalesce(p_left, false) where id = p_career;
  return found;
end $$;
-- Test Championships: js/championship.js works them out from the log. Never more than there
-- have been finals (one at most every 13 matches) or than the Tests won.
create or replace function public.save_titles(p_career uuid, p_titles int) returns int
language sql volatile security definer set search_path = '' as $$
  update public.careers c set titles = greatest(0, least(coalesce(p_titles, 0), c.matches / 13,
    (select count(*) from public.career_innings i where i.career = c.id and i.stage = 3 and i.won)))
  where c.id = p_career returning titles
$$;
revoke all on function public.save_titles(uuid, int) from public;
grant execute on function public.save_titles(uuid, int) to anon, authenticated;
revoke all on function public.save_hand(uuid, boolean) from public;
grant execute on function public.save_hand(uuid, boolean) to anon, authenticated;

revoke all on function public.save_deals(uuid, jsonb) from public;
grant execute on function public.save_deals(uuid, jsonb) to anon, authenticated;

revoke all on function public.load_career(uuid), public.open_career(text, text, text), public.set_career_password(uuid, text),
  public.join_career(text, text), public.retire_career(uuid), public.career_player(uuid), public.begin_career(uuid, text) from public;
grant execute on function public.load_career(uuid), public.open_career(text, text, text), public.set_career_password(uuid, text),
  public.join_career(text, text), public.retire_career(uuid), public.career_player(uuid), public.begin_career(uuid, text) to anon, authenticated;

-- ---- player pages ---------------------------------------------------------------
-- What a match history wants to show and nothing else depends on: who it was against,
-- how you got out, how the match went and when. Older matches have none of it until a
-- browser that still remembers them fills it in.
alter table public.career_innings add column if not exists against text;
alter table public.career_innings add column if not exists how text;
alter table public.career_innings add column if not exists how2 text;
alter table public.career_innings add column if not exists result text;
alter table public.career_innings alter column played_at set default now();

-- Plain words only, or nothing.
create or replace function public.plain_words(p_text text, p_most int) returns text
language sql immutable set search_path = '' as $$
  select case when char_length(p_text) between 1 and p_most and p_text ~ '^[A-Za-z0-9 .,&''()-]+$' then p_text end
$$;
revoke all on function public.plain_words(text, int) from public, anon, authenticated;

-- p_details: [{ m: match, r: runs, v: against, h: how out, h2: how out second time, q: result }].
-- Only ever fills in blanks, and the runs have to match. Returns how many matches changed.
create or replace function public.save_details(p_career uuid, p_details jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if p_details is null or jsonb_typeof(p_details) <> 'array' or length(p_details::text) > 100000 then
    raise exception 'Those details can''t be saved';
  end if;
  update public.career_innings i set
    against = coalesce(i.against, public.plain_words(d.v, 30)),
    how = coalesce(i.how, case when i.is_out then public.plain_words(d.h, 60) end),
    how2 = coalesce(i.how2, case when i.is_out2 then public.plain_words(d.h2, 60) end),
    result = coalesce(i.result, public.plain_words(d.q, 90))
  from jsonb_to_recordset(p_details) d(m int, r int, v text, h text, h2 text, q text)
  where i.career = p_career and i.match = d.m and i.runs = d.r;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.save_details(uuid, jsonb) from public;
grant execute on function public.save_details(uuid, jsonb) to anon, authenticated;

-- Everything on a player's page, by name. Never the career id: that is the key to it.
create or replace function public.player_page(p_name text) returns json
language sql stable security definer set search_path = '' as $$
  with who as (select lower(left(public.career_name(p_name), 16)) as name),
  mine as (
    select c.*, (select sum(i.runs + coalesce(i.runs2, 0)) from public.career_innings i where i.career = c.id) as total,
      (select coalesce(sum(i.runs + coalesce(i.runs2, 0)), 0) from public.career_innings i where i.career = c.id and i.stage = 3) as tests
    from public.careers c, who where lower(c.name) = who.name and c.matches > 0
    order by c.retired, tests desc, c.stage desc, total desc, c.created_at limit 5 -- the one being played, then as on the leaderboard
  )
  select json_build_object(
    'careers', coalesce((select json_agg(json_build_object('name', c.name, 'country', c.country, 'stage', c.stage, 'left', c.left_handed, 'retired', c.retired, 'log', (
      select json_agg(json_build_object('s', i.stage, 'r', i.runs, 'b', i.balls, 'o', i.is_out, 'f', i.fours, 'x', i.sixes, 'w', i.won, 'y', i.drawn,
        'd', i.longest, 'e', i.sponsors, 'v', i.against, 'h', i.how, 'q', i.result, 'at', i.played_at,
        't', case when i.balls2 is not null then json_build_object('r', i.runs2, 'b', i.balls2, 'o', i.is_out2, 'f', i.fours2, 'x', i.sixes2, 'h', i.how2) end) order by i.match)
      from public.career_innings i where i.career = c.id)) order by c.retired, c.tests desc, c.stage desc, c.total desc, c.created_at) from mine c), '[]'::json),
    'scores', coalesce((select json_agg(b) from (
      select distinct on (s.level) s.level, s.runs, s.balls, s.fours, s.sixes, count(*) over (partition by s.level) as innings
      from public.scores s, who where lower(s.name) = who.name order by s.level, s.runs desc, s.balls) b), '[]'::json))
$$;
revoke all on function public.player_page(text) from public;
grant execute on function public.player_page(text) to anon, authenticated;
