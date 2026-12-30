// How long does it take to get to Test cricket?   node test/career.js
// Runs careers for batters of different ability, using how each does ball by ball
// in test/sim.js (runs a ball while in, chance of getting out).
['math', 'physics', 'sponsors', 'conditions', 'testmatch', 'championship', 'career'].forEach((f) => require('../js/' + f));
const CK = globalThis.CK;
const C = CK.Career;
// chance of [out, four, one] per ball at each stage
const WHO = {
  newcomer: [[0.05, 0.08, 0.27], [0.07, 0.08, 0.26], [0.07, 0.08, 0.27], [0.08, 0.07, 0.29]],
  novice: [[0.05, 0.22, 0.3], [0.07, 0.22, 0.3], [0.07, 0.2, 0.3], [0.09, 0.2, 0.3]],
  decent: [[0.02, 0.25, 0.25], [0.02, 0.28, 0.25], [0.025, 0.28, 0.25], [0.03, 0.28, 0.25]],
};
// The strike, by hand: [balls into the over before this one, runs] -> still facing?
for (const [before, runs, want] of [[0, 1, false], [0, 2, true], [2, 3, false], [3, 0, true], [3, 4, true], [5, 1, true], [5, 0, false], [5, 2, false]]) {
  const m = Object.assign(C.open(C.create('x', 'India'), CK.rng(1)), { all: before, over: [], target: 0 });
  C.ball(m, runs, '');
  if (m.strike !== want) throw new Error(`strike wrong after ${runs} off ball ${before + 1}`);
}
// Two devices, one career: nothing lost, nothing twice, and the same level as the database.
{
  const inn = (r, i) => ({ r, b: 20 + i, o: 'out', f: 1, x: 0, w: true, v: 'x' });
  const saved = (log) => ({ id: 'a', name: 'x', country: 'India', pass: true, log: log.map((l) => ({ ...l, v: undefined })) });
  const runs = (c) => c.log.map((l) => l.r).join();
  const all = [30, 25, 40, 10, 12, 60, 44].map(inn);
  const check = (what, ok) => {
    if (!ok) throw new Error(`two devices: ${what}`);
  };
  const c = C.fromSaved(saved(all));
  check('opens', runs(c) === '30,25,40,10,12,60,44' && c.sent === 7 && c.stage === 1 && c.since === 5);
  const b = C.fromSaved(saved(all.slice(0, 2)));
  b.log.push(inn(99, 0));
  C.merge(b, saved(all.slice(0, 3)));
  check('keeps both', runs(b) === '30,25,40,99' && b.sent === 3);
  const d = C.fromSaved(saved(all.slice(0, 2)));
  d.log.push(all[2]);
  check('no repeats', !C.merge(d, saved(all.slice(0, 3))) && runs(d) === '30,25,40' && d.sent === 3);
  check('nothing new', !C.merge(d, saved(all.slice(0, 3))));
  const e = C.fromSaved(saved(all.slice(0, 4)));
  C.open(e, CK.rng(1));
  C.merge(e, saved(all.slice(0, 5)));
  check('live match from an old level is dropped', e.stage === 1 && !e.live);
}
// The batting order: start at 5, up with runs, down without, and the same from any device.
{
  const check = (what, ok) => {
    if (!ok) throw new Error(`order: ${what}`);
  };
  const log = (n, r, s = 0) => Array.from({ length: n }, () => ({ s, r, b: 30, o: 'b', f: 0, x: 0 }));
  const at = (l, stage = l.length ? l[l.length - 1].s : 0) => C.order({ log: l, stage });
  check('starts at 5', at([]) === 5 && at(log(3, 90)) === 5);
  check('up one place at a time', at(log(4, 30)) === 4 && at(log(8, 30)) === 3 && at(log(12, 30)) === 2);
  check('no higher than opening', at(log(40, 90)) === 2);
  check('stays put on middling scores', at(log(40, 10)) === 5);
  check('down, but not past 6', at(log(4, 0)) === 6 && at(log(40, 0)) === 6);
  check('and back', at([...log(12, 30), ...log(4, 0)]) === 3);
  check('a new side starts you at 5', at(log(12, 30), 1) === 5 && at([...log(12, 30), ...log(3, 90, 1)]) === 5);
  check('and you work up again', at([...log(12, 30, 2), ...log(4, 60, 3)]) === 4);
  check('dropped, you start at 5 too', at([...log(12, 60, 3)], 2) === 5);
  const c = C.create('x', 'India');
  c.log = log(12, 30);
  const m = C.open(c, CK.rng(3));
  check('openers start at nought', m.team === 0 && m.wkts === 0 && m.mate && m.next === 2);
  c.stage = 3;
  c.log = log(12, 40, 3);
  const t = C.open(c, CK.rng(3));
  check('and in Tests', t.pos === 0 && t.at && t.team === 0 && t.wkts === 0);
}
// Nobody is dropped from high in the order: they come down to No. 5 first.
{
  const inn = (r, s) => ({ s, r, b: 40, o: 'out', f: 1, x: 0, w: true, v: 'x', t: { r, b: 40, o: 'out', f: 0, x: 0 } });
  const fall = (good) => {
    const c = Object.assign(C.create('x', 'India'), { stage: 3 });
    const play = (r) => {
      c.log.push(inn(r, 3));
      return C.review(c);
    };
    for (let i = 0; i < good; i++) play(60);
    const from = C.order(c);
    let n = 1;
    let at = from;
    while (!play(2)) {
      n++;
      at = C.order(c);
    }
    return [from, at, n].join();
  };
  // [where you bat, where you are dropped from, Tests it takes]
  for (const [good, want] of [[0, '5,6,3'], [2, '4,5,3'], [4, '3,5,5'], [6, '2,5,7']]) if (fall(good) !== want) throw new Error(`falling after ${good} good Tests: ${fall(good)}, not ${want}`);
}
// A low score doesn't count against you if you were not out.
{
  const check = (what, ok) => {
    if (!ok) throw new Error(`not outs: ${what}`);
  };
  const inn = (r, o = 'b', s = 1) => ({ s, r, b: 40, o, f: 0, x: 0, w: false });
  const go = (list) => {
    const c = Object.assign(C.create('x', 'India'), { stage: 1 });
    let move = 0;
    for (const i of list) {
      c.log.push(i);
      move = C.review(c);
    }
    return { c, move, spot: C.order(c) };
  };
  check('out cheaply five times, dropped', go([4, 4, 4, 4, 4].map((r) => inn(r))).move === -1);
  const saved = go([4, 4, 4, 4].map((r) => inn(r)).concat(inn(4, '')));
  check('not if you were not out in one', saved.move === 0 && saved.c.stage === 1);
  check('nor down the order', go([4, 4, 4].map((r) => inn(r)).concat(inn(3, ''))).spot === 5 && go([4, 4, 4, 4].map((r) => inn(r))).spot === 6);
  check('nor in the way of going up', go([23, 23, 23, 23, 2, 23].map((r, k) => inn(r, k === 4 ? '' : 'b'))).move === 1 && go([22, 22, 22, 2, 22].map((r, k) => inn(r, k === 3 ? '' : 'b'))).spot === 4);
  check('a good not out counts', go([60, 10, 10, 10, 60].map((r) => inn(r, ''))).move === 1);
  const five = C.form({ log: [30, 25, 28, 21].map((r) => inn(r)).concat(inn(6, ''), inn(5, '')), since: 0, stage: 1 });
  check('low ones still help if there is nothing better', five.runs === 104 && five.spared && C.form({ log: [inn(30), inn(6, '')], since: 0, stage: 1 }).runs === 36);
}
// Picked on several innings, not one good day. From State it takes ten, with two fifties.
{
  const check = (what, ok) => {
    if (!ok) throw new Error(`picked: ${what}`);
  };
  // After how many innings you go up from `stage`, or 0.
  const after = (stage, list) => {
    const c = Object.assign(C.create('x', 'India'), { stage });
    for (const [k, r] of list.entries()) {
      c.log.push({ s: stage, r, b: 40, o: 'b', f: 0, x: 0 });
      if (C.review(c) === 1) return k + 1;
    }
    return 0;
  };
  check('one big score is not enough', after(0, [120, 0, 0, 0]) === 0 && after(0, [120, 0, 0, 0, 0]) === 5);
  check('nor at District', after(1, [150, 20]) === 0 && after(1, [23, 23, 23, 23, 23]) === 5);
  const ten = [60, 55, 16, 16, 16, 16, 16, 16, 16, 5];
  check('250 from ten with two fifties', after(2, ten) === 0 && after(2, [...ten.slice(0, 9), 25]) === 10);
  check('not without the fifties', after(2, Array(20).fill(30)) === 0 && after(2, [200, ...Array(9).fill(20)]) === 0);
  check('not before the tenth', after(2, [150, 150, 40]) === 0);
  const two = Object.assign(C.create('x', 'India'), { stage: 2 });
  for (let k = 0; k < 5; k++) two.log.push({ s: 2, r: 52, b: 60, o: 'b', f: 0, x: 0, t: { r: 10, b: 20, o: 'b', f: 0, x: 0 } });
  check('both innings of a match count', C.chase(two).picked && C.chase(two).played === 10);
  // A page left open since the old rules thinks it has been picked: the database knows better.
  const log = [0, 1].flatMap((s) => Array.from({ length: 5 }, () => ({ s, r: 30, b: 40, o: 'out', f: 0, x: 0, w: false })));
  const old = C.fromSaved({ id: 'a', name: 'x', country: 'India', stage: 2, since: 10, log });
  Object.assign(old, { stage: 3, since: 8 });
  C.open(old, CK.rng(1));
  const db = { id: 'a', name: 'x', country: 'India', stage: 2, since: 10, log };
  check('the database has the last word', C.merge(old, db) && old.stage === 2 && old.since === 10 && !old.live && !C.merge(old, db));
  old.stage = 3;
  old.log.push({ s: 3, r: 5, b: 9, o: 'out', f: 0, x: 0 });
  C.merge(old, db);
  check('but not over a match it has yet to hear about', old.stage === 3);
}
// A career saved under older rules keeps the levels it had, and goes on from there.
{
  const log = [[0, 95], [1, 3], [1, 4], [0, 40]].map(([s, r]) => ({ s, r, b: 40, o: 'out', f: 0, x: 0, w: false }));
  const c = C.fromSaved({ id: 'a', name: 'x', country: 'India', stage: 0, since: 3, log });
  if (c.log.map((i) => i.s).join() !== '0,1,1,0' || c.stage !== 0 || c.since !== 3) throw new Error('old levels were rewritten');
}
// Age: ten matches a year whatever the level, and which hand you bat with.
{
  const check = (what, ok) => {
    if (!ok) throw new Error(`age: ${what}`);
  };
  const inn = (r, s = 0) => ({ s, r, b: 40, o: 'out', f: 1, x: 0, w: true, v: 'x' });
  const c = C.create('x', 'India', true);
  check('starts at 17', C.age(c) === 17 && !C.fade(c));
  check('ages for the leaderboard', C.ageAfter(9) === 17 && C.ageAfter(10) === 18 && C.ageAfter(72) === 24);
  const play = (n, r) => {
    for (let i = 0; i < n && !c.done; i++) {
      c.log.push(inn(r, c.stage));
      C.review(c);
    }
  };
  play(100, 0);
  check('27 after 100, and the local club puts up with anyone young', C.age(c) === 27 && !c.done && C.want(c).floor === 0);
  const t = { ...c, log: c.log.map((i) => ({ ...i, s: 3 })) };
  check('the same at every level', C.age(t) === 27);
  play(200, 5);
  check(`not picked any more (${C.age(c)})`, c.done && c.stage === 0 && C.age(c) === 37);
  const saved = { id: 'a', name: 'x', country: 'India', left: true, log: c.log.slice() };
  const d = C.fromSaved(saved);
  check('the same on another device', d.done && d.left && d.log.length === c.log.length);
  const e = C.create('x', 'India', true);
  C.merge(e, { ...saved, left: false, log: [] });
  check('a hand not sent yet is kept', e.left);
}
for (const who in WHO) {
  const reach = [], peak = [0, 0, 0, 0], end = [0, 0, 0, 0];
  const at = [[], [], [], []];
  let wins = 0, games = 0, drops = 0, faced = 0, all = 0;
  for (let k = 0; k < 200; k++) {
    const rnd = CK.rng(k + 1);
    const c = C.create('x', 'Australia');
    let top = 0, first = null;
    for (let g = 0; g < 80; g++) {
      const m = C.open(c, rnd);
      const [o, f, s] = WHO[who][c.stage];
      // Tests have a second innings.
      while (!C.ended(m) || C.rest(m, rnd)) {
        const r = rnd();
        if (r < o) C.ball(m, 0, 'b');
        else if (r < o + f) C.ball(m, 4, '', true);
        else C.ball(m, r < o + f + s ? 1 : 0, '');
        if (!C.ended(m) && m.due) C.others(m, rnd);
        if (!C.ended(m) && !m.strike) throw new Error('you are facing without the strike');
        faced += 1;
        if (C.ended(m)) all += m.all;
      }
      const e = C.finish(c, rnd);
      if (c.live || c.stage < 0 || c.stage > 3) throw new Error('bad state');
      games++;
      wins += e.won;
      drops += e.move < 0;
      top = Math.max(top, c.stage);
      if (c.stage === 3 && !first) first = g + 1;
    }
    peak[top]++;
    end[c.stage]++;
    if (first) reach.push(first);
    c.log.forEach((i) => at[i.s].push(i));
    const t = C.stats(c.log);
    if (t.runs !== c.log.reduce((a, i) => a + i.r + (i.t ? i.t.r : 0), 0) || t.matches !== 80) throw new Error('stats');
  }
  reach.sort((a, b) => a - b);
  console.log(`${who.padEnd(9)} reached Tests ${reach.length / 2}% of careers, typically after ${reach[reach.length >> 1] || '-'} matches; after 80 matches at ${end.map((n, i) => `${C.STAGES[i].name} ${n / 2}%`).join(', ')}; won ${Math.round((100 * wins) / games)}%; you face ${Math.round((100 * faced) / all)}% of balls; averages ${at.map((l) => (l.length ? C.stats(l).average.toFixed(0) : '-')).join('/')}; dropped ${(drops / 200).toFixed(1)} times`);
}

// How careers end, if they play on for as long as anyone will have them. Getting out goes
// up with age about as much as AGE=43 does in test/sim.js.
for (const who in WHO) {
  const last = [];
  for (let k = 0; k < 60; k++) {
    const rnd = CK.rng(k + 1);
    const c = C.create('x', 'Australia');
    let test = 0;
    while (!c.done && c.log.length < 430) {
      const m = C.open(c, rnd);
      const [o, f, s] = WHO[who][c.stage];
      const risk = o * (1 + 0.6 * C.fade(c));
      while (!C.ended(m) || C.rest(m, rnd)) {
        const r = rnd();
        if (r < risk) C.ball(m, 0, 'b');
        else if (r < risk + f) C.ball(m, 4, '', true);
        else C.ball(m, r < risk + f + s ? 1 : 0, '');
        if (!C.ended(m) && m.due) C.others(m, rnd);
      }
      if (c.stage === 3) test = C.age(c);
      C.finish(c, rnd);
    }
    last.push([C.age(c), test]);
  }
  const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
  const tests = last.map((l) => l[1]).filter(Boolean);
  console.log(`${who.padEnd(9)} last Test at ${tests.length ? mid(tests) : '-'}, nobody picks them after ${mid(last.map((l) => l[0]))} (${Math.min(...last.map((l) => l[0]))}-${Math.max(...last.map((l) => l[0]))})`);
}
