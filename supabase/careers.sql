-- Careers for Off the Middle. Run after scores.sql. Safe to run again.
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

alter table public.careers enable row level security;
alter table public.career_innings enable row level security;
revoke all on public.careers, public.career_innings from anon, authenticated;

create or replace function public.start_career(p_name text, p_country text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  who text := trim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
begin
  if char_length(who) not between 1 and 16 then
    raise exception 'Names need 1 to 16 characters';
  end if;
  if p_country is null or p_country not in ('Afghanistan', 'Australia', 'Bangladesh', 'England', 'India', 'Ireland',
    'New Zealand', 'Pakistan', 'South Africa', 'Sri Lanka', 'West Indies', 'Zimbabwe') then
    raise exception 'Unknown country';
  end if;
  if (select count(*) from public.careers where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many careers starting at once, try again in a minute';
  end if;
  insert into public.careers (name, country) values (who, p_country) returning id into new_id;
  return new_id;
end $$;

-- Returns the level the player is at afterwards.
create or replace function public.save_match(
  p_career uuid, p_match int, p_runs int, p_balls int, p_out boolean, p_fours int, p_sixes int, p_won boolean
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  c public.careers;
  faced bigint;
  form int;
  innings int;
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
  if p_runs is null or p_balls is null or p_out is null or p_fours is null or p_sixes is null or p_won is null
    or p_runs < 0 or p_fours < 0 or p_sixes < 0
    or p_balls not between 1 and (array[48, 60, 90, 120])[c.stage + 1]
    or p_fours + p_sixes > p_balls
    or 4 * p_fours + 6 * p_sixes > p_runs
    or p_runs > 4 * p_fours + 6 * p_sixes + 4 * (p_balls - p_fours - p_sixes)
  then
    raise exception 'That innings does not add up';
  end if;
  -- Every ball of the career has to fit in the time since it began. Matches played
  -- without a connection can arrive together.
  select coalesce(sum(balls), 0) + p_balls into faced from public.career_innings where career = c.id;
  if now() - c.created_at < faced * interval '2.5 seconds' then
    raise exception 'Too soon for that many balls';
  end if;
  insert into public.career_innings values (c.id, p_match, c.stage, p_runs, p_balls, p_out, p_fours, p_sixes, p_won);
  select sum(f.runs), count(*) into form, innings from (
    select i.runs from public.career_innings i where i.career = c.id and i.match > c.since order by i.match desc limit 5
  ) f;
  if c.stage < 3 and form >= (array[90, 115, 145])[c.stage + 1] then
    c.stage := c.stage + 1;
    c.since := p_match;
  elsif c.stage > 0 and innings >= 5 and form < (array[0, 25, 35, 45])[c.stage + 1] then
    c.stage := c.stage - 1;
    c.since := p_match;
  end if;
  update public.careers set stage = c.stage, since = c.since, matches = p_match, played_at = now() where id = c.id;
  return c.stage;
end $$;

-- One row per name: that player's best career. Highest level first, then most runs.
create or replace function public.career_board(p_limit int default 10)
returns table (place bigint, name text, country text, stage int, matches int, runs bigint, average numeric, best int, fifties bigint, hundreds bigint)
language sql stable security definer set search_path = '' as $$
  with t as (
    select c.name, c.country, c.stage, c.matches, c.created_at,
      sum(i.runs) as runs,
      round(sum(i.runs)::numeric / nullif(count(*) filter (where i.is_out), 0), 2) as average,
      max(i.runs) as best,
      count(*) filter (where i.runs between 50 and 99) as fifties,
      count(*) filter (where i.runs >= 100) as hundreds
    from public.careers c join public.career_innings i on i.career = c.id
    group by c.id
  ), one as (
    select distinct on (lower(t.name)) t.* from t order by lower(t.name), t.stage desc, t.runs desc, t.created_at
  )
  select row_number() over (order by o.stage desc, o.runs desc, o.created_at), o.name, o.country, o.stage, o.matches, o.runs, o.average, o.best, o.fifties, o.hundreds
  from one o
  order by 1
  limit least(greatest(p_limit, 1), 100)
$$;

revoke all on function public.start_career(text, text), public.career_board(int),
  public.save_match(uuid, int, int, int, boolean, int, int, boolean) from public;
grant execute on function public.start_career(text, text), public.career_board(int),
  public.save_match(uuid, int, int, int, boolean, int, int, boolean) to anon, authenticated;
