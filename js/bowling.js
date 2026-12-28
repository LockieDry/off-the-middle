// Bowlers: who they are and what they decide to bowl.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { DEG, clamp } = CK;

  // relX is the bowling hand at release. Right-arm over the wicket comes from
  // the batter's off side of the stumps, left-arm over from the leg side.
  CK.BOWLERS = [
    { name: 'Thorne', style: 'Right-arm fast', pace: [139, 148], relX: 0.38, relY: 2.18, swing: 0.28, inswing: 0.25, seam: 0.8, bouncer: 0.16, yorker: 0.08, runUp: 19, arm: 1 },
    { name: 'Maddox', style: 'Right-arm fast-medium', pace: [130, 138], relX: 0.42, relY: 2.12, swing: 0.42, inswing: 0.4, seam: 0.9, bouncer: 0.08, yorker: 0.06, runUp: 17, arm: 1 },
    { name: 'Akers', style: 'Left-arm fast-medium', pace: [131, 140], relX: -0.45, relY: 2.14, swing: 0.4, inswing: 0.7, seam: 0.7, bouncer: 0.1, yorker: 0.1, runUp: 17, arm: -1 },
    { name: 'Pillay', style: 'Off-spin', pace: [80, 91], relX: 0.45, relY: 2.02, spin: -1, turn: 4.2, drift: 0.18, dip: 0.35, runUp: 6, arm: 1 },
    { name: 'Vance', style: 'Leg-spin', pace: [76, 88], relX: 0.35, relY: 2.0, spin: 1, turn: 5.2, drift: 0.2, dip: 0.45, wrong: 0.14, runUp: 6, arm: 1 },
  ];

  // The same bowler to a left-hander. Everything is worked out as for a right-hander,
  // with x towards the off side, and the picture is flipped (`flip` in CK.Camera). So a
  // right-armer comes from the other side here, and an off-break turns away.
  CK.toLeft = (b) => ({ ...b, relX: -b.relX, arm: -b.arm, ...(b.spin && { spin: -b.spin }) });

  CK.lengthName = (z) => {
    const d = CK.P.STUMPS_Z - z;
    if (d < 1.6) return 'full toss';
    if (d < 2.6) return 'yorker';
    if (d < 5.6) return 'full';
    if (d < 8.2) return 'good length';
    if (d < 10) return 'back of a length';
    return 'short';
  };

  CK.lineName = (x) =>
    x < -0.2 ? 'down leg' : x < -0.05 ? 'leg stump' : x < 0.07 ? 'middle' : x < 0.19 ? 'off stump' : x < 0.5 ? 'outside off' : 'wide of off';

  // ---- working the batter out ---------------------------------------------------
  // `book` is what the bowlers have seen, oldest first: { kind, spin, threat }.
  // How much trouble a ball caused: wickets most, then edges and misses; runs count
  // against bowling it again.
  CK.threat = ({ out, edge, beaten, runs }) => (out ? 5 : edge ? 2 : beaten ? 1.5 : 0) - 0.6 * (runs || 0);

  // Each kind of ball starts from the bowler's usual mix and is nudged up or down.
  // `level.wit` (0-1) is how good the bowlers are at this. Nothing is ever ruled out,
  // so the next ball can't be guessed.
  CK.mix = function (usual, bowler, { level, book, men }) {
    const wit = level.wit || 0;
    const w = { ...usual };
    if (!wit || !book) return w;
    const seen = book.filter((b) => b.spin === !!bowler.spin).slice(-40);
    for (const k in w) {
      let sum = 0;
      let n = 3; // a few balls' worth of doubt
      seen.forEach((b, i) => {
        if (b.kind !== k) return;
        const age = Math.pow(0.95, seen.length - 1 - i);
        sum += age * b.threat;
        n += age;
      });
      w[k] *= clamp(Math.exp((1.4 * wit * sum) / n), 0.45, 2.6);
    }
    const up = (k, by) => { if (w[k]) w[k] *= 1 + by * wit; };
    // The set-up: a bouncer then one at the toes, or a few wide then one at the stumps.
    const [a, b] = book.slice(-2).map((x) => x.kind);
    if (b === 'bouncer') { up('yorker', 1.4); up('full straight', 0.6); }
    if (/off|wide/.test(a) && /off|wide/.test(b)) { up('good straight', 0.8); up('full straight', 0.8); up('yorker', 0.5); }
    // Someone is back on the rope for the cut or the hook: tempt them.
    for (const m of men || []) {
      if (Math.hypot(m.x, m.z) < 45 || Math.abs(m.z) > 32) continue;
      if (m.x > 0) up('short wide', 0.5);
      else { up('short body', 0.4); up('bouncer', 0.4); }
    }
    return w;
  };

  const choose = (w, rnd) => {
    let r = rnd() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const k in w) if ((r -= w[k]) <= 0) return k;
    return Object.keys(w)[0];
  };

  // A Test pitch wears out (CK.crumble in js/math.js). By days 4 and 5 spin turns further, and now and then a ball
  // does something nobody could aim or read: it jags off a crack, rips out of the rough,
  // goes straight on, or keeps low. Check with WEAR=0.9 in test/sim.js.
  const WORN = (CK.WORN = { turn: 0.6, rough: 0.24, seam: 0.2, low: 0.07 });

  // What the pitch does to this ball, on top of what the bowler meant.
  // `fresh` is the chance of a fast ball moving off the grass on a new pitch.
  CK.offPitch = function (ball, spin, late, rnd, fresh = 0, move = 1) {
    const add = (deg) => (ball.turn = (ball.turn || 0) + deg * move * DEG);
    if (spin && rnd() < WORN.rough * late) {
      const way = Math.sign(ball.turn) || 1;
      if (rnd() < 0.65) {
        add(way * rnd.range(2.2, 4.4));
        return 'that ripped';
      }
      ball.turn *= 0.15;
      return 'that went straight on';
    }
    if (!spin && rnd() < WORN.seam * late + fresh) {
      const way = rnd() < 0.5 ? -1 : 1;
      add(way * rnd.range(1.1, 2.4));
      return way < 0 ? 'that jagged in' : 'that jagged away';
    }
    if (rnd() < WORN.low * late) {
      ball.eb *= rnd.range(0.68, 0.82);
      return 'that kept low';
    }
    return '';
  };

  // Pick a delivery. `state` = { level, over, rnd, book, men, wear, pitch, cloud }.
  // `pitch` is one of CK.Conditions.PITCH, `cloud` from 0 to 1.
  CK.planDelivery = function (bowler, state) {
    const { level, rnd } = state;
    const age = clamp(1 - (state.over || 0) / 70, 0.4, 1);
    const on = state.pitch || { seam: 0, turn: 1, bounce: 1, pace: 1 };
    const kph = rnd.range(bowler.pace[0], bowler.pace[1]) * level.pace * on.pace;
    // Slower bowling at lower levels eases spinners less than quicks.
    const speed = (bowler.spin ? kph / Math.sqrt(level.pace) : kph) / 3.6;
    const spec = { rel: state.rel || [bowler.relX, bowler.relY, -17.35], speed, curve: 0, dip: 0, turn: 0 };
    // Bowlers miss their mark, and the ambitious balls go wrong most.
    const stray = level.stray || 1;
    const err = () => rnd.gauss() * (0.6 + 0.4 * stray);
    const late = CK.crumble(state.wear);
    const wrong = (chance) => rnd() < Math.min(0.75, chance * stray);
    let label;
    let kind;

    if (bowler.spin) {
      const googly = rnd() < (bowler.wrong || 0);
      const s = bowler.spin * (googly ? -1 : 1);
      spec.turn = s * bowler.turn * (1 + WORN.turn * late) * on.turn * DEG * level.move * rnd.range(0.55, 1.35);
      spec.curve = -s * bowler.drift * level.move * rnd.range(0.4, 1.2);
      spec.dip = bowler.dip * rnd.range(0.6, 1.2);
      spec.eb = 0.62;
      spec.mu = 0.2;
      // One in five is dragged down: rock back and cut or pull it.
      kind = choose(CK.mix({ full: 0.16, good: 0.64, 'short wide': 0.1, 'short body': 0.1 }, bowler, state), rnd);
      spec.lenZ = { full: -1.6, good: -3.1 }[kind] ?? -7.2;
      spec.lenZ += err() * 0.45;
      spec.lineX = { full: 0.12, good: bowler.spin < 0 ? 0.1 : 0.2, 'short wide': 0.45, 'short body': 0.05 }[kind] + err() * 0.14;
      label = googly ? 'googly' : /^Off/.test(bowler.style) ? 'off-break' : 'leg-break';
    } else {
      const { bouncer, yorker, inswing } = bowler;
      const rest = 0.8 - bouncer - yorker;
      const straight = inswing + (1 - inswing) * 0.2;
      kind = choose(CK.mix({
        bouncer, yorker, 'short wide': 0.11, 'short body': 0.09,
        'full off': rest * 0.3 * (1 - straight), 'full straight': rest * 0.3 * straight,
        'good off': rest * 0.7 * (1 - straight), 'good straight': rest * 0.7 * straight,
      }, bowler, state), rnd);
      // The ones at the stumps are mostly the inswingers; outswing starts wider.
      const inward = rnd() < (/off/.test(kind) ? 0 : /full|good/.test(kind) ? inswing / straight : inswing);
      // Inswing moves off -> leg (-x), whichever hand you bat with.
      spec.curve = (inward ? -1 : 1) * bowler.swing * age * (state.cloud > 0.5 ? 1 + 0.45 * state.cloud : 1) * level.move * rnd.range(0.3, 1.15);
      spec.turn = err() * bowler.seam * DEG * level.move;
      spec.eb = 0.55 + err() * 0.02;
      if (kind === 'bouncer') {
        // Dropped too far up, it only sits up at the hip.
        const poor = wrong(0.18);
        spec.lenZ = (poor ? -8 : -9.6) + err() * 0.6;
        spec.lineX = 0.02 + err() * 0.16;
        label = poor ? 'bouncer that sat up' : 'bouncer';
      } else if (kind === 'yorker') {
        // The hardest ball to land: half a stride out and it is a full toss or a half-volley.
        const poor = wrong(0.42);
        spec.lenZ = poor ? (rnd() < 0.5 ? 1.9 : -2.5) + err() * 0.4 : -0.85 + err() * 0.2;
        spec.lineX = 0.04 + err() * (poor ? 0.17 : 0.1);
        spec.speed *= 1.01;
        label = poor ? 'missed yorker' : 'yorker';
      } else if (/short/.test(kind)) {
        // Back of a length: with width it is there to cut, at the body to pull.
        spec.lenZ = -7.9 + err() * 0.5;
        spec.lineX = (kind === 'short wide' ? 0.46 : 0.02) + err() * 0.1;
        spec.curve *= 0.4;
        label = 'short ball';
      } else {
        const full = /full/.test(kind);
        spec.lenZ = (full ? -3.2 : -5.9) + err() * (full ? 0.55 : 0.9);
        spec.lineX = (/off/.test(kind) ? (rnd() < 0.81 ? 0.26 : 0.5) : inward ? 0.1 : 0.08) + err() * 0.11;
        label = Math.abs(spec.curve) > 0.13 ? (inward ? 'inswinger' : 'outswinger') : 'seamer';
      }
      // The ball climbs less from slower bowling, so lift it a touch.
      spec.eb += (1 - level.pace) * 0.16;
    }
    if (level.gentle) {
      // Pitched up on off stump: something to hit every ball.
      kind = choose(CK.mix({ good: 0.72, 'short wide': 0.14, 'short body': 0.14 }, bowler, state), rnd);
      const short = /short/.test(kind);
      spec.lenZ = (short ? -8 : -4.3) + err() * 0.5;
      spec.lineX = ({ 'short wide': 0.42, 'short body': 0.02 }[kind] ?? 0.14) + err() * 0.09;
      if (short) label = bowler.spin ? 'long hop' : 'short ball';
      else if (!bowler.spin) label = 'seamer';
    }
    spec.eb *= on.bounce;
    spec.lineX = clamp(spec.lineX, -0.3, 0.85);
    const ball = CK.aimDelivery(spec);
    ball.kph = Math.round(speed * 3.6);
    // After aiming, so it really does leave the line it was on. A full toss never lands.
    // The grass goes over the first three days.
    const fresh = on.seam * clamp(1 - (state.wear || 0) / 0.55, 0, 1);
    const did = (late || (fresh && !bowler.spin)) && spec.lenZ < -1.2 ? CK.offPitch(ball, bowler.spin, late, rnd, fresh, level.move) : '';
    ball.label = did ? `${label} ${did}` : label;
    ball.did = did;
    ball.kind = kind;
    ball.lenZ = spec.lenZ;
    return ball;
  };

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
