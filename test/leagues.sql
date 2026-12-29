-- Checks logins and leagues. Run by: python3 test/server.py --check
create function pg_temp.fails(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like p_like then return; end if;
    raise exception '% gave "%", not "%"', p_sql, sqlerrm, p_like;
  end;
  raise exception '% should have failed', p_sql;
end $$;

do $$
declare
  ann uuid; bob uuid; cat uuid; l uuid; l2 uuid; c uuid; code text; code2 text; a uuid; j json;
begin
  -- one name each, whatever the capitals
  ann := public.sign_up('  Ann ', 'secret1') ->> 'id';
  bob := public.sign_up('Bob', 'secret2') ->> 'id';
  cat := public.sign_up('Cat', 'secret3') ->> 'id';
  perform pg_temp.fails($q$select public.sign_up('ANN', 'another')$q$, 'That name is taken%');
  perform pg_temp.fails($q$select public.sign_up('Dan', 'short')$q$, 'Passwords need%');
  perform pg_temp.fails($q$select public.sign_up('   ', 'longenough')$q$, 'Names need%');
  assert public.log_in('ann', 'secret1') -> 'player' ->> 'id' = ann::text;
  assert public.log_in('ann', 'wrong') ->> 'error' like 'That name and password%';
  assert public.log_in('nobody', 'secret1') ->> 'error' like 'That name and password%';

  -- careers
  c := public.begin_career(ann, 'Australia');
  perform pg_temp.fails(format('select public.begin_career(%L, %L)', ann, 'India'), 'You already have a career%');
  perform pg_temp.fails(format('select public.begin_career(%L, %L)', gen_random_uuid(), 'India'), 'Log in again%');
  perform pg_temp.fails(format('select public.begin_career(%L, %L)', bob, 'Narnia'), 'Unknown country');
  assert public.my_player(ann) ->> 'career' = c::text;
  assert public.career_player(c) ->> 'id' = ann::text;
  update public.careers set created_at = now() - interval '1 day' where id = c;
  perform public.save_match(c, 1, 30, 40, true, 3, 1, true, 80, 0);
  assert (select matches from public.careers where id = c) = 1, 'match not saved';

  -- high scores go to whoever is logged in, and nobody else can use the name
  a := public.start_attempt('backyard');
  update public.attempts set started_at = now() - interval '1 hour';
  perform pg_temp.fails(format('select public.submit_score(%L, %L, 50, 30, 1, 5, 1, 70)', a, 'BOB'), 'That name has a password%');
  perform pg_temp.fails(format('select public.submit_score(%L, %L, 50, 30, 1, 5, 1, 70, %L)', a, 'x', gen_random_uuid()), 'Log in again%');
  assert public.submit_score(a, 'Ann', 50, 30, 1, 5, 1, 70, bob) = 1;
  assert (select name from public.leaderboard('backyard')) = 'Bob', 'went to the name, not the login';
  a := public.start_attempt('backyard');
  update public.attempts set started_at = now() - interval '1 hour';
  assert public.submit_score(a, 'Zed', 60, 30, 1, 5, 1) = 1, 'old pages can still save a free name';

  -- leagues
  l := public.make_league(ann, ' Thursday  Nets ');
  perform pg_temp.fails(format('select public.make_league(%L, %L)', ann, ' '), 'League names need%');
  perform pg_temp.fails(format('select public.make_league(%L, %L)', gen_random_uuid(), 'x'), 'Log in again%');
  code := public.my_leagues(ann) -> 0 ->> 'code';
  assert code ~ '^[A-Z2-9]{6}$';
  assert public.see_league(lower(code)) ->> 'name' = 'Thursday Nets';
  assert public.see_league('nope') is null;
  assert public.join_league(bob, 'nope') ->> 'error' like 'No league%';
  assert public.join_league(bob, lower(code)) ->> 'league' = l::text;
  assert public.join_league(bob, code) ->> 'league' = l::text, 'joining twice';
  assert public.see_league(code) ->> 'players' = '2';
  assert (public.my_leagues(ann)::text) not like '%' || bob || '%', 'an id got out';
  assert not (public.my_leagues(bob) -> 0 ->> 'mine')::boolean;

  -- boards: members see members, places start again from one, outsiders see nobody
  assert (select count(*) from public.leaderboard('backyard')) = 2;
  assert (select string_agg(place || name, ',') from public.leaderboard('backyard', 10, ann, l)) = '1Bob';
  assert (select count(*) from public.leaderboard('backyard', 10, cat, l)) = 0;
  assert (select count(*) from public.leaderboard('backyard', 10, null, l)) = 0;
  assert (select count(*) from public.career_board(10, bob, l)) = 1 and (select count(*) from public.career_board(10, cat, l)) = 0;
  assert (select count(*) from public.longest_sixes(10, bob, l)) = 2 and (select count(*) from public.longest_sixes(10, cat, l)) = 0;
  assert (select count(*) from public.top_earners(10, bob, l)) = 1 and (select count(*) from public.top_earners(10, cat, l)) = 0;
  l2 := public.make_league(cat, 'Empty');
  assert (select count(*) from public.career_board(10, cat, l2)) = 0 and (select count(*) from public.career_board(10)) = 1;

  -- only the person running it can remove people, and then the old link stops working
  perform pg_temp.fails(format('select public.remove_member(%L, %L, %L)', bob, l, 'Ann'), 'Only the person%');
  perform pg_temp.fails(format('select public.rename_league(%L, %L, %L)', bob, l, 'Mine now'), 'Only the person%');
  assert public.rename_league(ann, l, 'Friday Nets');
  assert not public.remove_member(ann, l, 'Ann'), 'removed themself';
  assert public.remove_member(ann, l, 'bob');
  assert public.join_league(bob, code) ->> 'error' like 'No league%';
  code2 := public.my_leagues(ann) -> 0 ->> 'code';
  assert code2 <> code and json_array_length(public.my_leagues(bob)) = 0;

  -- leaving hands it on, and the last one out closes it
  perform public.join_league(bob, code2);
  assert public.leave_league(ann, l) and not public.leave_league(ann, l);
  assert (public.my_leagues(bob) -> 0 ->> 'mine')::boolean, 'nobody took over';
  assert public.leave_league(bob, l);
  assert not exists (select 1 from public.leagues where id = l), 'still open with nobody in it';

  -- retiring keeps the login and the record, and leaves room for another career
  assert public.retire_career(c);
  assert public.my_player(ann) ->> 'career' is null and public.career_player(c) is null;
  assert (select count(*) from public.career_board()) = 1;
  c := public.begin_career(ann, 'India');

  -- pages from before logins
  assert public.join_career('Ann', 'secret1') -> 'career' ->> 'id' = c::text;
  assert (public.join_career('Ann', 'secret1') -> 'career' ->> 'pass')::boolean;
  assert public.join_career('Bob', 'secret2') ->> 'error' like 'You have no career%';
  a := public.open_career('Old Page', 'England', 'secret4');
  assert public.log_in('old page', 'secret4') -> 'player' ->> 'career' = a::text;
  assert public.set_career_password(a, 'changed');
  assert public.log_in('old page', 'secret4') ->> 'error' is not null and public.log_in('old page', 'changed') -> 'player' is not null;
  perform pg_temp.fails($q$select public.open_career('ann', 'India', 'secret9')$q$, 'That name is taken%');
  perform pg_temp.fails($q$select public.start_career('ann', 'India')$q$, 'That name is taken');
  a := public.start_career('No Pass', 'India');
  assert public.career_player(a) is null and public.set_career_password(a, 'secret5');
  assert public.career_player(a) ->> 'name' = 'No Pass';

  -- State matches are two innings and can be drawn, and district ones can't
  update public.careers set stage = 2, created_at = now() - interval '1 day' where id = a;
  perform public.save_match(a, 1, 40, 90, true, 4, 0, false, null, 0, true, 25, 60, true, 2, 0);
  assert (public.load_career(a) ->> 'stage')::int = 2 and public.load_career(a) -> 'since' is not null;

  -- guessing
  for i in 1..12 loop j := public.log_in('Bob', 'guess' || i); end loop;
  assert j ->> 'error' like 'Too many wrong passwords%';
  assert public.log_in('Bob', 'secret2') ->> 'error' like 'Too many%';
  for i in 1..20 loop j := public.join_league(cat, 'WRONG' || i); end loop;
  assert public.join_league(cat, code2) ->> 'error' like 'Too many wrong codes%';
end $$;

-- What the browser may and may not touch.
do $$
declare t text; f text;
begin
  foreach t in array array['players', 'leagues', 'league_members', 'career_misses', 'careers', 'career_innings', 'scores', 'attempts'] loop
    assert not has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete'), t;
  end loop;
  foreach f in array array['check_password(text,text)', 'league_names(uuid,uuid)', 'my_leagues(uuid)', 'career_hash(text)', 'new_code()', 'new_career(text,text)', 'name_taken(text)'] loop
    assert not has_function_privilege('anon', 'public.' || f, 'execute'), f;
  end loop;
end $$;
