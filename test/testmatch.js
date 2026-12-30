// Do Tests turn out like real ones?   node test/testmatch.js
['math', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
const T = CK.TestMatch;
const check = (what, ok, m) => {
  if (!ok) throw new Error(`${what}${m ? ` ${JSON.stringify(m)}` : ''}`);
};
// chance of [out, four, one] per ball, as in test/career.js
const WHO = { newcomer: [0.08, 0.07, 0.29], novice: [0.09, 0.2, 0.3], decent: [0.03, 0.28, 0.25], expert: [0.01, 0.2, 0.3] };
const pct = (a, b) => `${Math.round((100 * a) / b)}%`;
const mean = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
for (const v of ['Capital Territory', 'India', 'Millbrook']) {
  const at = ['first slip', 'second slip', 'gully', 'point', 'cover', 'mid-off', 'mid-on', 'midwicket', 'fine leg'].map((p) => T.fielder(v, p, 'Pillay'));
  check('nine men, nine names', new Set([...at, T.fielder(v, 'keeper', 'Pillay')]).size === 10, at);
  for (const by of ['Thorne', 'Maddox', 'Akers', 'Pillay', 'Vance']) for (const p of ['third man', 'long-off', 'deep square leg', 'fine leg', 'long-on', 'keeper']) check('caught by somebody else, with a name', /^[A-Z]/.test(T.fielder(v, p, by)) && T.fielder(v, p, by) !== by, [p, by]);
}
check('old catches get a name', T.named('c third man b Thorne', 'Capital Territory') === 'c Pillay b Thorne' && T.named('c deep backward square leg b Pillay', undefined) === 'c Vance b Pillay');
check('and nothing else changes', ['c & b Vance', 'lbw b Akers', 'b Thorne', 'c Crowe b Vance', 'run out', '', 'st Winslow b Vance'].every((h) => T.named(h, 'India') === h));
for (const stage of [3, 2]) {
console.log(stage === 3 ? 'Tests' : 'State matches');
for (const who in WHO) {
  const [o, f, s] = WHO[who];
  const n = 1500;
  const end = { won: 0, lost: 0, drawn: 0, tied: 0, innings: 0, follow: 0, dec: 0, set: 0, caught: 0, short: 0 };
  const all = [[], [], [], []];
  const overs = [], faced = [], longest = [], twice = [];
  for (let k = 0; k < n; k++) {
    const rnd = CK.rng(k + 1);
    const c = Object.assign(C.create('x', 'Australia'), { stage });
    const m = C.open(c, rnd);
    let again = true;
    let mine = 0;
    while (again) {
      check('you come in with the strike, at your place', m.strike && !m.balls && m.wkts >= m.pos && !C.ended(m), m);
      let day = 0;
      while (!C.ended(m)) {
        const r = rnd();
        if (r < o) C.ball(m, 0, 'b');
        else if (r < o + f) C.ball(m, 4, '', true);
        else C.ball(m, r < o + f + s ? 1 : 0, '');
        if (!C.ended(m) && m.due) C.others(m, rnd);
        if (!C.ended(m)) check('the same partner on the card', m.mate === T.now(m).bat[T.now(m).in.find((k) => k !== m.slot)].n, m);
        check('strike', C.ended(m) || m.strike);
        check('overs stay in step', m.all % 6 === m.gone % 6, m);
        check('the clock only goes forward', T.day(m) >= day && m.gone <= T.full(m) && T.day(m) <= (stage === 3 ? 5 : 4));
        day = T.day(m);
        check('the score adds up', m.team === T.now(m).runs && m.wkts === T.now(m).wkts && m.team >= m.start[0] + m.runs);
      }
      mine += m.balls;
      longest.push(m.balls);
      again = C.rest(m, rnd);
      // Survives being put away and picked up again.
      check('saves', JSON.stringify(JSON.parse(JSON.stringify(m))) === JSON.stringify(m));
    }
    const i = m.inns;
    check('two innings each at most', i.length >= 2 && i.length <= 4 && i.filter((x) => x.us).length <= 2);
    check('you always bat', m.my.length >= 1 && m.my.length <= 2 && m.my[0].b > 0);
    // The scorecard adds up to the score, for everyone who batted and bowled.
    const total = (l, f) => l.reduce((a, x) => a + f(x), 0);
    T.scorecard(m).forEach((s, j) => {
      const x = i[j];
      const say = () => ({ j, s, runs: x.runs, balls: x.balls, wkts: x.wkts });
      check('batting adds up', total(s.bat, (b) => b.r) === x.runs && total(s.bat, (b) => b.b) === x.balls, say());
      check('bowling adds up', total(s.bowl, (b) => b.r) === x.runs && total(s.bowl, (b) => b.b) === x.balls, say());
      check('wickets add up', x.fow.length === x.wkts && s.bat.filter((b) => b.h).length === x.wkts && total(s.bowl, (b) => b.w) === s.bat.filter((b) => b.h && b.h !== 'run out').length, say());
      check('two in, unless all out', s.bat.length + s.rest.length === 11 && s.bat.filter((b) => !b.h).length === (x.wkts >= 10 ? 1 : 2), say());
      check('nobody bowls too much', s.bowl.every((b) => b.b <= x.balls / 2 + 6), say());
      check('boundaries fit', s.bat.every((b) => 4 * b.f + 6 * b.x <= b.r), say());
      const you = s.bat.find((b) => b.you);
      if (x.us && you && you.b) check('your line is right', m.my.some((y) => y.r === you.r && y.b === you.b && y.f === you.f && y.o === you.h), say());
      check('eleven different names', new Set([...s.bat.map((b) => b.n), ...s.rest]).size === 11, say());
    });
    const [us, them] = [true, false].map((u) => i.filter((x) => x.us === u).reduce((a, x) => a + x.runs, 0));
    if (m.end.won) check('won', us > them && !m.end.drawn, m);
    else if (/Lost/.test(m.end.text)) check('lost', us < them && !m.end.drawn, m);
    else if (/tied/.test(m.end.text)) check('tied', us === them && i.length === 4, m);
    else check('drawn', m.end.drawn && m.gone >= T.full(m) - 12, m);
    const e = C.finish(c, rnd);
    check('logged', !c.live && c.log.length === 1 && e.fee === (stage === 3 ? 15000 : 2000) && C.stats(c.log).runs === m.my.reduce((a, x) => a + x.r, 0) && (e.move || C.form(c).inns.length <= m.my.length));
    end[m.end.drawn ? 'drawn' : m.end.won ? 'won' : /tied/.test(m.end.text) ? 'tied' : 'lost']++;
    end.innings += /an innings/.test(m.end.text);
    end.follow += !!m.follow;
    end.dec += i.some((x) => x.dec);
    // Setting a target and then losing: hardly ever, or captains are declaring too early.
    if (i[2] && i[2].dec) { end.set++; end.caught += !m.end.drawn && (us > them) !== i[2].us; }
    i.forEach((x, j) => x.wkts >= 10 && all[j].push(x.runs));
    overs.push(m.gone / 6);
    faced.push(mine);
    twice.push(m.my.length === 2 ? 1 : 0);
  }
  faced.sort((a, b) => a - b);
  console.log(`${who.padEnd(9)} won ${pct(end.won, n)}, lost ${pct(end.lost, n)}, drew ${pct(end.drawn, n)}, tied ${end.tied} of ${n}; by an innings ${pct(end.innings, n)}, follow-on ${pct(end.follow, n)}, declared ${pct(end.dec, n)} (set a target ${end.set} times and lost ${end.caught}); all out for ${all.map(mean).join('/')}; ${mean(overs)} overs; you bat twice ${pct(twice.reduce((a, b) => a + b, 0), n)}, face ${mean(faced)} balls a match (1 in 20 more than ${faced[Math.floor(n * 0.95)]}), longest ${longest.reduce((a, b) => Math.max(a, b))}`);
}
}
