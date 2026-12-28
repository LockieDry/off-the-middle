// The numbers on a player's page.
//   node test/player.js
// In a browser, loading this gives madeUp(n): a career of n matches to look at.
(() => {
  const browser = typeof window !== 'undefined';
  if (!browser) {
    globalThis.Node = class {}; // only the drawing needs a real one
    ['math', 'sponsors', 'conditions', 'testmatch', 'championship', 'career', 'player'].forEach((f) => require('../js/' + f));
  }
  const CK = globalThis.CK;
  const C = CK.Career;
  const P = CK.Player;

  const madeUp = (n, seed = 4) => {
    const rnd = CK.rng(seed);
    const c = C.create('Lincoln', 'Australia');
    const ways = ['b Thorne', 'lbw b Okafor', 'c slip b Thorne', 'c keeper b Reddy', 'run out', 'c & b Reddy'];
    for (let k = 0; k < n && !c.done; k++) {
      const m = C.open(c, rnd);
      do {
        m.wait = false;
        while (!C.ended(m)) {
          const r = rnd();
          const four = r > 0.84 && r < 0.95;
          const six = r >= 0.95;
          const out = r < 0.035;
          C.ball(m, out ? 0 : six ? 6 : four ? 4 : r > 0.6 ? 1 : 0, out ? rnd.pick(ways) : '', four, six, 60 + 45 * rnd());
          if (m.due && !C.ended(m)) C.others(m, rnd);
        }
      } while (C.rest(m, rnd));
      C.finish(c, rnd);
    }
    return c;
  };
  if (browser) return void (window.madeUp = madeUp);

  let bad = 0;
  const check = (name, ok) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', name); };
  const c = madeUp(90);
  const inns = P.innings(c.log);
  const t = P.stats(c.log);
  const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
  check(`a career with Tests in it (${c.log.length} matches, ${inns.length} innings)`, c.log.some((m) => m.t));
  check('every innings listed once', inns.length === t.innings && sum(inns, (i) => i.runs) === t.runs && sum(inns, (i) => i.balls) === t.balls);
  check('not outs', t.notOut === inns.filter((i) => !i.out).length);
  const levels = P.group(c.log, (m) => m.s).map(([, l]) => P.stats(l));
  check('levels add up', sum(levels, (l) => l.runs) === t.runs && sum(levels, (l) => l.innings) === t.innings);
  check('opponents add up', sum(P.group(c.log, (m) => m.v), ([, l]) => P.stats(l).runs) === t.runs);
  check('years add up', sum(P.group(c.log, (m, k) => C.ageAfter(k)), ([, l]) => P.stats(l).runs) === t.runs);
  check('every way out has a name', inns.every((i) => !i.out || P.outBy(i.how)));
  check('results', c.log.every((m) => (P.outcome(m) === 'Won') === m.w && /^(Beat|Lost|Match)/.test(m.q)));
  const plain = /^[A-Za-z0-9 .,&'()-]+$/;
  c.sent = c.log.length;
  const d = C.details(c);
  check('details the database will take', d.length === c.log.length && d.every((x) => plain.test(x.v) && x.v.length <= 30 && plain.test(x.q) && x.q.length <= 90 && (!x.h || plain.test(x.h))));
  c.told = 80;
  check('only what is new', C.details(c)[0].m === 81 && C.details(c).length === c.log.length - 80);
  // A match brought in from another device has no details to give.
  c.log.push({ s: 3, r: 5, b: 9, o: 'out', f: 0, x: 0, w: false });
  c.sent++;
  c.told = c.sent - 1;
  check('nothing made up', C.details(c)[0].v === undefined && C.details(c)[0].h === undefined);
  check('old innings still count', P.innings(c.log).at(-1).how === '' && P.outcome(c.log.at(-1)) === 'Lost');
  process.exit(bad ? 1 : 0);
})();
