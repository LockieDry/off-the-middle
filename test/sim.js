// Bats thousands of balls with simulated players of different ability to check
// the game is fair and cricket-like.
//   node test/sim.js                 everything
//   node test/sim.js physics         just the ball and bat tables
//   WEAK=yorker node test/sim.js test swing   someone who can't play one kind of ball
//   AGE=40 node test/sim.js test     an ageing batter
//   WEAR=0.9 node test/sim.js test   a worn Test pitch (0.1 is day 1, 0.9 day 5)
//   PITCH=green CLOUD=1 node test/sim.js test   a kind of pitch from js/conditions.js, under cloud
//   BALLS=8000 node test/sim.js test swing   a bigger sample
//   LEFT=1 node test/sim.js test     a left-hander
//   node test/sim.js test swing      one level and one intent (swing|loft|slog|gap|block|glance|real)
//   FRESH=1 node test/sim.js test real    `real` mixes shots, and hits over the gaps like the best players do.
//                                    FRESH=1: eye in and tiredness don't matter
//                                    WAIT=1: plays himself in before hitting out
//   SWIPE=10 node test/sim.js test loft    a faster flick, as on a phone
//   CAPTAIN=1 node test/sim.js test loft   with a captain who moves the field
//   LEGS=1 node test/sim.js test glance   only glancing what is on the legs
const load = (f) => require('../js/' + f);
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding', 'conditions', 'testmatch'].forEach(load);
const CK = globalThis.CK;
const [argA, argB] = process.argv.slice(2);
const tables = !argA || argA === 'physics';
const levels = !argA ? Object.keys(CK.LEVELS) : argA === 'physics' ? [] : [argA];
const intents = argB ? [argB] : ['swing', 'loft', 'block'];

const PITCH = process.env.PITCH ? CK.Conditions.PITCH[process.env.PITCH] : null;
const WEAR = Math.max(0, (+process.env.WEAR || 0) + (PITCH ? PITCH.wear : 0));

const deg = (r) => ((r * 180) / Math.PI).toFixed(0);

// 1. Deliveries do what a real pitch does.
if (tables) console.log('\nBall height at the stumps by length (Test pace, 140 km/h)');
if (tables) for (const lenZ of [-0.4, -3, -5, -6, -7, -8, -10, -11.5]) {
  const b = CK.aimDelivery({ rel: [0.38, 2.18, -17.35], speed: 140 / 3.6, lenZ, lineX: 0.1, eb: 0.55 });
  const at = CK.deliveryAt(b, 1.22);
  const cr = CK.deliveryAt(b, -0.35);
  console.log(
    `  pitches ${(1.22 - lenZ).toFixed(1)}m from stumps -> at bat ${cr.p[1].toFixed(2)}m, at stumps ${at.p[1].toFixed(2)}m, ` +
      `${(CK.V.len(cr.v) * 3.6).toFixed(0)} km/h, ${(cr.t * 1000).toFixed(0)}ms after release`
  );
}

// 2. A player: reads the ball with some error, then swings a straight-line flick
// through where they think it will be, at the time they think it will arrive.
let plan = CK.newPlan(), shots = [];
function playBall(level, bowler, skill, rnd, intent, book, count, { loose, weary } = { loose: 0, weary: 0 }, wait = false) {
  if (intent === 'real') { const k = rnd() * (wait ? 1.9 : 1); intent = k < (wait ? 0.06 : 0.42) ? 'gap' : k < 0.8 ? 'swing' : 'block'; }
  // What the ball would have done on a good pitch, which is all anyone can read in advance.
  const real = CK.offPitch;
  let meant = null;
  CK.offPitch = (b, ...a) => { meant = { turn: b.turn, eb: b.eb }; return real(b, ...a); };
  const ball = CK.planDelivery(bowler, { level, rnd, over: 10, book, wear: WEAR, pitch: PITCH, cloud: +process.env.CLOUD || 0 });
  count[ball.kind] = (count[ball.kind] || 0) + 1;
  if (ball.kind === process.env.WEAK) skill = { ...skill, line: skill.line * 3, time: skill.time * 2 };
  const bat = new CK.Bat(CK.uneven(level, CK.crumble(WEAR)));
  bat.eye = [0.25, 1.78, 3.5];
  bat.rnd = rnd;
  Object.assign(bat, { loose, weary });
  CK.offPitch = real;
  const field = CK.setField(bowler, level, false, process.env.CAPTAIN ? plan : undefined);
  const ideal = CK.idealFoot(ball.lenZ);
  bat.footTarget = skill.feet ? ideal : 0;
  bat.idealFoot = ideal;
  bat.foot = bat.footTarget;
  bat.watch(ball, 0);
  const at = CK.deliveryAt(ball, bat.planeZ);
  if (!at) return { kind: ball.kind, r: 'left' };
  // There is only time to change the shot part of the way, more against spin.
  // On a worn pitch they still expect a spinner's day-one turn.
  const fair = { ...ball, ...(ball.did && meant) };
  if (process.env.WEAR && bowler.spin) fair.turn /= 1 + CK.WORN.turn * CK.crumble(WEAR);
  const read = process.env.WEAR || PITCH ? CK.deliveryAt(fair, bat.planeZ) || at : at;
  const adjust = bowler.spin ? 0.7 : 0.4;
  const seen = (k) => read.p[k] + (at.p[k] - read.p[k]) * adjust;
  const tx = seen(0) + rnd.gauss() * skill.line;
  const ty = Math.max(0.08, seen(1) + rnd.gauss() * skill.line * 1.2);
  const tt = at.t + (rnd.gauss() * skill.time + (skill.lag || 0)) / 1000;
  let ang, spd;
  if (intent === 'block') { spd = 0.3; ang = 0; }
  else {
    spd = +process.env.SWIPE || 6.5;
    // choose a sensible flick for the ball
    const [px, py] = [at.p[0], at.p[1]];
    if (py > 0.85) ang = px > 0.3 ? -10 : 180 + 10 * rnd();
    else if (px > 0.25) ang = -35;
    else if (px < -0.08) ang = 215;
    else ang = 90 + 20 * rnd.gauss();
    if (intent === 'loft') ang = 80;
    if (intent === 'slog') ang = 45 + 95 * rnd();
    if (intent === 'gap') {
      // Over the widest gap between the men on the rope.
      const deep = field.men.filter((m) => Math.hypot(m.x, m.z) > 45).map((m) => Math.atan2(m.x, -m.z) / CK.DEG);
      let best = 0, room = -1;
      for (let a = -52; a <= 52; a += 4) { const r = Math.min(40, ...deep.map((d) => Math.abs(d - a))) + 6 * rnd(); if (r > room) (room = r), (best = a); }
      ang = Math.acos(best / 57) / CK.DEG;
    }
    if (intent === 'glance' && !(process.env.LEGS && px > 0)) ang = -100 + 10 * rnd.gauss();
    ang *= CK.DEG;
  }
  // Practised players come through on a straight line. A newcomer waits with the
  // mouse where they expect the ball, then flicks, half the time with a backlift.
  // Straight drives start at the ball: from well below it they would go in the air.
  const drive = (intent === 'swing' || intent === 'glance') && Math.sin(ang) > 0.5;
  const lifts = rnd() < 0.5 ? (drive ? 0.15 : 0.35) : 0;
  const pos = (t) => {
    let d = CK.clamp((t - tt) * spd, drive ? -0.15 : -0.8, 0.8);
    if (skill.hand && intent !== 'block') {
      const s = t - tt;
      d = -lifts * CK.smooth(-0.45, -0.25, s) + (lifts + 0.45) * Math.pow(CK.clamp((s + (lifts ? 0.13 : 0.02)) / 0.2, 0, 1), 1.6);
    }
    return [tx + Math.cos(ang) * d, ty + Math.sin(ang) * d];
  };
  let t = 0;
  [bat.x, bat.y] = bat.reach(...pos(0));
  let hit = null;
  let pad = null;
  const b = ball;
  while ((b.p[2] < 1.22 || bat.touch) && t < 3) {
    // Millisecond steps matter around the bat, not while the ball is in flight.
    const dt = b.p[2] < -9 ? 0.004 : 0.001;
    CK.stepDelivery(b, dt);
    t += dt;
    const [x, y] = pos(t);
    bat.step(dt, x, y, t);
    if (!pad) hit = hit || bat.track(b, t);
    if (hit) break;
    if (bat.done && !pad && b.p[2] > bat.planeZ + 0.12) {
      const part = CK.hitsBody(bat, b.p);
      if (part) { pad = part; const l = part === 'pad' && CK.lbw(b, true); return { kind: ball.kind, r: l && l.out ? 'lbw' : 'pad' }; }
    }
  }
  if (!hit) return { kind: ball.kind, r: CK.hitsStumps(b.p[0], b.p[1]) ? 'bowled' : 'missed' };
  const path = CK.simulateHit(hit.p, hit.out);
  const res = CK.resolveShot(path, field, level, rnd);
  const runs = res.type === 'four' ? 4 : res.type === 'six' ? 6 : res.type === 'fielded' ? CK.safeRuns(res.back) : 0;
  return { kind: ball.kind, r: res.type, hit, runs, res };
}

const skills = {
  // Someone playing for the first time: reacts to a picture that is already a
  // little old, misjudges the line by a bat's width or so, and mistimes it.
  newcomer: { line: 0.12, time: 65, lag: 30, feet: true, hand: true },
  novice: { line: 0.075, time: 45, feet: false },
  decent: { line: 0.04, time: 24, feet: true },
  expert: { line: 0.018, time: 11, feet: true },
};
// FINGER=1 node test/sim.js: on a phone, where aim and timing are a third worse.
const finger = !!process.env.FINGER;
if (finger) for (const k in skills) Object.assign(skills[k], { line: skills[k].line * 1.33, time: skills[k].time * 1.33 });
const old = CK.clamp(((+process.env.AGE || 0) - 33) / 10, 0, 1.2); // as CK.Career.fade
const bowlers = process.env.LEFT ? CK.BOWLERS.map(CK.toLeft) : CK.BOWLERS;
const pct = (n, d) => ((100 * n) / d).toFixed(0).padStart(3) + '%';
if (levels.length) for (const intent of intents) {
  console.log(`\nIntent: ${intent}\nlevel     player   middle  edge  miss  out/ball  runs/ball  four  avg   how out`);
  for (const lv of levels)
    for (const sk of Object.keys(skills)) {
      const rnd = CK.rng(7);
      const N = +process.env.BALLS || 2000;
      const edges = {};
      const count = {};
      const book = process.env.DULL ? null : [];
      const c = {};
      const kinds = {};
      const carries = [];
      const early = { n: 0, miss: 0, six: 0, out: 0 };
      let runs = 0, faced = 0, work = 0, most = 0, mine = 0;
      const speeds = [], who = {};
      for (let i = 0; i < N; i++) {
        const o = playBall(CK.aged(finger ? CK.forTouch(CK.LEVELS[lv]) : CK.LEVELS[lv], old), bowlers[i % 5], skills[sk], rnd, intent, book, count, process.env.FRESH ? undefined : CK.seeing(CK.LEVELS[lv], faced, work), !!process.env.WAIT && faced < CK.LEVELS[lv].settle);
        faced++;
        work = CK.TestMatch.toil(work, o.runs || 0);
        mine += o.runs || 0;
        most = Math.max(most, mine);
        const gone = /bowled|lbw|caught|playedon/.test(o.r);
        if (faced <= 12) early.n++, (early.miss += !o.hit || /edge|thick|glove/.test(o.hit.kind) ? 1 : 0), (early.six += o.r === 'six'), (early.out += gone);
        if (gone) faced = work = mine = 0;
        if (process.env.CAPTAIN) {
          // The captain moves men about between overs, starting afresh every 20.
          const h = o.hit;
          shots.push(h ? { a: Math.atan2(h.out[0], -h.out[2]) / CK.DEG, runs: o.runs, out: o.r === 'caught', soft: h.commit < 0.35 } : { a: 0, runs: 0, soft: true });
          if (intent === 'real' ? gone : i % 120 === 119) (shots = []), (plan = CK.newPlan());
          else if (i % 6 === 5) plan = CK.captain(plan, shots, CK.LEVELS[lv]);
        }
        if (book) book.push({ kind: o.kind, spin: !!CK.BOWLERS[i % 5].spin, threat: CK.threat({ out: /bowled|lbw|caught|playedon/.test(o.r), edge: o.hit && /edge|glove/.test(o.hit.kind), beaten: /missed|pad/.test(o.r), runs: o.runs }) });
        c[o.r] = (c[o.r] || 0) + 1;
        if (o.r === 'six') carries.push(CK.carry(o.hit.p, o.hit.out));
        if (o.hit) kinds[o.hit.kind] = (kinds[o.hit.kind] || 0) + 1;
        runs += o.runs || 0;
        if (o.hit) { speeds.push(Math.round(o.hit.speed * 3.6)); const w = o.res.type + ":" + (o.res.man ? o.res.man.name : ""); who[w] = (who[w] || 0) + 1; }
        if (o.hit && (o.hit.kind === 'edge' || o.hit.kind === 'thick')) {
          const w = o.res.man ? (o.res.type === 'caught' ? 'CT ' : '') + o.res.man.name : o.r;
          edges[w] = (edges[w] || 0) + 1;
        }
      }
      const g = (k) => c[k] || 0;
      const outs = g('bowled') + g('lbw') + g('caught') + g('playedon');
      console.log(
        `${lv.padEnd(9)} ${sk.padEnd(8)} ${pct((kinds.middle || 0) + (kinds.ok || 0), N)}   ${pct((kinds.edge || 0) + (kinds.thick || 0), N)}  ${pct(g('missed') + g('pad'), N)}    ` +
          `${pct(outs, N)}      ${(runs / N).toFixed(2)}     ${pct(g('four'), N)}  ${(runs / Math.max(1, outs)).toFixed(0).padStart(3)}   ` +
          `b${g('bowled')} lbw${g('lbw')} c${g('caught')} on${g('playedon')} six${g('six')}${intent === 'real' ? `  ${((100 * g('six')) / N).toFixed(0)} sixes in 100, ${(N / Math.max(1, outs)).toFixed(0)} balls an innings, best ${most}; first two overs: ${((100 * early.six) / early.n).toFixed(0)} sixes and ${((100 * early.out) / early.n).toFixed(0)} out in 100, ${((100 * early.miss) / early.n).toFixed(0)} missed or edged` : ''}`
      );
      if (process.env.WEAK) console.log('          bowled: ' + Object.entries(count).sort().map(([k, n]) => `${k} ${pct(n, N)}`).join(', '));
      carries.sort((a, b) => a - b);
      if (process.env.SIXES && carries.length) console.log(`          sixes: ${[0, 0.5, 0.95, 0.999].map((q) => Math.round(carries[Math.floor(q * carries.length)])).join(' / ')} m (shortest / typical / 1 in 20 / longest)`);
      if (process.env.SPEED) console.log("   ", JSON.stringify(speeds.sort((a,b)=>a-b).filter((_,i)=>i%Math.ceil(speeds.length/9)===0)), JSON.stringify(who));
      if (process.env.EDGES) console.log('          edges: ' + Object.entries(edges).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, n]) => `${k} ${n}`).join(', '));
    }
}

// 3. The swing decides the shot: perfect contact, varying flick and timing.
if (tables) console.log('\nMiddled ball, knee high: direction and speed off the bat (0 = straight, + off, - leg)');
if (tables) for (const [name, dx, dy] of [['down', 0, -1], ['down+right', 0.7, -0.7], ['right', 1, 0], ['up+right', 0.7, 0.7], ['up', 0, 1], ['up+left', -0.7, 0.7], ['left', -1, 0], ['down+left', -0.7, -0.7]]) {
  const row = [-0.8, 0, 0.8].map((tau) => {
    const bat = new CK.Bat(CK.LEVELS.test);
    bat.rnd = () => 0.5;
    const o = bat.contact({ u: 0, v: 0, tau, theta: 0, energy: 7, dirX: dx, dirY: dy, x: 0.1, y: 0.4, p: [0.1, 0.4, -0.35], vel: [0, 1, 30] });
    const el = Math.atan2(o.out[1], Math.hypot(o.out[0], o.out[2]));
    return `${deg(Math.atan2(o.out[0], -o.out[2])).padStart(4)}° loft ${deg(el).padStart(3)}° ${(o.speed * 3.6).toFixed(0)}km/h`;
  });
  console.log(`  ${name.padEnd(11)} early ${row[0]}  |  on time ${row[1]}  |  late ${row[2]}`);
}
