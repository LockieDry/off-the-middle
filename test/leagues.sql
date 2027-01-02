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

  -- picked on five innings, or from State ten with two fifties
  a := public.start_career('Climber', 'India');
  update public.careers set created_at = now() - interval '1 day' where id = a;
  assert public.save_match(a, 1, 100, 48, true, 10, 0, false) = 0, 'picked on one score';
  for i in 2..4 loop assert public.save_match(a, i, 0, 5, true, 0, 0, false) = 0; end loop;
  assert public.save_match(a, 5, 0, 5, true, 0, 0, false) = 1, 'not picked after five';
  for i in 6..9 loop assert public.save_match(a, i, 23, 30, true, 2, 0, false) = 1; end loop;
  assert public.save_match(a, 10, 23, 30, true, 2, 0, false) = 2;
  for i in 11..14 loop assert public.save_match(a, i, 40, 60, true, 4, 0, false, null, 0, true, 30, 60, true, 2, 0) = 2; end loop;
  assert public.save_match(a, 15, 40, 60, true, 4, 0, false, null, 0, true, 30, 60, true, 2, 0) = 2, 'picked without the fifties';
  assert public.save_match(a, 16, 60, 60, true, 4, 0, false, null, 0, true, 30, 60, true, 2, 0) = 2;
  assert public.save_match(a, 17, 55, 60, true, 4, 0, false, null, 0, true, 30, 60, true, 2, 0) = 3, 'not picked with them';

  -- guessing
  for i in 1..12 loop j := public.log_in('Bob', 'guess' || i); end loop;
  assert j ->> 'error' like 'Too many wrong passwords%';
  assert public.log_in('Bob', 'secret2') ->> 'error' like 'Too many%';
  for i in 1..20 loop j := public.join_league(cat, 'WRONG' || i); end loop;
  assert public.join_league(cat, code2) ->> 'error' like 'Too many wrong codes%';
end $$;

-- Names, reports, hiding people and deleting an account.
do $$
declare
  eve uuid; fay uuid; gus uuid; l uuid; c uuid; code text; n text; j json;
begin
  foreach n in array array['Harshit', 'Wankhede', 'Scunthorpe CC', 'Pakistan Pete', 'Dickson', 'Hancock', 'Nazir', 'Ashita', 'Cooney', 'Raper', 'Grapes', 'Cumming', 'Nigel', 'Niger Ian',
    'Bambalam', 'Oliver Bennet', 'L McEvoy Jr', 'Analise', '1st XI', 'Hitchcock', 'Assam', 'Basit', 'Thursday Nets', 'Shitole', 'Mishit', 'Pussell', 'Paedar'] loop
    assert not public.rude(n), n || ' is a fair name';
  end loop;
  foreach n in array array['fuck', 'F.U.C.K', 'fuuuck off', 'Sh1t', 's h i t', 'wanker', 'a wanker XI', 'C*u*n*t', 'n1gger', 'B1tch', 'mr dickhead', 'R@pist', 'Paki', 'Hitler'] loop
    assert public.rude(n), n || ' got through';
  end loop;
  perform pg_temp.fails($q$select public.sign_up('Sh1t', 'secret1')$q$, 'That name can''t be used%');
  perform pg_temp.fails($q$select public.start_career('wanker', 'India')$q$, 'That name can''t be used%');

  eve := public.sign_up('Eve', 'secret1') ->> 'id';
  fay := public.sign_up('Fay', 'secret2') ->> 'id';
  gus := public.sign_up('Gus', 'secret3') ->> 'id';
  perform pg_temp.fails(format('select public.make_league(%L, %L)', eve, 'wankers'), 'That name can''t be used%');
  l := public.make_league(eve, 'Evening');
  perform pg_temp.fails(format('select public.rename_league(%L, %L, %L)', eve, l, 'F u c k'), 'That name can''t be used%');
  code := public.my_leagues(eve) -> 0 ->> 'code';

  -- hiding: only for whoever asked, and it keeps them out of leagues you run
  assert public.hide_player(eve, 'gus') and public.hide_player(eve, 'GUS'), 'twice is fine';
  assert not public.hide_player(eve, 'Eve') and not public.hide_player(eve, 'Nobody Here');
  assert public.my_player(eve) -> 'hidden' ->> 0 = 'Gus' and json_array_length(public.my_player(gus) -> 'hidden') = 0;
  assert public.join_league(gus, code) ->> 'error' like 'No league%';
  assert public.hide_player(eve, 'Gus', false);
  assert json_array_length(public.my_player(eve) -> 'hidden') = 0;
  assert public.join_league(gus, code) ->> 'league' = l::text;
  assert public.join_league(fay, code) ->> 'league' = l::text;
  perform public.hide_player(gus, 'Eve');

  assert public.send_report(gus, 'player', 'Eve') and public.send_report(gus, 'player', 'eve') and public.send_report(eve, 'league', 'Evening');
  assert (select count(*) from public.reports) = 2;
  perform pg_temp.fails(format('select public.send_report(%L, %L, %L)', gen_random_uuid(), 'player', 'Eve'), 'Log in again%');
  perform pg_temp.fails(format('select public.send_report(%L, %L, %L)', gus, 'ground', 'Eve'), 'That can''t be%');

  -- deleting takes everything, needs the password, and hands the league on
  c := public.begin_career(eve, 'India');
  update public.careers set created_at = now() - interval '1 day' where id = c;
  perform public.save_match(c, 1, 30, 40, true, 3, 1, true, 80, 0);
  perform public.retire_career(c);
  c := public.begin_career(eve, 'India');
  insert into public.scores (name, level, runs, balls) values ('eve', 'club', 10, 20);
  assert public.delete_player(eve, 'wrong') ->> 'error' = 'That isn''t your password';
  assert public.my_player(eve) is not null;
  assert (public.delete_player(eve, 'secret1') ->> 'deleted')::boolean;
  assert public.my_player(eve) is null and public.load_career(c) is null;
  assert not exists (select 1 from public.careers where lower(name) = 'eve') and not exists (select 1 from public.scores where lower(name) = 'eve');
  assert json_array_length(public.player_page('Eve') -> 'careers') = 0;
  assert not exists (select 1 from public.reports) and not exists (select 1 from public.hidden_players);
  assert not exists (select 1 from public.career_misses where name = 'eve');
  assert (select owner from public.leagues where id = l) in (fay, gus) and json_array_length(public.my_leagues(gus) -> 0 -> 'members') = 2, 'league not handed on';
  assert public.my_player(fay) is not null;
  assert public.sign_up('Eve', 'secret9') ->> 'id' is not null, 'the name is free again';
end $$;

-- What the browser may and may not touch.
do $$
declare t text; f text;
begin
  foreach t in array array['devices', 'tons', 'players', 'leagues', 'league_members', 'career_misses', 'careers', 'career_innings', 'scores', 'attempts', 'hidden_players', 'reports'] loop
    assert not has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete'), t;
  end loop;
  foreach f in array array['take_tons()', 'lose_devices(text[])', 'tell_tons(uuid,text,int,int,boolean,int,boolean)', 'check_password(text,text)', 'league_names(uuid,uuid)', 'my_leagues(uuid)', 'career_hash(text)', 'new_code()', 'new_career(text,text)', 'name_taken(text)', 'rude(text)'] loop
    assert not has_function_privilege('anon', 'public.' || f, 'execute'), f;
  end loop;
end $$;

-- Alerts for hundreds.
do $$
declare
  dee uuid; eve uuid; fay uuid; gus uuid; l uuid; l2 uuid; c uuid; code text; r record;
  one text := repeat('a1', 32); two text := repeat('b2', 32); three text := repeat('c3', 32);
begin
  dee := public.sign_up('Dora', 'secret1') ->> 'id'; eve := public.sign_up('Evie', 'secret1') ->> 'id';
  fay := public.sign_up('Faye', 'secret1') ->> 'id'; gus := public.sign_up('Gary', 'secret1') ->> 'id';
  perform public.make_league(dee, 'Nets One'); perform public.make_league(dee, 'Nets Two');
  select le.id, le.code into l, code from public.leagues le where le.name = 'Nets One'; perform public.join_league(eve, code); perform public.join_league(fay, code);
  select le.id, le.code into l2, code from public.leagues le where le.name = 'Nets Two'; perform public.join_league(eve, code);
  perform public.save_device(dee, repeat('d4', 32)); perform public.save_device(eve, one, true); perform public.save_device(eve, two);
  perform public.save_device(fay, three); perform public.save_device(gus, repeat('e5', 32));
  c := public.begin_career(dee, 'England');
  update public.careers set stage = 2, created_at = now() - interval '9 days' where id = c;
  perform public.save_match(c, 1, 99, 200, true, 9, 0, false);
  assert (select count(*) from public.take_tons()) = 0, 'ninety-nine is not a hundred';
  perform public.save_match(c, 2, 104, 200, false, 9, 0, false);
  perform public.save_match(c, 2, 104, 200, false, 9, 0, false); -- sent twice
  -- Eve has two phones and shares two leagues; Dee made it; Gus is not in either.
  assert (select array_agg(t.device order by t.device) from public.tons t) = array[one, two, three], 'the wrong phones';
  select * into r from public.take_tons() t where t.device = one;
  assert r.title = 'A hundred for Dora' and r.body = '104 not out for State' and r.sandbox and r.league = l, r::text;
  assert (select count(*) from public.tons) = 0, 'still waiting after being taken';
  perform public.hide_player(fay, 'Dora');
  perform public.save_match(c, 3, 20, 60, true, 2, 0, false, null, 0, true, 215, 400, true, 9, 0);
  assert (select count(*) from public.tons t where t.device = three) = 0, 'told about someone hidden';
  assert (select t.title || '/' || t.body from public.tons t where t.device = one) = 'A double hundred for Dora/215 for State';
  delete from public.tons;
  update public.careers set stage = 3, since = 3 where id = c;
  perform public.save_match(c, 4, 101, 200, true, 2, 0, false, null, 0, true, 120, 400, false, 9, 0);
  assert (select t.title || '/' || t.body from public.tons t where t.device = one) = 'A hundred in each innings for Dora/101 and 120 not out in a Test match';
  update public.tons set at = now() - interval '2 days';
  assert (select count(*) from public.take_tons()) = 0, 'old news';
  -- off, moved to someone else, gone, and too many
  assert not public.drop_device(dee, one), 'turned off someone else''s phone';
  assert public.drop_device(eve, one);
  perform public.save_device(gus, two);
  assert (select d.player from public.devices d where d.token = two) = gus;
  perform public.lose_devices(array[two]);
  assert not exists (select 1 from public.devices d where d.token = two);
  for i in 10..21 loop perform public.save_device(gus, repeat(i::text, 32)); end loop;
  assert (select count(*) from public.devices d where d.player = gus) = 10 and exists (select 1 from public.devices d where d.token = repeat('21', 32));
  perform pg_temp.fails(format('select public.save_device(%L, %L)', gus, 'nope'), 'That isn%');
  perform pg_temp.fails(format('select public.save_device(%L, %L)', gen_random_uuid(), one), 'Log in%');
  perform public.delete_player(gus, 'secret1');
  assert not exists (select 1 from public.devices d where d.player = gus), 'phones kept after deleting';
  -- trouble with alerts never loses a match
  alter table public.tons rename to tons_away;
  perform public.save_match(c, 5, 150, 200, true, 2, 0, false);
  alter table public.tons_away rename to tons;
  assert (select matches from public.careers where id = c) = 5;
end $$;

-- The board: runs in Tests come first, wherever you are now and whatever you made elsewhere.
do $$
declare
  n text; k int;
  lot text[] := array['Fallen', 'Newcap', 'Clubber', 'Stater'];
  now_at int[] := array[1, 3, 0, 2];
  tests int[] := array[500, 40, 0, 0];
  other int[] := array[100, 900, 5000, 300];
  c uuid;
begin
  delete from public.career_innings; delete from public.careers;
  for k in 1..4 loop
    insert into public.careers (name, country, stage) values (lot[k], 'India', now_at[k]) returning id into c;
    insert into public.career_innings (career, match, stage, runs, balls, is_out, fours, sixes, won) values (c, 1, 1, other[k], 9000, true, 0, 0, true);
    if tests[k] > 0 then
      insert into public.career_innings (career, match, stage, runs, balls, is_out, fours, sixes, won) values (c, 2, 3, tests[k], 9000, true, 0, 0, true);
    end if;
  end loop;
  select string_agg(b.name || ' ' || b.runs, ', ' order by b.place) into n from public.career_board() b;
  assert n = 'Fallen 600, Newcap 940, Stater 300, Clubber 5000', n;
  -- Starting again: the old career keeps its place, marked as retired, and the bio opens on the new one.
  update public.careers set retired = true where name = lot[1];
  insert into public.careers (name, country, stage, matches) values (lot[1], 'India', 0, 1) returning id into c;
  insert into public.career_innings (career, match, stage, runs, balls, is_out, fours, sixes, won) values (c, 1, 0, 20, 30, true, 0, 0, true);
  update public.careers set matches = 2 where name = lot[1] and retired;
  select string_agg(b.name || ' ' || b.retired, ', ' order by b.place) into n from public.career_board() b where b.name = lot[1];
  assert n = lot[1] || ' true', n;
  select string_agg(b.name || ' ' || b.runs, ', ' order by b.place) into n from public.career_board(p_current => true) b;
  assert n = 'Newcap 940, Stater 300, Clubber 5000, Fallen 20', n;
  assert (select bool_and(b.retired = (b.name = lot[1])) from public.top_earners(50) b where b.name = any(lot));
  -- Titles can't be more than the finals there have been, or the Tests won.
  select id into c from public.careers where name = lot[2];
  assert public.save_titles(c, 5) = 0;
  update public.careers set matches = 40 where id = c;
  assert public.save_titles(c, 5) = 1;
  assert (select b.titles from public.career_board() b where b.name = lot[2]) = 1;
  n := public.player_page(lot[1]) -> 'careers' -> 0 ->> 'retired';
  assert n = 'false', 'the bio opens on ' || n;
end $$;
