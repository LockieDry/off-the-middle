// Browser helper: load after test/drive.js. Plays with real touch events, 60 a second
// and 12 ms old, the way a phone sends them. thumb(angle) slides to the ball's line,
// waits, then flicks. Angles as for shot().
(() => {
  const g = CK.game;
  const view = document.getElementById('view');
  let at = [0, 0];
  const send = (type, t) => {
    const e = new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: at[0], clientY: at[1], bubbles: true });
    Object.defineProperty(e, 'timeStamp', { value: t });
    view.dispatchEvent(e);
  };
  const step = (ms) => {
    g.advance(g.last + ms);
  };
  window.waitFor = (p, max = 9000) => {
    for (let k = 0; g.phase !== p && k < max; k += 16) step(16);
    return g.phase;
  };
  window.thumb = (angle, o = {}) => {
    waitFor('flight');
    const z = CK.planeAt(g.ideal);
    const b = CK.deliveryAt(g.ball, z);
    const [ox, oy] = o.off || [0, 0];
    const a = (angle * Math.PI) / 180;
    const drive = Math.sin(a) > 0.5;
    const px = (x, y) => {
      const s = g.batCam.toScreen([x, y, z], g.aspect);
      return [((s[0] + 1) / 2) * g.input.w, ((1 - s[1]) / 2) * g.input.h];
    };
    // Put the finger down low on the screen, nowhere near the ball.
    at = [g.input.w * 0.6, g.input.h * 0.86];
    const from = [g.input.x, g.input.y];
    const start = at.slice();
    send('pointerdown', g.last);
    const T0 = g.last;
    for (let k = 0; g.phase === 'flight' && k < 200; k++) {
      const t = g.last + 4; // when the finger was here
      const s = (t - T0 - (o.late || 0)) / 1000 - b.t;
      const e = CK.smooth(0, 0.18, (t - T0) / 1000);
      const d = (drive ? -0.1 : -0.3) * CK.smooth(-0.4, -0.25, s) + 0.9 * Math.pow(CK.clamp((s + 0.13) / 0.2, 0, 1), 1.7);
      const w = px(b.p[0] + ox + Math.cos(a) * d, Math.max(0.05, b.p[1] + oy + Math.sin(a) * d));
      // The finger moves by the difference, not to the place.
      at = [0, 1].map((i) => start[i] + ((w[i] - from[i]) * e) / (1.2 * g.input.swipe));
      send('pointermove', t);
      step(16);
    }
    send('pointerup', g.last);
    const h = g.hit;
    return { kind: h ? h.kind : 'missed', kmh: h && Math.round(h.speed * 3.6), edge: at.some((v, i) => v < 0 || v > (i ? g.input.h : g.input.w)) };
  };
  // Many balls at once: how often is it middled, for a thumb this careful?
  window.thumbs = (n, err = 0.05, late = 25) => {
    const r = {};
    const draw = g.draw;
    g.draw = () => {};
    let off = 0;
    for (let i = 0; i < n; i++) {
      waitFor('flight');
      const b = CK.deliveryAt(g.ball, CK.planeAt(g.ideal)).p;
      const angle = b[1] > 0.85 ? (b[0] > 0.25 ? 0 : 180) : b[0] > 0.3 ? 40 : 90;
      const q = thumb(angle, { off: [CK.game.rnd.gauss() * err, CK.game.rnd.gauss() * err], late: g.rnd.gauss() * late });
      r[q.kind] = (r[q.kind] || 0) + 1;
      off += q.edge ? 1 : 0;
      for (let k = 0; g.phase !== 'wait' && g.phase !== 'summary' && k < 1500; k++) step(16);
    }
    g.draw = draw;
    return { ...r, ranOffScreen: off };
  };
})();
