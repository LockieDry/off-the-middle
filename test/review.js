// Checks lbw reviews: the umpire is mostly right, your partner is worth asking,
// and it is no easier or harder to be out than before.  node test/review.js
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding', 'conditions', 'review'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const { Review } = CK;
const rnd = CK.rng(11);
const n = { pad: 0, given: 0, wrong: 0, missed: 0, old: 0, call: 0 };
const by = { '-1': [0, 0], 0: [0, 0], 1: [0, 0] };
const outs = { all: 0, asked: 0 };
for (let i = 0; i < (+process.env.BALLS || 45000); i++) {
  const bowler = CK.BOWLERS[i % CK.BOWLERS.length];
  const ball = CK.planDelivery(bowler, { level: CK.LEVELS.test, rnd, over: 10, book: [], wear: 0.4 });
  const bat = new CK.Bat(CK.LEVELS.test);
  bat.foot = CK.idealFoot(ball.lenZ);
  bat.x = 0.05 + rnd.gauss() * 0.15; // played, and missed
  let part = null;
  for (let t = 0; t < 1.5 && !part && ball.p[2] < 1.1; t += 0.001) {
    CK.stepDelivery(ball, 0.001);
    if (ball.p[2] > bat.planeZ + 0.12) part = CK.hitsBody(bat, ball.p);
  }
  if (part !== 'pad') continue;
  n.pad++;
  const f = Review.facts(ball, true);
  const was = CK.lbw(ball, true).out;
  const truth = Review.track(f).verdict;
  // Tracking must agree with the plain laws, except where it is umpire's call.
  if (truth === 'out' && !was) throw new Error('tracking says out, the laws say not');
  if (truth === 'not' && was) throw new Error('tracking says not out, the laws say out');
  n.old += was;
  const u = Review.umpire(f, rnd);
  if (!u.out) { n.missed += truth === 'out'; continue; }
  n.given++;
  n.wrong += truth === 'not';
  n.call += truth === 'call';
  outs.all += truth !== 'not';
  const p = Review.partner(f, rnd);
  by[p.sure][0]++;
  by[p.sure][1] += truth === 'not';
  outs.asked += !(p.sure === 1 && truth === 'not');
}
const pc = (a, b) => `${((100 * a) / b).toFixed(0)}%`;
console.log(`${n.pad} on the pad. Out before: ${pc(n.old, n.pad)}. Given now: ${pc(n.given, n.pad)}, ${pc(outs.all, n.pad)} if you always review, ${pc(outs.asked, n.pad)} going by your partner when certain`);
console.log(`Of those given: ${pc(n.wrong, n.given)} wrong, ${pc(n.call, n.given)} umpire's call. Plumb ones not given: ${pc(n.missed, n.old)}`);
for (const [k, name] of [['-1', 'Looked out'], ['0', 'Close'], ['1', 'Review it']]) console.log(`  "${name}": said ${pc(by[k][0], n.given)} of the time, and the review works ${pc(by[k][1], by[k][0])}`);
const rate = (k) => by[k][1] / by[k][0];
if (!(rate('-1') < 0.1 && rate('1') > 0.5 && rate('0') > rate('-1') && rate('1') > rate('0'))) throw new Error('your partner is no use');
if (Math.abs(n.given - n.old) > 0.1 * n.old || outs.all < 0.8 * n.old) throw new Error('lbws are now much more or less common');
console.log('ok');
