// The bat. There are no shot buttons: the mouse carries the sweet spot around a
// plane in front of the batter and the shot is whatever the bat was doing when
// it met the ball.
//
//   where the bat is        -> middle, edge or miss
//   how fast it is moving   -> power (a still bat is a defensive block)
//   which way it is moving  -> off side / leg side
//   did it come from below  -> in the air (you got under it), otherwise along the ground
//   when it gets there      -> early drags it to leg and up, late slices it to off
//
// How the bat looks on the way there and afterwards is in strokes.js.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp, lerp, smooth, ease, DEG, V } = CK;
  const P = CK.P;

  // Forgiveness per level. `width` scales the blade (and is drawn that way).
  // `front` and `back` are how far down the pitch / past the body, in metres, a
  // swing still connects: meeting it early or late changes where the ball goes.
  // `reach` is how far outside the blade a near miss still counts as a touch,
  // `lag` how old (s) the picture of the ball you swung at may be, and `hold` how
  // long (s) the ball stays on the bat while a flick that has begun gets going.
  // `lead` (0-1) is how far an early swing may be aimed at where the ball is going
  // to be rather than where it still is. `power` makes a
  // gentle flick count for more bat speed.
  CK.LEVELS = {
    backyard: { name: 'Backyard', pace: 0.46, width: 1.8, front: 1.5, back: 1.0, reach: 0.06, lag: 0.06, hold: 0.07, catching: 0.25, move: 0.15, gentle: true, adapts: true, power: 1.6, lead: 1 },
    village: { name: 'Village', pace: 0.6, width: 1.55, front: 1.15, back: 0.85, reach: 0.035, lag: 0.05, hold: 0.055, catching: 0.72, move: 0.5, adapts: true, power: 1.35, lead: 0.85 },
    club: { name: 'Club', pace: 0.74, width: 1.3, front: 0.75, back: 0.6, reach: 0.015, lag: 0.035, hold: 0.04, catching: 0.85, move: 0.75, power: 1.15, lead: 0.6 },
    state: { name: 'First-class', pace: 0.88, width: 1.12, front: 0.5, back: 0.42, reach: 0.005, lag: 0.02, hold: 0.025, catching: 0.95, move: 0.95, power: 1.05, lead: 0.35 },
    test: { name: 'Test', pace: 1, width: 1, front: 0.32, back: 0.3, reach: 0, lag: 0.012, hold: 0.015, catching: 1, move: 1, power: 1, lead: 0.2 },
  };

  const HALF_W = 0.054;
  const TOE = 0.17; // sweet spot to toe
  const SHOULDER = 0.4; // sweet spot to where the blade ends
  const HANDS = 0.56; // sweet spot to the hands

  class Bat {
    constructor(level) {
      this.level = level;
      this.hw = HALF_W * level.width;
      this.toe = TOE;
      this.handsAt = HANDS;
      this.x = 0.05;
      this.y = 0.3;
      this.foot = 0; // -1 back foot .. +1 front foot
      this.footTarget = 0;
      this.side = 0; // shuffle across the crease, metres
      this.eye = [0.25, 1.78, 3.5]; // where the player is looking from
      this.reset();
    }

    reset() {
      this.vx = this.vy = 0;
      this.mx = this.my = 0;
      this.energy = 0;
      this.dirX = 0;
      this.dirY = 0;
      this.theta = 0;
      this.travel = 0;
      this.low = this.y;
      this.best = null;
      this.done = false;
      this.recent = [];
      this.trace = [];
      this.seen = null;
      this.ready = 0;
      this.follow = null;
      this.aim = { x: 0.1, y: 0.45, ttc: null };
      this.stroke = { cross: 0, leg: 0.5, low: 0, loft: 0, commit: 0, yaw: 0, lean: 0, lift: 0, past: 0 };
    }

    // Watch a delivery from the hand, so the bat comes down to the height the ball
    // will be. This shapes the swing only: the mouse still has to find the ball.
    watch(ball, t) {
      const b = CK.cloneBall(ball);
      this.seen = [];
      for (let k = 0; b.p[2] < 1.3 && k < 3; k += 0.004) {
        CK.stepDelivery(b, 0.004);
        if (b.p[2] > -2.6) this.seen.push([b.p[2], b.p[0], b.p[1], t + k + 0.004]);
      }
    }

    // Where and when the ball reaches the plane it will be played in.
    aimPoint(t) {
      if (!this.seen || !this.seen.length) return { x: this.bodyX + 0.42, y: 0.45, ttc: null };
      const z = this.planeZ;
      // The plane only shifts a little between calls, so search from the last hit.
      const path = this.seen;
      let i = clamp(this.seenAt || 0, 0, path.length - 1);
      while (i > 0 && path[i - 1][0] >= z) i--;
      while (i < path.length - 1 && path[i][0] < z) i++;
      this.seenAt = i;
      const p = path[i];
      return { x: p[1], y: p[2], ttc: p[3] - t };
    }

    get bodyX() {
      return this.side - 0.33;
    }

    // The plane the ball is met in. A front-foot stride takes it down the pitch.
    get planeZ() {
      return CK.planeAt(this.foot);
    }

    reach(x, y) {
      const bx = this.bodyX;
      return [clamp(x, bx - 0.75, bx + 1.5), clamp(y, 0.05, 2.1)];
    }

    step(dt, tx, ty, t) {
      [tx, ty] = this.reach(tx, ty);
      const rvx = (tx - this.x) / dt;
      const rvy = (ty - this.y) / dt;
      this.x = tx;
      this.y = ty;
      const k = ease(dt, 0.022);
      this.vx += (rvx - this.vx) * k;
      this.vy += (rvy - this.vy) * k;
      const s = Math.hypot(this.vx, this.vy);

      // Bat speed builds quickly and carries through, like a real swing.
      if (s > this.energy) this.energy += (s - this.energy) * ease(dt, 0.012);
      else this.energy *= Math.exp(-dt / 0.1);
      // Swing direction, weighted by speed so a slow drift before the flick
      // doesn't bend the shot. If the mouse is turning round at contact the
      // direction shrinks towards zero and the ball just goes back straight.
      const m = ease(dt, 0.028);
      this.mx += (rvx - this.mx) * m;
      this.my += (rvy - this.my) * m;
      const size = Math.max(Math.hypot(this.mx, this.my), 0.55 * this.energy, 0.5);
      this.dirX = this.mx / size;
      this.dirY = this.my / size;
      if (s > 0.5) this.travel = Math.min(1.4, this.travel + s * dt);
      else this.travel *= Math.exp(-dt / 0.25);

      // Where the present upward movement began.
      if (this.vy < 0.25) this.low = this.y;

      this.foot += (this.footTarget - this.foot) * ease(dt, 0.075);

      this.shape(dt, t);
      this.trace.push([t, this.x, this.y, this.energy]);
      if (this.trace.length > 1200) this.trace.splice(0, 400);
    }

    // 0 = swinging from the line of the ball or above, 1 = right underneath it.
    get under() {
      return smooth(0.2, 0.42, this.y - this.low);
    }

    // Work out which stroke is being played and how far through it the bat is.
    shape(dt, t) {
      const s = this.stroke;
      const a = (this.aim = this.aimPoint(t));
      const commit = smooth(0.8, 3, this.energy);
      if (this.follow) {
        this.follow.t += dt;
        return;
      }
      const to = (key, v, tau) => (s[key] += (v - s[key]) * ease(dt, tau));

      // Vertical swings keep a straight bat. Sideways swings at a ball with some
      // height go cross-bat: cut to off, pull to leg, sweep if it is low.
      const hz = lerp(0.12, Math.abs(this.dirX), commit);
      const sweep = 0.35 * smooth(0.9, 0.98, -this.dirX) * commit * smooth(0, 0.5, this.foot);
      to('cross', smooth(0.55, 0.9, a.y + sweep + (hz - 0.5) * (hz > 0.5 ? 0.7 : 1.2)), 0.026);
      if (commit > 0.2) to('leg', smooth(0.2, -0.2, this.dirX), 0.026);
      to('low', smooth(0.62, 0.42, a.y), 0.05);
      to('commit', commit, 0.018);
      to('loft', commit * Math.max(0, this.dirY) * this.under, 0.026);
      const reachX = this.x - this.bodyX - 0.36;
      to('yaw', lerp(clamp(reachX * 0.45, -0.35, 0.35), 57 * DEG * this.dirX, commit), 0.03);
      to('lean', clamp((this.x - this.bodyX - 0.38) * 0.6, -0.3, 0.55), 0.022);

      // How far back the bat is. Lifting the mouse is the backlift; swinging
      // brings it down as the sweet spot closes on the ball. Left alone, the bat
      // is just held back a touch, face to the ball, ready to block.
      const size = Math.hypot(this.dirX, this.dirY);
      const gap = size > 0.15 ? ((a.x - this.x) * this.dirX + (a.y - this.y) * this.dirY) / size : 0;
      // Holding the mouse away from the line, before the ball gets there, keeps it up.
      const off = Math.hypot(this.x - a.x, this.y - a.y);
      const raised = a.ttc === null ? smooth(0.05, 0.8, this.y - a.y) : smooth(0.16, 0.42, off) * smooth(-0.7, -0.4, a.ttc);
      // Moving away from the ball while it is still well off is the backlift, however
      // quick; only near the ball does the same movement mean a shot.
      const up = smooth(0.3, 0.8, this.dirY);
      const early = a.ttc === null ? 1 : smooth(lerp(0.2, 0.12, up), lerp(0.32, 0.24, up), a.ttc);
      const away = early * smooth(0, 0.35, -gap) * (1 - smooth(0.3, 0.8, -this.dirY));
      const waiting = 0.2 * (a.ttc === null ? this.ready : smooth(0.03, 0.22, a.ttc));
      to('lift', Math.max(lerp(raised, smooth(0, 0.62, gap), commit), raised * early * (1 - smooth(0.3, 0.8, -this.dirY)), away, waiting * (1 - commit)), 0.024);
      to('past', commit * smooth(0, 0.45, -gap) * (1 - early), 0.03);

      // 0 = blade hanging straight down, 90 degrees = level, pointing to off.
      this.theta = lerp(s.lean, 84 * DEG, s.cross);

      // Swung and missed: the bat carries on through.
      if (this.done && !this.follow && commit > 0.6 && gap < 0.04) this.carryThrough([this.x, this.y, this.planeZ]);
    }

    // Momentum takes over: finish the stroke from where it met the ball.
    carryThrough(at) {
      const s = this.stroke;
      s.lift = s.past = 0;
      const pose = CK.batPose(this, [this.x, this.y, 9], 1);
      const S = at;
      this.follow = {
        t: 0,
        S, L: pose.L,
        H: V.mad(S, pose.L, -HANDS),
        stroke: { ...s },
        // A firm push is checked at shoulder height; a full swing goes over the shoulder.
        end: lerp(0.42, 1, smooth(3.2, 7.2, this.energy)),
        T: lerp(0.5, 0.4, smooth(3, 8, this.energy)),
      };
    }

    // Offsets of a point from the sweet spot: u across the blade (+ = outside
    // edge), v along it (+ = towards the toe).
    offset(px, py) {
      const dx = px - this.x;
      const dy = py - this.y;
      const c = Math.cos(this.theta);
      const s = Math.sin(this.theta);
      return [dx * c + dy * s, dx * s - dy * c];
    }

    // The ball where the player sees it: carried along the line of sight on to the
    // plane the mouse moves in. If the bat is over the ball on screen, it is on it.
    inView(p) {
      const e = this.eye;
      const k = (this.planeZ - e[2]) / Math.min(-0.3, p[2] - e[2]);
      return [e[0] + (p[0] - e[0]) * k, e[1] + (p[1] - e[1]) * k, this.planeZ];
    }

    // The ball is on the bat and about to come off it.
    get touch() {
      return !this.done && this.best && this.best.hit ? this.best : null;
    }

    // Call every physics step while the ball is live. Finds the moment the bat
    // passes closest to the ball while it is within reach, and plays from there.
    track(ball, t) {
      if (this.done) return null;
      const L = this.level;
      const seen = this.inView(ball.p);
      this.recent.push([t, seen]);
      while (this.recent[0][0] < t - L.lag) this.recent.shift();
      const off = ball.p[2] - this.planeZ;
      const tau = off / (off < 0 ? L.front : L.back);
      if (tau < -1) return null;
      const gone = tau > 1 || ball.p[2] > 0.95;

      // A bat at rest waits for the ball to reach it, leaving time to swing.
      if (!gone && (this.energy > 1.6 || tau >= 0)) {
        const w = this.hw + P.BALL_R * 0.95;
        let c = null;
        const spots = [0, 1, 2, 3].map((i) => this.recent[Math.round(((this.recent.length - 1) * i) / 3)][1]);
        if (tau < 0) for (const f of [0.33, 0.67, 1]) spots.push(V.lerp(seen, [this.aim.x, this.aim.y, this.planeZ], f * L.lead));
        for (const q of spots) {
          const [u, v] = this.offset(q[0], q[1]);
          const hit = Math.abs(u) <= w + L.reach && v > -(HANDS + 0.08) && v < TOE + P.BALL_R + L.reach;
          const score = (u / this.hw) ** 2 + (v / 0.26) ** 2 + 0.3 * tau * tau;
          if (!c || (hit && !c.hit) || (hit === c.hit && score < c.score)) c = { u, v, hit, score };
        }
        const b = this.best;
        if (!b || (c.hit && !b.hit) || (c.hit === b.hit && c.score < b.score)) {
          // Near misses are drawn in on to the blade: an edge rather than fresh air.
          const near = w / (w + L.reach);
          this.best = {
            ...c, tau, t,
            u: c.u * near,
            v: c.v > 0 ? c.v * near : c.v,
            p: V.lerp(ball.p, seen, 0.6),
            vel: ball.v.slice(),
            energy: this.energy,
            dirX: this.dirX,
            dirY: this.dirY,
            under: this.under,
            theta: this.theta,
            x: this.x,
            y: this.y,
            z: lerp(ball.p[2], this.planeZ, 0.6),
            foot: this.foot,
            stroke: { ...this.stroke },
          };
        }
      }

      const b = this.best;
      if (!b || !b.hit) {
        if (gone) this.done = true;
        return null;
      }
      // The whole flick counts, not just the instant of the touch.
      if (this.energy > b.energy) {
        b.energy = this.energy;
        b.dirX = this.dirX;
        b.dirY = this.dirY;
        b.stroke = { ...this.stroke, loft: b.stroke.loft };
      }
      const held = t - b.t;
      const spent = b.energy > 1.6 && this.energy < 0.97 * b.energy;
      if (held < L.hold && !(spent && held > 0.008)) return null;
      this.done = true;
      return this.contact(b);
    }

    // Turn a contact into the ball's velocity off the bat.
    contact(c) {
      const rnd = this.rnd || Math.random;
      // Help for a gentle flick; a full swing gets nothing extra.
      const energy = Math.max(c.energy, Math.min(5, c.energy * this.level.power));
      const commit = smooth(0.9, 3.2, energy);
      const gx = c.dirX;
      const gy = c.dirY;

      // Face of the bat: yaw towards off (+) or leg (-), and loft.
      const reachX = c.x - this.bodyX - 0.36;
      let yaw = lerp(clamp(reachX * 0.45, -0.35, 0.35), 57 * DEG * gx, commit);
      let loft = lerp(-13 * DEG, (-3 + (gy > 0 ? lerp(-6, 29, c.under ?? 1) * gy : 9 * gy)) * DEG, commit);
      yaw += commit * 22 * DEG * c.tau;
      loft -= commit * 12 * DEG * c.tau;
      const face = [Math.sin(yaw) * Math.cos(loft), Math.sin(loft), -Math.cos(yaw) * Math.cos(loft)];

      // How cleanly it was struck.
      const across = c.u / this.hw;
      const along = Math.exp(-((c.v / 0.2) ** 2));
      const middle = clamp(1 - 0.55 * across * across, 0, 1) * (0.35 + 0.65 * along);

      // Past the face the contact normal rolls round the edge.
      const side = [Math.cos(c.theta), Math.sin(c.theta), 0];
      const sgn = Math.sign(c.u) || 1;
      const over = Math.max(0, Math.abs(c.u) - this.hw * 0.86);
      const roll = Math.asin(clamp(over / (P.BALL_R + this.hw * 0.14), 0, 0.995)) + Math.min(1, Math.abs(across)) * 7 * DEG;
      let n = V.norm(V.mad(V.mul(face, Math.cos(roll)), side, Math.sin(roll) * sgn));

      const glove = c.v < -(SHOULDER + 0.02);
      const footwork = 1 - 0.13 * Math.abs(this.foot - (c.idealFoot ?? this.idealFoot ?? 0));
      const batSpeed = 30 * (1 - Math.exp(-Math.pow(energy / 4.4, 1.35))) * footwork;
      const eA = glove ? 0.02 : 0.05 + 0.2 * middle;

      const vn = Math.max(0, -V.dot(c.vel, n));
      const push = batSpeed * Math.max(0, V.dot(face, n)) * (glove ? 0.15 : 0.5 + 0.5 * middle);
      const tang = V.mad(c.vel, n, vn);
      const grip = lerp(0.6, 0.93, clamp(roll / (Math.PI / 2), 0, 1)) * (glove ? 0.45 : 1);
      const out = V.mad(V.mul(tang, grip), n, eA * vn + (1 + eA) * push);
      if (roll > 25 * DEG || glove) out[1] += (rnd() - 0.27) * 5;

      const ax = Math.abs(across);
      const kind = glove ? 'glove' : ax > 1.02 ? 'edge' : ax > 0.72 ? 'thick' : middle > 0.72 ? 'middle' : 'ok';
      // A block is held; anything with bat speed follows through.
      this.energy = Math.max(this.energy, c.energy);
      if (commit > 0.35) this.carryThrough([c.x, c.y, c.z]);

      return {
        ...c, face, kind, middle, across, commit, batSpeed, out,
        speed: V.len(out),
        edgeSide: sgn,
        p: c.p.slice(),
      };
    }

    // Where the ball arrived versus when the bat got there, in ms (+ = late).
    timing(tBall, px, py) {
      let best = Infinity;
      let at = null;
      let peak = 0;
      for (const [t, x, y, e] of this.trace) {
        if (t < tBall - 0.32 || t > tBall + 0.24) continue;
        peak = Math.max(peak, e);
        const d = Math.hypot(x - px, y - py);
        if (d < best) {
          best = d;
          at = t;
        }
      }
      if (at === null || peak < 2) return { swung: false, miss: best };
      return { swung: true, ms: Math.round((at - tBall) * 1000), miss: best };
    }
  }

  // The plane the ball is met in: a front-foot stride takes it down the pitch,
  // going back gives it longer to arrive.
  CK.planeAt = (foot) => (foot >= 0 ? -0.35 - 0.67 * foot : -0.35 - 0.7 * foot);

  // Which foot a length asks for: full balls forward, short balls back.
  CK.idealFoot = (pitchZ) => 1 - 2 * smooth(4.2, 9.2, -pitchZ);

  // Where the front pad is, for lbw. It goes with the bat on a forward stride.
  CK.padX = (bat) => {
    const home = bat.bodyX + 0.17;
    return bat.foot > 0 ? lerp(home, clamp(bat.x - 0.2, bat.bodyX - 0.15, bat.bodyX + 0.75), 0.7 * bat.foot) : home;
  };

  // Ball that has beaten the bat: does it hit pad or body?
  CK.hitsBody = function (bat, p) {
    const px = CK.padX(bat);
    if (p[1] < 0.66 && Math.abs(p[0] - px) < 0.1 + P.BALL_R * 0.6) return 'pad';
    if (p[1] < 0.66 && Math.abs(p[0] - bat.bodyX - 0.02) < 0.1) return 'pad';
    if (p[1] < 1.72 && p[1] >= 0.66 && Math.abs(p[0] - bat.bodyX - 0.02) < 0.17) return 'body';
    return null;
  };

  // Laws of lbw. `ball` is the ball at the moment it hits the pad.
  CK.lbw = function (ball, playedShot) {
    const pad = P.STUMPS_HALF_W + P.BALL_R;
    const at = CK.deliveryAt(ball, P.STUMPS_Z);
    if (ball.pitched && ball.pitched[0] < -pad) return { out: false, why: 'pitched outside leg' };
    if (ball.p[0] < -pad) return { out: false, why: 'going down leg' };
    if (ball.p[0] > pad && playedShot) return { out: false, why: 'hit him outside the line' };
    if (!at) return { out: false, why: 'not carrying to the stumps' };
    if (at.p[1] > P.STUMPS_H) return { out: false, why: 'going over the top' };
    if (Math.abs(at.p[0]) > P.STUMPS_HALF_W) return { out: false, why: at.p[0] < 0 ? 'missing leg' : 'missing off' };
    return { out: true, why: 'hitting the stumps' };
  };

  CK.Bat = Bat;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
