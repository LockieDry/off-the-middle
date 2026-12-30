// Closing the game in the middle of a ball must not undo it.
//   node test/leaving.js
['math', 'physics', 'strokes', 'batting', 'bowling', 'fielding', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
let bad = 0;
const ok = (is, what) => { console.log(`${is ? 'ok  ' : 'FAIL'} ${what}`); if (!is) bad++; };
// Saved and loaded again, as it is when the page closes.
const reopen = (m) => JSON.parse(JSON.stringify(m));

for (const stage of [0, 1, 2, 3]) {
  const fresh = (n) => {
    const c = C.create('Tester', 'Australia');
    c.stage = stage;
    return C.mend(C.open(c, CK.rng(n)));
  };
  const at = `level ${stage}:`;
  let m = fresh(1);
  C.decide(m, { runs: 0, how: 'c gully b Thorne', bowl: 'Thorne' });
  m = reopen(m);
  ok(C.settle(m) && m.out === 'c gully b Thorne' && m.balls === 1 && C.ended(m), `${at} a catch in the air still gets you out`);

  m = fresh(2);
  const team = m.team;
  C.decide(m, { runs: 6, how: '', six: true, metres: 81.5, bowl: 'Akers' });
  m = reopen(m);
  ok(C.settle(m) && m.runs === 6 && m.sixes === 1 && m.longest === 81.5 && m.team === team + 6 && !m.out, `${at} so does a six on its way`);
  ok(!C.settle(m) && m.runs === 6 && m.balls === 1, `${at} but only once`);

  m = fresh(3);
  C.decide(m, { runs: 4, how: '', four: true, bowl: 'Akers' });
  C.ball(m, 4, '', true); // it finished, and an older page left the note behind
  ok(!C.settle(reopen(m)) && m.runs === 4, `${at} nothing counts twice`);

  m = fresh(4);
  ok(!C.settle(m) && !m.balls, `${at} nothing decided, nothing entered`);
  m.given = 'Maddox';
  ok(C.settle(m) && m.out === 'lbw b Maddox' && !m.given, `${at} given out lbw stands`);
}
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
