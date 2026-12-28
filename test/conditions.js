// Pitches and weather.   node test/conditions.js
['math', 'physics', 'bowling', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
const W = CK.Conditions;
const check = (what, ok) => {
  if (!ok) throw new Error(what);
};
check('every country has grounds', C.COUNTRIES.every((c) => W.HOME[c] && W.HOME[c].at.every(([g, p]) => g && W.PITCH[p])));

const rnd = CK.rng(5);
const pct = (a, b) => `${Math.round((100 * a) / b)}%`;
for (const host of C.COUNTRIES) {
  let grey = 0, wet = 0, lost = 0;
  const n = 2000;
  for (let i = 0; i < n; i++) {
    const w = W.weather(host, 5, rnd);
    check('five days of sky', w.sky.length === 5 && w.sky.every((x) => x >= 0 && x <= 1));
    check('rain is in order, in whole overs, in the match', w.rain.every((r, k) => r.at < r.to && r.at % 6 === 0 && r.to % 180 === 0 && r.to <= 2700 && (!k || r.at >= w.rain[k - 1].to)));
    grey += w.sky.filter((x) => x > 0.5).length;
    wet += !!w.rain.length;
    lost += w.rain.reduce((a, r) => a + r.to - r.at, 0) / 6;
  }
  console.log(`${host.padEnd(13)} cloudy ${pct(grey, 5 * n)} of days, rain in ${pct(wet, n)} of Tests, ${(lost / n).toFixed(0)} overs lost on average`);
}
// The Test shown in the menu is the one you get, and the final is at Lord's.
const c = Object.assign(C.create('x', 'Australia'), { stage: 3 });
for (let k = 0; k < 60; k++) {
  const next = CK.Championship.view(c).next;
  const at = W.venue(c, next);
  const m = C.open(c, CK.rng(k + 1));
  check('the ground promised', m.ground === at.ground && m.pitch === at.pitch && (!next.final || m.ground === 'Lord\'s'));
  check('saves', JSON.stringify(JSON.parse(JSON.stringify(m))) === JSON.stringify(m));
  c.log.push({ s: 3, r: 40, b: 50, o: 'b', f: 1, x: 0, w: true });
  c.live = null;
}
// A match from before pitches and weather.
const old = { inns: [{}], gone: 100 };
check('old matches play on an ordinary pitch', W.pitch(old).turn === 1 && !W.pitch(old).seam && W.cloud(old, 3) === 0 && W.wear(old, 0.5) === 0.5 && W.about(old, 1) === '');
const plan = (o) => { const r = CK.rng(9); return JSON.stringify(Array.from({ length: 50 }, (_, i) => CK.planDelivery(CK.BOWLERS[i % 5], { level: CK.LEVELS ? CK.LEVELS.test : { pace: 1, move: 1 }, over: 5, rnd: r, ...o }))); };
check('and so does everything outside career mode', plan({}) === plan({ pitch: W.pitch(old), cloud: 0 }) && plan({}) !== plan({ pitch: W.PITCH.green }));
console.log('ok');
