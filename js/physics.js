// Ball flight. Units are metres, seconds, kilograms.
//
// Axes, as seen from behind a right-handed batter:
//   x  right = off side      y  up      z  towards the wicketkeeper
// Left-handers play in the same space, and the camera flips the picture.
// The striker's popping crease is z = 0; the ball travels in +z.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;

  const P = (CK.P = {
    G: 9.81,
    BALL_R: 0.036,
    DRAG: 0.0066, // 0.5 * rho * Cd * A / m
    STUMPS_Z: 1.22,
    STUMPS_H: 0.711,
    STUMPS_HALF_W: 0.114,
    CREASE_FAR: -17.68,
    STUMPS_FAR: -18.9,
    PITCH_HALF_W: 1.52,
    BOUND: { z: -8.84, a: 66, b: 74 }, // boundary ellipse
  });

  CK.boundaryFrac = (x, z) => Math.hypot(x / P.BOUND.a, (z - P.BOUND.z) / P.BOUND.b);

  CK.onPitch = (x, z) => Math.abs(x) < P.PITCH_HALF_W && z < 2.4 && z > -20.1;

  // `curve` and `dip` are the sideways / downward movement in metres the ball
  // makes over a full-length flight, so a slower ball swings just as far.
  CK.flightStep = function (b, dt) {
    const v = b.v;
    const s2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    const k = P.DRAG * Math.sqrt(s2);
    const m = (2 * s2) / 289;
    v[0] += (-k * v[0] + (b.curve || 0) * m) * dt;
    v[1] += (-k * v[1] - P.G - (b.dip || 0) * m) * dt;
    v[2] += -k * v[2] * dt;
    b.p[0] += v[0] * dt;
    b.p[1] += v[1] * dt;
    b.p[2] += v[2] * dt;
  };

  // The delivery hitting the pitch: loses pace to friction, may seam or turn.
  CK.pitchBounce = function (b) {
    const v = b.v;
    const vy = Math.abs(v[1]);
    const h = Math.hypot(v[0], v[2]);
    const e = b.eb || 0.55;
    const loss = Math.min((b.mu || 0.34) * (1 + e) * vy, h * 0.28);
    const k = (h - loss) / h;
    v[0] = v[0] * k + Math.tan(b.turn || 0) * Math.abs(v[2]) * k;
    v[2] *= k;
    v[1] = e * vy;
    b.p[1] = P.BALL_R;
    b.curve = (b.curve || 0) * 0.15;
    b.dip = 0;
    b.pitched = [b.p[0], b.p[2]];
  };

  CK.stepDelivery = function (b, dt) {
    CK.flightStep(b, dt);
    if (b.p[1] < P.BALL_R && b.v[1] < 0) {
      if (!b.pitched) {
        CK.pitchBounce(b);
        return 'pitch';
      }
      b.v[1] *= -0.45;
      b.p[1] = P.BALL_R;
      return 'bounce';
    }
    return null;
  };

  CK.cloneBall = (b) => ({ ...b, p: b.p.slice(), v: b.v.slice(), pitched: b.pitched && b.pitched.slice() });

  // Run a delivery on until it reaches a given z. Null if it never gets there.
  CK.deliveryAt = function (ball, z, dt = 0.004) {
    const b = CK.cloneBall(ball);
    let t = 0;
    while (b.p[2] < z && t < 3) {
      const pz = b.p[2];
      const prev = b.p.slice();
      CK.stepDelivery(b, dt);
      t += dt;
      if (b.p[2] >= z) {
        const f = (z - pz) / (b.p[2] - pz);
        return { p: CK.V.lerp(prev, b.p, f), v: b.v.slice(), t: t - dt * (1 - f), pitched: b.pitched };
      }
    }
    return null;
  };

  // Solve for the release velocity that lands the ball at `lenZ` and carries it
  // past the popping crease on line `lineX`, allowing for swing and drag.
  CK.aimDelivery = function (spec) {
    const { rel, speed, lenZ, lineX } = spec;
    let az = Math.atan2(lineX - rel[0], -rel[2]);
    const make = (el, a) => ({
      p: rel.slice(),
      v: [speed * Math.cos(el) * Math.sin(a), speed * Math.sin(el), speed * Math.cos(el) * Math.cos(a)],
      curve: spec.curve || 0,
      dip: spec.dip || 0,
      turn: spec.turn || 0,
      eb: spec.eb,
      mu: spec.mu,
    });
    const landing = (el) => {
      const b = make(el, az);
      for (let t = 0; t < 3; t += 0.004) {
        CK.flightStep(b, 0.004);
        if (b.p[1] <= P.BALL_R) break;
      }
      return b.p[2];
    };
    let el = 0;
    for (let i = 0; i < 4; i++) {
      // Sideways aim barely changes the length, so later passes search narrowly.
      let lo = i ? el - 0.01 : -0.5;
      let hi = i ? el + 0.01 : 0.6;
      for (let j = 0; j < (i ? 6 : 14); j++) {
        el = (lo + hi) / 2;
        if (landing(el) < lenZ) lo = el;
        else hi = el;
      }
      const at = CK.deliveryAt(make(el, az), 0);
      if (!at) break;
      az += (lineX - at.p[0]) / -rel[2];
    }
    return make(el, az);
  };

  // Follow a struck ball until it stops, crosses the rope, or hits the stumps.
  CK.simulateHit = function (p0, v0, opts = {}) {
    const dt = 0.01;
    const b = { p: p0.slice(), v: v0.slice() };
    const pts = [{ t: 0, p: b.p.slice(), s: CK.V.len(b.v) }];
    let bounced = false;
    let firstBounce = null;
    let end = 'stopped';
    let rolling = false;
    for (let t = dt; t < 14; t += dt) {
      const pz = b.p[2];
      if (rolling) {
        const s = Math.hypot(b.v[0], b.v[2]);
        const ns = Math.max(0, s - (2.1 + P.DRAG * s * s) * dt);
        const k = s ? ns / s : 0;
        b.v[0] *= k;
        b.v[2] *= k;
        b.v[1] = 0;
        b.p[0] += b.v[0] * dt;
        b.p[2] += b.v[2] * dt;
      } else {
        CK.flightStep(b, dt);
        if (b.p[1] < P.BALL_R && b.v[1] < 0) {
          const hard = CK.onPitch(b.p[0], b.p[2]);
          const e = hard ? 0.52 : 0.4;
          const vy = -b.v[1];
          const h = Math.hypot(b.v[0], b.v[2]) || 1e-6;
          const k = Math.max(0.55, (h - 0.24 * (1 + e) * vy) / h);
          b.v[0] *= k;
          b.v[2] *= k;
          b.v[1] = e * vy;
          b.p[1] = P.BALL_R;
          if (!bounced) firstBounce = { t, p: b.p.slice() };
          bounced = true;
          if (b.v[1] < 0.7) rolling = true;
        }
      }
      pts.push({ t, p: b.p.slice(), s: CK.V.len(b.v), bounced });
      if (pz < P.STUMPS_Z && b.p[2] >= P.STUMPS_Z && t < 1.5) {
        const f = (P.STUMPS_Z - pz) / (b.p[2] - pz);
        const prev = pts[pts.length - 2].p;
        const x = prev[0] + (b.p[0] - prev[0]) * f;
        const y = prev[1] + (b.p[1] - prev[1]) * f;
        if (CK.hitsStumps(x, y)) {
          end = 'stumps';
          break;
        }
      }
      if (CK.boundaryFrac(b.p[0], b.p[2]) >= 1) {
        end = bounced ? 'four' : 'six';
        if (opts.runOn) continue;
        break;
      }
      if (rolling && Math.hypot(b.v[0], b.v[2]) < 0.25) break;
    }
    return { pts, end, firstBounce, T: pts[pts.length - 1].t };
  };

  // How far a hit would carry if nothing got in its way, in metres along the ground.
  CK.carry = function (p0, v0) {
    const b = { p: p0.slice(), v: v0.slice() };
    for (let t = 0; t < 14 && (b.p[1] > P.BALL_R || b.v[1] > 0); t += 0.01) CK.flightStep(b, 0.01);
    return Math.hypot(b.p[0] - p0[0], b.p[2] - p0[2]);
  };

  CK.pathAt = function (path, t) {
    const i = clamp(t / 0.01, 0, path.pts.length - 1);
    const a = path.pts[Math.floor(i)];
    const b = path.pts[Math.min(path.pts.length - 1, Math.floor(i) + 1)];
    return CK.V.lerp(a.p, b.p, i - Math.floor(i));
  };

  CK.hitsStumps = (x, y) =>
    Math.abs(x) < P.STUMPS_HALF_W + P.BALL_R * 0.8 && y < P.STUMPS_H + P.BALL_R * 0.6;

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
