// Getting your eye in and tiring: node test/seeing.js
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const T = CK.TestMatch;
const C = CK.Career;
let bad = 0;
const ok = (x, what) => { console.log(`${x ? 'ok  ' : 'FAIL'} ${what}`); bad += x ? 0 : 1; };
const L = CK.LEVELS;

const at = (b, w, l = L.test) => CK.seeing(l, b, w).loose;
const set = at(15, 20);
ok(at(0, 0) === 1 && at(7, 7) < 0.7 && at(14, 14) > set && at(200, 20) === set, 'at Test level your eye comes in over the first 15 balls');
ok(set > 0.2 && set < 0.35, `and big shots stay harder than they could be once you're set (${set})`);
ok(at(0, 0, L.village) < 0.3 && at(4, 4, L.village) < 0.1 && at(0, 0, L.backyard) === 0, 'it hardly matters at the local club, and not at all in the backyard');
const weary = (w) => CK.seeing(L.test, 200, w).weary;
ok(weary(90) === 0 && weary(225) > 0 && weary(330) > weary(225) && at(200, 330) === set, 'a long innings takes your energy, but not your eye');

// The same swing each time; only the mistake and how you are seeing it change.
const hit = (loose, { u = 0, v = 0, tau = 0, energy = 9, dirY = 0.95, under = 1, weary = 0 } = {}) => {
  const b = new CK.Bat(L.test);
  b.rnd = () => 0.5;
  Object.assign(b, { loose, weary });
  const o = b.contact({ u: u * b.hw, v, tau, theta: 0, energy, dirX: 0.25 * Math.sign(dirY), dirY, under, x: 0.1, y: 0.4, p: [0.1, 0.4, -0.35], vel: [0, 1, 28], stroke: { cross: 0, glance: 0, loft: 1 } });
  return { m: CK.carry(o.p, o.out), a: Math.atan2(o.out[0], -o.out[2]) / CK.DEG, out: o.out };
};
ok(hit(0).m > 76 && hit(1, { energy: 30 }).m < 100 && hit(0, { energy: 30 }).m < 105, `a clean hit still goes for six (${hit(0).m.toFixed(0)} m), and the hardest there is goes ${hit(0, { energy: 30 }).m.toFixed(0)} m`);
ok(hit(0, { u: 0.6 }).m < hit(0).m - 8 && hit(1, { u: 0.6 }).m < hit(0, { u: 0.6 }).m - 8, 'a slight mistake loses distance, and more so when you have just come in');
ok(hit(1, { tau: 0.4 }).a > hit(0, { tau: 0.4 }).a + 2 && hit(1, { tau: -0.4 }).a < hit(0, { tau: -0.4 }).a - 2, 'and it goes further off the line you meant, either way');
const spent = (o) => hit(0, { weary: 1, ...o });
ok(spent().m < hit(0).m - 15 && spent().m > 65 && Math.abs(spent().a - hit(0).a) < 1, `worn out, a clean hit goes ${spent().m.toFixed(0)} m instead of ${hit(0).m.toFixed(0)}, still where you meant it`);
const same = (o) => JSON.stringify(hit(0, o).out) === JSON.stringify(hit(1, o).out);
ok(same({ energy: 0.4, u: 0.5 }) && same({ energy: 2.5, u: 0.5, under: 0 }), 'blocks and pushes are the same from the first ball');

// The time there is to meet it, for a swing and for a block.
const time = (loose, energy) => { const b = new CK.Bat(L.test); b.loose = loose; b.energy = energy; return b.window.front; };
ok(time(1, 6) < 0.5 * time(0, 6) && time(0.4, 6) > time(1, 6), 'a big shot has less than half the time first ball, and it comes back as you get your eye in');
ok(time(1, 1) === time(0, 1) && time(1, 2.4) === time(0, 2.4), 'a block or a push has all the time it ever had');
ok(hit(1, { tau: 0.6 }).m < 65 && hit(1).m > 70, `first ball, only good timing clears the rope (${hit(1).m.toFixed(0)} m, or ${hit(1, { tau: 0.6 }).m.toFixed(0)} m if it's late)`);

// In a match: it lasts through a saved game, starts again for a new innings, and a break helps.
const rnd = CK.rng(5);
const c = { stage: 3, name: 'Test', country: 'Australia', log: [], order: 5 };
const m = C.open(c, rnd);
ok(T.work(m) === 0, 'you go in fresh');
for (let i = 0; i < 42; i++) C.ball(m, 1, '', false, false, 0);
ok(JSON.parse(JSON.stringify(m)).work === 63, '42 balls and 42 runs is counted, and saved with the match');
const old = { balls: 100, runs: 60 };
ok(T.work(old) === 130, 'an innings begun before this was added is counted from its balls and runs');
ok(T.rested(200, 'Stumps') < T.rested(200, 'Tea') && T.rested(200, 'Tea') < 200, 'tea gives some back, and a night more');
for (const [s, l] of [[2, 'state'], [3, 'test']]) ok(T.SETTLE[s] === L[l].settle, `getting set takes as long in js/testmatch.js as at ${l} level`);
ok(T.unseen({ stage: 3, seen: 60, brk: 'Tea' }) === 10 && T.unseen({ stage: 3, seen: 60, brk: 'Stumps' }) === 5, 'tea costs you 5 balls of your eye in a Test, and a night 10');
let n = 0, was = m.work;
while (!T.over(m) && !n && m.gone < 3000) { T.add(m, 0, false, 6); if (m.brk) n = 1; }
ok(n && m.seen < 15 && CK.seeing(L.test, T.seen(m), 0).eye < 1, 'and it does in a match');
ok(n && m.work < was, `and energy comes back in a match (${m.brk}: ${was} to ${m.work.toFixed(0)})`);
m.out = 'b Akers';
if (C.rest(m, rnd)) ok(m.work === 0 && m.seen === 0 && m.balls === 0, 'fresh again in the second innings');
else console.log('     (no second innings in this one)');
process.exit(bad ? 1 : 0);
