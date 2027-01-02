// Browser test helper: paste into the console (or inject) to freeze the clock
// and play exact shots. shot(angle) swings through the ball: 0 = off side,
// 90 = up, 180 = leg side, -90 = down.
(() => {
  const g = (window.g = CK.game);
  g.frame = () => {};
  g.pause = () => {}; // hiding the tab must not stall a test
  g.hud.cut = (f) => f();
  const { interval } = g; // straight back out after lunch
  g.interval = (said) => { interval.call(g, said); g.resume(); };
  let T = performance.now();
  let cur = [innerWidth * 0.52, innerHeight * 0.8];
  g.last = T;
  window.go = (ms, fn) => {
    for (; ms > 0; ms -= 8) {
      T += 8;
      if (fn) cur = fn(T) || cur;
      g.input.samples.push({ t: T, x: cur[0], y: cur[1] });
      if (g.input.samples.length > 500) g.input.samples.splice(0, 300);
      g.advance(T);
    }
    return g.phase;
  };
  window.until = (p, max = 9000) => {
    for (let k = 0; g.phase !== p && k < max; k += 8) go(8);
    return g.phase;
  };
  const px = (x, y, z) => {
    const s = g.batCam.toScreen([x, y, z], g.aspect);
    return [((s[0] + 1) / 2) * innerWidth, ((1 - s[1]) / 2) * innerHeight];
  };
  const plane = CK.planeAt;
  // opts: speed (m/s), late (ms), off ([x, y] metres away from the ball), ball (overrides)
  window.shot = (angle, o = {}) => {
    if (g.phase !== 'flight') until('flight');
    if (o.ball) {
      const b = CK.aimDelivery({ rel: g.rel, speed: g.ball.kph / 3.6, ...o.ball });
      Object.assign(g.ball, b);
      g.ball.lenZ = o.ball.lenZ;
      g.ideal = g.bat.idealFoot = CK.idealFoot(o.ball.lenZ);
      g.ball.start = g.gt;
      g.bat.watch(g.ball, g.gt);
    }
    const z = plane(g.opts.feet === 'auto' ? g.ideal : 0);
    const at = CK.deliveryAt(g.ball, z);
    const T0 = T;
    const a = (angle * Math.PI) / 180;
    const [ox, oy] = o.off || [0, 0];
    window.follow = (t) => {
      const s = (t - T0 - (o.late || 0)) / 1000 - at.t;
      let d = Math.max(-0.7, Math.min(0.7, s * (o.speed ?? 6.5)));
      // A drive starts at the ball; from further below it would go in the air.
      if (Math.sin(a) > 0.5 && !o.loft) d = Math.max(-0.12, d);
      // Like a hand on a mouse: wait on the line, quick backlift, then the flick.
      if (o.human) {
        const e = (a, b) => CK.smooth(a, b, s);
        d = (Math.sin(a) > 0.5 && !o.loft ? -0.12 : -0.42) * e(-0.46, -0.3) + 1.05 * Math.pow(CK.clamp((s + 0.13) / 0.21, 0, 1), 1.7);
      }
      return px(at.p[0] + ox + Math.cos(a) * d, Math.max(0.05, at.p[1] + oy + Math.sin(a) * d), z);
    };
    for (let k = 0; g.phase === 'flight' && k < 1600; k += 8) go(8, window.follow);
    const h = g.hit;
    return {
      ball: `${g.ball.kph} ${g.ball.label} at ${at.p.map((v) => v.toFixed(2))}`,
      hit: h && `${h.kind} ${Math.round(h.speed * 3.6)}km/h u${h.u.toFixed(3)} v${h.v.toFixed(3)} tau${h.tau.toFixed(2)}`,
      result: g.res ? `${g.res.type} ${g.res.man ? g.res.man.name : ''} @${g.res.t.toFixed(1)}s` : document.getElementById('callBig').textContent,
    };
  };
  window.after = (ms) => go(ms, window.follow);
  window.play = (o = {}) => {
    Object.assign(g.opts, { mode: 'nets', level: 'club', feet: 'auto', running: 'auto', view: 'keeper', marker: true, bowler: 'all' }, o);
    g.applyOpts();
    g.save = () => {};
    g.start();
    return g.phase;
  };
})();
// Bat a career innings with a fallible bot and check the books balance. Nothing is saved.
window.innings = (c = CK.Career.create('Bot', 'Australia', false), skill = { line: 0.035, time: 20 }, maxBalls = 900) => {
  const g = CK.game;
  g.saveCareer = () => {};
  g.sendCareer = () => Promise.resolve();
  g.career = c;
  play({ mode: 'career' });
  const draw = g.draw;
  // Drawing works out where the feet are, which lbw replays need.
  g.draw = () => { g.bat.feet = g.bat.feet || { at: [[0.1, -0.6], [0, 0]] }; };
  const rnd = CK.rng(c.stage * 97 + 5);
  const seen = {};
  const problems = [];
  let balls = 0;
  while (g.phase !== 'summary' && balls < maxBalls) {
    const n = g.inn;
    const m = g.match;
    const before = { runs: n.runs, balls: n.balls };
    until('flight');
    const [x, y] = CK.deliveryAt(g.ball, CK.planeAt(g.ideal)).p;
    const wide = x > 0.42;
    const angle = wide && rnd() < 0.5 ? null : y > 0.85 ? (x > 0.25 ? -10 : 180) : x > 0.25 ? -40 : x < -0.08 ? 160 : 90;
    const block = rnd() < 0.45;
    const off = angle === null ? [-0.7, 0.4] : [rnd.gauss() * skill.line, rnd.gauss() * skill.line];
    shot(angle ?? 0, { speed: angle === null || block ? 0 : 6.5, late: rnd.gauss() * skill.time, off });
    for (let k = 0; g.phase !== 'wait' && g.phase !== 'summary' && k < 40000; k += 8) go(8, window.follow);
    balls++;
    if (g.phase !== 'summary' && g.phase !== 'wait') { problems.push('stuck in ' + g.phase); break; }
    if (n.balls !== before.balls + 1) problems.push('ball count');
    if (!n.wkts && (m.runs !== n.runs || m.balls !== n.balls)) problems.push(`match ${m.runs} (${m.balls}) != innings ${n.runs} (${n.balls})`);
    if (n.wkts > 1) problems.push('out twice');
    const label = document.getElementById('callBig').textContent;
    seen[label] = (seen[label] || 0) + 1;
  }
  g.draw = draw;
  const n = g.inn;
  return { total: `${n.runs} off ${n.balls}, ${n.fours} fours, ${n.sixes} sixes, out ${n.wkts}`, phase: g.phase, played: c.log.length, problems: problems.slice(0, 5), seen };
};
// Film a stroke: tiles of the swing every `step` ms, from a moment before contact.
// film(-90, { cam: 'side' }) looks across the pitch from point; 'front' from the bowler.
window.film = (angle, o = {}) => {
  const g = CK.game;
  const step = o.step ?? 48;
  const from = o.from ?? -144;
  const n = o.n ?? 12;
  const cols = o.cols ?? 12;
  const src = g.R.gl.canvas;
  while (g.phase === 'flight' || g.phase === 'play') go(8);
  until('flight');
  const cams = {
    side: { pos: [5.2, 1.3, -0.35], yaw: -Math.PI / 2, pitch: -0.06, fov: 0.46 },
    front: { pos: [0.1, 1.3, -6.2], yaw: Math.PI, pitch: -0.05, fov: 0.46 },
    leg: { pos: [-5.2, 1.3, -0.45], yaw: Math.PI / 2, pitch: -0.06, fov: 0.46 },
  };
  const move = g.moveCamera;
  if (o.cam) g.moveCamera = function () { Object.assign(this.cam, cams[o.cam]); };
  const frames = [];
  const adv = g.advance;
  g.advance = function (t) {
    adv.call(this, t);
    const c = document.createElement('canvas');
    const crop = o.crop || (o.cam ? [0.2, 0.02, 0.52, 0.96] : [0.3, 0.12, 0.4, 0.86]);
    c.width = o.w ?? 230;
    c.height = Math.round((c.width * src.height * crop[3]) / (src.width * crop[2]));
    c.getContext('2d').drawImage(src, src.width * crop[0], src.height * crop[1], src.width * crop[2], src.height * crop[3], 0, 0, c.width, c.height);
    frames.push({ t, c, hit: !!g.hit || !!g.bat.follow, bat: { e: g.bat.energy, l: g.bat.stroke.lift, c: g.bat.stroke.cross, leg: g.bat.stroke.leg } });
    if (frames.length > 260) frames.shift();
  };
  const r = shot(angle, o);
  after(o.tail ?? 700);
  g.advance = adv;
  g.moveCamera = move;
  const i0 = Math.max(0, frames.findIndex((f) => f.hit));
  let el = document.getElementById('film');
  if (!el) {
    el = document.createElement('div');
    el.id = 'film';
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#111;overflow:auto;display:grid;gap:2px;align-content:start;font:11px monospace;color:#fff';
    document.body.append(el);
  }
  if (!o.add) el.innerHTML = '';
  el.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  for (let k = 0; k < n; k++) {
    const f = frames[i0 + Math.round((from + k * step) / 8)];
    if (!f) continue;
    const d = document.createElement('div');
    f.c.style.cssText = 'width:100%;display:block';
    d.append(f.c, `${from + k * step} e${f.bat.e.toFixed(1)} l${f.bat.l.toFixed(2)} x${f.bat.c.toFixed(1)}`);
    el.append(d);
  }
  return `${r.ball} | ${r.hit} | ${g.hit ? CK.shotName(g.hit) : ''}`;
};
// Every stroke in the book, one row each.
window.STROKES = {
  straight: [90, { ball: { lenZ: -4.2, lineX: 0.12 } }],
  cover: [35, { ball: { lenZ: -4.2, lineX: 0.42 } }],
  onDrive: [118, { ball: { lenZ: -4, lineX: -0.02 } }],
  flick: [150, { ball: { lenZ: -4.6, lineX: -0.2 } }],
  defend: [-90, { speed: 0, ball: { lenZ: -5, lineX: 0.1 } }],
  backDefend: [-90, { speed: 0, ball: { lenZ: -8, lineX: 0.1 } }],
  cut: [-12, { ball: { lenZ: -8, lineX: 0.6 } }],
  pull: [190, { ball: { lenZ: -8.4, lineX: 0.05 } }],
  hook: [168, { ball: { lenZ: -9.6, lineX: 0.02, speed: 39 } }],
  sweep: [185, { ball: { lenZ: -3.6, lineX: -0.05 }, speed: 7.5 }],
  loft: [80, { loft: true, ball: { lenZ: -4.2, lineX: 0.1 } }],
  lateCut: [-40, { ball: { lenZ: -8, lineX: 0.5 } }],
  glance: [-100, { ball: { lenZ: -5, lineX: -0.08 } }],
  miss: [-90, { off: [-0.24, 0], ball: { lenZ: -4.6, lineX: 0.35 } }],
};
const painted = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60))));
window.sheet = async (names, cam, o = {}) => (await painted(), names).map((n, i) => n + ': ' + film(STROKES[n][0], { ...STROKES[n][1], cam, add: i > 0, ...o })).concat(await painted() || []);
// Play every stroke and measure the drawn bat: how far its middle is from the mouse
// just before contact (px), and the biggest jump between two 8 ms frames.
window.checkPoses = (view = 'keeper', names = Object.keys(STROKES)) => {
  const g = CK.game;
  const { V } = CK;
  const real = CK.batPose;
  const px = (p) => {
    const s = g.batCam.toScreen(p, g.aspect);
    return [(s[0] * innerWidth) / 2, (s[1] * innerHeight) / 2];
  };
  play({ level: 'club', view, bowler: '0' });
  const rows = [];
  let row = null;
  let last = null;
  CK.batPose = (bat, eye, depth) => {
    const p = real(bat, eye, depth);
    if (!row) return p;
    if (![...p.S, ...p.L, ...p.N, ...p.W].every(Number.isFinite)) row.nan++;
    if (last) {
      row.hands = Math.max(row.hands, V.len(V.sub(p.hands, last.hands)));
      row.turn = Math.max(row.turn, Math.acos(Math.min(1, V.dot(p.L, last.L))) * 57.3);
    }
    if (!bat.follow && bat.stroke.lift < 0.06 && g.phase === 'flight') {
      const a = px(p.S);
      const b = px([bat.x, bat.y, bat.planeZ]);
      row.px = Math.max(row.px, Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    last = p;
    return p;
  };
  try {
    for (const name of names) {
      while (g.phase === 'flight' || g.phase === 'play') go(8);
      until('flight');
      last = null;
      row = { name, hands: 0, turn: 0, px: 0, nan: 0 };
      shot(STROKES[name][0], { ...STROKES[name][1], human: !/efend|miss/.test(name) });
      after(400);
      rows.push(`${name}: hands ${(row.hands * 100).toFixed(0)}cm, blade ${row.turn.toFixed(0)} deg, off mouse ${row.px.toFixed(1)}px, bad ${row.nan}`);
      row = null;
    }
  } finally {
    CK.batPose = real;
  }
  return rows;
};
