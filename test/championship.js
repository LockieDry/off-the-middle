// Does the Test Championship add up?   node test/championship.js
['math', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
const W = CK.Championship;
const check = (what, ok, m) => {
  if (!ok) throw new Error(`${what}${m ? ` ${JSON.stringify(m)}` : ''}`);
};
const add = (c, res, s = 3) => c.log.push({ s, r: 30, b: 40, o: 'b', f: 3, x: 0, w: res === 'w', ...(res === 'd' && { y: true }), ...(res === 't' && { z: true }) });
const champs = {};
const pcts = [];
let cycles = 0, finals = 0, shared = 0, cups = 0;
const lengths = {};
for (let k = 0; k < 90; k++) {
  const country = [...Object.keys(W.TEAMS), 'Ireland'][k % 10];
  const c = C.create(`p${k}`, country);
  add(c, 'w', 0);
  c.stage = 3;
  const rnd = CK.rng(k);
  let had = 0, sides = [], count = 0, w = 0, d = 0, t = 0;
  for (let i = 0; i < 50; i++) {
    const was = W.view(c);
    check('same every time', JSON.stringify(was) === JSON.stringify(W.view(JSON.parse(JSON.stringify(c)))));
    const x = was.next;
    if (x) check('opponent is in it', W.member(x.against) && x.against !== country);
    else check('only outsiders have no fixtures', country === 'Ireland');
    if (x && !x.final && x.nth === 1) sides.push(`${x.against} ${x.home}`);
    const res = rnd.pick(['w', 'w', 'l', 'd', 't']);
    // Now and then you are dropped, and the Test goes on without you.
    const there = k % 3 || i % 7 !== 6 || !i;
    add(c, res, there ? 3 : 2);
    if (x && !x.final) { count++; if (there) { w += res === 'w'; d += res === 'd'; t += res === 't'; } }
    const v = W.view(c);
    const sum = (f) => v.rows.reduce((a, r) => a + r[f], 0);
    check('nine teams, wins match losses', v.rows.length === 9 && sum('w') === sum('l') && sum('d') % 2 === 0 && sum('t') % 2 === 0);
    v.rows.forEach((r, j) => {
      check('points', r.pts === 12 * r.w + 6 * r.t + 4 * r.d - r.ded && r.m === r.w + r.l + r.d + r.t, r);
      check('in order', !j || v.rows[j - 1].pct >= r.pct);
    });
    const me = v.rows.find((r) => r.team === country);
    if (x && !x.final) check('your Tests are all there', me.m === count && (k % 3 === 0 || (me.w === w && me.d === d && me.t === t)), [me, count, w, d, t]);
    if (v.next && v.next.final) check('only the top two', v.rows.slice(0, 2).some((r) => r.team === country) && v.rows.slice(0, 2).some((r) => r.team === v.next.against));
    if (v.champions) {
      cycles++;
      finals += !!(x && x.final);
      shared += v.champions.length > 1;
      if (x && x.final && there) check('the final is yours to win', res === 'w' ? v.champions[0] === country : res === 'l' ? v.champions[0] !== country : v.champions.length === 2);
      check('champions were in the top two', v.champions.every((q) => v.rows.slice(0, 2).some((r) => r.team === q)));
      check('six series, three at home', !x || (sides.length === 6 && new Set(sides.map((q) => q.split(' true')[0].split(' false')[0])).size === 6 && sides.filter((q) => / true/.test(q)).length === 3), sides);
      const won = !!(x && x.final && there && v.champions.length === 1 && v.champions[0] === country);
      cups += won;
      check('a title only for a final you played in and won', v.titles.length === (had = won ? had + 1 : had), [v.titles, had]);
      v.champions.forEach((q) => (champs[q] = (champs[q] || 0) + 1));
      v.rows.forEach((r) => (lengths[r.team] = [Math.min(r.m, (lengths[r.team] || [99])[0]), Math.max(r.m, (lengths[r.team] || [0, 0])[1])]));
      pcts.push(v.rows.map((r) => r.pct));
      sides = []; count = w = d = t = 0;
    }
  }
}
console.log(`${cycles} championships, you in ${finals} finals and won ${cups}, ${shared} shared`);
console.log('Tests each:', Object.entries(lengths).map(([a, b]) => `${a} ${b.join('-')}`).join(', '));
console.log('average percentage by place:', pcts[0].map((_, i) => Math.round(pcts.reduce((a, p) => a + p[i], 0) / pcts.length)).join(' '));
console.log('won by:', Object.entries(champs).sort((a, b) => b[1] - a[1]).map((x) => x.join(' ')).join(', '));
