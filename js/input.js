// Mouse and keyboard. The mouse is captured (pointer lock) so a full-blooded
// swing can't leave the window, with OS acceleration off where the browser
// allows it. Every sample keeps its own timestamp so timing isn't limited to
// the frame rate.
//
// On a phone the bat goes where your finger is, a little above it so the ball can still
// be seen. Lift it and the bat goes back to its guard before the next one.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;

  const ABOVE = 40; // pixels from the finger up to the bat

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

      // Phones and tablets, until a mouse turns up.
      this.touch = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
      this.placed = false; // it has just been put somewhere, which isn't a swing
      this.rest = null; // where the bat waits, in pixels
      this.finger = null;
      this.onTap = () => {};
      this.onTouch = () => {};
      window.addEventListener('pointerdown', (e) => {
        const touch = e.pointerType !== 'mouse';
        if (touch === this.touch) return;
        this.touch = touch;
        this.finger = null;
        this.onTouch();
      }, true);
      const lift = (e) => {
        const f = this.finger;
        if (!f || f.id !== e.pointerId) return;
        this.finger = null;
        if (e.type === 'pointerup' && e.timeStamp - f.t < 220 && f.far < 10) this.onTap();
      };
      window.addEventListener('pointerup', lift);
      window.addEventListener('pointercancel', lift);
      // Stop the browser scrolling, zooming or selecting instead.
      canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

      window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return this.slide(e);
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
      canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') return this.onClick();
        // A second finger down while the first is on the bat counts as a tap.
        if (this.finger) return this.onTap();
        this.finger = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, far: 0 };
        this.put(e.timeStamp, e.clientX, e.clientY - ABOVE);
        this.samples = this.samples.slice(-1);
        this.placed = true;
      });
      window.addEventListener('keydown', (e) => {
        if (e.target.matches && e.target.matches('input, select, button') && e.code !== 'Escape') return;
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        if (!e.repeat) this.onKey(e.code);
        this.keys[e.code] = true;
      });
      window.addEventListener('keyup', (e) => (this.keys[e.code] = false));
      window.addEventListener('blur', () => (this.keys = {}));
    }

    slide(e) {
      const f = this.finger;
      if (!f || f.id !== e.pointerId) return;
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const m of list.length ? list : [e]) {
        const dx = m.clientX - f.x;
        const dy = m.clientY - f.y;
        f.x = m.clientX;
        f.y = m.clientY;
        f.far += Math.hypot(dx, dy);
        this.put(m.timeStamp, m.clientX, m.clientY - ABOVE);
      }
    }

    // With no finger on the screen, drift back to the guard.
    settle(dt, t) {
      if (!this.rest || this.finger) return;
      const k = 1 - Math.exp(-dt / 0.14);
      const dx = this.rest[0] - this.x;
      const dy = this.rest[1] - this.y;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) this.put(t, this.x + dx * k, this.y + dy * k);
    }

    put(t, x, y) {
      this.x = clamp(x, 0, this.w);
      this.y = clamp(y, 0, this.h);
      const last = this.samples[this.samples.length - 1];
      this.samples.push({ t: Math.max(t || performance.now(), last.t), x: this.x, y: this.y });
      if (this.samples.length > 600) this.samples.splice(0, 300);
    }

    move(e, dx, dy) {
      if (this.locked) this.put(e.timeStamp, this.x + dx * this.sens, this.y + dy * this.sens);
      else this.put(e.timeStamp, e.clientX, e.clientY);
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
      if (this.touch || !c.requestPointerLock || this.locked) return;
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
