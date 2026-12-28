// Reviewing an lbw. Where there are reviews the umpire is human: he can be wrong, and so
// can your partner, who sees the line well from the other end but not the height.
// First a plain front-on look while you decide, then ball tracking if you review.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { P, V, clamp, lerp, smooth } = CK;
  const HALF = P.STUMPS_HALF_W;
  const EDGE = HALF + P.BALL_R; // any part of the ball touching

  // How far out each of them can be, in metres: where it pitched, where it hit you,
  // and where it was going at the stumps, across and up.
  const EYE = { umpire: [0.03, 0.02, 0.05, 0.06], partner: [0.025, 0.015, 0.022, 0.05] };
  const HOWLER = [0.35, 3.5]; // how often the umpire gets a bad look at it, and how much worse
  const LEAN = 0.03; // a loud appeal: he gives a few he shouldn't
  const SURE = 0.035; // how clear it has to look before your partner is certain
  const THINK = 15; // seconds to decide

  // `ball` as it hits the pad.
  const facts = (ball, shot) => {
    const at = CK.deliveryAt(ball, P.STUMPS_Z);
    return { pitch: ball.pitched ? ball.pitched[0] : null, hit: ball.p[0], x: at ? at.p[0] : 9, y: at ? at.p[1] : 9, shot, at: at && at.p };
  };

  // Every reason it might not be out, and by how many metres (below 0: it doesn't apply).
  const doubts = (f) => [
    [f.pitch === null ? -9 : -EDGE - f.pitch, 'pitched outside leg'],
    [f.shot ? f.hit - EDGE : -9, 'hit you outside the line'],
    [-EDGE - f.hit, 'going down leg'],
    [-HALF - f.x, 'missing leg'],
    [f.x - HALF, 'missing off'],
    [f.y - P.STUMPS_H, 'going over the top'],
  ].sort((a, b) => b[0] - a[0])[0];

  const blur = (f, e, rnd) => ({
    ...f, pitch: f.pitch === null ? null : f.pitch + rnd.gauss() * e[0],
    hit: f.hit + rnd.gauss() * e[1], x: f.x + rnd.gauss() * e[2], y: f.y + rnd.gauss() * e[3],
  });

  const Review = (CK.Review = { THINK, facts });

  Review.umpire = (f, rnd) => {
    const bad = rnd() < HOWLER[0];
    const [d, why] = doubts(blur(f, EYE.umpire.map((e) => e * (bad ? HOWLER[1] : 1)), rnd));
    return { out: d <= LEAN, why };
  };

  Review.partner = (f, rnd) => {
    const [d, why] = doubts(blur(f, EYE.partner, rnd));
    const it = why.replace(/^hit/, 'it hit').replace(/^pitched/, 'it pitched').replace(/^(going|missing)/, 'it was $1');
    if (d > SURE) return { sure: 1, say: `I thought ${it}. Review it.` };
    if (d > -SURE) return { sure: 0, say: `Close. Maybe ${it}. Your call.` };
    return { sure: -1, say: 'Looked out to me. Save the review.' };
  };

  // What ball tracking says. Less than half the ball hitting is umpire's call.
  Review.track = (f) => {
    const wide = Math.abs(f.x);
    const pitching = f.pitch === null ? ['Full toss', 'out'] : f.pitch < -EDGE ? ['Outside leg', 'not'] : f.pitch > EDGE ? ['Outside off', 'out'] : ['In line', 'out'];
    const impact = f.hit < -EDGE ? ['Outside leg', 'not']
      : f.hit > EDGE ? (f.shot ? ['Outside off', 'not'] : ['Outside off, no shot', 'out'])
      : Math.abs(f.hit) > HALF && (f.shot || f.hit < 0) ? ["Umpire's call", 'call'] : ['In line', 'out'];
    const wickets = wide > EDGE || f.y > P.STUMPS_H + P.BALL_R ? ['Missing', 'not']
      : wide > HALF || f.y > P.STUMPS_H ? ["Umpire's call", 'call'] : ['Hitting', 'out'];
    const rows = [['Pitching', ...pitching], ['Impact', ...impact], ['Wickets', ...wickets]];
    const has = (k) => rows.some((r) => r[2] === k);
    return { rows, verdict: has('not') ? 'not' : has('call') ? 'call' : 'out', why: doubts(f)[1] };
  };

  // ---- the replay -------------------------------------------------------------
  const copy = (v) => (Array.isArray(v) ? v.map(copy) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);
  const MOVES = ['stroke', 'feet', 'follow', 'aim'];
  const between = (a, b, f) => {
    if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, f);
    if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => between(x, b[i], f));
    if (a && b && typeof a === 'object' && typeof b === 'object') return Object.fromEntries(Object.keys(a).map((k) => [k, between(a[k], b[k], f)]));
    return a;
  };

  // One moment of the ball on its way: where it is, and how the batter is standing.
  Review.snap = (t, p, bat) => {
    const b = Object.assign(Object.create(Object.getPrototypeOf(bat)), bat);
    for (const k of MOVES) b[k] = copy(bat[k]);
    return { t, p: p.slice(), bat: b };
  };

  Review.at = (tape, t) => {
    let i = 0;
    while (i < tape.length - 2 && tape[i + 1].t < t) i++;
    const a = tape[i];
    const b = tape[Math.min(i + 1, tape.length - 1)];
    const f = clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
    const bat = Object.assign(Object.create(Object.getPrototypeOf(a.bat)), a.bat);
    for (const k of ['x', 'y', 'foot', ...MOVES]) bat[k] = between(a.bat[k], b.bat[k], f);
    return { p: V.lerp(a.p, b.p, f), bat };
  };

  // From the bowler's end, looking back at the batter. `low` keeps the picture above
  // the panel at the bottom of an upright phone.
  Review.camera = (cam, aspect) => {
    const tall = smooth(1.1, 0.6, aspect);
    cam.pos = [0, 1.9, -11.2];
    cam.yaw = Math.PI;
    cam.fov = lerp(0.36, 0.46, tall);
    cam.pitch = lerp(-0.15, -0.2, tall);
  };

  const RED = [0.86, 0.16, 0.12];
  const BLUE = [0.25, 0.55, 1];
  // The tracking picture: the line between the wickets, the path so far, and where it was going.
  Review.draw = (R, cam, r, t, on) => {
    const c = [0.3, 0.55, 0.95, 0.34];
    R.sheet([-HALF, 0.015, -20], [HALF, 0.015, -20], [HALF, 0.015, P.STUMPS_Z], [-HALF, 0.015, P.STUMPS_Z], c, c);
    const line = (pts, k) => pts.length > 1 && R.ribbon(pts.map((p) => ({ p, w: P.BALL_R * 0.85, c: [...k, 0.8 * smooth(-9.6, -8.2, p[2])] })), cam);
    const end = r.tape[r.tape.length - 1];
    const now = Review.at(r.tape, t).p;
    line([...r.tape.filter((s) => s.t < t && s.p[2] > -9.6).map((s) => s.p), now].filter((p) => p[2] > -9.6), RED);
    if (r.landed && t >= r.landed.t) R.ring([r.landed.p[0], 0.02, r.landed.p[1]], 0.05, 0.1, [1, 0.96, 0.8, 0.9]);
    if (t < end.t) return now;
    if (!on) return end.p;
    const n = Math.max(1, on * (r.path.length - 1));
    const k = Math.floor(n);
    const tip = V.lerp(r.path[k], r.path[Math.min(k + 1, r.path.length - 1)], n - k);
    line([...r.path.slice(0, k + 1), tip], BLUE);
    R.ball(end.p, P.BALL_R, RED, { list: 'plain' });
    return tip;
  };

  // The rest of the way, as if you hadn't been there.
  Review.path = (ball) => {
    const b = CK.cloneBall(ball);
    const pts = [b.p.slice()];
    for (let i = 0; i < 400 && b.p[2] < P.STUMPS_Z; i++) {
      CK.stepDelivery(b, 0.002);
      pts.push(b.p.slice());
    }
    return pts;
  };

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
