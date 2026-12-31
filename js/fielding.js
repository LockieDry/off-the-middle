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
  const NEXT = 26; // degrees between two men the captain has sent somewhere: long-off and deep cover
  const STUMBLE = 2.2; // m/s, a bowler in his follow-through
  const APART = 14; // metres between any two men in the outfield
  const STRAIGHT = 1.8; // how much wider mid-off and mid-on stand there

  CK.setField = function (bowler, level, spread, plan) {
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
    if (plan) applyPlan(men, plan, bowler, level);
    men.push({ name: 'keeper', x: bowler.spin ? 0.35 : 0.6, z: bowler.spin ? 2.3 : 15.8 * back, react: 0.12, keeper: true });
    men.push({ name: 'bowler', x: bowler.relX + bowler.arm * 0.8, z: bowler.spin ? -16.9 : -15.6, react: level.gentle ? 0.8 : 0.42, bowler: true });
    return { label: level.gentle ? 'Backyard' : f.label, men, run: level.gentle ? SLOW : RUN };
  };

  // ---- the captain ------------------------------------------------------------
  // Watches where the runs come from and shifts a man or so an over: a favourite
  // shot gets someone in the way of it, on the rope if it is going for four or in
  // the air; a batter who only blocks gets men round the bat.
  const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const place = (a, r) => [Math.sin((a * Math.PI) / 180) * r, -Math.cos((a * Math.PI) / 180) * r];
  const angle = (m) => (Math.atan2(m.x, -m.z) * 180) / Math.PI;
  const rope = (a) => {
    let r = 20;
    while (r < 95 && CK.boundaryFrac(...place(a, r + 1)) < 0.9) r++;
    return r;
  };

  CK.newPlan = () => ({ spots: [], close: false });

  // `shots`: oldest first, { a: degrees (0 straight, + off), runs, out, soft }.
  CK.captain = function (plan, shots, level) {
    const last = shots.slice(-48);
    const n = last.length;
    // Fours and sixes are remembered longest, whoever was bowling.
    const w = (i) => Math.pow(last[i].runs >= 4 ? 0.975 : 0.94, n - 1 - i);
    const heat = (a) => last.reduce((t, s, i) => t + w(i) * (s.out ? -5 : s.runs) * Math.exp(-((turn(a, s.a) / 16) ** 2)), 0);
    const spots = plan.spots.map((s) => ({ ...s, heat: heat(s.a) })).filter((s) => s.heat > 1.5);
    let hot = null;
    for (const s of last) {
      if (!s.runs) continue;
      const near = last.filter((q) => !q.soft && turn(q.a, s.a) < 20);
      const h = heat(s.a);
      // Leave it alone if the men there are already coping.
      const each = near.reduce((t, q) => t + q.runs, 0) / near.length;
      if (near.filter((q) => q.runs).length < 2 || each < 1.1 || h < 5 || spots.some((q) => turn(q.a, s.a) < NEXT)) continue;
      if (!hot || h > hot.heat) hot = { a: s.a, heat: h };
    }
    if (hot) {
      const most = level.gentle ? 2 : 3;
      if (spots.length >= most) {
        spots.sort((x, y) => y.heat - x.heat);
        if (spots[most - 1].heat < hot.heat) spots.length = most - 1;
      }
      if (spots.length < most) spots.push(hot);
    }
    for (const s of spots) {
      let t = 0, off = 0, far = 0, all = 0;
      last.forEach((q, i) => {
        if (q.soft || turn(q.a, s.a) > 28 || spots.some((p) => p !== s && turn(q.a, p.a) < turn(q.a, s.a))) return;
        all += w(i);
        far += q.runs >= 4 ? w(i) : 0;
        const k = w(i) * q.runs;
        t += k;
        off += k * (((q.a - s.a + 540) % 360) - 180);
      });
      // Shuffle across towards the shot rather than jump to it.
      if (t) s.a += (0.6 * off) / t;
      // Someone on the rope gives away singles, so only if fours are leaking.
      if (all) s.deep = far / all > (s.deep ? 0.12 : 0.28);
    }
    // Two that have drifted together only need one man.
    for (let i = spots.length - 1; i > 0; i--) if (spots.slice(0, i).some((q) => turn(q.a, spots[i].a) < 20)) spots.splice(i, 1);
    const dozen = shots.slice(-12);
    const runs = dozen.reduce((t, s) => t + s.runs, 0);
    const close = !level.gentle && dozen.length >= 10 && (plan.close ? runs < 9 : runs <= 4 && dozen.filter((s) => s.soft).length >= 6);
    return { spots, close };
  };

  // During an over he only reacts to being hurt: `over` is what you have done in it so far.
  // Two scoring shots to the same part of the ground, four or more between them, and a man
  // goes there. Returns the new plan, or null to leave things be. Asked until he moves one.
  CK.midOver = function (plan, over, level) {
    const s = over[over.length - 1];
    if (level.gentle || !s || !s.runs || s.soft || s.out) return null;
    const near = over.filter((q) => q.runs && !q.soft && !q.out && turn(q.a, s.a) < 25);
    if (near.length < 2 || near.reduce((t, q) => t + q.runs, 0) < 4) return null;
    const a = s.a + near.reduce((t, q) => t + (((q.a - s.a + 540) % 360) - 180), 0) / near.length;
    const deep = near.some((q) => q.runs >= 4);
    const spots = plan.spots.map((q) => ({ ...q }));
    const old = spots.find((q) => turn(q.a, a) < NEXT);
    if (old) {
      // Someone is already there on purpose: he only drops back.
      if (old.deep || !deep) return null;
      old.deep = true;
    } else {
      if (spots.length >= 3) return null;
      spots.push({ a: ((a + 540) % 360) - 180, heat: near.length * 2, deep });
    }
    return { ...plan, spots };
  };

  // Send the nearest man to each spot the captain wants covered.
  function applyPlan(men, plan, bowler, level) {
    const moved = new Set();
    const legSide = (x, z) => x < 0 && z > 1.5;
    for (const s of plan.spots) {
      // He is never standing exactly in the way: there is a gap on one side of him.
      const from = men.reduce((p, m) => (Math.hypot(m.x, m.z) > 18 && (!p || turn(angle(m), s.a) < turn(angle(p), s.a)) ? m : p), null);
      const lean = from ? clamp(((angle(from) - s.a + 540) % 360) - 180, -9, 9) : 0;
      const [x, z] = place(s.a + lean, s.deep ? rope(s.a + lean) : level.gentle ? 36 : 27);
      // No more than two behind square on the leg side: that is a no-ball.
      const full = legSide(x, z) && men.filter((m) => legSide(m.x, m.z)).length >= 2;
      let pick = null;
      for (const m of men) {
        if (moved.has(m) || Math.hypot(m.x, m.z) < 18 || (full && !legSide(m.x, m.z))) continue;
        const d = Math.hypot(m.x - x, m.z - z);
        if (!pick || d < pick.d) pick = { m, d };
      }
      // Nobody goes where there would be two of them.
      if (!pick || men.some((m) => m !== pick.m && Math.hypot(m.x, m.z) > 18 && Math.hypot(m.x - x, m.z - z) < APART)) continue;
      moved.add(pick.m);
      Object.assign(pick.m, { x, z, react: 0.3, name: CK.positionName(x, z) });
    }
    if (plan.close) {
      const free = men.filter((m) => !moved.has(m) && Math.hypot(m.x, m.z) > 18 && !/mid-o/.test(m.name));
      const m = free.sort((p, q) => Math.hypot(q.x, q.z) - Math.hypot(p.x, p.z))[0];
      if (m) Object.assign(m, bowler.spin ? { name: 'silly point', x: 2.4, z: -1.7 } : { name: 'short leg', x: -2.6, z: -1.2 }, { react: 0.12, close: true });
    }
  }

  CK.positionName = function (x, z) {
    const a = (Math.atan2(x, -z) * 180) / Math.PI;
    const b = Math.abs(a);
    const deep = CK.boundaryFrac(x, z) > 0.7;
    if (b > 168 && deep) return 'long stop';
    const table = a >= 0
      ? [[32, 'mid-off', 'long-off'], [70, 'cover', 'deep cover'], [108, 'point', 'deep point'], [142, 'backward point', 'deep backward point'], [181, 'short third man', 'third man']]
      : [[32, 'mid-on', 'long-on'], [74, 'midwicket', 'deep midwicket'], [108, 'square leg', 'deep square leg'], [135, 'backward square leg', 'deep backward square leg'], [181, 'short fine leg', 'fine leg']];
    return table.find((t) => b < t[0])[deep ? 2 : 1];
  };

  // What changed, in a few words, for the scoreboard.
  CK.fieldNews = function (was, now) {
    const before = was.map((m) => m.name);
    const fresh = now.filter((m) => !before.includes(m.name)).map((m) => m.name);
    if (!fresh.length) return '';
    return `Field change: ${fresh.length > 2 ? 'several men move' : fresh.join(' and ')}`;
  };

  // How far a man can get in `go` seconds. The bowler is still following through, so for
  // the best part of a second he only covers a couple of metres either side of a firm
  // push. A block comes back slowly enough for him to get down to it.
  const covers = (m, go, run, path) => (m.bowler ? lerp(run, STUMBLE, smooth(11, 15, path.pts[0].s)) * Math.min(go, 0.7) + Math.max(0, go - 0.7) * run : go * run);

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
      if (d > covers(m, go, run, path) + reach) continue;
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
        if (d > covers(m, go, run, path) + reach) continue;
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
