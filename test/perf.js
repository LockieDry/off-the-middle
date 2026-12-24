// Browser helper: how smooth is it really? Inject, start an innings, then:
//   await live(4000)                           pacing at the present size
//   await live(4000, [2560, 1440])             as if on a screen that size
//   await live(4000, [2560, 1440], true)       with the camera always moving
// The tab must be visible. Don't time many frames in one go instead: the graphics
// chip merges them, which makes some work look free and other work look dear.
(() => {
  const g = CK.game;
  const R = g.R;
  const gl = R.gl;
  window.live = async (ms = 4000, size, moving) => {
    if (size)
      R.resize = () => {
        if (R.canvas.width !== size[0]) R.canvas.width = size[0];
        if (R.canvas.height !== size[1]) R.canvas.height = size[1];
        return size[0] / size[1];
      };
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const gaps = [];
    const js = [];
    const gpu = [];
    const waiting = [];
    let last = 0;
    const adv = g.advance;
    const render = R.render;
    let k = 0;
    R.render = function (cam, t) {
      const yaw = cam.yaw;
      if (moving) cam.yaw += 0.002 * (k++ % 9);
      let q = null;
      if (timer && waiting.length < 8) gl.beginQuery(timer.TIME_ELAPSED_EXT, (q = gl.createQuery()));
      render.call(this, cam, t);
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        waiting.push(q);
      }
      cam.yaw = yaw;
    };
    g.advance = function (...a) {
      const t = performance.now();
      adv.apply(this, a);
      js.push(performance.now() - t);
      while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) gpu.push(gl.getQueryParameter(waiting.shift(), gl.QUERY_RESULT) / 1e6);
    };
    await new Promise((r) => setTimeout(r, 400));
    gaps.length = js.length = gpu.length = 0;
    const end = performance.now() + ms;
    await new Promise((done) => {
      const f = (t) => {
        if (last) gaps.push(t - last);
        last = t;
        t < end ? requestAnimationFrame(f) : done();
      };
      requestAnimationFrame(f);
    });
    g.advance = adv;
    delete R.render;
    if (size) delete R.resize;
    const q = (a, p) => (a.length ? +a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * p)].toFixed(2) : null);
    return `${size || 'window'}${moving ? ' moving' : ''}: ${Math.round((1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0))} fps, gap 50/95/99/max ${[0.5, 0.95, 0.99, 1].map((p) => q(gaps, p)).join('/')} ms, gpu 50/95 ${q(gpu, 0.5)}/${q(gpu, 0.95)}, js 50/99 ${q(js, 0.5)}/${q(js, 0.99)}, ${document.visibilityState}`;
  };
})();
