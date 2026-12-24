// How many catches are held, by how hard they were?
//   node test/catches.js [level]
// Hits balls in the air all round the ground. "Easy" means the fielder could get
// there with time to spare and the ball wasn't a rocket.
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
for (const lv of process.argv[2] ? [process.argv[2]] : Object.keys(CK.LEVELS)) {
  const level = CK.LEVELS[lv];
  const rnd = CK.rng(4);
  const tally = {};
  for (let i = 0; i < 3000; i++) {
    const field = CK.setField(CK.BOWLERS[i % 5], level, i % 2 > 0);
    const a = rnd.range(-Math.PI, Math.PI);
    const up = rnd.range(0.05, 1.2);
    const s = rnd.range(8, 36);
    const path = CK.simulateHit([0, 0.8, -0.4], [Math.sin(a) * Math.cos(up) * s, Math.sin(up) * s, -Math.cos(a) * Math.cos(up) * s]);
    const r = CK.resolveShot(path, field, level, rnd);
    if (r.type !== 'caught' && !r.dropped) continue;
    // Spare time: how much sooner he could have been there than the ball was.
    let spare = -9;
    for (const q of path.pts) {
      if (q.bounced) break;
      if (q.t < r.t - 0.3 || q.p[1] > 2.2 || q.p[1] < 0.15) continue;
      const need = r.man.react + Math.max(0, Math.hypot(q.p[0] - r.man.x, q.p[2] - r.man.z) - 0.8) / 6.2;
      spare = Math.max(spare, q.t - need);
    }
    const kind = r.t < 0.75 ? 'close and quick' : spare > 0.35 ? 'easy' : spare > 0.1 ? 'on the run' : 'full stretch';
    const k = (tally[kind] = tally[kind] || [0, 0]);
    k[0] += r.type === 'caught' ? 1 : 0;
    k[1]++;
  }
  console.log(`${lv.padEnd(9)} ` + ['easy', 'on the run', 'full stretch', 'close and quick'].map((k) => `${k} ${tally[k] ? Math.round((100 * tally[k][0]) / tally[k][1]) + '% of ' + tally[k][1] : '-'}`).join('   '));
}
