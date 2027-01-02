// The Test Championship, run the way the real one is. Nine teams each play six
// series in two years, three at home and three away, of two to five Tests. A win is worth
// 12 points, a tie 6 and a draw 4, and points are lost for slow over rates. Teams play
// different numbers of Tests, so the table goes by the percentage of possible points won.
// The top two meet in a one-off final in London, and a drawn final is shared.
//
// Nothing here is saved. It is all worked out again from the career's log, so it is the
// same on every device. Changing the numbers or the order random numbers are used in
// changes the history of careers already under way.
(function (root) {
  const CK = (root.CK = root.CK || {});
  // How good each side is. The first three play each other over five Tests.
  const TEAMS = { Australia: 1, England: 0.75, India: 0.85, 'South Africa': 0.9, 'New Zealand': 0.7, 'Sri Lanka': 0.4, Pakistan: 0.4, 'West Indies': 0.15, Bangladesh: 0.1 };
  const BIG = ['Australia', 'England', 'India'];
  const POINTS = { w: 12, t: 6, d: 4, l: 0 };
  const FLIP = { w: 'l', l: 'w', d: 'd', t: 't' };
  const NAMES = Object.keys(TEAMS);

  const W = { TEAMS, POINTS };
  W.member = (country) => country in TEAMS;

  function hash(s) {
    let h = 2166136261;
    for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return h >>> 0;
  }

  // How a Test goes for `a`. `edge` is for being at home.
  function result(a, b, edge, rnd) {
    const r = rnd();
    if (r < 0.13) return 'd';
    if (r < 0.131) return 't';
    return rnd() < 1 / (1 + Math.exp(-(1.7 * (TEAMS[a] - TEAMS[b]) + edge))) ? 'w' : 'l';
  }
  const slow = (rnd) => (rnd() < 0.03 ? 1 + Math.floor(rnd() * 3) : 0);

  // Two years of series, with every Test already played. Yours are written over as you go.
  function cycle(seed, n) {
    const rnd = CK.rng(hash(`${seed}|${n}`));
    const mix = (list) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    // Teams in a ring, each at home to the next three round: six series each, half away.
    const ring = mix(NAMES.slice());
    const series = mix(ring.flatMap((home, i) => [1, 2, 3].map((d) => ({ home, away: ring[(i + d) % 9] }))));
    const busy = [];
    for (const s of series) {
      s.of = [2, 3, 5][BIG.includes(s.home) + BIG.includes(s.away)];
      // The first window when neither side is playing.
      let k = 0;
      while (busy[k] && (busy[k].has(s.home) || busy[k].has(s.away))) k++;
      (busy[k] = busy[k] || new Set()).add(s.home).add(s.away);
      s.tests = [];
      for (let j = 0; j < s.of; j++) s.tests.push({ s, nth: j + 1, at: k + (j + 1) / s.of, res: result(s.home, s.away, 0.4, rnd), ded: { [s.home]: slow(rnd), [s.away]: slow(rnd) } });
    }
    return { n, tests: series.flatMap((s) => s.tests).sort((a, b) => a.at - b.at), rnd };
  }

  // The table once everything up to `at` has been played.
  W.table = function (tests, at = Infinity) {
    const rows = NAMES.map((team) => ({ team, m: 0, w: 0, l: 0, d: 0, t: 0, ded: 0, pts: 0, pct: 0 }));
    for (const x of tests) {
      if (x.at > at) continue;
      for (const [team, res] of [[x.s.home, x.res], [x.s.away, FLIP[x.res]]]) {
        const r = rows[NAMES.indexOf(team)];
        r.m++;
        r[res]++;
        r.ded += x.ded[team];
        r.pts += POINTS[res] - x.ded[team];
      }
    }
    for (const r of rows) r.pct = r.m ? (100 * r.pts) / (12 * r.m) : 0;
    return rows.sort((a, b) => b.pct - a.pct || b.w - a.w || (a.team < b.team ? -1 : 1));
  };

  const years = (n) => `${2025 + 2 * n}–${String(27 + 2 * n).padStart(2, '0')}`;
  const mine = (i) => (i.w ? 'w' : i.y ? 'd' : i.z || /tied/.test(i.q || '') ? 't' : 'l');
  const nth = (k) => `${k}${['th', 'st', 'nd', 'rd'][k] || 'th'}`;

  // Where a career's championship is up to:
  //   years, rows   the table to show, for the cycle being played or the one just finished
  //   next          your country's next Test { against, home, nth, of, final }
  //   champions     who won it, if the cycle in `rows` is over (two names if shared)
  //   news          what the last Test in the log meant, in sentences
  //   titles        the years of every championship you won by playing in the final
  W.view = function (c) {
    const us = c.country;
    const inIt = W.member(us);
    const f = c.log[0];
    const seed = f ? `${c.name.toLowerCase()}|${us}|${f.r}|${f.b}|${f.f}|${f.x}` : `${c.name}|${us}`;
    // It starts with your first Test. After that your country plays on without you if
    // you are dropped: a Test goes by for each match you play lower down.
    const from = c.log.findIndex((i) => i.s === 3);
    const log = from < 0 ? [] : c.log.slice(from);
    let k = 0;
    let done = null;
    const titles = [];
    for (let n = 0; ; n++) {
      const y = cycle(seed, n);
      // Countries outside the championship just see it go by, at an ordinary team's pace.
      const ours = inIt ? y.tests.filter((x) => x.s.home === us || x.s.away === us) : Array.from({ length: 13 }, (_, i) => ({ at: ((i + 1) / 13) * Math.ceil(y.tests[y.tests.length - 1].at) }));
      let at = 0;
      let news = [];
      for (let i = 0; i < ours.length; i++) {
        const x = ours[i];
        const last = i === ours.length - 1;
        if (k >= log.length) {
          const next = inIt ? { against: x.s.home === us ? x.s.away : x.s.home, home: x.s.home === us, nth: x.nth, of: x.s.of, final: false } : null;
          // Between cycles, leave the finished table up.
          return i || !done ? { years: years(n), rows: W.table(y.tests, at), next, champions: null, news, titles } : { ...done, next };
        }
        const played = log[k++];
        at = last ? Infinity : x.at;
        if (!inIt) continue;
        const home = x.s.home === us;
        if (played.s === 3) x.res = home ? mine(played) : FLIP[mine(played)];
        news = [];
        if (x.nth === x.s.of) {
          const them = home ? x.s.away : x.s.home;
          const won = x.s.tests.filter((q) => q.res === (home ? 'w' : 'l')).length;
          const lost = x.s.tests.filter((q) => q.res === (home ? 'l' : 'w')).length;
          news.push(won === lost ? `The series with ${them} is drawn ${won}–${lost}.` : `${us} ${won > lost ? 'win' : 'lose'} the series against ${them} ${Math.max(won, lost)}–${Math.min(won, lost)}.`);
        }
        if (x.ded[us]) news.push(`${us} lose ${x.ded[us]} point${x.ded[us] === 1 ? '' : 's'} for a slow over rate.`);
        const rows = W.table(y.tests, at);
        const p = rows.findIndex((r) => r.team === us);
        news.push(`${us} ${last ? 'finish' : 'are'} ${nth(p + 1)} in the Test Championship, on ${rows[p].pct.toFixed(1)}%.`);
      }
      // The final.
      const rows = W.table(y.tests);
      const [a, b] = [rows[0].team, rows[1].team];
      let res = result(a, b, 0, y.rnd);
      let win = '';
      if (a === us || b === us) {
        const them = a === us ? b : a;
        if (k >= log.length) return { years: years(n), rows, next: { against: them, home: false, nth: 1, of: 1, final: true }, champions: null, news: [...news, `They will play ${them} in the final in London.`], titles };
        const played = log[k++];
        if (played.s === 3) res = a === us ? mine(played) : FLIP[mine(played)];
        win = res === 'w' ? a : res === 'l' ? b : '';
        if (win === us && played.s === 3) titles.push(years(n));
        news = [win === us ? `${us} are Test champions!` : win ? `${win} are Test champions. ${us} are runners-up.` : `The final ends level, so ${us} and ${them} share the Test Championship.`];
      } else {
        win = res === 'w' ? a : res === 'l' ? b : '';
        news.push(win ? `${win} beat ${win === a ? b : a} in the final in London to be Test champions.` : `${a} and ${b} share the championship after a level final in London.`);
      }
      done = { years: years(n), rows, champions: win ? [win] : [a, b], news: inIt ? news : [], titles };
    }
  };

  W.titles = (c) => W.view(c).titles;

  W.about = (x, ground) => (x.final ? 'Test Championship final, London' : `${nth(x.nth)} Test of ${x.of}, ${ground || (x.home ? 'at home' : 'away')}`);

  CK.Championship = W;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
