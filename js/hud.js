// Scoreboard, field map and the "last ball" card.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;
  const P = CK.P;
  const $ = (id) => document.getElementById(id);

  function ctx2d(canvas) {
    const d = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    const c = canvas.getContext('2d');
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, w, h);
    return { c, w, h };
  }

  class Hud {
    constructor() {
      this.lastCard = null;
    }

    show(on) {
      $('hud').classList.toggle('on', on);
    }

    board(tiles, lines) {
      $('tiles').innerHTML = tiles.map(([k, v]) => `<div class="tile"><b>${v}</b><span>${k}</span></div>`).join('');
      $('lines').innerHTML = lines.map(([a, b, on]) => `<div class="line${on ? ' on' : ''}"><span>${a}</span><b>${b}</b></div>`).join('');
    }

    // Your eye, from CK.seeing. Once you start to tire, your energy goes beside it, on the
    // same line so that the board stays the same size.
    eye(s) {
      $('eye').hidden = !s;
      if (!s) return;
      const tired = s.tired > 0.1;
      const wide = (el, k) => (el.style.width = `${Math.round(100 * k)}%`);
      $('eye').className = `${s.eye < 1 ? 'new' : 'set'}${tired ? ' tired' : ''}${s.tired > 0.6 ? ' spent' : ''}`;
      $('eyeSays').textContent = tired ? 'Eye' : s.eye < 1 ? 'Getting your eye in' : 'Set';
      $('energy').hidden = $('energySays').hidden = !tired;
      wide($('eyeBar'), 0.06 + 0.94 * s.eye);
      wide($('energyBar'), 1 - 0.85 * s.tired);
    }

    over(balls) {
      $('over').innerHTML = balls.map((b) => `<i class="${b === 'W' ? 'w' : b === '4' || b === '6' ? 'f' : ''}">${b}</i>`).join('');
    }

    call(big, small, tone, hold = 1900) {
      const el = $('call');
      el.className = 'on ' + (tone || '');
      $('callBig').textContent = big;
      $('callSmall').textContent = small || '';
      clearTimeout(this.callT);
      this.callT = setTimeout(() => (el.className = ''), hold);
    }

    hint(text) {
      $('hint').textContent = text || '';
      $('hint').classList.toggle('on', !!text);
    }

    // Given out lbw: what your partner thinks, and whether to review.
    ask(q) {
      $('ask').hidden = !q;
      if (!q) return;
      $('askWho').textContent = `${q.who}:`;
      $('askSays').textContent = q.says;
      $('askLeft').textContent = `${q.left} review${q.left === 1 ? '' : 's'} left`;
    }

    count(n) {
      if ($('askCount').textContent !== String(n)) $('askCount').textContent = n;
    }

    // The ball-tracking checks, of which the first `n` have come up.
    tracking(rows, n = 0) {
      $('track').hidden = !rows;
      if (rows) $('track').replaceChildren(...rows.map(([name, says, k], i) => {
        const li = document.createElement('li');
        const b = document.createElement('b');
        li.className = i < n ? k : '';
        b.textContent = i < n ? says : '';
        li.append(name, b);
        return li;
      }));
    }

    clearCall() {
      clearTimeout(this.callT);
      $('call').className = '';
    }

    // Overhead view, bowler's end at the top, matching what the batter sees.
    radar(g) {
      const { c, w, h } = ctx2d($('radar'));
      const s = Math.min(w / (2 * P.BOUND.a), h / (2 * P.BOUND.b)) * 0.94;
      const X = (x) => w / 2 + x * s * g.flip;
      const Y = (z) => h / 2 + (z - P.BOUND.z) * s;
      c.fillStyle = 'rgba(38,72,38,.92)';
      c.beginPath();
      c.ellipse(w / 2, h / 2, P.BOUND.a * s, P.BOUND.b * s, 0, 0, 7);
      c.fill();
      c.strokeStyle = 'rgba(240,233,210,.8)';
      c.lineWidth = 1.2;
      c.stroke();
      c.fillStyle = '#c9ae78';
      c.fillRect(X(-1.7), Y(-19.5), 3.4 * s, 21.6 * s);
      for (const t of g.traces) {
        c.strokeStyle = t.runs >= 4 ? '#e8c777' : t.out ? '#d8493c' : 'rgba(240,233,210,.42)';
        c.lineWidth = t.runs >= 4 ? 1.6 : 1;
        c.beginPath();
        c.moveTo(X(0), Y(-0.4));
        for (const q of t.pts) c.lineTo(X(q[0]), Y(q[1]));
        c.stroke();
      }
      for (const m of g.men) {
        c.fillStyle = '#f0e9d2';
        c.beginPath();
        c.arc(X(m.cx), Y(m.cz), 2.3, 0, 7);
        c.fill();
      }
      c.fillStyle = '#7fc3a0';
      for (const z of g.runnersZ) {
        c.beginPath();
        c.arc(X(z[0]), Y(z[1]), 2, 0, 7);
        c.fill();
      }
      if (g.ballP) {
        c.fillStyle = '#e2392b';
        c.beginPath();
        c.arc(X(g.ballP[0]), Y(g.ballP[2]), 2.8, 0, 7);
        c.fill();
      }
      if ($('fieldName').textContent !== g.fieldLabel) $('fieldName').textContent = g.fieldLabel;
    }

    // The bat face with the point of contact, and when you got there.
    card(k) {
      this.lastCard = k;
      const el = $('card');
      el.classList.toggle('on', !!k);
      if (!k) return;
      $('cardBall').textContent = k.ball;
      $('cardVerdict').textContent = k.verdict;
      $('cardShot').textContent = k.shot || '';
      $('cardTip').textContent = k.tip || '';
      const { c, w, h } = ctx2d($('face'));
      const s = h / 0.86;
      const cx = w / 2;
      const spot = h * 0.62;
      c.save();
      c.translate(cx, spot);
      const hw = Math.max(9, k.hw * s);
      c.fillStyle = '#a3322a';
      c.fillRect(-3, -h * 0.62, 6, h * 0.2);
      c.fillStyle = '#d9bd86';
      c.strokeStyle = '#8f7440';
      c.lineWidth = 1;
      c.beginPath();
      const top = -0.4 * s;
      const toe = 0.17 * s;
      c.moveTo(-hw * 0.4, top - 7);
      c.quadraticCurveTo(-hw, top - 3, -hw, top + 9);
      c.lineTo(-hw, toe - 6);
      c.quadraticCurveTo(-hw, toe, -hw + 6, toe);
      c.lineTo(hw - 6, toe);
      c.quadraticCurveTo(hw, toe, hw, toe - 6);
      c.lineTo(hw, top + 9);
      c.quadraticCurveTo(hw, top - 3, hw * 0.4, top - 7);
      c.closePath();
      c.fill();
      c.stroke();
      c.strokeStyle = 'rgba(120,80,30,.55)';
      c.setLineDash([2, 3]);
      c.beginPath();
      c.ellipse(0, 0, hw * 0.55, 0.12 * s, 0, 0, 7);
      c.stroke();
      c.setLineDash([]);
      if (k.u !== undefined) {
        const r = P.BALL_R * s;
        const x = clamp(k.flip * k.u * s * (hw / (k.hw * s)), -w / 2 + r, w / 2 - r);
        const y = clamp(k.v * s, -spot + r, h - spot - r);
        c.fillStyle = k.hit ? '#a3221c' : 'rgba(163,34,28,.5)';
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.fill();
        c.strokeStyle = '#f0e9d2';
        c.lineWidth = 1.4;
        c.stroke();
      }
      c.restore();
      const t = $('timing');
      t.classList.toggle('off', k.ms === undefined);
      if (k.ms !== undefined) {
        $('needle').style.left = 50 + clamp(k.ms / 120, -1, 1) * 48 + '%';
        const a = Math.abs(k.ms);
        $('ms').textContent = a <= 12 ? 'On time' : `${a} ms ${k.ms < 0 ? 'early' : 'late'}`;
      } else $('ms').textContent = 'No swing';
    }

    cut(fn) {
      const el = $('cut');
      el.classList.add('on');
      setTimeout(() => {
        fn();
        el.classList.remove('on');
      }, 150);
    }
  }

  // Facts as pills, side by side: each is [text, class] or just text, and anything empty is
  // left out. The looks are under `.pill` in css/style.css. They are never buttons.
  CK.pills = function (...facts) {
    const row = document.createElement('span');
    row.className = 'pills';
    for (const [text, cls] of facts.filter(Boolean).map((x) => (x instanceof Node ? [x] : [].concat(x)))) {
      if (!text) continue;
      if (text instanceof Node) {
        row.append(text, ' ');
        continue;
      }
      const el = document.createElement('span');
      el.className = `pill ${cls || ''}`.trim();
      el.textContent = text;
      row.append(el, ' '); // the space is for screen readers
    }
    return row;
  };
  // The level someone plays at, or that they have finished.
  CK.levelPill = (stage, retired) => (retired ? ['Retired', 'over'] : [CK.Career.STAGES[stage].name, `s${stage}`]);
  // Test Championships won: a trophy, and how many.
  CK.cupPill = function (n) {
    if (!n) return null;
    const el = document.createElement('span');
    const says = `${n} Test Championship${n === 1 ? '' : 's'} won`;
    el.className = 'pill cup';
    el.title = says;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', says);
    el.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3.5a3.5 3.5 0 0 0 4 5M17 5h3.5a3.5 3.5 0 0 1-4 5M12 14v4M8 20.5h8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    el.append(n);
    return el;
  };
  CK.skyPill = (m, day) => (m && m.pitch ? CK.Conditions.skyName(CK.Conditions.cloud(m, day)).replace(/^./, (c) => c.toUpperCase()) : '');
  CK.resultPill = (m, text) => [text, m.w || m.won ? 'won' : m.y || m.z || m.drawn || /tied/i.test(m.text || text) ? '' : 'lost'];

  CK.Hud = Hud;
  CK.$ = $;
})(window);
