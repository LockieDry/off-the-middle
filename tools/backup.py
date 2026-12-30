#!/usr/bin/env python3
"""Backs up the live database, and turns a backup into SQL that puts it back.

  backup.py nightly DIR                    save today's copy in DIR, unless there is one
  backup.py show FILE                      check a copy and count what's in it
  backup.py restore FILE                   SQL that puts everything back as it was
  backup.py restore FILE --player NAME     SQL that puts back one player's missing data

`nightly` only reads the database. `restore` only prints: nothing changes until you run
what it prints. Copies hold scrambled passwords and the ids that open careers, so never
put one on GitHub.
"""
import datetime, glob, gzip, hashlib, json, os, subprocess, sys

PROJECT = 'vwrfcnmmxcofmwhifmuk'
KEEP = 30  # days, as promised in privacy.html
# Every table, each after the ones it points to.
TABLES = ['players', 'leagues', 'league_members', 'hidden_players', 'reports', 'career_misses',
          'careers', 'career_innings', 'attempts', 'scores']
# Not kept: phones wanting alerts, which the app adds again when it opens, and alerts waiting to go.
SKIP = {'devices', 'tons'}
PRECIOUS = ['players', 'careers', 'career_innings', 'leagues']


def dump_sql():
    """One query, so every table is from the same moment. The text comes with its own checksum."""
    each = ', '.join(f"'{t}', (select coalesce(json_agg(t), '[]') from public.{t} t)" for t in TABLES)
    return f"""with d as materialized (select json_build_object({each})::text as data)
select data, md5(data) as sum, (select json_agg(tablename) from pg_tables where schemaname = 'public') as tables from d"""


def check(data, md5, tables):
    if hashlib.md5(data.encode()).hexdigest() != md5:
        raise SystemExit('the copy is damaged: its checksum is wrong')
    if set(tables) - SKIP != set(TABLES):
        raise SystemExit(f'the tables have changed, so update TABLES: {sorted((set(tables) - SKIP) ^ set(TABLES))}')
    return json.loads(data)


def load(file):
    with gzip.open(file, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    return check(d['data'], d['sum'], d['tables']), d


def counts(rows):
    return {t: len(rows[t]) for t in TABLES}


def ask():
    r = subprocess.run(['supabase', 'db', 'query', '--linked', '--project-ref', PROJECT, '-o', 'json', dump_sql()],
                       capture_output=True, text=True, timeout=300)
    # The answer is a list of rows, or an object with them in `rows` when an AI agent runs this.
    at = min((i for i in (r.stdout.find('['), r.stdout.find('{')) if i >= 0), default=-1)
    if r.returncode or at < 0:
        raise SystemExit(f'the database did not answer: {(r.stderr or "no rows").strip()[-300:]}')
    got = json.JSONDecoder().raw_decode(r.stdout[at:])[0]
    return (got if isinstance(got, list) else got['rows'])[0]


def nightly(folder):
    os.umask(0o077)
    os.makedirs(folder, exist_ok=True)
    today = datetime.date.today()
    file = f'{folder}/{today}.json.gz'
    if os.path.exists(file):
        return
    got = ask()
    now = counts(check(got['data'], got['sum'], got['tables']))
    if not now['players'] or not now['careers']:
        raise SystemExit('the database came back empty, so nothing was saved')
    old = sorted(glob.glob(f'{folder}/20*.json.gz'))
    with gzip.open(file + '.part', 'wt', encoding='utf-8') as f:
        json.dump({'saved': datetime.datetime.now().astimezone().isoformat(), **got}, f)
    load(file + '.part')
    os.replace(file + '.part', file)
    warning = f'{folder}/WARNING.txt'
    if old:
        was = counts(load(old[-1])[0])
        lost = [f'{t} went from {was[t]} to {now[t]}' for t in PRECIOUS if now[t] * 2 < was[t]]
        if lost:
            with open(warning, 'a') as f:
                f.write(f'{today}: {", ".join(lost)}. Old copies are being kept until this file is deleted.\n')
    if not os.path.exists(warning):
        for f in old:
            day = datetime.date.fromisoformat(os.path.basename(f)[:10])
            if (today - day).days > KEEP:
                os.remove(f)
    print(f'{today} saved: {now["players"]} players, {now["careers"]} careers, {now["career_innings"]} matches')


def quote(v):
    return "'" + v.replace("'", "''") + "'"


def fill(table, rows, where=''):
    if not rows:
        return ''
    cols = ', '.join(rows[0])
    return (f'insert into public.{table} ({cols}) overriding system value\n'
            f'  select {cols} from json_populate_recordset(null::public.{table}, {quote(json.dumps(rows))}::json) r{where};\n')


def restore(rows, player=None):
    out = 'begin;\n'
    if player:
        me = [p for p in rows['players'] if p['name'].lower() == player.lower()]
        ids = {p['id'] for p in me}
        careers = [c for c in rows['careers'] if c['player'] in ids or c['name'].lower() == player.lower()]
        if not me and not careers:
            raise SystemExit(f'nobody called {player} in this copy')
        mine = {c['id'] for c in careers}
        # Only what's missing goes back, so nothing newer is overwritten.
        out += 'create temp table here on commit drop as select id from public.careers;\n'
        out += fill('players', me, ' where not exists (select 1 from public.players p where p.id = r.id)')
        out += fill('careers', careers, ' where r.id not in (select id from here)')
        out += fill('career_innings', [i for i in rows['career_innings'] if i['career'] in mine], ' where r.career not in (select id from here)')
        out += fill('league_members', [m for m in rows['league_members'] if m['player'] in ids],
                    ' where exists (select 1 from public.leagues l where l.id = r.league)\n'
                    '    and not exists (select 1 from public.league_members m where m.league = r.league and m.player = r.player)')
    else:
        out += f'truncate {", ".join("public." + t for t in TABLES)} cascade;\n'
        for t in TABLES:
            out += fill(t, rows[t])
        for t in ('reports', 'scores'):
            out += f"select setval(pg_get_serial_sequence('public.{t}', 'id'), coalesce((select max(id) from public.{t}), 0) + 1, false);\n"
    return out + 'commit;\n'


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == 'nightly':
        nightly(a[1])
    elif len(a) == 2 and a[0] == 'show':
        rows, d = load(a[1])
        print('saved', d['saved'], counts(rows))
    elif a[:1] == ['restore'] and len(a) in (2, 4) and (len(a) == 2 or a[2] == '--player'):
        print(restore(load(a[1])[0], a[3] if len(a) == 4 else None))
    else:
        raise SystemExit(__doc__)
