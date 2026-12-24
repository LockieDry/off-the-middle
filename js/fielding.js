// Field settings and what happens once the ball leaves the bat.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp, lerp, smooth } = CK;

  const F = (name, x, z, close) => ({ name, x, z, close: !!close });
  CK.FIELDS = {
    paceAttack: { label: 'Attacking', at: [F('first slip', 2.1, 15.6, 1), F('second slip', 3.8, 15), F('gully', 9.5, 9), F('point', 28, 1), F('cover', 26, -19), F('mid-off', 10, -33), F('mid-on', -10, -33), F('midwicket', -26, -16), F('fine leg', -26, 47)] },
    paceSpread: { label: 'Spread', at: [F('first slip', 2.1, 15.6, 1), F('third man', 24, 51), F('deep point', 57, 2), F('cover', 29, -18), F('mid-off', 12, -39), F('mid-on', -12, -39), F('midwicket', -29, -14), F('deep square leg', -57, 6), F('fine leg', -30, 47)] },
    spinAttack: { label: 'Attacking', at: [F('slip', 1.8, 3.6, 1), F('short leg', -2.1, -1.5, 1), F('point', 28, 1), F('cover', 27, -19), F('mid-off', 10, -34), F('mid-on', -10, -34), F('midwicket', -27, -16), F('square leg', -28, 4), F('deep midwicket', -44, -38)] },
    spinSpread: { label: 'Spread', at: [F('slip', 1.8, 3.6, 1), F('point', 26, 1), F('deep cover', 52, -34), F('cover', 24, -18), F('long-off', 20, -72), F('long-on', -20, -72), F('midwicket', -25, -14), F('deep midwicket', -53, -30), F('deep square leg', -56, 5)] },
  };

  const RUN = 6.2; // m/s, moving to the ball
  const SLOW = 5.2; // in the backyard
  const STRAIGHT = 1.8; // how much wider mid-off and mid-on stand there

  CK.setField = function (bowler, level, spread) {
    const f = CK.FIELDS[(bowler.spin ? 'spin' : 'pace') + (spread ? 'Spread' : 'Attack')];
    const back = bowler.spin ? 1 : 0.45 + 0.55 * level.pace;
    // Backyard rules: nobody round the bat, nobody quick, a big gap straight, and
    // everyone set back so a clean hit is worth a run.
    const wide = level.gentle ? 1.45 : 1;
    const at = level.gentle ? f.at.filter((m) => !m.close && !/slip|gully|deep|third/.test(m.name)) : f.at;
    const men = at.map((m) => ({
      name: m.name,
      x: m.x * wide * (level.gentle && /mid-o/.test(m.name) ? STRAIGHT : 1) * (m.z > 8 && m.x > 0 && m.x < 10 ? 0.5 + 0.5 * back : 1),
      z: m.z > 8 && m.x > 0 && m.x < 10 ? m.z * back : m.z < -5 ? m.z * wide : m.z,
      react: Math.abs(m.x) < 11 && m.z > -5 && m.z < 20 ? 0.12 : 0.3,
    }));
    men.push({ name: 'keeper', x: bowler.spin ? 0.35 : 0.6, z: bowler.spin ? 2.3 : 15.8 * back, react: 0.12, keeper: true });
    men.push({ name: 'bowler', x: 0.9, z: -15.2, react: level.gentle ? 0.8 : 0.42, bowler: true });
    return { label: level.gentle ? 'Backyard' : f.label, men, run: level.gentle ? SLOW : RUN };
  };


  // The best place for this man to catch it: where he has the most time to get set,
  // at a comfortable height if he can choose. `chance` is how likely he is to hold it.
  function catchFor(m, path, level, run) {
    let best = null;
    for (let i = 4; i < path.pts.length; i++) {
      const s = path.pts[i];
      if (s.bounced) break;
      if (s.p[1] > 2.45 || CK.boundaryFrac(s.p[0], s.p[2]) > 0.99) continue;
      const d = Math.hypot(s.p[0] - m.x, s.p[2] - m.z);
      const go = Math.max(0, s.t - m.react);
      const reach = (m.keeper ? 1.45 : 1.15) * clamp(s.t / 0.32, 0.25, 1);
      if (d > go * run + reach) continue;
      const spare = go - Math.max(0, d - 0.8) / run;
      const score = Math.min(spare, 0.4) - 0.12 * Math.abs(s.p[1] - 1.2);
      if (!best || score > best.score) best = { man: m, t: s.t, p: s.p, air: true, speed: s.s, d, spare, score };
    }
    if (!best) return null;
    const set = smooth(-0.15, 0.25, best.spare);
    const quick = clamp((0.62 - best.t) / 0.5, 0, 1);
    let chance = lerp(0.42, 0.985, set) - 0.27 * quick - clamp((best.speed - 27) / 60, 0, 0.25);
    if (best.p[1] < 0.18 || best.p[1] > 2.1) chance -= 0.12;
    // Club fielders spill the hard ones; hardly anyone drops a sitter.
    chance *= 1 - (1 - level.catching) * lerp(0.6, 0.12, set * (1 - quick));
    best.chance = clamp(chance, 0.08, 0.98);
    best.strain = 1 - set;
    return best;
  }

  // Decide who gets to the ball, where and when.
  CK.resolveShot = function (path, field, level, rnd) {
    const run = field.run || RUN;
    if (path.end === 'stumps') return { type: 'playedon', t: path.T, p: path.pts[path.pts.length - 1].p };
    let pick = null;
    for (const m of field.men) {
      for (let i = 4; i < path.pts.length; i += 2) {
        const s = path.pts[i];
        if (pick && s.t >= pick.t) break;
        if (s.p[1] > 2.45) continue;
        const d = Math.hypot(s.p[0] - m.x, s.p[2] - m.z);
        const go = Math.max(0, s.t - m.react);
        const reach = (m.keeper ? 1.45 : 1.15) * clamp(s.t / 0.32, 0.25, 1);
        if (d > go * run + reach) continue;
        if (CK.boundaryFrac(s.p[0], s.p[2]) > 0.99) continue;
        pick = { man: m, t: s.t, p: s.p, air: !s.bounced, speed: s.s, strain: clamp(d / (go * run + reach), 0, 1), d };
        break;
      }
    }
    // In the air, it goes to whoever has the best chance of catching it.
    let taker = null;
    for (const m of field.men) {
      const c = catchFor(m, path, level, run);
      if (c && (!taker || c.chance > taker.chance)) taker = c;
    }
    if (taker) pick = taker;
    // Ball has stopped short of everyone: someone walks in and picks it up.
    if (!pick && path.end === 'stopped') {
      const s = path.pts[path.pts.length - 1];
      for (const m of field.men) {
        const d = Math.hypot(s.p[0] - m.x, s.p[2] - m.z);
        const t = Math.max(path.T, m.react + Math.max(0, d - 1) / run);
        if (!pick || t < pick.t) pick = { man: m, t, p: s.p, air: false, speed: 0, strain: 0.3, d };
      }
    }
    if (!pick) {
      if (path.end === 'four' || path.end === 'six') return { type: path.end, t: path.T, p: path.pts[path.pts.length - 1].p };
      return { type: 'dead', t: path.T, p: path.pts[path.pts.length - 1].p };
    }
    let extra = 0;
    if (pick.air) {
      if (rnd() < (pick.chance || 0)) return { type: 'caught', ...pick };
      extra = 1.1;
    } else if (rnd() < 0.025) {
      extra = 1;
      pick.fumble = true;
    }
    const pickup = 0.5 + 0.65 * pick.strain + extra;
    const far = Math.hypot(pick.p[0], pick.p[2] + 18.9);
    const near = Math.hypot(pick.p[0], pick.p[2] - 1.2);
    const toBowler = far < near;
    const back = pick.t + pickup + Math.min(far, near) / 27 + 0.2;
    return { type: 'fielded', ...pick, dropped: pick.air, pickup, toBowler, back };
  };

  CK.RUN_FIRST = 2.95; // the non-striker is backing up
  CK.RUN_NEXT = 2.85;
  CK.safeRuns = function (back) {
    let t = back - 0.4;
    let n = 0;
    while (n < 3 && t > (n ? CK.RUN_NEXT : CK.RUN_FIRST)) {
      t -= n ? CK.RUN_NEXT : CK.RUN_FIRST;
      n++;
    }
    return n;
  };

  // Name the part of the ground a ball went to.
  CK.regionName = function (x, z) {
    const a = (Math.atan2(x, -z) * 180) / Math.PI; // 0 straight, + off, - leg
    const abs = Math.abs(a);
    if (abs < 9) return 'straight back past the bowler';
    if (a > 0) return a < 28 ? 'through mid-off' : a < 62 ? 'through the covers' : a < 82 ? 'through extra cover' : a < 104 ? 'square through point' : a < 145 ? 'past gully' : 'fine, past the slips';
    return abs < 28 ? 'through mid-on' : abs < 75 ? 'through midwicket' : abs < 108 ? 'square on the leg side' : abs < 145 ? 'behind square leg' : 'down to fine leg';
  };

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
