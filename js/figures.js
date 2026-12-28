// Players, drawn from capsules and posed with two-bone IK: say where the hands
// and feet go and the elbows and knees follow.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { V, M4, clamp, lerp, smooth, DEG } = CK;
  const P = CK.P;

  const C = (CK.COL = {
    white: [0.95, 0.94, 0.9],
    cream: [0.9, 0.88, 0.81],
    skin: [0.8, 0.6, 0.47],
    skin2: [0.46, 0.31, 0.22],
    cap: [0.09, 0.13, 0.27],
    batCap: [0.07, 0.24, 0.16],
    boot: [0.93, 0.93, 0.92],
    sole: [0.1, 0.34, 0.22],
    hair: [0.16, 0.11, 0.08],
    dark: [0.13, 0.14, 0.17],
    willow: [0.87, 0.74, 0.53],
    grip: [0.62, 0.13, 0.12],
    glove: [0.93, 0.92, 0.88],
    red: [0.62, 0.07, 0.07],
    wood: [0.85, 0.68, 0.42],
  });

  const UP = [0, 1, 0];

  function ik(a, target, l1, l2, pole) {
    let d = V.sub(target, a);
    let l = V.len(d);
    const max = (l1 + l2) * 0.999;
    if (l > max) {
      d = V.mul(d, max / l);
      l = max;
    }
    const u = V.mul(d, 1 / (l || 1));
    const x = clamp((l1 * l1 - l2 * l2 + l * l) / (2 * l || 1), -l1, l1);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const pp = V.norm(V.mad(pole, u, -V.dot(pole, u)));
    return { mid: V.mad(V.mad(a, u, x), pp, h), end: V.add(a, d) };
  }

  // face: radians, 0 = looking towards the keeper (+z), as a bowler does.
  const axes = (face) => {
    const f = [Math.sin(face), 0, Math.cos(face)];
    return { f, r: [-f[2], 0, f[0]], u: [0, 1, 0] };
  };

  function person(R, o) {
    const { f, r } = axes(o.face || 0);
    const col = { shirt: C.white, pants: C.cream, hat: C.cap, skin: C.skin, boot: C.boot, ...o.col };
    const opt = o.opt || {};
    const at = (fx, up, rx) => [o.pos[0] + f[0] * fx + r[0] * rx, up, o.pos[1] + f[2] * fx + r[2] * rx];
    const crouch = o.crouch || 0;
    const run = o.run || 0;
    const ph = o.phase || 0;
    const bob = run * 0.05 * Math.abs(Math.sin(ph));
    const hipY = 0.93 - 0.3 * crouch + bob + (o.lift || 0);
    const lean = (o.lean || 0) + 0.42 * crouch + 0.14 * run;
    const hip = at(-0.06 * crouch, hipY, 0);
    const chest = at(Math.sin(lean) * 0.46, hipY + Math.cos(lean) * 0.46, o.tilt || 0);
    const neck = at(Math.sin(lean) * 0.56, hipY + Math.cos(lean) * 0.56, (o.tilt || 0) * 1.15);
    const head = V.add(neck, V.add([0, 0.145, 0], V.mul(f, 0.03 + crouch * 0.06)));

    // Legs
    const feet = o.feet || [-1, 1].map((s) => {
      const p = ph + (s > 0 ? Math.PI : 0);
      return at(Math.sin(p) * 0.46 * run, 0.05 + Math.max(0, Math.cos(p)) * 0.34 * run + (o.lift || 0) * 0.8, s * (0.11 + 0.13 * crouch));
    });
    feet.forEach((ft, i) => {
      const s = i ? 1 : -1;
      const h = V.mad(hip, r, s * 0.1);
      const k = ik(h, ft, 0.45, 0.46, V.add(f, V.mul(r, s * 0.25 * (1 + crouch))));
      R.limb(h, k.mid, 0.088, col.pants, { ...opt, taper: 0.78 });
      R.limb(k.mid, k.end, 0.066, col.pants, { ...opt, taper: 0.72 });
      if (o.pads) R.limb(V.add(k.end, V.mul(f, 0.045)), V.add(V.lerp(k.end, k.mid, 1.18), V.mul(f, 0.05)), 0.088, C.white, { ...opt, taper: 1.12 });
      R.limb(V.mad(k.end, f, -0.05), V.mad(k.end, f, 0.14), 0.048, col.boot, opt);
    });

    // Trunk
    R.limb(V.mad(hip, [0, 1, 0], 0.02), V.lerp(hip, chest, 0.45), 0.142, col.pants, { ...opt, taper: 0.98 });
    R.limb(V.lerp(hip, chest, 0.38), chest, 0.145, col.shirt, { ...opt, taper: 1.12 });
    const sh = [-1, 1].map((s) => V.mad(chest, r, s * 0.185));
    const twist = o.twist || 0;
    if (twist) sh.forEach((q, i) => { sh[i] = V.mad(q, f, (i ? 1 : -1) * twist * 0.16); });
    R.limb(sh[0], sh[1], 0.082, col.shirt, opt);

    // Arms
    const hands = o.hands || [-1, 1].map((s) => {
      const p = ph + (s > 0 ? 0 : Math.PI);
      const still = at(0.05 + 0.34 * crouch, 0.8 - 0.12 * crouch, s * (0.25 - 0.1 * crouch));
      const pump = at(0.12 + Math.sin(p) * 0.34, 1.13 + Math.sin(p) * 0.14 + bob, s * 0.24);
      return V.lerp(still, pump, run);
    });
    hands.forEach((hd, i) => {
      const s = i ? 1 : -1;
      const k = ik(sh[i], hd, 0.29, 0.29, o.elbow ? o.elbow[i] : V.add(V.mul(r, s * 0.7), V.add([0, -0.6, 0], V.mul(f, -0.7))));
      R.limb(sh[i], k.mid, 0.056, col.shirt, { ...opt, taper: 0.86 });
      R.limb(k.mid, k.end, 0.044, o.sleeves === false ? col.skin : col.shirt, { ...opt, taper: 0.8 });
      if (!o.noHands) R.ball(k.end, o.gloves ? 0.075 : 0.05, o.gloves || col.skin, opt);
    });

    // Head
    R.limb(V.mad(neck, [0, 1, 0], -0.05), V.mad(neck, [0, 1, 0], 0.05), 0.052, col.skin, opt);
    R.ball(head, [0.092, 0.118, 0.1], col.skin, opt);
    if (o.helmet) {
      R.ball(V.add(head, [0, 0.022, 0]), [0.122, 0.128, 0.13], o.helmet, { ...opt, spec: 0.5 });
      R.limb(V.mad(V.mad(head, f, 0.11), r, -0.07), V.mad(V.mad(head, f, 0.11), r, 0.07), 0.02, o.helmet, opt);
    } else if (col.hat) {
      R.ball(V.add(head, [0, 0.045, 0]), [0.106, 0.09, 0.112], col.hat, opt);
      if (o.wide) R.add('cyl', M4.basis([0.2, 0, 0], [0, 0.015, 0], [0, 0, 0.2], V.add(head, [0, 0.055, 0])), col.hat, opt);
      else R.ball(V.add(V.mad(head, f, 0.105), [0, 0.042, 0]), [0.08, 0.014, 0.08], col.hat, opt);
    }
    return { sh, head, chest, hip };
  }

  // ---- the bowler -----------------------------------------------------------
  // t is seconds relative to release. Arm angle: 0 down, 90 back, 180 up.
  const ARM = [[-0.6, 330], [-0.34, 300], [-0.24, 360], [-0.12, 445], [0, 548], [0.09, 640], [0.2, 700], [0.42, 725]];
  const keyed = (keys, t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++)
      if (t <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
    return keys[keys.length - 1][1];
  };

  CK.bowlerPose = function (b, tReal) {
    const k = b.spin ? 0.72 : 1; // spinners go through the action more slowly
    const t = tReal * k;
    const v = b.spin ? 3 : 6.6;
    const arm = b.arm;
    const relZ = -18.05;
    let z;
    if (t < 0) z = relZ + v * tReal;
    else z = relZ + v * 0.42 * (1 - Math.exp(-tReal / 0.42));
    const start = relZ - b.runUp;
    z = Math.max(start, z);
    const drift = Math.max(0, tReal) * 1.1 * Math.exp(-tReal * 0.4);
    const x = b.relX + arm * 0.3 + arm * Math.min(1.5, drift);
    const running = z > start + 0.05 ? 1 : 0;
    const act = smooth(-0.42, -0.26, t) * (1 - smooth(0.32, 0.6, t));
    const slow = 1 - smooth(0.7, 2.2, tReal);
    return { t, x, z, act, run: running * (tReal < 0 ? (b.spin ? 0.62 : 1) : slow * 0.85), phase: (z - start) * (b.spin ? 2.5 : 2.05), start };
  };

  CK.drawBowler = function (R, b, tReal, ball) {
    const p = CK.bowlerPose(b, tReal);
    const { t, act } = p;
    const pos = [p.x, p.z];
    const lift = 0.2 * Math.max(0, Math.sin(clamp((t + 0.42) / 0.26, 0, 1) * Math.PI)) * (b.spin ? 0.4 : 1);
    const f = [0, 0, 1];
    const r = [-1, 0, 0];
    const at = (fx, up, rx) => [pos[0] + r[0] * rx, up, pos[1] + fx];
    const crossed = (1 - smooth(-0.05, 0.25, t)) * act;
    let hands = null;
    let feet = null;
    const run = p.run * (1 - act);
    if (act > 0.02) {
      const lean = 0.05 + 0.5 * smooth(-0.03, 0.22, t);
      const shY = 0.93 + lift + Math.cos(lean) * 0.46;
      const shF = Math.sin(lean) * 0.46;
      const a = (keyed(ARM, t) * Math.PI) / 180;
      const bowl = at(shF - Math.sin(a) * 0.6, shY - Math.cos(a) * 0.6, arm(b) * 0.2);
      const up = smooth(-0.34, -0.2, t) * (1 - smooth(-0.13, 0.03, t));
      const lead = V.lerp(at(shF + 0.24, 1.1 + lift, -arm(b) * 0.2), at(shF + 0.2, shY + 0.5, -arm(b) * 0.16), up);
      const pump = (s) => at(0.12 + Math.sin(p.phase + (s > 0 ? 0 : Math.PI)) * 0.34, 1.13, s * 0.24);
      const L = arm(b) > 0 ? lead : bowl;
      const Rr = arm(b) > 0 ? bowl : lead;
      hands = [V.lerp(pump(-1), L, act), V.lerp(pump(1), Rr, act)];
      // Back foot lands, then the front foot braces on the popping crease.
      const front = smooth(-0.3, -0.05, t);
      const follow = smooth(0.06, 0.32, t);
      const plantZ = P.CREASE_FAR - 0.1 - pos[1];
      const ff = at(lerp(0.15, Math.min(0.75, plantZ), front), 0.05 + lift + 0.3 * Math.sin(front * Math.PI), -arm(b) * 0.09);
      const bf = at(lerp(-0.12 - 0.42 * front, 0.45, follow), 0.05 + lift * 0.7 + 0.5 * Math.sin(follow * Math.PI), arm(b) * 0.1);
      feet = arm(b) > 0 ? [ff, bf] : [bf, ff];
    }
    const lean = act * (0.05 + 0.5 * smooth(-0.03, 0.22, t));
    person(R, {
      pos, face: 0, phase: p.phase, run, crouch: tReal > 1.6 ? smooth(1.6, 2.4, tReal) * 0.5 : 0,
      lean, lift, hands, feet, twist: crossed * -arm(b) * 0.4, col: { skin: b.skin || C.skin, hat: b.arm > 0 ? null : C.hair },
      elbow: act > 0.3 ? [[0.4, -0.2, -0.6], [-0.4, -0.2, -0.6]] : null,
    });
    return CK.bowlerHand(b, tReal, hands, p);
  };
  const arm = (b) => b.arm;

  // Where the ball sits in the hand before release.
  CK.bowlerHand = function (b, tReal, hands, p) {
    if (hands) return hands[arm(b) > 0 ? 1 : 0];
    const s = arm(b);
    const ph = p.phase + (s > 0 ? 0 : Math.PI);
    if (p.run < 0.05) return [p.x - s * 0.24, 0.85, p.z + 0.1];
    return [p.x - s * 0.24, 1.13 + Math.sin(ph) * 0.14, p.z + 0.12 + Math.sin(ph) * 0.34];
  };

  // ---- the bat and batter -----------------------------------------------------
  CK.drawBat = function (R, bat, pose, alpha = 1) {
    const opt = alpha < 1 ? { list: 'ghost', alpha } : {};
    const { S, L, N, W } = pose;
    const len = 0.57;
    const width = bat.hw * 2;
    const top = V.mad(S, L, -(len - bat.toe));
    // Face sits just behind the ball at contact.
    const o = V.mad(top, N, -0.05);
    const m = M4.basis(V.mul(W, width), V.mul(L, len), V.mul(N, 0.066), o);
    R.add('blade', m, C.willow, { ...opt, spec: 0.12 });
    R.decal = { m, alpha };
    const face = V.mad(o, N, 0.0335);
    const sticker = (y, h, w, c) => R.add('box', M4.basis(V.mul(W, width * w), V.mul(L, h), V.mul(N, 0.002), V.mad(face, L, y)), c, opt);
    sticker(0.13, 0.13, 0.62, [0.1, 0.32, 0.22]);
    sticker(0.13, 0.03, 0.62, [0.93, 0.89, 0.76]);
    const back = V.mad(o, N, -0.035);
    // The maker's mark, until a sponsor wants the bat.
    if (!R.art) R.add('box', M4.basis(V.mul(W, width * 0.42), V.mul(L, 0.16), V.mul(N, 0.012), V.mad(back, L, 0.16)), [0.1, 0.32, 0.22], opt);
    const grip = V.mad(o, L, -0.31);
    R.limb(V.mad(o, L, 0.03), grip, 0.0185, C.grip, opt);
    return { grip, neck: o };
  };

  // How far the hips and shoulders have turned, in degrees from side-on (0) to
  // square to the bowler (90), for each shot: wound up, at contact, finished.
  const TURN = {
    block: { hips: [8, 24, 26], chest: [-4, 24, 26] },
    drive: { hips: [10, 38, 62], chest: [-12, 44, 92] },
    pull: { hips: [6, 66, 118], chest: [-20, 72, 142] },
    cut: { hips: [2, 14, 48], chest: [-24, 20, 78] },
  };

  // The batter's steps, timed in seconds before the ball arrives: [foot leaves the
  // ground, foot lands]. Forward: a stride with the front foot. Back: the back foot goes
  // back and across, then the front foot joins it. Feet stay put once they have landed.
  const STEP = { stride: [0.36, 0.06], back: [0.4, 0.2], join: [0.25, 0.05] };

  // For looks only: hitting the ball goes by bat.foot. feet[0] is the front foot.
  CK.moveFeet = function (bat, dt, auto) {
    const home = [[bat.bodyX + 0.17, -0.2], [bat.bodyX + 0.04, 0.24]];
    const m = bat.feet || (bat.feet = { at: home.map((p) => p.slice()), from: home, k: [1, 1], f: 0, b: 0, done: 1, live: false });
    const s = bat.stroke;
    const go = (i, k, to) => {
      if (m.k[i] >= 1) return;
      m.k[i] = Math.max(m.k[i], k);
      const e = smooth(0, 1, m.k[i]);
      m.at[i] = [lerp(m.from[i][0], to[0], e), lerp(m.from[i][1], to[1], e)];
    };
    const ttc = bat.follow ? -1 : bat.aim.ttc;
    if (ttc !== null) {
      if (!m.live) Object.assign(m, { live: true, from: m.at.map((p) => p.slice()), k: [0, 0] });
      const g = auto ? bat.idealFoot || 0 : bat.foot;
      // Even a length that asks for neither gets a proper step.
      const a = auto ? lerp(0.55, 1, Math.abs(g)) : Math.abs(g);
      const by = ([up, down]) => (auto ? clamp((up - ttc) / (up - down), 0, 1) : Math.abs(g) * 0.999);
      if (g >= 0) {
        go(0, by(STEP.stride), [CK.padX(bat), -0.2 - 0.72 * a]);
        m.done = auto ? smooth(0, 1, m.k[0]) : 1;
        m.f = a * m.done;
        m.b = 0;
      } else {
        const cut = s.cross * (1 - s.leg);
        const pull = s.cross * s.leg;
        go(1, by(STEP.back), [bat.bodyX + 0.04 + a * (0.24 + 0.14 * cut), 0.24 + 0.4 * a]);
        go(0, by(STEP.join), [lerp(bat.bodyX + 0.22, bat.bodyX - 0.2, pull) + 0.08 * cut, -0.2 + (0.32 - 0.2 * pull) * a]);
        m.done = auto ? smooth(0, 1, m.k[1]) : 1;
        m.b = a * m.done;
        m.f = 0;
      }
    } else {
      // Between balls: walk back to the guard, one foot at a time.
      if (m.live) Object.assign(m, { live: false, k: [1, 1] });
      m.at.forEach((p, i) => {
        if (m.k[0] >= 1 && m.k[1] >= 1 && Math.hypot(p[0] - home[i][0], p[1] - home[i][1]) > 0.04) {
          m.from[i] = p.slice();
          m.k[i] = 0;
        }
        go(i, m.k[i] + dt / 0.26, home[i]);
      });
      m.done = 1;
      m.f *= Math.exp(-dt / 0.15);
      m.b *= Math.exp(-dt / 0.15);
    }
    return m;
  };

  CK.drawBatter = function (R, bat, pose, opts = {}) {
    const k = bat.follow;
    const s = k ? k.stroke : bat.stroke;
    const u = k ? pose.u : 0; // progress through the follow-through
    const q = k ? 0 : pose.q; // 1 at the top of the backlift
    const past = k ? 0 : s.past;
    const m = bat.feet || CK.moveFeet(bat, 0, true);
    const fwd = m.f;
    const back = m.b;
    const air = m.k.map((v) => Math.sin(Math.PI * clamp(v, 0, 1)));
    const pull = s.cross * s.leg;
    const cut = s.cross * (1 - s.leg);
    const sweep = pull * s.low * fwd;
    const w = { pull, cut, drive: (1 - s.cross) * s.commit, block: (1 - s.cross) * (1 - s.commit) };
    const alpha = opts.alpha ?? 0.45;
    const opt = alpha < 1 ? { list: 'ghost', alpha } : {};

    const turn = (part) => {
      let v = 0;
      for (const n in w) {
        const [wound, hit, done] = TURN[n][part];
        v += w[n] * (u ? lerp(hit, done, smooth(0, 0.9, u)) : lerp(hit, wound, q) + past * 0.4 * (done - hit));
      }
      return Math.PI / 2 + v * DEG;
    };
    const hipA = axes(turn('hips'));
    const chestA = axes(turn('chest'));

    // Hands on the handle: top (left) hand at the end, bottom (right) hand below it.
    const hands = [V.mad(pose.hands, pose.L, -0.078), V.mad(pose.hands, pose.L, 0.046)];

    // Trunk leans out over the ball, more so on the front foot, then comes up.
    let hip = CK.hipOf(bat);
    const up = smooth(0.35, 1, u);
    const overBall = clamp(bat.x - bat.bodyX - 0.32, -0.1, 0.5);
    const lean = [
      lerp(0.15 + 0.3 * overBall + 0.1 * cut - 0.12 * pull, 0.06, up),
      0.44,
      lerp(-0.05 - 0.14 * fwd + 0.05 * back * (1 - pull), -0.08, up),
    ];
    let chest = V.mad(hip, V.norm(lean), 0.47);
    const shoulders = () => {
      // Front shoulder dips into a drive; both level out on the cross-bat shots.
      const dip = (0.05 * w.drive + 0.06 * w.block) * (1 - q) * (1 - up) - 0.03 * q;
      return [V.add(V.mad(chest, chestA.r, -0.19), [0, -dip, 0]), V.add(V.mad(chest, chestA.r, 0.19), [0, dip, 0])];
    };
    // Bring the shoulders to where both hands can really reach the handle.
    const ARM = [0.3, 0.315];
    for (let i = 0; i < 5; i++) {
      const sh = shoulders();
      for (let j = 0; j < 2; j++) {
        const d = V.sub(hands[j], sh[j]);
        const l = V.len(d);
        const max = (ARM[0] + ARM[1]) * 0.985;
        if (l > max) chest = V.mad(chest, d, (0.6 * (l - max)) / l);
      }
    }
    // The hips follow if that has pulled the trunk off balance.
    const t = V.sub(chest, hip);
    const tl = V.len(t);
    hip = V.mad(hip, t, (tl - 0.47) / tl);
    const sh = shoulders();
    const neck = V.add(chest, [0.02, 0.1, -0.01]);
    const eyes = V.norm([0.35 + 0.5 * overBall, 0, -1]);
    const head = V.add(neck, [0.045 * (1 - up), 0.135, -0.035]);

    // Feet. Front foot goes beside the ball, a little to leg, so the bat can swing past
    // the pad. Following through, the back foot comes up on its toe after a drive, and
    // a pull swivels round with the front foot swinging out to leg.
    const thru = smooth(0.1, 0.7, u) * s.commit;
    const hop = Math.sin(Math.PI * thru);
    const drag = fwd * smooth(0.5, 1, m.k[0]); // the back heel comes up as the stride lands
    const front = [m.at[0][0] - 0.16 * pull * thru, 0.055 + (back ? 0.12 : 0.21) * air[0] + 0.07 * pull * hop, m.at[0][1] + 0.12 * pull * thru];
    const rear = [
      m.at[1][0] + 0.05 * drag + 0.08 * w.drive * fwd * thru,
      0.055 + 0.12 * air[1] + 0.1 * drag + 0.02 * u + 0.03 * sweep + 0.09 * w.drive * fwd * hop,
      Math.min(m.at[1][1] - 0.16 * drag - 0.34 * w.drive * fwd * thru, hip[2] + 0.58 + 0.14 * sweep),
    ];
    // Bend the knees as far as it takes for both feet to be on the ground.
    for (const [x, , z] of [front, rear]) hip[1] = Math.min(hip[1], 0.06 + Math.sqrt(Math.max(0.16, 0.81 - (x - hip[0]) ** 2 - (z - hip[2]) ** 2)));
    // Toes: front one points where the ball is going, back one along the crease.
    const aim = lerp(clamp(s.yaw, -0.5, 0.9), -0.5, pull);
    const toes = [
      V.norm(V.lerp([1, 0, -0.45], [Math.sin(aim) + 0.25, 0, -Math.cos(aim)], Math.max(fwd, 0.7 * pull))),
      V.norm(V.lerp([1, 0, 0.05], [0.55, 0, -0.8], clamp(0.75 * pull + 0.6 * u * s.commit, 0, 1))),
    ];
    const legs = [front, rear].map((ft, j) => {
      const h = V.mad(hip, hipA.r, j ? 0.1 : -0.1);
      const pole = j ? V.add(V.mul(toes[1], 0.7), [0, -1.2 * sweep, -0.5 * fwd]) : V.add(toes[0], [0, 0, -0.4]);
      const n = ik(h, ft, 0.45, 0.455, pole);
      return { h, knee: n.mid, foot: n.end, toe: toes[j], lift: j ? 0.07 * drag : 0, air: j ? 0 : air[0] };
    });
    // The legs stay easier to see than the body while the ball is on its way.
    const la = Math.max(alpha, opts.legAlpha || 0);
    const leg = la < 1 ? { list: 'ghost', alpha: la } : {};
    for (const l of legs) {
      R.limb(l.h, l.knee, 0.09, C.white, { ...opt, taper: 0.8 });
      R.limb(l.knee, l.foot, 0.066, C.white, { ...leg, taper: 0.75 });
      const f = V.mul(l.toe, 0.048);
      R.limb(V.add(l.foot, f), V.add(V.lerp(l.foot, l.knee, 1.02), f), 0.082, C.white, { ...leg, taper: 1.1 });
      R.limb(V.add(l.knee, V.mul(f, 0.7)), V.add(V.lerp(l.knee, l.h, 0.24), V.mul(f, 0.8)), 0.092, C.white, { ...leg, taper: 0.9 });
      const heel = V.add(V.mad(l.foot, l.toe, -0.05), [0, l.lift, 0]);
      const tip = V.add(V.mad(l.foot, l.toe, 0.15), [0, l.air > 0.02 ? 0.05 * l.air : -Math.max(0, l.foot[1] - 0.05), 0]);
      R.limb(heel, tip, 0.047, C.boot, leg);
      // Coloured soles, so the feet show up against the pitch.
      const under = [0, -0.017, 0];
      R.limb(V.add(V.mad(heel, l.toe, -0.012), under), V.add(V.mad(tip, l.toe, 0.012), under), 0.045, C.sole, leg);
    }

    R.limb(V.mad(hip, UP, -0.02), V.lerp(hip, chest, 0.42), 0.142, C.white, opt);
    R.limb(V.lerp(hip, chest, 0.36), chest, 0.142, C.white, { ...opt, taper: 1.14 });
    R.limb(sh[0], sh[1], 0.084, C.white, opt);

    // Front elbow high and leading the bat; back elbow tucked, then thrown through.
    const poles = [
      V.lerp([0.45, 0.35, -0.85], [-0.2, 0.75, -0.7], (1 - s.cross) * Math.max(1 - q, 0) * (1 - 0.4 * up)),
      V.lerp([-0.15, -0.8, 0.35], [0.1, -0.25, 1], q * (1 - 0.3 * s.cross)),
    ];
    if (u) poles[1] = V.lerp(poles[1], [0.8, 0.1, -0.2], up);
    sh.forEach((from, j) => {
      const n = ik(from, hands[j], ARM[0], ARM[1], poles[j]);
      R.limb(from, n.mid, 0.057, C.white, { ...opt, taper: 0.88 });
      R.limb(n.mid, n.end, 0.047, C.skin, { ...opt, taper: 0.82 });
      // Short sleeve.
      R.limb(from, V.lerp(from, n.mid, 0.82), 0.063, C.white, { ...opt, taper: 0.96 });
    });

    if (!opts.handsOnly) {
      R.limb(V.mad(neck, UP, -0.05), V.mad(neck, UP, 0.04), 0.052, C.skin, opt);
      R.ball(head, [0.09, 0.115, 0.098], C.skin, opt);
      const side = V.cross(eyes, UP);
      const shell = alpha < 0.9 ? [0.36, 0.47, 0.38] : C.batCap;
      R.ball(V.add(head, [0, 0.026, 0]), [0.118, 0.122, 0.126], shell, { ...opt, spec: 0.5 });
      R.limb(V.add(V.mad(V.mad(head, eyes, 0.12), side, -0.06), [0, 0.03, 0]), V.add(V.mad(V.mad(head, eyes, 0.12), side, 0.06), [0, 0.03, 0]), 0.02, shell, opt);
      for (const y of [-0.02, -0.055, -0.09]) R.limb(V.add(V.mad(V.mad(head, eyes, 0.125), side, -0.055), [0, y, 0]), V.add(V.mad(V.mad(head, eyes, 0.125), side, 0.055), [0, y, 0]), 0.006, C.dark, opt);
    }

    // Gloves match the bat: solid, except up in the backlift.
    const ba = opts.batAlpha ?? 1;
    const gl = ba < 1 ? { list: 'ghost', alpha: ba } : {};
    hands.forEach((g, j) => {
      const z = 1 + 0.05 * j;
      R.limb(V.mad(g, pose.W, -0.028), V.mad(g, pose.W, 0.028), 0.04 * z, C.glove, gl);
      for (let i = 0; i < 3; i++) {
        const f = V.mad(g, pose.L, (i - 1) * 0.027);
        R.limb(V.mad(V.mad(f, pose.W, -0.03), pose.N, 0.03), V.mad(V.mad(f, pose.W, 0.032), pose.N, 0.034), 0.0155 * z, i === 1 ? [0.1, 0.32, 0.22] : C.glove, gl);
      }
    });
    return { sh, hands, chest, hip, head, legs };
  };

  // ---- celebrations -----------------------------------------------------------
  // A fifty: the bat goes up. A hundred: the helmet comes off first, then both go
  // up. The back of the bat faces you, so everyone sees the sponsors.
  CK.SALUTE = { bat: 3.2, helmet: 4.8 }; // seconds

  CK.drawSalute = function (R, bat, kind, t, pos) {
    const off = kind === 'helmet';
    const face = 0.32 * Math.sin(t * 0.9 - 0.5);
    const { f, r } = axes(face);
    const at = (fx, up, rx) => [pos[0] + f[0] * fx + r[0] * rx, up, pos[1] + f[2] * fx + r[2] * rx];
    // The bat: hanging by the leg, then up high, with a little pump of the arm.
    const go = off ? 1.5 : 0.35;
    const up = smooth(go, go + 0.6, t);
    const pump = 0.045 * up * Math.sin((t - go) * 5.5);
    const arc = Math.sin(up * Math.PI) * 0.22;
    const right = V.lerp(at(0.08, 0.86, 0.3), at(0.1, 1.86 + pump, 0.33), up);
    right[0] += f[0] * arc;
    right[2] += f[2] * arc;
    // The other hand goes to the helmet, lifts it clear and holds it up.
    const rest = at(0.06, 0.86, -0.27);
    const head = at(0.05, 1.655, 0);
    const grab = V.add(head, V.add(V.mul(r, -0.13), V.mul(f, 0.05)));
    const clear = V.add(grab, V.add([0, 0.24, 0], V.mul(f, 0.08)));
    const high = at(0.1, 1.84 - pump, -0.4);
    let left = V.lerp(rest, at(0.1, 1.02, -0.3), up);
    if (off) {
      left = V.lerp(rest, grab, smooth(0.15, 0.6, t));
      left = V.lerp(left, clear, smooth(0.75, 1.15, t));
      left = V.lerp(left, high, smooth(1.25, 1.85, t));
    }
    const bare = off && t > 0.75;
    const side = (s, y, z) => V.add(V.mul(r, s), V.add([0, y, 0], V.mul(f, z)));
    const body = person(R, {
      pos, face, hands: [left, right], gloves: C.glove, pads: true, sleeves: false, lean: -0.05 * up,
      elbow: [side(-0.8, -0.5, -0.1), side(0.8, -0.5, -0.1)], col: { pants: C.white, hat: null },
    });
    const lid = bare ? V.add(left, V.sub(body.head, grab)) : body.head;
    if (bare) R.ball(V.add(V.mad(body.head, f, -0.014), [0, 0.034, 0]), [0.1, 0.098, 0.105], C.hair);
    const rim = (y, z, w) => [V.add(lid, side(-w, y, z)), V.add(lid, side(w, y, z))];
    R.ball(V.add(lid, [0, 0.026, 0]), [0.118, 0.122, 0.126], C.batCap, { spec: 0.5 });
    R.limb(...rim(0.03, 0.12, 0.06), 0.02, C.batCap);
    for (const y of [-0.02, -0.055, -0.09]) R.limb(...rim(y, 0.125, 0.055), 0.006, C.dark);

    // Swing the bat round the outside, from toe down to toe up.
    const a = up * Math.PI * 0.95;
    const L = V.norm(V.add([0, -Math.cos(a), 0], V.add(V.mul(r, Math.sin(a)), V.mul(f, 0.16 * (1 - up)))));
    const N = V.norm(V.mad(V.mul(f, -1), L, V.dot(f, L)));
    const S = V.mad(V.mad(right, L, 0.15 + 0.57 - bat.toe), N, 0.05);
    CK.drawBat(R, bat, { S, L, N, W: V.cross(L, N) });
  };

  // ---- furniture --------------------------------------------------------------
  CK.drawStumps = function (R, z, broken) {
    const t = broken ? broken.t : 0;
    [-1, 0, 1].forEach((s) => {
      const x = s * 0.0955;
      let tip = [x, 0.711, z];
      let foot = [x, 0.01, z];
      if (broken) {
        const hit = Math.exp(-Math.abs(x - broken.x) * 9);
        const a = clamp(t * 5.5, 0, 1) * hit * 1.25;
        const fly = hit > 0.72 ? clamp(t, 0, 0.8) : 0;
        foot = [x + s * fly * 0.5, 0.01 + Math.max(0, fly * 2.6 - fly * fly * 3.4), z + broken.dir * fly * 3.2];
        tip = [foot[0] + s * Math.sin(a) * 0.12, foot[1] + 0.7 * Math.cos(a), foot[2] + broken.dir * 0.7 * Math.sin(a)];
      }
      R.limb(foot, tip, 0.0185, C.wood, { spec: 0.15 });
    });
    [-1, 1].forEach((s) => {
      let c = [s * 0.048, 0.73, z];
      let ang = 0;
      if (broken) {
        const h = 2.6 * t - 4.9 * t * t;
        c = [c[0] + s * t * 1.3, Math.max(0.02, 0.73 + h), z + broken.dir * Math.min(t, 0.9) * 3.4];
        ang = Math.min(t, 0.8) * 19 * s;
      }
      const d = [Math.cos(ang) * 0.05, Math.sin(ang) * 0.05, 0];
      R.limb(V.sub(c, d), V.add(c, d), 0.0125, C.wood);
    });
  };

  CK.drawBall = function (R, p, seamAxis, minR) {
    const r = Math.max(P.BALL_R, minR || 0);
    R.ball(p, r, C.red, { spec: 0.75, glow: 0.12 });
    const y = V.norm(seamAxis);
    const x = V.norm(V.cross(y, Math.abs(y[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const z = V.cross(x, y);
    R.add('cyl', M4.basis(V.mul(x, r * 1.02), V.mul(y, r * 0.2), V.mul(z, r * 1.02), V.mad(p, y, -r * 0.1)), [0.93, 0.88, 0.78], { list: 'plain' });
  };

  // Sightscreens and trees: queued once, as part of the scenery.
  CK.drawSurrounds = function (R) {
    const z = P.BOUND.z - P.BOUND.b * 1.1;
    R.block([0, 3.9, z], [17, 6.8, 0.3], [0.985, 0.985, 0.97], { list: 'scene', glow: 0.22 });
    for (const x of [-7.4, 0, 7.4]) R.block([x, 0.3, z], [0.4, 0.6, 1.6], C.dark, { list: 'scene' });
    const back = P.BOUND.z + P.BOUND.b * 1.09;
    R.block([0, 3.9, back], [17, 6.8, 0.3], [0.985, 0.985, 0.97], { list: 'scene', glow: 0.22 });
    // Trees above the grass bank.
    for (let i = 0; i < 15; i++) {
      const a = (-34 - i * 5.1) * CK.DEG;
      const k = 1.5 + 0.09 * Math.sin(i * 12.9);
      const p = [Math.sin(a) * P.BOUND.a * k, 0, P.BOUND.z - Math.cos(a) * P.BOUND.b * k];
      const h = 13 + 4 * Math.sin(i * 7.3);
      const c = [0.17 + 0.05 * Math.sin(i * 3.1), 0.33 + 0.05 * Math.sin(i * 5.7), 0.15];
      R.limb([p[0], 3, p[2]], [p[0], h * 0.7, p[2]], 0.45, [0.3, 0.23, 0.17], { list: 'scene' });
      for (let j = 0; j < 5; j++) {
        const q = [p[0] + 3 * Math.sin(j * 2.4 + i), h * 0.72 + 2.1 * Math.cos(j * 1.9 + i), p[2] + 3 * Math.cos(j * 2.4 + i)];
        R.ball(q, [3.5, 3 + 0.5 * Math.sin(j + i), 3.5], c, { list: 'scene' });
      }
    }
  };

  const noop = () => {};
  const NULL_R = { limb: noop, ball: noop, add: noop, block: noop };
  CK.releasePoint = (b) => CK.drawBowler(NULL_R, b, 0);

  CK.person = person;
})(window);
