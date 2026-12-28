// The shape of a real cricket swing.
//
// The mouse decides where the sweet spot is on screen, always; this file decides
// how the rest of the bat is held around it. Before contact the bat is somewhere on
// the arc between the top of the backlift and the ball, and `lift` (1 = top, 0 =
// contact) says where. After contact, momentum carries it on to the finish of that shot.
//
// Numbers follow published measurements of batters:
//   backlift ~140 deg from the ground, 25-47 deg towards second slip, pulled into
//   line early in the downswing; handle ahead of the toe at contact (bat 69-78 deg
//   to the ground in drives, ~63 in defence, toe ahead when hitting over the top);
//   follow-through over the front shoulder, or checked at shoulder height.
//   (Penn & Spratford 2012 review; McErlain-Naylor et al. 2021.)
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { V, clamp, lerp, smooth, DEG } = CK;

  const HANDS = 0.56; // sweet spot to the middle of the hands
  const UP = [0, 1, 0];
  const mix = (a, b, t) => V.norm(V.lerp(a, b, t));

  // Interpolate evenly spaced or timed keys: [[t, vec], ...], smooth through each.
  function along(keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    const n = keys.length - 1;
    if (t >= keys[n][0]) return keys[n][1];
    let i = 0;
    while (t > keys[i + 1][0]) i++;
    const [t0, p1] = keys[i];
    const [t1, p2] = keys[i + 1];
    const f = (t - t0) / (t1 - t0);
    const h = t1 - t0;
    const slope = (j) => {
      if (j <= 0) return V.mul(V.sub(keys[1][1], keys[0][1]), 1 / (keys[1][0] - keys[0][0]));
      if (j >= n) return [0, 0, 0];
      return V.mul(V.sub(keys[j + 1][1], keys[j - 1][1]), 1 / (keys[j + 1][0] - keys[j - 1][0]));
    };
    const m1 = V.mul(slope(i), h);
    const m2 = V.mul(slope(i + 1), h);
    const f2 = f * f;
    const f3 = f2 * f;
    return [0, 1, 2].map((k) => (2 * f3 - 3 * f2 + 1) * p1[k] + (f3 - 2 * f2 + f) * m1[k] + (3 * f2 - 2 * f3) * p2[k] + (f3 - f2) * m2[k]);
  }

  // How far forward (+) or back (-) the batter is drawn: they step as the ball arrives.
  // bat.foot, which decides where the ball is met, gets there sooner.
  const stepped = (bat) => (bat.feet ? bat.feet.f - bat.feet.b : bat.foot);

  // Where the hips are for the current footwork.
  CK.hipOf = function (bat) {
    const s = bat.stroke;
    const f = Math.max(0, stepped(bat));
    const b = Math.max(0, -stepped(bat));
    const sweep = s.cross * s.leg * s.low;
    return [
      bat.bodyX + 0.04 + 0.1 * f * smooth(0.1, 0.5, bat.x - bat.bodyX - 0.3) + 0.12 * b * (1 - s.leg * s.cross),
      lerp(lerp(0.9 - 0.09 * f + 0.02 * b, 0.56, sweep), 0.7, s.ramp),
      0.03 - 0.57 * f + 0.4 * b,
    ];
  };

  // Blade direction (hands to toe) at contact for the cross-bat shots.
  function crossContact(s) {
    const pull = mix([0.88, -0.1, -0.46], [0.88, -0.3, -0.36], s.low); // sweep when the ball is low
    const cut = [0.82, -0.32, 0.4]; // the ball is let come through, so the toe trails
    return mix(cut, pull, s.leg);
  }

  // The hands can't drop below the thigh, so with the mouse held low the blade
  // only tips back a little; lift the mouse and it goes up into a full backlift.
  function tip(L, most) {
    const y = Math.max(-0.96, most);
    if (L[1] <= y) return L;
    const k = Math.sqrt(1 - y * y) / Math.max(1e-3, Math.hypot(L[0], L[2]));
    return V.norm([L[0] * k, y, L[2] * k]);
  }

  // Bat before contact, `lift` of the way back from the ball. The middle is always
  // exactly under the mouse: the backlift and downswing turn the blade about it.
  function swinging(bat, eye, depth) {
    const s = bat.stroke;
    const q = s.lift;
    const f = s.past;

    // Straight bat: a pendulum. Angle back from hanging straight down.
    const atBall = lerp(lerp(27, 17, s.commit), -20, s.loft);
    const a = (lerp(atBall, 140, q) - 50 * f) * DEG;
    const az = lerp(38, 3, s.commit * (1 - smooth(0.5, 1, q))) * DEG; // towards slip, then pulled into line
    const lean = Math.sin(s.lean) * (1 - q);
    const straight = V.norm([Math.sin(az) * Math.sin(a) * smooth(0, 0.35, q) + lean, -Math.cos(a), Math.cos(az) * Math.sin(a)]);

    // Cross bat: same high backlift, then round and down onto the ball.
    const c = crossContact(s);
    const top = V.norm([0.4, 0.77, 0.5]);
    const lag = V.norm(V.lerp([0.62, 0.1, 0.78], [0.66, 0.42, 0.62], 1 - s.leg));
    const round = V.norm(V.lerp([0.62, -0.2, -0.76], [0.3, 0, -0.95], s.leg));
    const crossed = f > 0.01 && q < 0.02 ? mix(c, round, f) : V.norm(along([[0, c], [0.45, lag], [1, top]], q));
    // Slide along the line of sight only, so the middle stays under the mouse.
    // It is drawn going forward or back with the stride, and is there before the ball is.
    const plane = bat.feet ? CK.planeAt(bat.foot * bat.feet.done) : bat.planeZ;
    const z = plane + (0.62 * smooth(0, 1, q) - 0.12 * f) * depth;
    const k = (z - eye[2]) / (bat.planeZ - eye[2]);
    const S = [eye[0] + (bat.x - eye[0]) * k, eye[1] + (bat.y - eye[1]) * k, z];
    let L = tip(mix(straight, crossed, s.cross), (S[1] - 0.62) / HANDS);
    let W = faceAxis(s, L, 0, s.cross * (1 - smooth(0.35, 0.85, q)));
    if (s.ramp > 0.001) {
      // Ramp: blade laid flat, pointing down the pitch with its face to the sky.
      L = mix(L, [0.16, -0.2, -0.96], s.ramp);
      W = V.lerp(W, [1, 0, 0.16], s.ramp);
      W = V.cross(L, V.norm(V.cross(W, L)));
    }
    return { S, L, W, q };
  }

  // Across-the-blade direction, which fixes where the face points. Drives turn
  // the face to the target; cross-bat shots roll the wrists over the ball.
  function faceAxis(s, L, roll = 0, crossed = s.cross) {
    const straight = [Math.cos(s.yaw), 0, Math.sin(s.yaw)];
    const r = 0.12 + roll;
    const cross = [0, Math.cos(r), -Math.sin(r)];
    const w = V.lerp(straight, cross, crossed);
    const n = V.norm(V.cross(w, L));
    return V.cross(L, n);
  }

  // Bat after contact: hands and blade carried through to the finish.
  function followed(bat) {
    const k = bat.follow;
    const s = k.stroke;
    const u = k.end * (1 - Math.pow(1 - clamp(k.t / k.T, 0, 1), 2.3));
    const [bx, , hz] = CK.hipOf(bat);
    if (k.ramp) {
      // Hands lift and the blade flicks up past the ear.
      const H = [[0, k.H], [0.25, V.add(k.H, [0, 0.14, -0.02])], [0.6, [bx + 0.22, 1.2, hz - 0.36]], [1, [bx + 0.12, 1.42, hz - 0.28]]];
      const B = [[0, k.L], [0.25, V.norm([0.12, 0.35, -0.93])], [0.6, V.norm([0.05, 0.95, -0.3])], [1, V.norm([-0.1, 0.8, 0.6])]];
      const L = V.norm(along(B, u));
      const n = V.norm(V.cross([1, 0, 0.1], L));
      return { S: V.mad(along(H, u), L, HANDS), L, W: V.cross(L, n), u };
    }
    const F = [Math.sin(s.yaw), 0, -Math.cos(s.yaw)];
    const drop = -0.3 * s.cross * s.leg * s.low;
    const at = (x, y, z) => [bx + x, y + drop, hz + z];
    const push = (f, up) => V.add(V.mad(k.H, F, f), [0, up, 0]);

    const H = {
      drive: [[0, k.H], [0.16, push(0.05, 0.08)], [0.34, push(0.05, 0.28)], [0.56, V.lerp(push(0, 0.5), at(0.24, 1.45, -0.55), 0.6)], [0.78, at(0.02, 1.56, -0.44)], [1, at(-0.2, 1.5, -0.26)]],
      pull: [[0, k.H], [0.18, V.add(k.H, [-0.08, 0.02, -0.1])], [0.42, at(0.02, 1.16, -0.52)], [0.7, at(-0.12, 1.34, -0.42)], [1, at(-0.12, 1.46, -0.26)]],
      cut: [[0, k.H], [0.18, V.add(k.H, [0.07, -0.05, -0.12])], [0.42, at(0.42, 1.02, -0.46)], [0.7, at(0.16, 1.26, -0.52)], [1, at(0, 1.42, -0.34)]],
    };
    const B = {
      drive: [[0, k.L], [0.16, V.norm(V.add(V.mul(F, 0.5), [0, -0.86, 0]))], [0.34, V.norm(V.add(V.mul(F, 0.98), [0, 0.12, 0]))], [0.56, V.norm(V.add(V.mul(F, 0.38), [-0.05, 0.92, 0]))], [0.78, V.norm([-0.36, 0.86, 0.32])], [1, V.norm([-0.45, 0.22, 0.86])]],
      pull: [[0, k.L], [0.18, V.norm([0.4, -0.02, -0.92])], [0.42, V.norm([-0.72, 0.12, -0.68])], [0.7, V.norm([-0.86, 0.42, 0.3])], [1, V.norm([-0.3, 0.1, 0.95])]],
      cut: [[0, k.L], [0.18, V.norm([0.72, -0.28, -0.64])], [0.42, V.norm([0.05, 0.05, -1])], [0.7, V.norm([-0.68, 0.45, -0.58])], [1, V.norm([-0.72, 0.5, 0.48])]],
    };
    const w = { drive: 1 - s.cross, pull: s.cross * s.leg, cut: s.cross * (1 - s.leg) };
    let h = [0, 0, 0];
    let l = [0, 0, 0];
    for (const n in w) {
      if (w[n] < 0.001) continue;
      h = V.mad(h, along(H[n], u), w[n]);
      l = V.mad(l, V.norm(along(B[n], u)), w[n]);
    }
    const L = V.norm(l);
    return { S: V.mad(h, L, HANDS), L, W: faceAxis(s, L, 0.9 * smooth(0, 0.35, u)), u };
  }

  // Everything needed to draw the bat: S sweet spot, L hands-to-toe, N face, W across.
  CK.batPose = function (bat, eye, depth = 1) {
    const p = bat.follow ? followed(bat) : swinging(bat, eye, depth);
    const N = V.cross(p.W, p.L);
    return { ...p, N, hands: V.mad(p.S, p.L, -HANDS) };
  };

  // Names for the shot, from the way it was played. Used by the scoreboard card.
  CK.shotName = function (hit) {
    const s = hit.stroke;
    const back = hit.foot < -0.25;
    if (hit.ramp) return 'Ramp';
    if (hit.commit < 0.35) return back ? 'Back-foot defence' : 'Forward defence';
    if (s.cross > 0.5) {
      if (s.leg > 0.5) return s.low > 0.5 ? 'Sweep' : hit.y > 1.25 ? 'Hook' : 'Pull';
      const angle = Math.atan2(hit.out[0], -hit.out[2]) / DEG;
      if (hit.y > 0.7 && hit.out[1] > 0.25 * hit.speed) return 'Upper cut';
      return angle > 112 ? 'Late cut' : hit.y < 0.6 && !back ? 'Square drive' : 'Cut';
    }
    const yaw = (Math.atan2(hit.face[0], -hit.face[2]) * 180) / Math.PI;
    const kind = back ? 'Back-foot ' : '';
    const loft = s.loft > 0.45 ? 'Lofted ' : '';
    const dir = yaw > 62 ? 'square drive' : yaw > 26 ? 'cover drive' : yaw > 9 ? 'off drive' : yaw > -9 ? 'straight drive' : yaw > -28 ? 'on drive' : 'flick off the legs';
    const name = kind + loft.toLowerCase() + dir;
    return (kind ? name : loft + dir).replace(/^./, (c) => c.toUpperCase());
  };

  CK.UP = UP;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
