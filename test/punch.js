// Can you punch it to mid-off or mid-on?
//   node test/punch.js [level]
// Plays short, controlled pushes at full and good-length balls, straight and a little to
// either side, with a decent player's error, and reports where they go and who stops them.
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const mid = (a) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN);
for (const lv of process.argv[2] ? [process.argv[2]] : ['club', 'test']) for (const phone of [false, true]) {
  const level = phone ? CK.forTouch(CK.LEVELS[lv]) : CK.LEVELS[lv];
  console.log(`\n${lv}${phone ? ', on a phone' : ''}`);
  // How far the bat travels (m) in how long (s): a nudge, a punch, a full drive.
  for (const [push, far, T] of [['nudge', 0.18, 0.16], ['punch', 0.3, 0.16], ['drive', 0.6, 0.14]])
    for (const [way, ang] of [['to leg', 125], ['a bit to leg', 108], ['straight', 90], ['a bit to off', 72], ['to off', 55]]) {
      const rnd = CK.rng(4), n = 400, who = {}, dir = [], speed = [];
      let hits = 0, clean = 0, runs = 0, air = 0, out = 0;
      for (let i = 0; i < n; i++) {
        const lenZ = -4.6 + 0.8 * rnd.gauss();
        const ball = CK.aimDelivery({ rel: [0.38, 2.18, -17.35], speed: (138 / 3.6) * level.pace, lenZ, lineX: 0.1 + 0.08 * rnd.gauss(), eb: 0.6 });
        const bat = new CK.Bat(level);
        bat.rnd = rnd;
        bat.foot = bat.footTarget = bat.idealFoot = CK.idealFoot(lenZ);
        bat.watch(ball, 0);
        const at = CK.deliveryAt(ball, bat.planeZ);
        const late = 0.02 * rnd.gauss(), a = (ang + 5 * rnd.gauss()) * CK.DEG, k = rnd.range(0.85, 1.15);
        const off = [0.03 * rnd.gauss(), 0.03 * rnd.gauss()];
        const pos = (t) => {
          const d = far * k * (CK.smooth(-T / 2, T / 2, t - at.t - late) - 0.35);
          return [at.p[0] + off[0] + Math.cos(a) * d, at.p[1] + off[1] + Math.sin(a) * d];
        };
        [bat.x, bat.y] = bat.reach(...pos(0));
        let hit = null;
        for (let t = 0; t < 3 && !hit && !bat.done; ) {
          const dt = ball.p[2] < -9 ? 0.004 : 0.001;
          CK.stepDelivery(ball, dt);
          t += dt;
          bat.step(dt, ...pos(t), t);
          hit = bat.track(ball, t);
        }
        if (!hit) continue;
        hits++;
        if (/edge|glove|thick/.test(hit.kind)) continue;
        clean++;
        const res = CK.resolveShot(CK.simulateHit(hit.p, hit.out), CK.setField(CK.BOWLERS[0], level, false), level, rnd);
        const w = res.type === 'four' || res.type === 'six' ? res.type : res.type === 'caught' ? 'caught' : res.man ? res.man.name : res.type;
        who[w] = (who[w] || 0) + 1;
        runs += res.type === 'four' ? 4 : res.type === 'six' ? 6 : res.type === 'fielded' ? CK.safeRuns(res.back) : 0;
        dir.push(Math.atan2(hit.out[0], -hit.out[2]) / CK.DEG);
        speed.push(hit.speed * 3.6);
        if (hit.out[1] > 0.12 * hit.speed) air++;
      }
      dir.sort((x, y) => x - y);
      const q = (f) => dir[Math.floor(f * dir.length)].toFixed(0).padStart(4);
      console.log(`  ${push} ${way.padEnd(13)} clean ${String(Math.round((100 * clean) / n)).padStart(3)}%  ${q(0.1)} ${q(0.5)} ${q(0.9)}°  ${mid(speed).toFixed(0).padStart(3)} km/h  up ${String(Math.round((100 * air) / clean)).padStart(2)}%  runs ${(runs / clean).toFixed(2)}  ` + Object.entries(who).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([w, c]) => `${w} ${Math.round((100 * c) / clean)}%`).join(', '));
    }
}
