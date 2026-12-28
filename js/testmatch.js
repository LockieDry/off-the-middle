// A Test match: five days of 90 overs, two innings each, and it can be a draw.
//
// You only bat; the other innings are worked out an over at a time. The match object
// is the career's live one (js/career.js), which keeps your innings and your team's
// score in the same fields as a one-innings match. On top of that a Test has:
//   gone  balls of match time used      inns  every innings so far, the last one is on now
//   pos   wickets down when you go in   my    your finished innings
//   end   { won, drawn, text } once it is over
// The pitch, the weather and any rain to come are from js/conditions.js.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;
  const SESSION = 180; // balls: 30 overs
  const DAY = 3 * SESSION;
  const FULL = 5 * DAY;
  const CHANGE = 12; // balls lost when one side goes in after the other
  const RATE = 3.4; // runs an over
  const WICKET = 0.087; // chance of a wicket in an over
  // `luck` is how each innings goes: some sides collapse and some pile them on, though
  // nobody makes 500 batting last.
  const WEAR = 0.55; // how much likelier a wicket is on the last day, when the pitch has gone

  const T = { FULL };
  const now = (m) => m.inns[m.inns.length - 1];
  const total = (m, us) => m.inns.reduce((a, i) => a + (i.us === us ? i.runs : 0), 0);
  const left = (m) => FULL - m.gone;
  const by = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  T.now = now;
  T.left = left;
  T.day = (m) => Math.min(5, Math.floor(m.gone / DAY) + 1);
  T.session = (m) => ['morning', 'afternoon', 'evening'][Math.floor((Math.min(m.gone, FULL - 1) % DAY) / SESSION)];
  T.lead = (m, us = true) => total(m, us) - total(m, !us);
  T.over = (m) => {
    const i = now(m);
    return !!(m.end || i.wkts >= 10 || i.dec || (i.target && i.runs >= i.target) || m.gone >= FULL);
  };

  // Runs an over, and the chance of a wicket, for whoever is in now.
  T.mood = function (m) {
    const i = now(m);
    const n = m.inns.length - 1;
    let rate = RATE;
    let wkt = WICKET * (1 + WEAR * CK.crumble(CK.Conditions.wear(m, m.gone / FULL))) * CK.Conditions.pitch(m).hard * (CK.Conditions.cloud(m, T.day(m)) > 0.5 ? 1.08 : 1) * (i.us ? 1 : 1 / m.q) * i.luck * (i.wkts >= 7 ? 1.5 : i.wkts < 3 ? 0.9 : 1);
    if (i.target) {
      const want = (i.target - i.runs) / Math.max(1, left(m) / 6);
      if (want > 5.5 || (want > RATE && i.wkts >= 7)) {
        // Out of reach: bat for the draw.
        rate = 2;
        wkt *= 0.72;
      } else if (want > RATE) {
        rate = want * 1.05;
        wkt *= rate / RATE;
      }
    } else if (n === 2 && T.lead(m, i.us) > 230) {
      rate = 4.4;
      wkt *= 1.3;
    }
    return { rate, wkt };
  };

  // Does the captain call them in? Asked at the end of each over.
  function declares(m) {
    const i = now(m);
    const n = m.inns.length - 1;
    const overs = left(m) / 6;
    const lead = T.lead(m, i.us);
    if (i.us) {
      // Not before you have had a bat, and not when you are near a milestone.
      if (!m.my.length && !m.at) return false;
      if (m.at && !m.out && [50, 100, 150, 200, 250, 300].some((x) => m.runs < x && m.runs >= x - (x === 50 ? 10 : 15))) return false;
    }
    if (n === 0) return i.runs >= 600 || (i.runs >= 480 && overs < 290);
    if (n === 1) return lead >= 300 || (lead >= 180 && overs < 210);
    // Setting a target: more than they could get in the time, and out of reach of anyone
    // if there is plenty of it. Check how often this goes wrong with test/testmatch.js.
    return n === 2 && overs >= 12 && lead > Math.min(540, 215 + 2.6 * overs);
  }

  // Some balls of the innings that is on.
  T.add = function (m, runs, out, balls = 1) {
    const i = now(m);
    i.runs += runs;
    i.wkts += out ? 1 : 0;
    i.balls += balls;
    m.gone += balls;
    if (i.us) {
      m.team = i.runs;
      m.wkts = i.wkts;
    }
    if (m.gone % 6) return;
    // Rain: the rest of the session, or of the day, is lost.
    if (m.rain && m.rain.length && m.gone >= m.rain[0].at) {
      const { to } = m.rain.shift();
      if (to > m.gone) {
        m.wet = (to - m.gone) / 6;
        m.gone = to;
        m.brk = 'Rain stops play';
      }
    } else if (m.gone % SESSION === 0) m.brk = ['Lunch', 'Tea', 'Stumps'][(m.gone / SESSION - 1) % 3];
    if (!T.over(m) && declares(m)) i.dec = true;
  };

  function begin(m, us, rnd) {
    const n = m.inns.length;
    const i = { us, runs: 0, wkts: 0, balls: 0, dec: false, target: 0, luck: clamp(1 + 0.32 * rnd.gauss(), n === 3 ? 0.78 : 0.5, 1.8) };
    if (n) m.gone = Math.min(FULL, Math.ceil(m.gone / 6) * 6 + CHANGE);
    if (n === 3) i.target = T.lead(m, !us) + 1;
    m.inns.push(i);
    if (us) Object.assign(m, { at: false, team: 0, wkts: 0, target: i.target });
  }

  const finish = (m, won, drawn, text) => (m.end = { won, drawn, text });

  // One innings is over. Start the next, or settle the match.
  function next(m, rnd) {
    const i = now(m);
    const n = m.inns.length;
    const lead = T.lead(m, i.us); // of the side that has just batted
    const beat = (us, how) => finish(m, us, false, `${us ? 'Beat' : 'Lost to'} ${m.against} by ${how}`);
    if (i.target && i.runs >= i.target) return beat(i.us, by(10 - i.wkts, 'wicket'));
    if (n === 4 && i.wkts >= 10) return lead ? beat(!i.us, by(-lead, 'run')) : finish(m, false, false, `Match tied with ${m.against}`);
    if (n === 3 && i.wkts >= 10 && lead < 0) return beat(!i.us, `an innings and ${by(-lead, 'run')}`);
    if (m.gone + CHANGE >= FULL) return finish(m, false, true, `Match drawn with ${m.against}`);
    // 200 behind on first innings: they can be sent straight back in.
    if (n === 2 && lead <= -200 && rnd() < 0.6) {
      m.follow = true;
      return begin(m, i.us, rnd);
    }
    begin(m, !i.us, rnd);
  }

  // Your turn: a fresh innings, coming in at the fall of a wicket.
  function goIn(m, mates) {
    Object.assign(m, {
      at: true, start: [m.team, m.wkts], mate: mates[m.wkts], next: m.wkts + 2, brk: '',
      runs: 0, balls: 0, fours: 0, sixes: 0, longest: 0, out: '', all: 0, over: [], strike: true, due: false,
    });
  }

  // Play on without you. True when it is your turn to bat, false when the match is over.
  T.run = function (m, rnd, mates) {
    while (!m.end) {
      while (!T.over(m)) {
        const i = now(m);
        if (i.us && !m.at && i.wkts >= m.pos) {
          goIn(m, mates);
          return true;
        }
        const { rate, wkt } = T.mood(m);
        // The last over of an innings can be a short one, if you were out in the middle of it.
        const balls = 6 - (m.gone % 6);
        const out = rnd() < wkt * (balls / 6);
        const got = Math.max(0, Math.round((rate + rnd.gauss() * 2.2) * (balls / 6)));
        T.add(m, i.target ? Math.min(got, i.target - i.runs + 3) : got, out, balls);
      }
      next(m, rnd);
    }
    return false;
  };

  T.open = function (base, us, rnd, mates) {
    const m = Object.assign(base, { us, gone: 0, inns: [], my: [], q: rnd.range(0.85, 1.15), at: false, end: null, brk: '', target: 0 });
    begin(m, rnd() < 0.5, rnd);
    T.run(m, rnd, mates);
    return m;
  };

  // Your innings is over: note it down, and play on.
  T.rest = function (m, rnd, mates) {
    if (m.balls || m.out) {
      m.my.push({ r: m.runs, b: m.balls, o: m.out, f: m.fours, x: m.sixes, d: m.longest || 0 });
      now(m).you = `${m.runs}${m.out ? '' : '*'}`;
    }
    return T.run(m, rnd, mates);
  };

  // ---- in words -------------------------------------------------------------------
  // How the match stands for your side.
  T.stand = function (m) {
    const i = now(m);
    const overs = Math.ceil(left(m) / 6);
    if (i.target && i.us) return `Chasing ${i.target}, with ${by(overs, 'over')} left`;
    if (i.us && m.inns.length === 1) return 'First innings of the match';
    const lead = T.lead(m);
    return lead > 0 ? `You lead by ${lead}` : lead < 0 ? `You trail by ${-lead}` : 'Scores are level';
  };
  // Which of your side's innings this is.
  T.which = (m) => (m.inns.filter((i) => i.us).length > 1 ? '2nd innings' : '1st innings');
  T.score = (i) => (i.wkts >= 10 ? `${i.runs}` : `${i.runs} for ${i.wkts}${i.dec ? ' dec' : ''}`);
  T.card = (m) => m.inns.map((i, k) => ({
    who: i.us ? m.us : m.against,
    which: m.inns.slice(0, k).some((j) => j.us === i.us) ? '2nd' : '1st',
    score: T.score(i),
    overs: Math.floor(i.balls / 6) + (i.balls % 6 ? `.${i.balls % 6}` : ''),
    you: i.you || '',
  }));

  CK.TestMatch = T;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
