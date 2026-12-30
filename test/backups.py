#!/usr/bin/env python3
"""Does a backup go back exactly as it was? In a throwaway database, with made-up players.

  python3 test/backups.py           needs Postgres, like test/server.py
"""
import datetime, gzip, hashlib, json, os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, f'{HERE}/../tools']
sys.dont_write_bytecode = True
import backup as B, server as V

run = lambda sql: V.must(V.psql(sql))


def take():
    data, md5, tables = json.loads(run(f'select json_build_array(data, sum, tables) from ({B.dump_sql()}) x'))
    return {'data': data, 'sum': md5, 'tables': tables}


def rows():
    return B.check(*(lambda g: (g["data"], g["sum"], g["tables"]))(take()))


def same(a, b, what):
    sort = lambda r: {t: sorted(json.dumps(x, sort_keys=True) for x in r[t]) for t in r}
    assert sort(a) == sort(b), what
    print('ok  ', what)


try:
    V.begin()
    run("""do $$ declare a uuid; b uuid; c uuid; begin
      a := public.sign_up('Ann O''Hara', 'secret1') ->> 'id'; b := public.sign_up('Bob', 'secret2') ->> 'id';
      perform public.make_league(a, 'Nets'); perform public.join_league(b, (select code from public.leagues));
      perform public.save_device(b, repeat('ab', 32)); perform public.send_report(b, 'player', 'Ann O''Hara');
      foreach c in array array[public.begin_career(a, 'England'), public.begin_career(b, 'India')] loop
        update public.careers set created_at = now() - interval '9 days' where id = c;
        for i in 1..12 loop perform public.save_match(c, i, 20 + i, 40, true, 2, 1, false, 81.5); end loop;
      end loop; end $$;""")
    got, was = take(), rows()
    assert not B.SKIP & set(was) and '"abab' not in got['data']
    print('ok   phones are left out')
    run("delete from public.career_innings where match > 3; update public.players set name = 'X' where name = 'Bob'; delete from public.leagues")
    run(B.restore(was)); same(rows(), was, 'everything goes back over a damaged database')
    run("insert into public.reports (kind, about) values ('league', 'new')"); run(B.restore(was))
    run("delete from public.careers where name = 'Bob'; delete from public.players where name = 'Bob'; update public.reports set reporter = null")
    run(B.restore(was, 'BOB')); now = rows(); now['reports'] = was['reports']; same(now, was, 'one deleted player goes back')
    run('update public.careers set matches = 99'); now = rows()
    run(B.restore(was, 'Bob')); same(rows(), now, 'nothing newer is overwritten')
finally:
    V.end()

with tempfile.TemporaryDirectory() as d:
    today = datetime.date.today()
    name = lambda days: f'{d}/{today - datetime.timedelta(days)}.json.gz'
    def old(days):
        with gzip.open(name(days), 'wt') as f: json.dump({'saved': '', **got}, f)
    for n in (31, 30, 1): old(n)
    B.ask = lambda: got
    B.nightly(d)
    assert not os.path.exists(name(31)) and os.path.exists(name(30)) and os.path.exists(name(0))
    print('ok   only copies over 30 days old go')
    few = json.dumps({**was, 'career_innings': was['career_innings'][:2]})
    B.ask = lambda: {**got, 'data': few, 'sum': hashlib.md5(few.encode()).hexdigest()}
    os.remove(name(0)); old(31); B.nightly(d)
    assert os.path.exists(name(31)) and 'career_innings went from' in open(f'{d}/WARNING.txt').read()
    print('ok   a big loss is noticed and keeps the old copies')
    for bad in ({**got, 'sum': 'x'}, {**got, 'tables': got['tables'] + ['new']}):
        os.path.exists(name(0)) and os.remove(name(0)); B.ask = lambda: bad
        try: B.nightly(d)
        except SystemExit: pass
        assert not os.path.exists(name(0))
    print('ok   a damaged or unexpected copy is refused')
