// How long does it take to get to Test cricket?   node test/career.js
// Runs careers for batters of different ability, using how each does ball by ball
// in test/sim.js (runs a ball while in, chance of getting out).
['math', 'physics', 'sponsors', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
// chance of [out, four, one] per ball at each stage
const WHO = {
  newcomer: [[0.05, 0.08, 0.27], [0.07, 0.08, 0.26], [0.07, 0.08, 0.27], [0.08, 0.07, 0.29]],
  novice: [[0.05, 0.22, 0.3], [0.07, 0.22, 0.3], [0.07, 0.2, 0.3], [0.09, 0.2, 0.3]],
  decent: [[0.02, 0.25, 0.25], [0.02, 0.28, 0.25], [0.025, 0.28, 0.25], [0.03, 0.28, 0.25]],
};
// The strike, by hand: [balls into the over before this one, runs] -> still facing?
for (const [before, runs, want] of [[0, 1, false], [0, 2, true], [2, 3, false], [3, 0, true], [3, 4, true], [5, 1, true], [5, 0, false], [5, 2, false]]) {
  const m = Object.assign(C.open(C.create('x', 'India'), CK.rng(1)), { all: before, over: [], target: 0 });
  C.ball(m, runs, '');
  if (m.strike !== want) throw new Error(`strike wrong after ${runs} off ball ${before + 1}`);
}
// Two devices, one career: nothing lost, nothing twice, and the same level as the database.
{
  const inn = (r, i) => ({ r, b: 20 + i, o: 'out', f: 1, x: 0, w: true, v: 'x' });
  const saved = (log) => ({ id: 'a', name: 'x', country: 'India', pass: true, log: log.map((l) => ({ ...l, v: undefined })) });
  const runs = (c) => c.log.map((l) => l.r).join();
  const all = [30, 25, 40, 10, 12, 60, 44].map(inn);
  const check = (what, ok) => {
    if (!ok) throw new Error(`two devices: ${what}`);
  };
  const c = C.fromSaved(saved(all));
  check('opens', runs(c) === '30,25,40,10,12,60,44' && c.sent === 7 && c.stage === 2);
  const b = C.fromSaved(saved(all.slice(0, 2)));
  b.log.push(inn(99, 0));
  C.merge(b, saved(all.slice(0, 3)));
  check('keeps both', runs(b) === '30,25,40,99' && b.sent === 3);
  const d = C.fromSaved(saved(all.slice(0, 2)));
  d.log.push(all[2]);
  check('no repeats', !C.merge(d, saved(all.slice(0, 3))) && runs(d) === '30,25,40' && d.sent === 3);
  check('nothing new', !C.merge(d, saved(all.slice(0, 3))));
  const e = C.fromSaved(saved(all.slice(0, 2)));
  C.open(e, CK.rng(1));
  C.merge(e, saved(all.slice(0, 3)));
  check('live match from an old level is dropped', e.stage === 1 && !e.live);
}
for (const who in WHO) {
  const reach = [], peak = [0, 0, 0, 0], end = [0, 0, 0, 0];
  const at = [[], [], [], []];
  let wins = 0, games = 0, drops = 0, faced = 0, all = 0;
  for (let k = 0; k < 200; k++) {
    const rnd = CK.rng(k + 1);
    const c = C.create('x', 'Australia');
    let top = 0, first = null;
    for (let g = 0; g < 80; g++) {
      const m = C.open(c, rnd);
      const [o, f, s] = WHO[who][c.stage];
      // Tests have a second innings.
      while (!C.ended(m) || C.rest(m, rnd)) {
        const r = rnd();
        if (r < o) C.ball(m, 0, 'b');
        else if (r < o + f) C.ball(m, 4, '', true);
        else C.ball(m, r < o + f + s ? 1 : 0, '');
        if (!C.ended(m) && m.due) C.others(m, rnd);
        if (!C.ended(m) && !m.strike) throw new Error('you are facing without the strike');
        faced += 1;
        if (C.ended(m)) all += m.all;
      }
      const e = C.finish(c, rnd);
      if (c.live || c.stage < 0 || c.stage > 3) throw new Error('bad state');
      games++;
      wins += e.won;
      drops += e.move < 0;
      top = Math.max(top, c.stage);
      if (c.stage === 3 && !first) first = g + 1;
    }
    peak[top]++;
    end[c.stage]++;
    if (first) reach.push(first);
    c.log.forEach((i) => at[i.s].push(i));
    const t = C.stats(c.log);
    if (t.runs !== c.log.reduce((a, i) => a + i.r + (i.t ? i.t.r : 0), 0) || t.matches !== 80) throw new Error('stats');
  }
  reach.sort((a, b) => a - b);
  console.log(`${who.padEnd(9)} reached Tests ${reach.length / 2}% of careers, typically after ${reach[reach.length >> 1] || '-'} matches; after 80 matches at ${end.map((n, i) => `${C.STAGES[i].name} ${n / 2}%`).join(', ')}; won ${Math.round((100 * wins) / games)}%; you face ${Math.round((100 * faced) / all)}% of balls; averages ${at.map((l) => (l.length ? C.stats(l).average.toFixed(0) : '-')).join('/')}; dropped ${(drops / 200).toFixed(1)} times`);
}
