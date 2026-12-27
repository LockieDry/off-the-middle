// Sponsors: that deals start, renew, end and follow you between devices as they should,
// and how full the bat gets for players of different ability.
['math', 'sponsors', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const S = CK.Sponsors;
const C = CK.Career;
const check = (what, ok) => {
  if (!ok) throw new Error(what);
};
const inn = (r) => ({ r, b: 20, o: 'out', f: 1, x: 0, w: true, v: 'x' });
const bat = (c, ...runs) => {
  for (const r of runs) {
    c.log.push({ ...inn(r), s: c.stage });
    C.review(c);
  }
};
const c = C.create('x', 'India');
check('nothing before you have played', !S.offer(c));
bat(c, 0);
let o = S.offer(c);
check('an offer even after a duck, from the smallest', o && o.k === 0 && o.picks.length === 2 && o.picks.every((s) => s.tier === 0));
check('the same offer if you look again', S.offer(c).picks.join() === o.picks.join() && !S.sign(c, 'air'));
S.sign(c, '');
check('turned down', !S.offer(c) && !S.active(c).length && S.tidy(c).length === 1);
bat(c, 3);
o = S.offer(c);
check('they come back', o && S.sign(c, o.picks[1].id) && S.active(c).length === 1 && c.deals.length === 1);
bat(c, 10, 10, 10, 10);
check('running', S.active(c)[0].runs === 40 && S.active(c)[0].left === 1 && !S.offer(c));
const good = JSON.parse(JSON.stringify(c));
bat(good, 10);
check('renewed', S.active(good)[0].terms === 1 && S.active(good)[0].runs === 0);
bat(c, 9);
check('ended', !S.active(c).length && S.offer(c) && !S.tidy(c).length);
// Two devices.
const other = C.create('x', 'India');
check('merge', S.merge(good, [{ k: 1, m: 6, s: 'air' }]) && S.active(good).length === 2 && !S.merge(good, good.deals));
check('order of keys does not matter', S.same([{ s: 'a', m: 1, k: 0 }], [{ k: 0, m: 1, s: 'a' }]) && !S.same([], [{ k: 0, m: 1, s: 'a' }]));
check('rubbish is ignored', !S.active({ log: [], deals: [{ k: 9, m: 0, s: 'pies' }, { k: 0, m: 0, s: 'nope' }] }).length && !S.merge(other, null) && !S.merge(other, [null, 3]));

for (const [who, avg] of [['newcomer', 9], ['novice', 18], ['decent', 32], ['expert', 55]]) {
  let on = 0, lost = 0, kept = 0, offers = 0, n = 0;
  const top = [0, 0, 0, 0];
  for (let k = 0; k < 300; k++) {
    const rnd = CK.rng(k + 1);
    const p = C.create('x', 'India');
    for (let i = 0; i < 40; i++) {
      const was = S.active(p);
      bat(p, Math.floor(-Math.log(1 - rnd()) * avg));
      const now = S.active(p);
      for (const d of was) {
        const x = now.find((y) => y.s === d.s);
        lost += x ? 0 : 1;
        kept += x && x.terms > d.terms ? 1 : 0;
      }
      const q = S.offer(p);
      if (q) {
        offers++;
        check('signs', S.sign(p, rnd.pick(q.picks).id));
      }
      const have = S.active(p);
      check('never two on one spot, or the same name twice', new Set(have.map((d) => d.k)).size === have.length && new Set(have.map((d) => d.s)).size === have.length && have.length <= 3);
      on += have.length;
      n++;
    }
    for (const d of S.active(p)) top[d.sponsor.tier]++;
  }
  console.log(`${who.padEnd(9)} averages ${avg}: ${(on / n).toFixed(1)} stickers at a time, ${(offers / 300).toFixed(1)} offers in 40 matches, ${Math.round((100 * kept) / (kept + lost))}% of deals renewed; after 40 matches ${top.map((t) => (t / 300).toFixed(1)).join('/')} from small to big`);
}
