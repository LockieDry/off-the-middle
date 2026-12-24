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

  // Pick a delivery. `state` = { level, over, ballsFaced, rnd }.
  CK.planDelivery = function (bowler, state) {
    const { level, rnd } = state;
    const age = clamp(1 - (state.over || 0) / 70, 0.4, 1);
    const kph = rnd.range(bowler.pace[0], bowler.pace[1]) * level.pace;
    // Slower bowling at lower levels eases spinners less than quicks.
    const speed = (bowler.spin ? kph / Math.sqrt(level.pace) : kph) / 3.6;
    const spec = { rel: state.rel || [bowler.relX, bowler.relY, -17.35], speed, curve: 0, dip: 0, turn: 0 };
    const err = rnd.gauss;
    let label;

    if (bowler.spin) {
      const wrong = rnd() < (bowler.wrong || 0);
      const s = bowler.spin * (wrong ? -1 : 1);
      spec.turn = s * bowler.turn * DEG * level.move * rnd.range(0.55, 1.35);
      spec.curve = -s * bowler.drift * level.move * rnd.range(0.4, 1.2);
      spec.dip = bowler.dip * rnd.range(0.6, 1.2);
      spec.eb = 0.62;
      spec.mu = 0.2;
      const r = rnd();
      // One in five is dragged down: rock back and cut or pull it.
      const short = r > 0.8;
      spec.lenZ = (r < 0.16 ? -1.6 : short ? -7.2 : -3.1) + err() * 0.45;
      spec.lineX = (r < 0.16 ? 0.12 : short ? (rnd() < 0.5 ? 0.45 : 0.05) : bowler.spin < 0 ? 0.1 : 0.2) + err() * 0.14;
      label = wrong ? 'googly' : bowler.spin < 0 ? 'off-break' : 'leg-break';
    } else {
      const inward = rnd() < bowler.inswing;
      // Inswing to a right-hander moves off -> leg (-x).
      spec.curve = (inward ? -1 : 1) * bowler.swing * age * level.move * rnd.range(0.3, 1.15);
      spec.turn = err() * bowler.seam * DEG * level.move;
      spec.eb = 0.55 + err() * 0.02;
      const r = rnd();
      if (r < bowler.bouncer) {
        spec.lenZ = -9.6 + err() * 0.6;
        spec.lineX = 0.02 + err() * 0.16;
        label = 'bouncer';
      } else if (r < bowler.bouncer + bowler.yorker) {
        spec.lenZ = -0.5 + err() * 0.5;
        spec.lineX = 0.04 + err() * 0.1;
        spec.speed *= 1.01;
        label = 'yorker';
      } else if (r < bowler.bouncer + bowler.yorker + 0.2) {
        // Back of a length: with width it is there to cut, at the body to pull.
        spec.lenZ = -7.9 + err() * 0.5;
        spec.lineX = (rnd() < 0.55 ? 0.46 : 0.02) + err() * 0.1;
        spec.curve *= 0.4;
        label = 'short ball';
      } else {
        const full = rnd() < 0.3;
        spec.lenZ = (full ? -3.2 : -5.9) + err() * (full ? 0.55 : 0.9);
        const plan = rnd();
        spec.lineX = (inward ? 0.1 : plan < 0.65 ? 0.26 : plan < 0.85 ? 0.08 : 0.5) + err() * 0.11;
        label = Math.abs(spec.curve) > 0.13 ? (inward ? 'inswinger' : 'outswinger') : 'seamer';
      }
      // The ball climbs less from slower bowling, so lift it a touch.
      spec.eb += (1 - level.pace) * 0.16;
    }
    if (level.gentle) {
      // Pitched up on off stump: something to hit every ball.
      const short = rnd() < 0.28;
      spec.lenZ = (short ? -8 : -4.3) + err() * 0.5;
      spec.lineX = (short ? (rnd() < 0.5 ? 0.42 : 0.02) : 0.14) + err() * 0.09;
      if (short) label = bowler.spin ? 'long hop' : 'short ball';
      else if (!bowler.spin) label = 'seamer';
    }
    spec.lineX = clamp(spec.lineX, -0.3, 0.85);
    const ball = CK.aimDelivery(spec);
    ball.kph = Math.round(speed * 3.6);
    ball.label = label;
    ball.lenZ = spec.lenZ;
    return ball;
  };

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
