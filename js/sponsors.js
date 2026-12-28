// Career sponsors: their stickers go on the back of your bat.
//
// Sponsors make offers when you play well (or have none). A deal runs for five matches:
// make the runs they asked for and they stay on for five more, miss out and the sticker
// comes off. Only what you signed is kept, as { k: spot on the bat, m: matches played
// when you signed, s: sponsor }; how each deal is going is worked out from the innings.
// All the companies are made up.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const TERM = 5;
  const ASK = [50, 70, 90, 120]; // runs wanted over a deal, by how big the sponsor is
  // What they pay, in dollars, by size: a little every match and a bonus each time you
  // make their runs. Half pay more by the match (`split` stickers), half save it for the
  // bonus. supabase/careers.sql caps what can be claimed: change both together.
  const PAY = [100, 500, 4000, 25000];
  const pay = (s) => (s.look === 'split' ? { match: 0.3 * PAY[s.tier], bonus: PAY[s.tier] } : { match: 0.1 * PAY[s.tier], bonus: 2.5 * PAY[s.tier] });
  const GOOD = [25, 30, 40, 50]; // an innings that gets you noticed, by your level
  const LIST = [
    { id: 'pies', tier: 0, name: 'Dotty\'s Pies', mark: 'DOTTY\'S', bg: '#c8372d', ink: '#fff4dc', trim: '#f4c14b', look: 'band' },
    { id: 'tools', tier: 0, name: 'Clank Hardware', mark: 'CLANK', bg: '#f0b323', ink: '#1f1f1f', trim: '#1f1f1f', look: 'split' },
    { id: 'chips', tier: 0, name: 'Soggy\'s Fish and Chips', mark: 'SOGGY\'S', bg: '#1f5fa8', ink: '#ffffff', trim: '#8fd0f0', look: 'band' },
    { id: 'dogs', tier: 0, name: 'Muddy Paws Dog Wash', mark: 'MUDDY', bg: '#7a4a2b', ink: '#ffe9c9', trim: '#5fc3c0', look: 'split' },
    { id: 'tyres', tier: 1, name: 'Grippa Tyres', mark: 'GRIPPA', bg: '#17181b', ink: '#ffd21f', trim: '#e2372c', look: 'band' },
    { id: 'paint', tier: 1, name: 'Splosh Paints', mark: 'SPLOSH', bg: '#f5f2ea', ink: '#c42a78', trim: '#2aa7a0', look: 'split' },
    { id: 'bus', tier: 1, name: 'Wombat Coaches', mark: 'WOMBAT', bg: '#1d6b46', ink: '#f7efd6', trim: '#f0a13a', look: 'band' },
    { id: 'ice', tier: 1, name: 'Brrr Ice Cream', mark: 'BRRR', bg: '#f7a9c4', ink: '#54264a', trim: '#ffffff', look: 'split' },
    { id: 'power', tier: 2, name: 'Wattle Power', mark: 'WATTLE', bg: '#ffd21f', ink: '#1b4d2e', trim: '#1b4d2e', look: 'band' },
    { id: 'phone', tier: 2, name: 'Hoot Mobile', mark: 'HOOT', bg: '#5b2c91', ink: '#ffffff', trim: '#ff8a2a', look: 'split' },
    { id: 'shed', tier: 2, name: 'Big Shed Furniture', mark: 'BIG SHED', bg: '#d9481f', ink: '#ffffff', trim: '#2b2f38', look: 'split' },
    { id: 'beds', tier: 2, name: 'Snooza Beds', mark: 'SNOOZA', bg: '#152a55', ink: '#dbe8ff', trim: '#8fb4ff', look: 'band' },
    { id: 'air', tier: 3, name: 'Albatross Airlines', mark: 'ALBATROSS', bg: '#ffffff', ink: '#0b3a78', trim: '#d8262c', look: 'split' },
    { id: 'cars', tier: 3, name: 'Ostro Motors', mark: 'OSTRO', bg: '#b3121d', ink: '#ffffff', trim: '#e9e9ec', look: 'band' },
    { id: 'watch', tier: 3, name: 'Quillon Watches', mark: 'QUILLON', bg: '#10261d', ink: '#e6c878', trim: '#e6c878', look: 'band' },
    { id: 'sound', tier: 3, name: 'Boomba Headphones', mark: 'BOOMBA', bg: '#111214', ink: '#35e0c2', trim: '#ff3f7f', look: 'split' },
  ];
  const by = (id) => LIST.find((s) => s.id === id);
  // Where stickers go, as fractions of the blade from shoulder to toe. The first deal
  // gets the big spot in the middle.
  const SPOTS = [[0.36, 0.69], [0.72, 0.94], [0.08, 0.33]];

  const made = (i) => i.r + (i.t ? i.t.r : 0); // runs in a match, both innings of a Test

  // How one deal is going.
  function progress(d, log) {
    const s = by(d.s);
    const t = { ...d, sponsor: s, ask: ASK[s.tier], runs: 0, played: 0, terms: 0, alive: true };
    for (const i of log.slice(d.m)) {
      t.runs += made(i);
      if (++t.played < TERM) continue;
      if (t.runs < t.ask) {
        t.alive = false;
        break;
      }
      t.terms++;
      t.runs = t.played = 0;
    }
    t.left = TERM - t.played;
    return t;
  }

  const S = { LIST, SPOTS, TERM, PAY, by, pay };

  // What the sponsors owe for the match just finished, given the deals before it.
  S.owed = function (before, c) {
    const after = S.active(c);
    return before.map((d) => {
      const now = after.find((x) => x.s === d.s && x.m === d.m);
      const p = pay(d.sponsor);
      return { sponsor: d.sponsor, match: p.match, bonus: now && now.terms > d.terms ? p.bonus : 0 };
    });
  };

  // The deals you have now, in the order of their spots. The latest one signed for a
  // spot is the one that counts.
  S.active = function (c) {
    const spots = [];
    for (const d of (c.deals || []).slice().sort((a, b) => a.m - b.m)) if (by(d.s) && SPOTS[d.k]) spots[d.k] = d;
    const seen = {};
    return spots.filter(Boolean).map((d) => progress(d, c.log)).filter((d) => d.alive && !seen[d.s] && (seen[d.s] = true));
  };

  // What is on the table after the latest match: { picks: two sponsors, k: the spot,
  // over: the deal it would replace }, or null.
  S.offer = function (c) {
    const n = c.log.length;
    if (!n || c.done || (c.deals || []).some((d) => d.m === n)) return null;
    const last = c.log[n - 1];
    const have = S.active(c);
    if (have.length && made(last) < GOOD[last.s] && c.stage <= last.s) return null;
    let k = SPOTS.findIndex((_, i) => !have.some((d) => d.k === i));
    let over = null;
    if (k < 0) {
      // A full bat: only a bigger name gets on, in place of the smallest.
      over = have.reduce((a, b) => (b.sponsor.tier < a.sponsor.tier ? b : a));
      if (over.sponsor.tier >= c.stage) return null;
      k = over.k;
    }
    const rnd = CK.rng(n * 131 + last.r * 7 + last.b);
    const picks = LIST.filter((s) => s.tier <= c.stage && !have.some((d) => d.s === s.id))
      .map((s) => [s, s.tier * 10 - rnd()]).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
    if (over && picks.some((s) => s.tier <= over.sponsor.tier)) return null;
    return { picks, k, over };
  };
  S.ask = (s) => ASK[s.tier];

  // Sign with one of them, or '' to turn them down.
  S.sign = function (c, id) {
    const o = S.offer(c);
    if (!o || (id && !o.picks.some((s) => s.id === id))) return false;
    c.deals = S.tidy(c).concat({ k: o.k, m: c.log.length, s: id });
    return true;
  };

  // Deals that still matter, for saving.
  S.tidy = (c) =>
    S.active(c).map(({ k, m, s }) => ({ k, m, s }))
      .concat((c.deals || []).filter((d) => !d.s && d.m === c.log.length).slice(0, 1));

  const text = (l) => (l || []).map((d) => `${d.k},${d.m},${d.s}`).sort().join(';');
  S.same = (a, b) => text(a) === text(b);

  // Two devices: keep what either has signed.
  S.merge = function (c, saved) {
    const mine = c.deals || [];
    const extra = (Array.isArray(saved) ? saved : []).filter((d) => d && typeof d.s === 'string' && !mine.some((e) => text([e]) === text([d])));
    if (extra.length) c.deals = mine.concat(extra);
    return extra.length > 0;
  };

  // ---- drawing --------------------------------------------------------------------
  // One sticker, w long (down the bat) and h across, lettering along it.
  S.paint = function (c, s, w, h) {
    c.save();
    c.beginPath();
    c.roundRect ? c.roundRect(0, 0, w, h, h * 0.08) : c.rect(0, 0, w, h);
    c.clip();
    c.fillStyle = s.bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = s.trim;
    if (s.look === 'band') {
      c.fillRect(0, h * 0.08, w, h * 0.09);
      c.fillRect(0, h * 0.83, w, h * 0.09);
    } else {
      for (const x of [0, w * 0.88]) {
        c.beginPath();
        c.moveTo(x, h);
        c.lineTo(x + w * 0.05, 0);
        c.lineTo(x + w * 0.12, 0);
        c.lineTo(x + w * 0.07, h);
        c.fill();
      }
    }
    const room = w * (s.look === 'band' ? 0.9 : 0.74);
    const font = (px) => `800 ${px}px "Gill Sans", "Gill Sans MT", "Trebuchet MS", Arial, sans-serif`;
    let px = h * (s.look === 'band' ? 0.62 : 0.74);
    c.font = font(px);
    px = Math.min(px, (px * room) / c.measureText(s.mark).width);
    c.font = font(px);
    c.fillStyle = s.ink;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    // Stretched to fill the space: wider for short words, taller for long ones.
    const tall = Math.max(1, Math.min(1.75, (h * (s.look === 'band' ? 0.56 : 0.72)) / (px * 0.72)));
    c.translate(w / 2, h / 2 + px * 0.35 * tall);
    c.scale(Math.min(1.35, room / c.measureText(s.mark).width), tall);
    c.fillText(s.mark, 0, 0);
    c.restore();
  };

  // The whole back of the blade, shoulder at the top, for the game to wrap round the bat.
  // For a left-hander the picture is flipped, so this is too and the names still read.
  S.sheet = function (deals, left) {
    const el = document.createElement('canvas');
    const w = (el.width = 256);
    const h = (el.height = 1024);
    const c = el.getContext('2d');
    if (left) c.setTransform(-1, 0, 0, 1, w, 0);
    for (const d of deals) {
      const [a, b] = SPOTS[d.k];
      c.save();
      c.translate(w * 0.97, a * h);
      c.rotate(Math.PI / 2);
      S.paint(c, d.sponsor, (b - a) * h, w * 0.94);
      c.restore();
    }
    return el;
  };

  // The back of the bat lying on its side, handle to the left.
  S.picture = function (el, deals) {
    const w = (el.width = 720);
    const h = (el.height = 128);
    const c = el.getContext('2d');
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#a3322a';
    c.beginPath();
    c.roundRect ? c.roundRect(4, h / 2 - 11, 150, 22, 8) : c.rect(4, h / 2 - 11, 150, 22);
    c.fill();
    const x = 140;
    const len = w - x - 6;
    const blade = () => {
      c.beginPath();
      c.moveTo(x, h / 2 - 16);
      c.quadraticCurveTo(x + 10, 6, x + 34, 6);
      c.lineTo(w - 22, 6);
      c.quadraticCurveTo(w - 6, 6, w - 6, 24);
      c.lineTo(w - 6, h - 24);
      c.quadraticCurveTo(w - 6, h - 6, w - 22, h - 6);
      c.lineTo(x + 34, h - 6);
      c.quadraticCurveTo(x + 10, h - 6, x, h / 2 + 16);
      c.closePath();
    };
    blade();
    c.fillStyle = '#d9bd86';
    c.fill();
    c.save();
    c.clip();
    for (const d of deals) {
      const [a, b] = SPOTS[d.k];
      c.save();
      c.translate(x + a * len, 10);
      S.paint(c, d.sponsor, (b - a) * len, h - 20);
      c.restore();
    }
    // The spine catches the light; the sides fall away from it.
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(40,20,0,.28)');
    g.addColorStop(0.42, 'rgba(255,255,255,.12)');
    g.addColorStop(0.58, 'rgba(255,255,255,.12)');
    g.addColorStop(1, 'rgba(40,20,0,.34)');
    c.fillStyle = g;
    c.fillRect(x, 0, len + 6, h);
    c.restore();
  };

  CK.Sponsors = S;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
