// How long does it take to get to Test cricket?   node test/career.js
// Runs careers for batters of different ability, using how each does ball by ball
// in test/sim.js (runs a ball while in, chance of getting out).
['math', 'physics', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
// chance of [out, four, one] per ball at each stage
const WHO = {
  newcomer: [[0.05, 0.08, 0.27], [0.07, 0.08, 0.26], [0.07, 0.08, 0.27], [0.08, 0.07, 0.29]],
  novice: [[0.05, 0.22, 0.3], [0.07, 0.22, 0.3], [0.07, 0.2, 0.3], [0.09, 0.2, 0.3]],
  decent: [[0.02, 0.25, 0.25], [0.02, 0.28, 0.25], [0.025, 0.28, 0.25], [0.03, 0.28, 0.25]],
};
for (const who in WHO) {
  const reach = [], peak = [0, 0, 0, 0], end = [0, 0, 0, 0];
  const at = [[], [], [], []];
  let wins = 0, games = 0, drops = 0;
  for (let k = 0; k < 200; k++) {
    const rnd = CK.rng(k + 1);
    const c = C.create('x', 'Australia');
    let top = 0, first = null;
    for (let g = 0; g < 80; g++) {
      const m = C.open(c, rnd);
      const [o, f, s] = WHO[who][c.stage];
      while (!C.ended(m)) {
        const r = rnd();
        if (r < o) C.ball(m, 0, 'b');
        else if (r < o + f) C.ball(m, 4, '', true);
        else C.ball(m, r < o + f + s ? 1 : 0, '');
        if (!C.ended(m) && m.balls % 6 === 0) C.over(m, rnd);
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
    if (t.runs !== c.log.reduce((a, i) => a + i.r, 0) || t.matches !== 80) throw new Error('stats');
  }
  reach.sort((a, b) => a - b);
  console.log(`${who.padEnd(9)} reached Tests ${reach.length / 2}% of careers, typically after ${reach[reach.length >> 1] || '-'} matches; after 80 matches at ${end.map((n, i) => `${C.STAGES[i].name} ${n / 2}%`).join(', ')}; won ${Math.round((100 * wins) / games)}%; averages ${at.map((l) => (l.length ? C.stats(l).average.toFixed(0) : '-')).join('/')}; dropped ${(drops / 200).toFixed(1)} times`);
}
