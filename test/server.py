#!/usr/bin/env python3
"""The game with a database of its own, for trying logins and leagues without the real one.

Needs Postgres (initdb, pg_ctl and psql). Makes a throwaway database from supabase/*.sql
and serves the game against it on this computer only:

  python3 test/server.py 8123        then open http://127.0.0.1:8123
  python3 test/server.py --check     run test/leagues.sql and stop
"""
import json, os, re, shutil, signal, subprocess, sys, tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = tempfile.mkdtemp(prefix='sw', dir='/tmp')  # sockets need a short path
os.environ['LC_ALL'] = 'C'  # Postgres won't start on a Mac without one
FILES = ['players', 'alerts', 'scores', 'careers']


def psql(sql=None, file=None, role=None):
    cmd = ['psql', '-h', DIR, '-U', 'postgres', '-d', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1']
    text = (f'set role {role};\n' if role else '') + (sql if file is None else open(file).read())
    return subprocess.run(cmd, input=text, capture_output=True, text=True)


def must(r):
    if r.returncode:
        raise SystemExit(r.stderr)
    return r.stdout


def begin():
    subprocess.run(['initdb', '-D', f'{DIR}/db', '-U', 'postgres', '-A', 'trust', '-E', 'UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(['pg_ctl', '-D', f'{DIR}/db', '-w', '-l', f'{DIR}/log', '-o', f"-k {DIR} -c listen_addresses=''", 'start'], stdout=subprocess.DEVNULL)
    if not os.path.exists(f'{DIR}/db/postmaster.pid'):
        raise SystemExit(open(f'{DIR}/log').read())
    must(psql('create role anon; create role authenticated; create role service_role;'))
    for _ in range(2):  # they must be safe to run again
        for f in FILES:
            must(psql(file=f'{ROOT}/supabase/{f}.sql'))


def end():
    subprocess.run(['pg_ctl', '-D', f'{DIR}/db', '-m', 'fast', 'stop'], stdout=subprocess.DEVNULL)
    shutil.rmtree(DIR, ignore_errors=True)


def quote(v):
    if v is None:
        return 'null'
    return "'" + (json.dumps(v) if isinstance(v, (dict, list)) else str(v)).replace("'", "''") + "'"


class Game(SimpleHTTPRequestHandler):
    def __init__(self, *a):
        super().__init__(*a, directory=ROOT)

    def log_message(self, *a):
        pass

    def answer(self, code, body, kind):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split('?')[0] != '/js/scores.js':
            return super().do_GET()
        js = re.sub(r"const URL = '[^']*'", "const URL = ''", open(f'{ROOT}/js/scores.js').read())
        self.answer(200, js.encode(), 'text/javascript')

    def do_POST(self):
        fn = re.fullmatch(r'/rest/v1/rpc/([a-z_]+)', self.path)
        args = json.loads(self.rfile.read(int(self.headers['Content-Length'])) or '{}')
        if not fn or not all(re.fullmatch('[a-z_0-9]+', k) for k in args):
            return self.answer(404, b'{}', 'application/json')
        fn = fn[1]
        call = f"public.{fn}({', '.join(f'{k} => {quote(v)}' for k, v in args.items())})"
        many = must(psql(f"select bool_or(proretset) from pg_proc where proname = '{fn}'")).strip() == 't'
        r = psql(f"select coalesce(json_agg(r), '[]') from {call} r" if many else f'select coalesce(to_json({call}), \'null\'::json)', role='anon')
        if r.returncode:
            message = re.search(r'ERROR:\s+(.*)', r.stderr)[1]
            return self.answer(400, json.dumps({'message': message}).encode(), 'application/json')
        self.answer(200, r.stdout.encode(), 'application/json')


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *a: sys.exit())  # so the database is stopped too
    try:
        begin()
        if sys.argv[1:] == ['--check']:
            must(psql(file=f'{ROOT}/test/leagues.sql'))
            print('leagues and logins: all good')
        else:
            port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
            print(f'http://127.0.0.1:{port}  (psql -h {DIR} -U postgres)', flush=True)
            ThreadingHTTPServer(('127.0.0.1', port), Game).serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        end()
