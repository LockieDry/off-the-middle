// Small vector / matrix helpers. Everything hangs off one global, CK, so the
// game runs by double-clicking index.html (no build step, no server).
(function (root) {
  const CK = (root.CK = root.CK || {});

  CK.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  CK.lerp = (a, b, t) => a + (b - a) * t;
  CK.smooth = (a, b, x) => {
    const t = CK.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // How far a Test pitch has gone, 0 to 1. `wear` is how much of the five days has been
  // played. Very little happens until late on day 3.
  CK.crumble = (wear) => CK.smooth(0.42, 0.9, wear || 0);
  CK.ease = (dt, tau) => 1 - Math.exp(-dt / tau);
  CK.DEG = Math.PI / 180;

  CK.rng = function (seed) {
    let a = seed >>> 0;
    const f = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.gauss = () => Math.sqrt(-2 * Math.log(1 - f())) * Math.cos(6.2831853 * f());
    f.range = (lo, hi) => lo + (hi - lo) * f();
    f.pick = (arr) => arr[Math.floor(f() * arr.length)];
    return f;
  };

  const V = (CK.V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp: (a, b, t) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ],
  });

  // Column-major 4x4 matrices.
  CK.M4 = {
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++)
          o[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    persp(fovY, aspect, near, far) {
      const f = 1 / Math.tan(fovY / 2);
      const n = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * n, -1, 0, 0, 2 * far * near * n, 0]);
    },
    basis: (x, y, z, o) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1],
    view(cam) {
      const { right: r, up: u, fwd: f } = cam.axes();
      const p = cam.pos;
      return new Float32Array([
        r[0], u[0], -f[0], 0,
        r[1], u[1], -f[1], 0,
        r[2], u[2], -f[2], 0,
        -V.dot(r, p), -V.dot(u, p), V.dot(f, p), 1,
      ]);
    },
  };

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
