// Which shot does each mouse movement play?
//   node test/shots.js [level]
// Plays each flick at each kind of ball with a person's sort of error, and reports
// how often it connects, where the clean hits go (0 = straight, 90 = square on the
// off side, -90 = square leg, 180 = behind), how high, how fast, and the shot's name.
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const level = CK.LEVELS[process.argv[2] || 'test'];
const BALLS = {
  'yorker': [-0.4, 0.05], 'full, on the stumps': [-3.6, 0.08], 'full, wide': [-3.6, 0.5], 'good length': [-5.8, 0.2],
  'on the legs': [-4.6, -0.12], 'short, wide': [-7.8, 0.55], 'short, at the body': [-8, 0], 'bouncer': [-9.6, 0.02],
};
const FLICKS = { 'push up': 90, 'down': -90, 'right': 0, 'down-right': -45, 'up-right': 45, 'left': 180, 'down-left': 225, 'up-left': 135 };
const mid = (a) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN);
for (const b in BALLS) {
  console.log(`\n${b}`);
  for (const f in FLICKS) {
    const rnd = CK.rng(5);
    const n = 200;
    const names = {}, ends = {}, dir = [], loft = [], speed = [];
    let hits = 0, foot = 0;
    for (let i = 0; i < n; i++) {
      const [lenZ, lineX] = BALLS[b];
      const ball = CK.aimDelivery({ rel: [0.38, 2.18, -17.35], speed: (140 / 3.6) * level.pace, lenZ: lenZ + 0.3 * rnd.gauss(), lineX: lineX + 0.05 * rnd.gauss(), eb: 0.55 + (1 - level.pace) * 0.16 });
      const bat = new CK.Bat(level);
      bat.rnd = rnd;
      bat.foot = foot = bat.footTarget = bat.idealFoot = CK.idealFoot(lenZ);
      bat.watch(ball, 0);
      const at = CK.deliveryAt(ball, bat.planeZ);
      const late = at.t + 0.03 * rnd.gauss();
      const a = FLICKS[f] * CK.DEG;
      const off = [0.05 * rnd.gauss(), 0.05 * rnd.gauss()];
      // Wait just short of the ball, then flick through it.
      const pos = (t) => {
        const d = -0.1 + 0.6 * Math.pow(CK.clamp((t - late + 0.04) / 0.13, 0, 1), 1.4);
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
      const name = CK.shotName(hit);
      names[name] = (names[name] || 0) + 1;
      const end = CK.simulateHit(hit.p, hit.out).end;
      ends[end] = (ends[end] || 0) + 1;
      dir.push(Math.atan2(hit.out[0], -hit.out[2]) / CK.DEG);
      loft.push(Math.atan2(hit.out[1], Math.hypot(hit.out[0], hit.out[2])) / CK.DEG);
      speed.push(hit.speed * 3.6);
    }
    const top = Object.entries(names).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, v]) => `${k} ${v}`).join(', ');
    console.log(`  ${f.padEnd(11)} hit ${String(Math.round((100 * hits) / n)).padStart(3)}% clean ${String(Math.round((100 * dir.length) / n)).padStart(3)}%  ${mid(dir).toFixed(0).padStart(4)}° loft ${mid(loft).toFixed(0).padStart(3)}° ${mid(speed).toFixed(0).padStart(3)} km/h  ${top}  ${Object.entries(ends).map((e) => e.join(' ')).join(' ')}`);
  }
}
// How often does a bowler give you something to play off the back foot?
const rnd = CK.rng(9);
for (const lv in CK.LEVELS) {
  let back = 0, wide = 0;
  for (let i = 0; i < 1000; i++) {
    const b = CK.planDelivery(CK.BOWLERS[i % 5], { level: CK.LEVELS[lv], rnd, over: 10 });
    if (CK.idealFoot(b.lenZ) < -0.4) back++;
  }
  console.log(`${lv}: ${(back / 10).toFixed(0)}% of balls are back-foot balls`);
}
