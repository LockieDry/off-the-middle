// Sponsors: that deals start, renew, end and follow you between devices as they should,
// and how full the bat gets for players of different ability.
['math', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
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

// Money: paid by the match, with the bonus only when the runs are made.
{
  const p = C.create('x', 'India');
  const play = (r) => {
    C.open(p, CK.rng(1));
    C.ball(p.live, r, 'b Thorne');
    return C.finish(p, CK.rng(2));
  };
  let f = play(5);
  check('first match pays the fee alone', f.fee === 50 && !f.paid.length && C.money(p).total === 50);
  p.deals = [{ k: 0, m: 1, s: 'tools' }, { k: 1, m: 1, s: 'pies' }];
  for (const r of [10, 10, 10, 10]) f = play(r);
  check('every match', p.log.slice(1).every((i) => i.e === 40) && f.paid.every((x) => !x.bonus));
  play(10);
  check('and the bonus', p.log[5].e === 40 + 100 + 250);
  p.log.push(...[0, 0, 0, 0].map((r) => ({ ...inn(r), s: 0, e: 0 })));
  play(0);
  check('no bonus if they leave, but the match is paid', p.log[10].e === 40 && !S.active(p).length);
  // The database has the same numbers.
  const sql = require('fs').readFileSync(require('path').join(__dirname, '../supabase/careers.sql'), 'utf8');
  const list = (a) => `array[${a.join(', ')}]`;
  check('fees match the database', sql.includes(list(C.STAGES.map((x) => x.fee))));
  const most = S.PAY.map((_, t) => 3 * Math.max(...S.LIST.filter((x) => x.tier === t).map((x) => S.pay(x).match + S.pay(x).bonus)));
  check('and so does the most a match can pay', sql.includes(list(most)));
}

for (const [who, avg] of [['newcomer', 9], ['novice', 18], ['decent', 32], ['expert', 55]]) {
  let cash = 0, on = 0, lost = 0, kept = 0, offers = 0, n = 0;
  const top = [0, 0, 0, 0];
  for (let k = 0; k < 300; k++) {
    const rnd = CK.rng(k + 1);
    const p = C.create('x', 'India');
    for (let i = 0; i < 40; i++) {
      const was = S.active(p);
      bat(p, Math.floor(-Math.log(1 - rnd()) * avg));
      p.log[p.log.length - 1].e = S.owed(was, p).reduce((a, x) => a + x.match + x.bonus, 0);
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
    cash += C.money(p).sponsors;
    for (const d of S.active(p)) top[d.sponsor.tier]++;
  }
  console.log(`${who.padEnd(9)} averages ${avg}: ${(on / n).toFixed(1)} stickers at a time, ${(offers / 300).toFixed(1)} offers in 40 matches, ${Math.round((100 * kept) / (kept + lost))}% of deals renewed; after 40 matches ${top.map((t) => (t / 300).toFixed(1)).join('/')} from small to big, $${Math.round(cash / 300).toLocaleString()} from sponsors`);
}
