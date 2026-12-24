// Mouse and keyboard. The mouse is captured (pointer lock) so a full-blooded
// swing can't leave the window, with OS acceleration off where the browser
// allows it. Every sample keeps its own timestamp so timing isn't limited to
// the frame rate.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;

  class Input {
    constructor(canvas) {
      this.canvas = canvas;
      this.measure();
      this.sens = 1;
      this.x = canvas.clientWidth * 0.52;
      this.y = canvas.clientHeight * 0.8;
      this.samples = [{ t: performance.now(), x: this.x, y: this.y }];
      this.keys = {};
      this.locked = false;
      this.onKey = () => {};
      this.onUnlock = () => {};
      this.onClick = () => {};

      window.addEventListener('pointermove', (e) => {
        const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        if (list.length < 2) return this.move(e, e.movementX, e.movementY);
        // Some browsers misreport movement on the batched events. The parent
        // event's total is reliable, so share it out if they disagree.
        const sum = list.reduce((a, m) => [a[0] + m.movementX, a[1] + m.movementY], [0, 0]);
        const ok = Math.abs(sum[0] - e.movementX) < 2 && Math.abs(sum[1] - e.movementY) < 2;
        for (const m of list) this.move(m, ok ? m.movementX : e.movementX / list.length, ok ? m.movementY : e.movementY / list.length);
      });
      document.addEventListener('pointerlockchange', () => {
        const was = this.locked;
        this.locked = document.pointerLockElement === canvas;
        if (was && !this.locked) this.onUnlock();
      });
      canvas.addEventListener('pointerdown', () => this.onClick());
      window.addEventListener('keydown', (e) => {
        if (e.target.matches && e.target.matches('input, select, button') && e.code !== 'Escape') return;
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        if (!e.repeat) this.onKey(e.code);
        this.keys[e.code] = true;
      });
      window.addEventListener('keyup', (e) => (this.keys[e.code] = false));
      window.addEventListener('blur', () => (this.keys = {}));
    }

    move(e, dx, dy) {
      const w = this.canvas.clientWidth;
      const h = this.canvas.clientHeight;
      if (this.locked) {
        this.x = clamp(this.x + dx * this.sens, 0, w);
        this.y = clamp(this.y + dy * this.sens, 0, h);
      } else {
        this.x = clamp(e.clientX, 0, w);
        this.y = clamp(e.clientY, 0, h);
      }
      const last = this.samples[this.samples.length - 1];
      const t = Math.max(e.timeStamp || performance.now(), last.t);
      this.samples.push({ t, x: this.x, y: this.y });
      if (this.samples.length > 600) this.samples.splice(0, 300);
    }

    // Measured once a frame: asking the page for its size is slow.
    measure() {
      this.w = this.canvas.clientWidth || 1;
      this.h = this.canvas.clientHeight || 1;
    }

    // Cursor at time t, interpolated between samples, as -1..1 screen coords.
    at(t) {
      const s = this.samples;
      let i = s.length - 1;
      while (i > 0 && s[i].t > t) i--;
      const a = s[i];
      const b = s[i + 1];
      let x = a.x;
      let y = a.y;
      if (b && b.t > a.t && t > a.t) {
        // After a rest, movement starts at the new sample, not when the rest began.
        const from = Math.max(a.t, b.t - 24);
        const f = clamp((t - from) / (b.t - from), 0, 1);
        x += (b.x - a.x) * f;
        y += (b.y - a.y) * f;
      }
      // Most mice report less often than a fast screen redraws. Between reports, carry
      // on the way it was going for a few milliseconds so the bat doesn't stutter.
      const prev = s[i - 1];
      if (!b && prev && t > a.t) {
        const gap = a.t - prev.t;
        if (gap > 0.5 && gap < 20 && t - a.t < 14) {
          const f = Math.min(t - a.t, gap, 9) / gap;
          x = clamp(x + (a.x - prev.x) * f, 0, this.w);
          y = clamp(y + (a.y - prev.y) * f, 0, this.h);
        }
      }
      return [(x / this.w) * 2 - 1, 1 - (y / this.h) * 2];
    }

    async lock() {
      const c = this.canvas;
      if (!c.requestPointerLock || this.locked) return;
      try {
        await c.requestPointerLock({ unadjustedMovement: true });
      } catch (e) {
        try {
          await c.requestPointerLock();
        } catch (_) {
          /* Not available here: fall back to the ordinary cursor position. */
        }
      }
    }

    unlock() {
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }

  CK.Input = Input;
})(window);
