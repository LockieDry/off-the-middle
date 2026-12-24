// Which mouse swings keep a straight drive on the ground?
//   node test/drives.js [level]
// Plays each gesture at full, straight balls with small timing errors and reports
// how often it stays down (bounces within 12 m) and how high it goes.
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const level = CK.LEVELS[process.argv[2] || 'backyard'];
const ramp = (s, a, b) => CK.smooth(a, b, s);
// Height of the mouse relative to the ball, s seconds from the ball's arrival.
const G = {
  'flick down through it': (s, k) => 0.3 - 0.6 * k * ramp(s, -0.1, 0.1),
  'from the ball, flick down': (s, k) => -0.35 * k * ramp(s, -0.03, 0.12),
  'down then up (a full swing)': (s, k) => (s < 0 ? 0.45 * k * (1 - ramp(s, -0.16, 0.02)) : 0) + 0.5 * k * ramp(s, 0.02, 0.18),
  'push up, gently': (s, k) => -0.12 + 0.3 * k * ramp(s, -0.11, 0.13),
  'push up, firmly': (s, k) => -0.25 + 0.55 * k * ramp(s, -0.11, 0.11),
  'push up from the ball': (s, k) => 0.4 * k * ramp(s, -0.03, 0.12),
  'heave up, hard': (s, k) => -0.45 + 1.1 * k * ramp(s, -0.09, 0.09),
};
for (const name in G) {
  const rnd = CK.rng(3);
  const n = 400;
  let hits = 0, down = 0;
  const loft = [], speed = [];
  for (let i = 0; i < n; i++) {
    const ball = CK.aimDelivery({ rel: [0.38, 2.18, -17.35], speed: (140 / 3.6) * level.pace, lenZ: -4.2 + 0.4 * rnd.gauss(), lineX: 0.12, eb: 0.6 });
    const bat = new CK.Bat(level);
    bat.rnd = rnd;
    bat.foot = bat.footTarget = bat.idealFoot = 1;
    bat.watch(ball, 0);
    const at = CK.deliveryAt(ball, bat.planeZ);
    const late = 0.03 * rnd.gauss();
    const k = rnd.range(0.85, 1.15);
    const pos = (t) => [at.p[0] + 0.02 * Math.sin(i), at.p[1] + G[name](t - at.t - late, k)];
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
    const pts = CK.simulateHit(hit.p, hit.out).pts;
    const far = pts.find((q) => q.bounced);
    if (far && Math.hypot(far.p[0], far.p[2]) < 12) down++;
    loft.push(Math.atan2(hit.out[1], Math.hypot(hit.out[0], hit.out[2])) / CK.DEG);
    speed.push(hit.speed * 3.6);
  }
  const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  console.log(`${name.padEnd(28)} hit ${((100 * hits) / n).toFixed(0)}%  along the ground ${((100 * down) / hits).toFixed(0).padStart(3)}%  loft ${mid(loft).toFixed(0).padStart(3)}°  ${mid(speed).toFixed(0)} km/h`);
}
