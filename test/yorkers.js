// Do bowlers land what they try?   node test/yorkers.js
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
for (const lv of ['village', 'club', 'state', 'test']) {
  const rnd = CK.rng(2);
  const got = { yorker: {}, bouncer: {} };
  const n = { yorker: 0, bouncer: 0 };
  for (let i = 0; i < 6000; i++) {
    const b = CK.planDelivery(CK.BOWLERS[i % 3], { level: CK.LEVELS[lv], rnd, over: 10 });
    if (![...b.p, ...b.v].every(Number.isFinite)) throw new Error('bad ball');
    if (!got[b.kind]) continue;
    const at = CK.deliveryAt(b, -0.35);
    const l = CK.lengthName(b.lenZ) + (at.p[1] > 0.9 && b.lenZ > -0.4 ? ' (above waist)' : '');
    got[b.kind][l] = (got[b.kind][l] || 0) + 1;
    n[b.kind]++;
  }
  for (const k in got) console.log(`${lv.padEnd(8)} tried a ${k}: ` + Object.entries(got[k]).sort((a, b) => b[1] - a[1]).map(([l, c]) => `${l} ${Math.round((100 * c) / n[k])}%`).join(', '));
}
