// Career mode: one batter, from the local club to Test cricket.
//
// You bat once a match, until you are out or the overs run out. Tests are the full five
// days and State matches four, with two innings: see js/testmatch.js. The strike changes as in any match: when
// your partner is facing, those balls happen off screen. So there is a real score and a
// real result. The selectors go on your last few innings at the level you are at.
//
// The log of innings is the only record; every statistic is worked out from it. The
// promotion rule is repeated in supabase/careers.sql: change both together.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;

  // `need`: runs in your last `over` innings (five, if it doesn't say) to be picked for the next
  // level, with at least `fifties` scores of fifty or more. You have to have played that many.
  // `floor`: fewer than this in five innings and you are dropped, if you bat at No. 5 or lower.
  // `up` and `down`: runs an innings, over your last four, to move up the order or slip down it.
  // `fee`: what you are paid for a match, in dollars.
  // `balls`: the most you can face in an innings (not in State matches or Tests, which are only limited by time). `par`: an over from the others.
  const STAGES = [
    { name: 'Local club', level: 'village', fee: 50, need: 90, floor: 0, up: 16, down: 6, balls: 48, rate: 4.2, wkt: 0.28, against: ['Millbrook', 'Harrow Lane', 'St Aidan\'s', 'Railway Arms', 'Copse Hill', 'Lower Denby'] },
    { name: 'District', level: 'club', fee: 250, need: 115, floor: 25, up: 20, down: 9, balls: 60, rate: 4.1, wkt: 0.25, against: ['Northern Districts', 'Bayside', 'Eastgate', 'Riverlands', 'Port Mallory', 'Westfield'] },
    { name: 'State', level: 'state', fee: 2000, need: 250, over: 10, fifties: 2, floor: 35, up: 25, down: 12, balls: 120, rate: 3.8, wkt: 0.2, against: ['Highland State', 'the Coast', 'Capital Territory', 'the Lakes', 'Southern Plains'] },
    { name: 'Test', level: 'test', fee: 15000, need: Infinity, floor: 45, up: 30, down: 14, balls: 120, rate: 3.5, wkt: 0.17, against: null },
  ];
  const COUNTRIES = ['Afghanistan', 'Australia', 'Bangladesh', 'England', 'India', 'Ireland', 'New Zealand', 'Pakistan', 'South Africa', 'Sri Lanka', 'West Indies', 'Zimbabwe'];
  const MATES = ['Hallam', 'Whitlock', 'Ferris', 'Adeyemi', 'Castell', 'Rowntree', 'Bhatt', 'Quill', 'Tranter', 'Moss', 'Eddery'];
  const LAST = 5;

  // Age goes by the matches played, ten to a year: a real state season, or a year of Tests
  // for a country that plays plenty. It is the same at every level, so getting picked
  // sooner never makes you older.
  const YEAR = 10;
  const DEBUT = 17;
  // Batters are at their best until their early thirties. After FADE it gets harder (see
  // CK.aged in js/batting.js). From DOUBT the selectors want MORE runs from five innings
  // with every year: nobody is made to stop, but form has to be better and better.
  const FADE = 33;
  const DOUBT = 35;
  const MORE = 10;

  const C = { STAGES, COUNTRIES, LAST, FADE, DOUBT };

  // log entries: { s: stage, r: runs, b: balls, o: how out ('' = not out), f: fours, x: sixes, w: won, v: against,
  // d: longest six in metres, e: what sponsors paid, y: drawn, z: tied, t: your second innings { r, b, o, f, x } }
  // `left`: bats left-handed. `handDue`: that hasn't been saved online yet.
  // `done`: too old and out of form for even the local club to pick.
  C.create = (name, country, left = false) => ({ v: 1, name, country, left, handDue: left, stage: 0, since: 0, done: false, log: [], deals: [], live: null, id: null, sent: 0 });

  C.ageAfter = (matches) => DEBUT + Math.floor(matches / YEAR);
  C.age = (c) => C.ageAfter(c.log.length);
  // How far past your best you are: 0 up to FADE, 1 ten years later.
  C.fade = (c) => clamp((C.age(c) - FADE) / 10, 0, 1.2);
  // In words, for the player: it is age, not them. Nothing while you're in your prime.
  C.slowing = function (c, when = `at ${C.age(c)}`) {
    const w = C.fade(c);
    return w ? `The ball seems ${w < 0.35 ? 'a little quicker' : w < 0.75 ? 'quicker' : 'much quicker'} ${when}` : '';
  };
  // What the selectors want from five innings, at your age, and to be picked for the next level.
  const extra = (matches) => MORE * Math.max(0, C.ageAfter(matches) - DOUBT + 1);
  C.want = function (c) {
    const more = extra(c.log.length);
    const { need, floor, over = LAST, fifties = 0 } = STAGES[c.stage];
    return { need: need + (more * over) / LAST, floor: floor + more, over, fifties };
  };

  C.stageName = (c, s = c.stage) => (s === 3 ? `Test cricket for ${c.country}` : `${STAGES[s].name} cricket`);

  // Innings the selectors are looking at: the latest ones since you got to this level.
  const both = (log) => log.flatMap((i) => (i.t ? [i, i.t] : [i]));
  // Being left not out on a low score (under `up`) is not a failure, so it never counts
  // against you: the scores are looked at with those innings and without, and the better
  // one is used. The database does the same.
  const low = (i, s) => !i.o && i.r < STAGES[s].up;
  const sumOf = (l) => l.reduce((a, i) => a + i.r, 0);
  const better = (all, kept) => (sumOf(kept) > sumOf(all) ? kept : all);
  // `runs`: what they add up to. `count`: how many innings there are to judge you on.
  // `inns`: the ones that were used. `spared`: low not outs that were left out of them.
  // `played`: how many you have had at this level. `last`: how far back to look.
  C.form = function (c, last = LAST) {
    const log = both(c.log.slice(c.since));
    const all = log.slice(-last);
    const kept = log.filter((i) => !low(i, c.stage)).slice(-last);
    const inns = better(all, kept);
    return { inns, runs: sumOf(inns), count: kept.length, spared: inns === kept, played: log.length, fifties: inns.filter((i) => i.r >= 50).length };
  };
  // How close you are to the next level.
  C.chase = function (c) {
    const want = C.want(c);
    const form = C.form(c, want.over);
    return { ...form, want, picked: form.played >= want.over && form.runs >= want.need && form.fifties >= want.fifties };
  };

  // Your place in the order: you start at No. 5 in every new side, going up a level or down.
  // Runs in your last four innings, since you last moved, take you up a place, as far as
  // opening (2), or down to No. 6. Older players need more to go up and to stay put. Like
  // everything else it is worked out from the log. Nobody is dropped from a place they have
  // earned: a bad run has to take you back down to No. 5 first (`career_spot` in
  // supabase/careers.sql works it out the same way, so change both together).
  const START = 5;
  const TOP = 2;
  const LOW = 6;
  const FEW = 4;
  C.order = function ({ log, stage }) {
    let spot = START;
    let seen = [];
    let kept = []; // without the low not outs
    log.forEach((m, k) => {
      if (k && log[k - 1].s !== m.s) {
        seen = [];
        kept = [];
        spot = START;
      }
      seen = [...seen, ...both([m])].slice(-FEW);
      kept = [...kept, ...both([m]).filter((i) => !low(i, m.s))].slice(-FEW);
      if (seen.length < FEW) return;
      const mean = sumOf(better(seen, kept)) / FEW;
      const more = extra(k + 1) / LAST;
      const to = mean >= STAGES[m.s].up + more ? Math.max(TOP, spot - 1) : kept.length === FEW && mean < STAGES[m.s].down + more ? Math.min(LOW, spot + 1) : spot;
      if (to !== spot) seen = kept = [];
      spot = to;
    });
    // Just moved, and yet to play for them.
    return log.length && log[log.length - 1].s !== stage ? START : spot;
  };
  C.safe = (c) => C.order(c) < START; // too high in the order to be dropped
  C.spotName = (spot) => (spot <= TOP ? 'opening' : `No. ${spot}`);
  // What it takes to go up a place, in words.
  C.orderNote = function (c) {
    const spot = C.order(c);
    if (spot <= TOP) return 'You open the batting.';
    return `You bat at No. ${spot}. ${FEW * STAGES[c.stage].up + (FEW * extra(c.log.length + 1)) / LAST} runs in four innings ${spot - 1 <= TOP ? 'and you open' : `moves you up to No. ${spot - 1}`}.`;
  };

  C.stats = function (list) {
    const t = { matches: list.length, outs: 0, runs: 0, balls: 0, fours: 0, sixes: 0, fifties: 0, hundreds: 0, ducks: 0, wins: 0, draws: 0, best: 0, bestOut: true };
    for (const i of list) {
      t.wins += i.w ? 1 : 0;
      t.draws += i.y ? 1 : 0;
    }
    for (const i of both(list)) {
      t.outs += i.o ? 1 : 0;
      t.runs += i.r;
      t.balls += i.b;
      t.fours += i.f;
      t.sixes += i.x;
      t.hundreds += i.r >= 100 ? 1 : 0;
      t.fifties += i.r >= 50 && i.r < 100 ? 1 : 0;
      t.ducks += i.o && !i.r ? 1 : 0;
      if (i.r > t.best || (i.r === t.best && !i.o)) {
        t.best = i.r;
        t.bestOut = !!i.o;
      }
    }
    t.average = t.outs ? t.runs / t.outs : null;
    t.rate = t.balls ? (100 * t.runs) / t.balls : null;
    return t;
  };

  // What match histories show and nothing else needs, for matches the database has.
  // `told`: how many it has been given these for. Matches played elsewhere have none here.
  C.details = (c, most = 200) => c.log.slice(c.told || 0, Math.min(c.sent, (c.told || 0) + most)).map((i, k) => {
    const how = (o) => (o && o !== 'out' ? o : undefined);
    return { m: (c.told || 0) + k + 1, r: i.r, v: i.v, h: how(i.o), h2: i.t ? how(i.t.o) : undefined, q: i.q };
  });

  // Everything earned so far. Fees go by the level of each match.
  C.money = function (c) {
    const fees = c.log.reduce((a, i) => a + STAGES[i.s].fee, 0);
    const sponsors = c.log.reduce((a, i) => a + (i.e || 0), 0);
    return { fees, sponsors, total: fees + sponsors };
  };

  // ---- a match ------------------------------------------------------------------
  const overOf = (st, rnd) => Math.max(0, Math.round(st.rate + rnd.gauss() * 2.4));

  // Once in a long while rain and big scores mean the match is over before you have batted.
  // Nobody wants to play that one: start again.
  function long(base, us, rnd) {
    let m;
    do m = CK.TestMatch.open(base(), us, rnd, MATES);
    while (m.end);
    return m;
  }

  C.open = function (c, rnd) {
    const st = STAGES[c.stage];
    // Tests follow the championship's fixtures, if your country is in it.
    const tie = c.stage === 3 ? CK.Championship.view(c).next : null;
    const against = tie ? tie.against : rnd.pick(st.against || COUNTRIES.filter((x) => x !== c.country));
    const wkts = C.order(c) - TOP; // openers go in at the start
    const W = CK.Conditions;
    if (c.stage === 3) {
      const at = W.venue(c, tie || { against, home: rnd() < 0.5 });
      const base = () => ({ stage: 3, me: c.name, against, pos: wkts, tie, ground: at.ground, pitch: at.pitch, ...W.weather(at.host, 5, rnd) });
      return (c.live = long(base, c.country, rnd));
    }
    if (c.stage === 2) {
      const base = () => ({ stage: 2, me: c.name, against, pos: wkts, tie: null, ...W.local(c.country, rnd, 4, 576) });
      return (c.live = long(base, 'Your state', rnd));
    }
    const over = wkts ? 4 + 3 * wkts + Math.floor(rnd() * 5) : 0;
    const team = Math.round(over * st.rate * rnd.range(0.7, 1.15));
    const overs = (2 * st.balls) / 6;
    let theirs = Math.round(clamp((over + overs * 0.95) * st.rate * (1 + 0.17 * rnd.gauss()), 45, 480));
    // Batting second you know what you need; batting first they chase afterwards.
    const target = rnd() < 0.5 ? Math.max(theirs + 1, team + 30) : 0;
    if (target) theirs = target - 1;
    return (c.live = {
      stage: c.stage, against, ...W.local(c.country, rnd), team, wkts, start: [team, wkts], theirs,
      target,
      mate: MATES[wkts], next: wkts + 2,
      runs: 0, balls: 0, fours: 0, sixes: 0, out: '',
      all: 0, over: [], strike: true, due: false,
    });
  };

  // One ball of the innings, whoever faced it: move the score on and change the strike.
  // `all` counts every ball since you came in, `over` is the current over so far.
  function bowled(m, runs, out) {
    m.all++;
    if (m.inns) CK.TestMatch.add(m, runs, out);
    else {
      m.team += runs;
      m.wkts += out ? 1 : 0;
    }
    if (m.all % 6 === 1) m.over = [];
    m.over.push(out ? 'W' : runs ? String(runs) : '•');
    if (runs % 2) m.strike = !m.strike;
    if (m.all % 6 === 0) m.strike = !m.strike; // the other end now
  }

  C.ball = function (m, runs, how, four, six, metres) {
    m.work = CK.TestMatch.toil(CK.TestMatch.work(m), runs);
    m.seen = CK.TestMatch.seen(m) + 1;
    m.balls++;
    m.runs += runs;
    m.fours += four ? 1 : 0;
    m.sixes += six ? 1 : 0;
    if (six) m.longest = Math.max(m.longest || 0, metres || 0);
    if (how) m.out = how;
    bowled(m, runs, !!how);
    // Something has to happen before you face again.
    m.due = !m.strike || m.all % 6 === 0;
  };

  // A ball counts once it is decided, which can be a while before it is over. `f`:
  // { runs, how, four, six, metres }, with `bowl` for who bowled it. If the game is closed
  // before the ball is dead, `settle` enters it when you come back.
  C.decide = (m, f) => { m.fate = { ...f, at: m.all }; };
  C.settle = function (m) {
    // Out lbw, and closed instead of deciding on a review: the umpire's decision stands.
    const f = m.given ? { runs: 0, how: `lbw b ${m.given}`, bowl: m.given, at: m.all } : m.fate;
    delete m.given;
    delete m.fate;
    if (!f || f.at !== m.all || C.ended(m)) return false;
    m.bowl = f.bowl;
    C.ball(m, f.runs, f.how, f.four, f.six, f.metres);
    return true;
  };

  // Your partner faces until you are back on strike. Returns what happened, in a few
  // words, and how many overs ended on the way. `ends` is called as each one does, and says
  // who bowls the next.
  C.others = function (m, rnd, ends) {
    const st = m.inns ? CK.TestMatch.mood(m) : STAGES[m.stage];
    const k = st.rate / 3.9;
    const over = () => {
      if (ends) m.bowl = ends();
      return 1;
    };
    let overs = m.all % 6 === 0 ? over() : 0;
    let faced = 0;
    let runs = 0;
    let gone = '';
    m.due = false;
    while (!m.strike && !C.ended(m)) {
      const r = rnd();
      const out = r < st.wkt / 6;
      const got = out ? 0 : r > 1 - 0.06 * k ? 4 : r > 1 - 0.13 * k ? 2 : r > 1 - 0.4 * k ? 1 : 0;
      bowled(m, got, out);
      faced++;
      runs += got;
      if (m.all % 6 === 0) overs += over();
      if (out) {
        gone = `${m.mate} is out`;
        if (m.wkts < 10) {
          m.mate = MATES[Math.min(10, m.next)];
          m.next++;
        }
      }
    }
    const back = 'You\'re back on strike';
    const said = m.target && m.team >= m.target ? `${m.mate} hits the winning runs`
      : m.wkts >= 10 ? `${gone}, and that's the innings`
      : m.inns && CK.TestMatch.now(m).dec ? 'Your captain declares'
      : C.ended(m) ? 'Time\'s up'
      : gone ? `${gone}. ${m.mate} comes in, and you're on strike`
      : faced ? `${m.mate} faces ${faced} ball${faced === 1 ? '' : 's'}, makes ${runs}. ${back}`
      : 'End of the over. You keep the strike';
    return { said, overs };
  };

  // Matches left half finished before the strike rotated.
  C.mend = function (m) {
    if (m.over) return m;
    return Object.assign(m, { all: 12 * Math.floor(m.balls / 6) + (m.balls % 6), over: [], strike: true, due: false });
  };

  C.left = (m) => (m.inns ? CK.TestMatch.left(m) : STAGES[m.stage].balls - m.balls);
  C.ended = (m) => (m.inns ? !!m.out || CK.TestMatch.over(m) : !!(m.out || m.wkts >= 10 || C.left(m) <= 0 || (m.target && m.team >= m.target)));

  // Your innings in a Test or State match is over. True if you will bat again: then `wait` is set until
  // you go out there.
  C.rest = (m, rnd) => !!m.inns && (m.wait = CK.TestMatch.rest(m, rnd, MATES));

  // Play out the rest, enter it in the log, and see what the selectors think.
  C.finish = function (c, rnd) {
    const m = c.live;
    if (m.inns) {
      const [a, b] = m.my;
      const i = { s: m.stage, r: a.r, b: a.b, o: a.o, f: a.f, x: a.x, w: m.end.won, v: m.against, d: Math.max(a.d, b ? b.d : 0), e: 0 };
      if (m.end.drawn) i.y = true;
      else if (/tied/.test(m.end.text)) i.z = true;
      if (b) i.t = { r: b.r, b: b.b, o: b.o, f: b.f, x: b.x };
      return enter(c, i, m.end.text);
    }
    const st = STAGES[m.stage];
    let overs = Math.ceil((2 * C.left(m)) / 6);
    while (overs-- > 0 && m.wkts < 10 && !(m.target && m.team >= m.target)) {
      m.team += overOf(st, rnd);
      if (rnd() < st.wkt) m.wkts++;
    }
    if (m.target) m.team = Math.min(m.team, m.target + 3);
    const won = m.target ? m.team >= m.target : m.team > m.theirs;
    const tied = m.team === m.theirs;
    const by = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const result = tied ? `Match tied with ${m.against}`
      : m.target ? (won ? `Beat ${m.against} by ${by(10 - m.wkts, 'wicket')}` : `Lost to ${m.against} by ${by(m.theirs - m.team, 'run')}`)
      : won ? `Beat ${m.against} by ${by(m.team - m.theirs, 'run')}` : `Lost to ${m.against}, who passed your ${m.team}`;
    const i = { s: m.stage, r: m.runs, b: m.balls, o: m.out, f: m.fours, x: m.sixes, w: won, v: m.against, d: m.longest || 0, e: 0 };
    return enter(c, i, result);
  };

  function enter(c, i, result) {
    const m = c.live;
    const deals = CK.Sponsors.active(c);
    i.q = result;
    const was = C.order(c);
    c.log.push(i);
    const paid = CK.Sponsors.owed(deals, c);
    i.e = paid.reduce((a, p) => a + p.match + p.bonus, 0);
    c.live = null;
    return { m, won: i.w, result, fee: STAGES[i.s].fee, paid, move: C.review(c), was, spot: C.order(c) };
  }

  // 1 = picked for the next level, -1 = dropped, 0 = as you were. Dropped from the local
  // club, there is nowhere left to go: `done` is set.
  C.review = function (c) {
    if (c.done) return 0;
    const st = C.want(c);
    const { runs, count } = C.form(c);
    let move = C.chase(c).picked ? 1 : count >= LAST && runs < st.floor ? -1 : 0;
    // Where you batted in the match just played, not where that match has moved you to.
    if (move < 0 && C.safe({ log: c.log.slice(0, -1), stage: c.stage })) move = 0;
    if (move < 0 && !c.stage) c.done = true;
    else if (move) {
      c.stage += move;
      c.since = c.log.length;
    }
    return move;
  };

  // ---- the same career on two devices ---------------------------------------------
  const alike = (a, b) => a.r === b.r && a.b === b.b && a.f === b.f && a.x === b.x && !a.o === !b.o;
  const same = (a, b) => alike(a, b) && !!a.w === !!b.w && !!a.y === !!b.y && !a.t === !b.t && (!a.t || alike(a.t, b.t));

  // Bring in what the database has. Matches played elsewhere come first, then any
  // played here that haven't been sent. Returns true if anything changed.
  C.merge = function (c, saved) {
    c.id = saved.id;
    c.pass = !!saved.pass;
    let signed = CK.Sponsors.merge(c, saved.deals);
    if (!c.handDue && typeof saved.left === 'boolean' && saved.left !== !!c.left) {
      c.left = saved.left;
      signed = true;
    }
    if (saved.log.length <= c.sent) {
      // Nothing new, but the database has the last word on the level: a page left open while
      // the rules changed can have worked out another.
      if (saved.log.length < c.sent || c.log.length > c.sent || c.done || !(saved.stage >= 0) || saved.stage === c.stage) return signed;
      saved.log.forEach((i, n) => { if (i.s >= 0) c.log[n].s = i.s; });
      c.stage = saved.stage;
      c.since = saved.since;
      if (c.live && c.live.stage !== c.stage) c.live = null;
      return true;
    }
    const extra = saved.log.slice(c.sent);
    const mine = c.log.slice(c.sent);
    // A match can have arrived although the answer never came back: don't add it twice.
    let k = 0;
    while (k < mine.length && k < extra.length && same(mine[k], extra[k])) k++;
    const fresh = extra.length > k;
    const log = [...c.log.slice(0, c.sent + k), ...extra.slice(k), ...mine.slice(k)];
    c.sent = saved.log.length;
    if (!fresh) return signed;
    // Work the level out again from the start.
    c.log = [];
    c.stage = c.since = 0;
    c.done = false;
    log.forEach((i, n) => {
      // Matches already saved keep the level they were played at: the rules may have been
      // different then.
      const old = saved.log[n];
      if (old && old.s >= 0 && old.s !== c.stage) {
        c.stage = old.s;
        c.since = n;
      }
      c.log.push({ ...i, s: c.stage });
      C.review(c);
      if (n === saved.log.length - 1 && saved.stage >= 0) {
        c.stage = saved.stage;
        c.since = saved.since;
      }
    });
    if (c.live && (c.done || c.live.stage !== c.stage)) c.live = null;
    return true;
  };

  C.fromSaved = function (saved) {
    const c = C.create(saved.name, saved.country);
    C.merge(c, saved);
    return c;
  };

  CK.Career = C;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
