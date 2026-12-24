// All sound is synthesised. The bat matters most: you should be able to tell a
// middled drive from a nick with your eyes shut.
(function (root) {
  const CK = (root.CK = root.CK || {});

  class Sound {
    constructor() {
      this.muted = false;
    }

    start() {
      if (this.ctx) return this.ctx.resume();
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      const c = (this.ctx = new C({ latencyHint: 'interactive' }));
      this.out = c.createGain();
      this.out.gain.value = this.muted ? 0 : 0.9;
      const comp = c.createDynamicsCompressor();
      this.out.connect(comp).connect(c.destination);
      const n = c.sampleRate * 2;
      this.noise = c.createBuffer(1, n, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;

      // Crowd: a bed of murmur plus a brighter layer that swells for a cheer.
      this.murmur = this.crowd(420, 0.6, 0.028);
      this.roar = this.crowd(950, 0.5, 0);
    }

    crowd(freq, q, level) {
      const c = this.ctx;
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.playbackRate.value = 0.7;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = level;
      s.connect(f).connect(g).connect(this.out);
      s.start();
      return g;
    }

    setMuted(m) {
      this.muted = m;
      if (this.out) this.out.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
    }

    burst(freq, q, dur, vol, delay = 0, type = 'bandpass') {
      if (!this.ctx) return;
      const c = this.ctx;
      const t = c.currentTime + delay;
      const s = c.createBufferSource();
      s.buffer = this.noise;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      s.connect(f).connect(g).connect(this.out);
      s.start(t, Math.random() * 1.5, dur + 0.05);
    }

    tone(f0, f1, dur, vol, delay = 0, type = 'sine') {
      if (!this.ctx) return;
      const c = this.ctx;
      const t = c.currentTime + delay;
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + dur + 0.02);
    }

    // middle 0..1: how cleanly it was struck. power 0..1: bat speed.
    bat(kind, middle, power) {
      const v = 0.35 + 0.65 * power;
      if (kind === 'glove') return this.burst(500, 0.8, 0.06, 0.35);
      if (kind === 'edge') {
        this.burst(3100, 3, 0.022, 0.55);
        this.tone(1500, 1100, 0.025, 0.14, 0, 'triangle');
        return;
      }
      this.tone(470 + 120 * middle, 250, 0.075, 0.5 * v * (0.35 + 0.65 * middle), 0, 'triangle');
      this.tone(180, 95, 0.11, 0.55 * v * middle);
      this.burst(1500 + 900 * (1 - middle), 1.4, 0.03 + 0.012 * middle, 0.75 * v);
      if (middle < 0.6) this.burst(2600, 2.5, 0.05, 0.22 * v); // jarring, off-centre
    }

    bounce(v) {
      this.burst(260, 0.9, 0.06, 0.1 + 0.22 * v);
      this.tone(130, 70, 0.06, 0.18 * v);
    }
    pad() {
      this.burst(230, 0.7, 0.1, 0.8, 0, 'lowpass');
      this.tone(120, 70, 0.09, 0.4);
    }
    gloves() {
      this.burst(700, 0.7, 0.05, 0.3);
    }
    step(v) {
      this.burst(190, 0.8, 0.05, 0.12 * v, 0, 'lowpass');
    }
    stumps() {
      for (const [d, f] of [[0, 1250], [0.022, 1700], [0.07, 980], [0.12, 1480], [0.21, 1150]]) {
        this.burst(f, 7, 0.07, 0.8 - d * 2, d);
        this.tone(f * 0.62, f * 0.5, 0.06, 0.24 - d * 0.6, d, 'triangle');
      }
    }
    cheer(size) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const g = this.roar.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0.05 + 0.15 * size, t, 0.14);
      g.setTargetAtTime(0, t + 0.5 + 1.1 * size, 0.7);
      const n = Math.round(40 + 130 * size);
      for (let i = 0; i < n; i++) this.burst(1000 + Math.random() * 1500, 1.5, 0.022, 0.012 + 0.035 * Math.random() * size, 0.15 + Math.random() * (1 + 2 * size));
    }
    gasp() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const g = this.roar.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0.07, t, 0.05);
      g.setTargetAtTime(0, t + 0.28, 0.25);
    }
  }

  CK.Sound = Sound;
})(window);
