// A player's page: every statistic and every innings, opened from a leaderboard.
//
// `data` is what player_page in supabase/careers.sql returns: { careers }. A
// career's log is the same as in js/career.js, plus v (against), h (how out), q (result)
// and at (when). Matches from before those were kept don't have them.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const PAGE = 40; // innings listed before "Show more"

  const P = {};
  const C = () => CK.Career;
  const dp = (n, d = 1) => (n === null || !Number.isFinite(n) ? '–' : n.toFixed(d));
  const num = (n) => Math.round(n).toLocaleString('en-AU');
  const count = (n, word, many = `${word}s`) => `${num(n)} ${n === 1 ? word : many}`;
  const best = (t) => (t.innings ? `${t.best}${t.bestOut ? '' : '*'}` : '–');

  // One entry per innings, oldest first.
  P.innings = (log) => log.flatMap((m, k) => {
    const one = (i, nth) => ({
      m, match: k + 1, nth, stage: m.s, runs: i.r, balls: i.b, out: !!i.o, fours: i.f, sixes: i.x,
      how: CK.TestMatch.named(i.h || (typeof i.o === 'string' && i.o !== 'out' ? i.o : ''), m.v),
    });
    return m.t ? [one(m, 1), one(m.t, 2)] : [one(m, 0)];
  });

  P.stats = (log) => {
    const t = C().stats(log);
    t.innings = log.reduce((n, m) => n + (m.t ? 2 : 1), 0);
    t.notOut = t.innings - t.outs;
    return t;
  };

  // c slip b Thorne -> Caught
  P.outBy = (how) => (/^c\b/.test(how) ? 'Caught' : /^lbw/.test(how) ? 'LBW' : /^run out/.test(how) ? 'Run out' : /^b\b/.test(how) ? 'Bowled' : /^st\b/.test(how) ? 'Stumped' : '');

  P.group = (log, key) => {
    const all = new Map();
    log.forEach((m, k) => {
      const at = key(m, k);
      if (at === '' || at === undefined || at === null) return;
      if (!all.has(at)) all.set(at, []);
      all.get(at).push(m);
    });
    return [...all];
  };

  P.outcome = (m) => (m.w ? 'Won' : m.y ? 'Drawn' : m.z || /tied/.test(m.q || '') ? 'Tied' : 'Lost');

  // ---- drawing --------------------------------------------------------------------
  const el = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids.filter((k) => k !== null && k !== undefined && k !== '').map((k) => (k instanceof Node ? k : String(k))));
    return e;
  };
  const table = (heads, rows, cls = '') => {
    const t = el('table', cls);
    const top = t.createTHead().insertRow();
    for (const h of heads) {
      const th = el('th', '', h);
      th.scope = 'col';
      top.append(th);
    }
    const body = t.createTBody();
    for (const [name, ...cells] of rows) {
      const th = el('th', '', name);
      th.scope = 'row';
      const tr = body.insertRow();
      tr.append(th);
      for (const c of cells) tr.insertCell().textContent = c;
    }
    return t;
  };
  const part = (title, ...kids) => el('section', '', el('h2', '', title), ...kids);
  const pairs = (rows) => el('dl', '', ...rows.filter(Boolean).map(([a, b]) => el('div', '', el('dt', '', a), el('dd', '', b))));
  const pick = (names, on, choose, label) => {
    const row = el('div', 'row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    names.forEach(([key, text]) => {
      const b = el('button', key === on ? 'on' : '', text);
      b.type = 'button';
      b.setAttribute('aria-pressed', key === on);
      b.addEventListener('click', () => choose(key));
      row.append(b);
    });
    return row;
  };

  const short = (s) => C().STAGES[s].name.replace('Local club', 'Club');

  // Stats down the side and levels across the top, so it fits a phone without scrolling.
  function byLevel(log) {
    const cols = P.group(log, (m) => m.s).sort((a, b) => b[0] - a[0]).map(([s, l]) => [short(s), P.stats(l)]);
    if (cols.length > 1) cols.push(['All', P.stats(log)]);
    const row = (name, f) => [name, ...cols.map(([, t]) => f(t))];
    return table(['', ...cols.map(([n]) => n)], [
      row('Matches', (t) => t.matches), row('Innings', (t) => t.innings), row('Not outs', (t) => t.notOut),
      row('Runs', (t) => num(t.runs)), row('Highest', best), row('Average', (t) => dp(t.average)),
      row('Strike rate', (t) => dp(t.rate, 0)), row('Balls faced', (t) => num(t.balls)),
      row('Hundreds', (t) => t.hundreds), row('Fifties', (t) => t.fifties), row('Ducks', (t) => t.ducks),
      row('Fours', (t) => num(t.fours)), row('Sixes', (t) => num(t.sixes)),
    ], cols.length > 1 ? 'levels all' : 'levels');
  }

  function overview(c) {
    const kids = [];
    if (c && c.log.length) {
      const { log } = c;
      const t = P.stats(log);
      const inns = P.innings(log);
      const tile = (v, name) => el('div', '', el('b', '', v), el('span', '', name));
      kids.push(el('div', 'big', tile(num(t.runs), 'Runs'), tile(dp(t.average), 'Average'), tile(best(t), 'Highest'), tile(dp(t.rate, 0), 'Strike rate')));

      const chips = el('ol', 'last', ...inns.slice(-5).map((i) => el('li', i.runs >= 100 ? 'ton' : i.runs >= 50 ? 'fifty' : '', `${i.runs}${i.out ? '' : '*'}`)));
      kids.push(part('Last five innings', chips));
      kids.push(part('Batting by level', byLevel(log)));

      const quick = inns.filter((i) => i.runs >= 50).sort((a, b) => b.runs / b.balls - a.runs / a.balls)[0];
      const sixes = Math.max(...inns.map((i) => i.sixes));
      const longest = Math.max(...log.map((m) => +m.d || 0));
      const cash = C().money(c);
      const lost = log.filter((m) => P.outcome(m) === 'Lost').length;
      const test = log.findIndex((m) => m.s === 3);
      const { titles } = CK.Championship.view(c);
      kids.push(part('Records', pairs([
        ['Matches', [count(t.wins, 'win'), t.draws ? count(t.draws, 'draw') : '', count(lost, 'loss', 'losses')].filter(Boolean).join(', ')],
        titles.length && ['Test Championships', titles.join(', ')],
        test >= 0 && ['Test debut', `Age ${C().ageAfter(test)}, match ${test + 1}`],
        longest && ['Longest six', `${longest.toFixed(1)} m`],
        sixes && ['Most sixes in an innings', sixes],
        quick && ['Quickest score of 50 or more', `${quick.runs}${quick.out ? '' : '*'} off ${quick.balls}`],
        t.runs && ['Runs in fours and sixes', `${Math.round((100 * (4 * t.fours + 6 * t.sixes)) / t.runs)}%`],
        ['Earned', `$${num(cash.total)}`],
        cash.sponsors && ['From sponsors', `$${num(cash.sponsors)}`],
      ])));

      const known = inns.filter((i) => i.out && P.outBy(i.how));
      if (known.length) {
        const ways = P.group(known, (i) => P.outBy(i.how)).sort((a, b) => b[1].length - a[1].length);
        kids.push(part('How they get out', pairs(ways.map(([way, l]) => [way, `${l.length} (${Math.round((100 * l.length) / known.length)}%)`])),
          known.length < t.outs && el('p', 'note', `From the ${known.length} of ${t.outs} we have details for.`)));
      }

      const line = ([name, l]) => {
        const s = P.stats(l);
        return [name, s.innings, num(s.runs), best(s), dp(s.average), s.hundreds, s.fifties];
      };
      const heads = ['Inns', 'Runs', 'HS', 'Ave', '100', '50'];
      const foes = P.group(log, (m) => m.v && m.v.replace(/^the /, 'The ')).sort((a, b) => P.stats(b[1]).runs - P.stats(a[1]).runs);
      if (foes.length) kids.push(part('Against each team', table(['', ...heads], foes.map(line))));
      kids.push(part('Year by year', table(['Age', ...heads], P.group(log, (m, k) => C().ageAfter(k)).reverse().map(line))));
    }
    return kids;
  }

  function history(c, view, again) {
    const all = P.innings(c.log);
    const levels = [...new Set(all.map((i) => i.stage))].sort((a, b) => b - a);
    const list = all.filter((i) => view.level === 'all' || i.stage === view.level).reverse();
    if (view.sort === 'top') list.sort((a, b) => b.runs - a.runs || a.out - b.out || a.balls - b.balls);
    const row = (i) => {
      const { m } = i;
      const when = m.at ? new Date(m.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      const nth = i.nth && `${i.nth === 1 ? '1st' : '2nd'} innings`;
      const hits = [i.fours && count(i.fours, 'four'), i.sixes && count(i.sixes, 'six', 'sixes')].filter(Boolean).join(', ');
      return el('li', '',
        el('span', 'vs', m.v ? `v ${m.v}` : `Match ${i.match}`, CK.pills(CK.levelPill(i.stage), nth)),
        el('span', `score${i.runs >= 100 ? ' ton' : i.runs >= 50 ? ' fifty' : ''}`, el('b', '', `${i.runs}${i.out ? '' : '*'}`), ` (${i.balls})`),
        el('span', 'how', [i.out ? i.how || 'Out' : 'Not out', hits].filter(Boolean).join(', ')),
        el('span', 'res', CK.pills(CK.resultPill(m, P.outcome(m))), (/by .*$/.exec(m.q || '') || [''])[0]), el('span', 'when', when));
    };
    const kids = [];
    if (levels.length > 1) kids.push(pick([['all', 'All'], ...levels.map((s) => [s, short(s)])], view.level, (level) => again({ level, shown: PAGE }), 'Level'));
    kids.push(pick([['new', 'Latest first'], ['top', 'Highest first']], view.sort, (sort) => again({ sort, shown: PAGE }), 'Order'));
    kids.push(el('p', 'note', `${count(list.length, 'innings', 'innings')}. * not out, (balls faced).`));
    kids.push(el('ol', 'log', ...list.slice(0, view.shown).map(row)));
    if (list.length > view.shown) {
      const more = el('button', 'plain', `Show more (${list.length - view.shown} left)`);
      more.type = 'button';
      more.addEventListener('click', () => again({ shown: view.shown + PAGE * 2 }));
      kids.push(more);
    }
    return kids;
  }

  // One of several careers, by its Test runs as on the leaderboard, or by level if it has none.
  P.careerName = function (k) {
    const tests = P.stats(k.log.filter((m) => m.s === 3)).runs;
    return `${k.retired ? 'Retired' : 'Current'}: ${tests ? count(tests, 'Test run') : `${C().STAGES[k.stage].name}, ${count(P.stats(k.log).runs, 'run')}`}`;
  };

  // Fill `box` with the page for `name`.
  P.show = function (box, name, data) {
    const careers = data.careers || [];
    const view = { career: 0, tab: 'stats', level: 'all', sort: 'new', shown: PAGE };
    const draw = (change) => {
      Object.assign(view, change);
      const c = careers[view.career];
      const kids = [el('h1', '', c ? c.name : name)];
      if (c) {
        const spot = C().order(c);
        kids.push(el('p', 'who', CK.pills(CK.levelPill(c.stage, c.retired), CK.cupPill(CK.Championship.titles(c).length), c.country, `Age ${C().ageAfter(c.log.length)}`, `${c.left ? 'Left' : 'Right'}-handed`, !c.retired && (spot === 2 ? 'Opens' : `Bats ${C().spotName(spot)}`))));
      }
      if (careers.length > 1) {
        const list = el('select', 'careers');
        list.setAttribute('aria-label', 'Career');
        careers.forEach((k, i) => list.append(new Option(P.careerName(k), i, false, i === view.career)));
        list.addEventListener('change', () => {
          draw({ career: +list.value, level: 'all', shown: PAGE });
          box.querySelector('.careers').focus({ preventScroll: true });
        });
        kids.push(list);
      }
      if (c) {
        const tabs = pick([['stats', 'Stats'], ['log', 'Match history']], view.tab, (tab) => draw({ tab }), 'Page');
        tabs.classList.add('pages');
        kids.push(tabs);
      }
      if (!c) kids.push(el('p', 'note', 'Nothing recorded yet.'));
      kids.push(...(c && view.tab === 'log' ? history(c, view, draw) : overview(c)));
      box.replaceChildren(...kids);
    };
    draw();
  };

  CK.Player = P;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
