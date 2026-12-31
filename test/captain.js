// Does the field follow the batter, without shutting anyone down?
//   node test/captain.js [level]
// Plays overs of clean-ish hits by different sorts of batter with the captain
// thinking between overs, and with a field that never moves.
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const G = {
  'always cuts': (r) => [98 + 9 * r.gauss(), 2, 30],
  'always pulls in the air': (r) => [-62 + 9 * r.gauss(), 20, 31],
  'sixes over off': (r) => [(r() < 0.5 ? 14 : 45) + 7 * r.gauss(), 33, 37],
  'always glances': (r) => [-160 + 9 * r.gauss(), -4, 24],
  'drives and cuts': (r) => (r() < 0.5 ? [35 + 12 * r.gauss(), 0, 29] : [98 + 9 * r.gauss(), 2, 30]),
  'all round the ground': (r) => [[0, 35, 98, -62, -100, 150][Math.floor(r() * 6)] + 10 * r.gauss(), 2, 29],
  'blocks': (r) => [40 * r.gauss(), -10, 5],
};
const deep = (m) => CK.boundaryFrac(m.x, m.z) > 0.7;
const check = (field, bowler, level) => {
  if (field.men.length !== CK.setField(bowler, level, false).men.length || field.men.some((m) => !Number.isFinite(m.x + m.z))) throw new Error('bad field');
  const out = field.men.filter((m) => Math.hypot(m.x, m.z) > 20 && !m.keeper);
  if (out.some((m, i) => out.some((q, j) => j > i && Math.hypot(m.x - q.x, m.z - q.z) < (deep(m) && deep(q) ? 27.9 : 17.9)))) throw new Error(`two men in one place: ${JSON.stringify(out)}`);
  if (field.men.filter((m) => m.x < 0 && m.z > 1.5 && !m.keeper).length > 2 && CK.setField(bowler, level, false).men.filter((m) => m.x < 0 && m.z > 1.5 && !m.keeper).length <= 2) throw new Error('too many behind square');
};
for (const lv of process.argv[2] ? [process.argv[2]] : ['backyard', 'club', 'test']) {
  const level = CK.LEVELS[lv];
  console.log(`\n${lv}`);
  for (const g in G) {
    const res = {};
    let seen = '';
    for (const smart of [false, true, 'mid-over']) {
      const rnd = CK.rng(8);
      let runs = 0, outs = 0, balls = 0, moves = 0;
      for (let inn = 0; inn < 30; inn++) {
        let plan = CK.newPlan();
        const shots = [];
        for (let over = 0; over < 10; over++) {
          const bowler = CK.BOWLERS[(inn + (over % 2)) % 5];
          if (smart && over) plan = CK.captain(plan, shots, level);
          let field = CK.setField(bowler, level, false, plan);
          let inOver = [];
          check(field, bowler, level);
          if (smart && inn === 3 && over === 9) seen = field.men.map((m) => m.name).filter((n) => !CK.setField(bowler, level, false).men.some((m) => m.name === n)).join(', ');
          for (let b = 0; b < 6; b++) {
            let [a, up, s] = G[g](rnd);
            s *= (0.55 + 0.45 * level.pace) * rnd.range(0.75, 1.08);
            up = (up + 3 * rnd.gauss()) * CK.DEG;
            const h = a * CK.DEG;
            const path = CK.simulateHit([0, 0.7, -0.6], [Math.sin(h) * Math.cos(up) * s, Math.sin(up) * s, -Math.cos(h) * Math.cos(up) * s]);
            const r = CK.resolveShot(path, field, level, rnd);
            const n = r.type === 'four' ? 4 : r.type === 'six' ? 6 : r.type === 'fielded' ? CK.safeRuns(r.back) : 0;
            shots.push({ a: ((a + 540) % 360) - 180, runs: n, out: r.type === 'caught', soft: g === 'blocks' });
            runs += n;
            balls++;
            outs += r.type === 'caught' ? 1 : 0;
            if (smart !== 'mid-over' || !inOver) continue;
            inOver.push(shots[shots.length - 1]);
            const next = CK.midOver(plan, inOver, level);
            if (!next) continue;
            const was = field;
            field = CK.setField(bowler, level, false, next);
            check(field, bowler, level);
            if (!CK.fieldNews(was.men, field.men)) { field = was; continue; }
            plan = next;
            inOver = null;
            moves++;
          }
        }
      }
      res[smart] = `${(runs / balls).toFixed(2)} a ball, out ${((100 * outs) / balls).toFixed(0)}%${moves ? `, moves someone in ${((100 * moves) / (balls / 6)).toFixed(0)}% of overs` : ''}`;
    }
    console.log(`  ${g.padEnd(24)} fixed field ${res[false]}   captain ${res[true]}   mid-over too ${res['mid-over']}   now has: ${seen || 'no change'}`);
  }
}
