// A Test match: five days of 90 overs, two innings each, and it can be a draw. State
// matches are the same over four days of 96, like the Sheffield Shield.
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
  // Balls in a day, how many days, and how far behind you can be made to follow on.
  const TEST = { day: 540, days: 5, follow: 200 };
  const STATE = { day: 576, days: 4, follow: 150 };
  const shape = (m) => (m.stage === 2 ? STATE : TEST);
  const full = (m) => shape(m).day * shape(m).days;
  const FULL = TEST.day * TEST.days; // a pitch wears by the ball, so this is for both
  const CHANGE = 12; // balls lost when one side goes in after the other
  const RATE = 3.4; // runs an over
  const WICKET = 0.087; // chance of a wicket in an over
  // `luck` is how each innings goes: some sides collapse and some pile them on, though
  // nobody makes 500 batting last.
  const WEAR = 0.55; // how much likelier a wicket is on the last day, when the pitch has gone

  const T = { FULL, full };
  const now = (m) => m.inns[m.inns.length - 1];
  const total = (m, us) => m.inns.reduce((a, i) => a + (i.us === us ? i.runs : 0), 0);
  const left = (m) => full(m) - m.gone;
  const by = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  T.now = now;
  T.left = left;
  T.day = (m) => Math.min(shape(m).days, Math.floor(m.gone / shape(m).day) + 1);
  T.dayDone = (m) => Math.ceil(m.gone / shape(m).day); // at a break: the day it was in
  T.days = (m) => shape(m).days;
  T.kind = (m) => (m.stage === 2 ? 'State match' : 'Test match');
  // How much a long innings has taken out of you (your energy), for CK.seeing: balls and runs both do, and
  // a break gives some of it back. Older matches never kept count.
  T.toil = (work, runs) => work + 1 + runs / 2;
  T.work = (m) => m.work ?? (m.balls || 0) + (m.runs || 0) / 2;
  T.rested = (work, brk) => work * ({ Stumps: 0.45 }[brk] || 0.8);
  // Balls towards getting your eye in. A break costs you some of it, and a night most of it.
  // SETTLE is `settle` in CK.LEVELS, for State and Test matches.
  T.SETTLE = { 2: 12, 3: 15 };
  T.seen = (m) => m.seen ?? (m.balls || 0);
  T.unseen = (m) => (Math.min(T.seen(m), T.SETTLE[m.stage] || 15) * (m.brk === 'Stumps' ? 1 : 2)) / 3;
  T.session = (m) => ['morning', 'afternoon', 'evening'][Math.floor((3 * (Math.min(m.gone, full(m) - 1) % shape(m).day)) / shape(m).day)];
  // The break that ends this session, and how many overs away it is.
  T.until = function (m) {
    const s = shape(m).day / 3;
    return { brk: ['Lunch', 'Tea', 'Stumps'][Math.floor(m.gone / s) % 3], overs: Math.ceil((s - (m.gone % s)) / 6), last: left(m) <= s };
  };
  T.lead = (m, us = true) => total(m, us) - total(m, !us);
  T.over = (m) => {
    const i = now(m);
    return !!(m.end || i.wkts >= 10 || i.dec || (i.target && i.runs >= i.target) || m.gone >= full(m));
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
    const k = full(m) / FULL; // less time, so they get on with it
    if (n === 0) return i.runs >= 600 * k || (i.runs >= 480 * k && overs < 290 * k);
    if (n === 1) return lead >= 300 * k || (lead >= 180 * k && overs < 210 * k);
    // Setting a target: more than they could get in the time, and out of reach of anyone
    // if there is plenty of it. Check how often this goes wrong with test/testmatch.js.
    return n === 2 && overs >= 12 && lead > Math.min(540, 215 + 2.6 * overs);
  }

  // ---- the scorecard --------------------------------------------------------------
  // Who scored what. None of this changes how a match goes: it only shares out the runs
  // and wickets, using numbers worked out from the match itself, so nobody else's luck
  // is touched. An innings keeps:
  //   bat  { n: name, r, b, f, x, h: how out }, in order    in  the two batting    face  0 or 1
  //   bowl { b, r, w, m } for each of ATTACK's five         ends  who is bowling at each end
  //   fow  [score, name, ball] for each wicket
  // The first five bowl; the names of the ones you face are in js/bowling.js.
  const ATTACK = ['Thorne', 'Maddox', 'Akers', 'Pillay', 'Vance'];
  const SKILL = [40, 38, 42, 42, 38, 34, 27, 19, 14, 10, 7]; // roughly what each place averages
  const TOP = {
    Afghanistan: ['Wardak', 'Noorzai', 'Stanikzai', 'Hotak', 'Safi', 'Zaland'],
    Australia: ['Carrick', 'Dunstan', 'Hollis', 'Mercer', 'Pike', 'Tully'],
    Bangladesh: ['Sarkar', 'Chowdhury', 'Talukder', 'Biswas', 'Mondal', 'Sikder'],
    England: ['Ashby', 'Fenwick', 'Hartley', 'Lonsdale', 'Pemberton', 'Selwyn'],
    India: ['Bhandari', 'Deshmukh', 'Kulkarni', 'Menon', 'Rathore', 'Saxena'],
    Ireland: ['Brannigan', 'Cassidy', 'Devlin', 'Garvey', 'Keogh', 'Tierney'],
    'New Zealand': ['Aldridge', 'Cowper', 'Heke', 'Marsden', 'Ngata', 'Selby'],
    Pakistan: ['Bhatti', 'Chaudhry', 'Gondal', 'Lodhi', 'Qureshi', 'Siddiqui'],
    'South Africa': ['Botes', 'Dlamini', 'Kruger', 'Mokoena', 'Naidoo', 'Venter'],
    'Sri Lanka': ['Amarasinghe', 'Dissanayake', 'Fonseka', 'Gunaratne', 'Jayalath', 'Wickrama'],
    'West Indies': ['Baptiste', 'Charles', 'Gittens', 'Joseph', 'Prescod', 'Toussaint'],
    Zimbabwe: ['Chigumba', 'Dube', 'Moyo', 'Ncube', 'Sibanda', 'Tembo'],
    'Highland State': ['Abbot', 'Cairns', 'Drummond', 'Farrow', 'Innes', 'Munro'],
    'the Coast': ['Banks', 'Dorsey', 'Fisher', 'Harbour', 'Marlow', 'Sandford'],
    'Capital Territory': ['Bellamy', 'Crowe', 'Everett', 'Langton', 'Prior', 'Winslow'],
    'the Lakes': ['Brooker', 'Eastwood', 'Gilroy', 'Kendal', 'Poole', 'Waters'],
    'Southern Plains': ['Barlow', 'Cutler', 'Drover', 'Holloway', 'Meadows', 'Stockman'],
  };
  const side = (m, us) => (us ? m.xi : [...TOP[m.against], 'Pillay', 'Vance', 'Thorne', 'Maddox', 'Akers']);
  // Your team's bowlers come in last: quicks first, as in ATTACK.
  const bowlers = (m, us) => (us ? [8, 9, 10, 6, 7].map((k) => m.xi[k]) : ATTACK);
  const luck = (m, k) => {
    let h = Math.imul(m.gone * 31 + k * 7919 + m.inns.length * 104729 + m.inns[0].runs, 2654435761);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };

  const fresh = (n) => ({ n, r: 0, b: 0, f: 0, x: 0, h: '' });
  function openCard(m, i) {
    if (!m.xi) return; // a match from before there were scorecards
    const xi = side(m, i.us);
    Object.assign(i, { bat: [fresh(xi[0]), fresh(xi[1])], in: [0, 1], face: 0, bowl: ATTACK.map(() => ({ b: 0, r: 0, w: 0, m: 0 })), ends: [0, 1], spell: 0, cost: 0, fow: [] });
  }

  // Someone new at this end after a spell, the quicks back with the new ball.
  function change(m, i, e) {
    const over = i.balls / 6;
    if (over && over % 80 < 2) {
      i.ends[e] = over % 80;
      return;
    }
    if (over < 10 || luck(m, 1) > 0.17) return;
    const free = ATTACK.map((_, k) => k).filter((k) => !i.ends.includes(k) && (over % 80 > 12 || k < 3));
    if (free.length) i.ends[e] = free[Math.floor(luck(m, 2) * free.length)];
  }

  function dismissed(m, i, bowler) {
    const them = side(m, !i.us);
    const b = bowlers(m, !i.us)[bowler];
    const r = luck(m, 3);
    if (r < 0.04) return 'run out';
    if (r < 0.23) return `b ${b}`;
    if (r < 0.4) return `lbw b ${b}`;
    if (r < 0.43) return `c & b ${b}`;
    const keeper = i.us ? 5 : m.slot === 5 ? 4 : 5;
    if (bowler > 2 && r < 0.47) return `st ${them[keeper]} b ${b}`;
    // One catch in three is the keeper's.
    const others = them.filter((n, k) => n !== b && k !== keeper);
    return `c ${luck(m, 4) < 0.34 ? them[keeper] : others[Math.floor(luck(m, 5) * others.length)]} b ${b}`;
  }

  // Who is standing there for them, when you are caught. The same man has the same place all
  // match, and nobody catches it off his own bowling. Local sides have no names of their own.
  const CLUB = ['Appleby', 'Birchall', 'Cobbold', 'Fairley', 'Nugent', 'Tilney', 'Ashdown', 'Garrick', 'Loxton', 'Pickard'];
  const PLACES = [/^(first )?slip/, /gully|silly|short leg/, /point/, /cover/, /midwicket/, /keeper/, /mid-off|long-off/, /mid-on|long-on/, /fine leg/, /second slip|square leg/, /third man|long stop/];
  T.fielder = function (against, place, bowler) {
    const at = Math.max(0, PLACES.findIndex((p) => p.test(place)));
    if (at > 5) {
      const who = ['Thorne', 'Maddox', 'Akers', 'Vance', 'Pillay'][at - 6];
      return who !== bowler ? who : who === 'Pillay' ? 'Vance' : 'Pillay';
    }
    const from = [...against].reduce((a, c) => a + c.charCodeAt(0), 0);
    return TOP[against] ? TOP[against][at] : CLUB[(from + at) % CLUB.length];
  };
  // Catches used to go down by the place, not the man: "c third man b Thorne".
  T.named = (how, against) => (how || '').replace(/^c ([a-z][a-z -]*) b (.+)$/, (_, place, by) => `c ${T.fielder(against || '', place, by)} b ${by}`);

  // One ball, before it goes on the total.
  function mark(m, i, runs, out) {
    if (!i.bat) return;
    const e = Math.floor(i.balls / 6) % 2;
    const you = m.at && i.us && i.bat[m.slot] && !i.bat[m.slot].h;
    if (i.balls % 6 === 0) {
      const k = you ? ATTACK.indexOf(m.bowl) : -1;
      if (k >= 0) i.ends[e] = k;
      else change(m, i, e);
      i.cost = 0;
    }
    if (you) i.face = i.in.indexOf(m.slot) ^ (m.strike ? 0 : 1);
    else {
      // Bowlers can't bat: the better of the two gets more of the runs and fewer of the wickets.
      const [one, two] = [i.in[i.face], i.in[1 - i.face]].map((k) => SKILL[k]);
      const gap = Math.log(one / two); // above 0: the better one is facing
      if (luck(m, 7) < (out ? gap : runs ? -gap : 0) * 0.5) i.face ^= 1;
    }
    const bat = i.bat[i.in[i.face]];
    const bw = i.bowl[i.ends[e]];
    bat.r += runs;
    bat.b++;
    if (runs === 4) bat.f++;
    if (runs === 6) bat.x++;
    bw.b++;
    bw.r += runs;
    i.cost += runs;
    if (out) {
      bat.h = you && m.strike ? m.out : runs ? 'run out' : dismissed(m, i, i.ends[e]);
      if (bat.h !== 'run out') bw.w++;
      i.fow.push([i.runs + runs, bat.n, i.balls + 1]);
      const next = i.bat.length;
      if (next < 11) {
        i.bat.push(fresh(side(m, i.us)[next]));
        i.in[i.face] = next;
      }
    }
    if (runs % 2) i.face ^= 1;
    if (i.balls % 6 === 5) {
      i.face ^= 1;
      if (!i.cost) bw.m++;
    }
  }

  // An over (or what is left of one) as separate balls: [runs, out] each.
  function share(m, i, runs, out, balls) {
    // The last wicket ends the innings, and you don't come in until the next over.
    const last = i.wkts === 9 || (i.us && !m.at && i.wkts + 1 === m.pos);
    const w = out ? (last ? balls - 1 : Math.floor(luck(m, 6) * balls)) : -1;
    const list = Array.from({ length: balls }, (_, k) => [0, k === w]);
    const free = list.filter((x) => !x[1]);
    let to = runs;
    for (let k = 0; to > 0 && k < 40; k++) {
      const open = free.filter((x) => !x[0]);
      if (!open.length) break;
      const v = [4, 1, 1, 2, 4, 1, 6, 2, 1][Math.floor(luck(m, 10 + k) * 9)];
      const least = to - 6 * (open.length - 1);
      const got = Math.min(to, Math.max(v, least));
      const x = open[Math.floor(luck(m, 60 + k) * open.length)];
      x[0] = got === 5 ? 4 : got;
      to -= x[0];
    }
    if (to) (free[0] || list[0])[0] += to;
    return list;
  }

  // Who starts bowling to you, by their places in CK.BOWLERS: this end, then the other.
  T.ends = function (m) {
    const i = now(m);
    if (!i.ends) return [0, 1];
    const e = Math.floor(i.balls / 6) % 2;
    return [i.ends[e], i.ends[1 - e]];
  };

  // Your boundaries are counted as they happen; everyone else's are worked out.
  function mine(m) {
    const i = now(m);
    const b = i.bat && m.at && i.us && i.bat[m.slot];
    if (b) Object.assign(b, { r: m.runs, b: m.balls, f: m.fours, x: m.sixes });
  }

  // Everything for a full scorecard, one for each innings so far. Null for a match that
  // started before these were kept.
  T.scorecard = function (m) {
    if (!m.xi || !m.inns[0].bat) return null;
    if (!m.end && !m.wait) mine(m);
    return T.card(m).map((c, k) => {
      const i = m.inns[k];
      const on = k === m.inns.length - 1 && !T.over(m);
      return {
        ...c, us: i.us, on, runs: i.runs, balls: i.balls,
        bat: i.bat.map((b, j) => ({ ...b, you: i.us && j === m.slot, how: T.named(b.h, m.against) || 'not out' })),
        rest: side(m, i.us).slice(i.bat.length),
        bowl: bowlers(m, !i.us).map((n, j) => ({ n, ...i.bowl[j] })).filter((b) => b.b),
        fow: i.fow,
      };
    });
  };

  // Some balls of the innings that is on.
  T.add = function (m, runs, out, balls = 1) {
    const i = now(m);
    for (const [r, o] of balls > 1 ? share(m, i, runs, out, balls) : [[runs, out]]) {
      mark(m, i, r, o);
      i.runs += r;
      i.wkts += o ? 1 : 0;
      i.balls++;
      m.gone++;
    }
    if (i.us) {
      m.team = i.runs;
      m.wkts = i.wkts;
    }
    if (m.gone % 6) return;
    const was = m.brk;
    // Rain: the rest of the session, or of the day, is lost.
    if (m.rain && m.rain.length && m.gone >= m.rain[0].at) {
      const { to } = m.rain.shift();
      if (to > m.gone) {
        m.wet = (to - m.gone) / 6;
        m.gone = to;
        m.brk = 'Rain stops play';
      }
    } else if (m.gone % (shape(m).day / 3) === 0) m.brk = ['Lunch', 'Tea', 'Stumps'][((3 * m.gone) / shape(m).day - 1) % 3];
    if (m.brk !== was) {
      m.work = T.rested(T.work(m), m.brk);
      m.seen = T.unseen(m);
    }
    if (!T.over(m) && declares(m)) i.dec = true;
  };

  function begin(m, us, rnd) {
    const n = m.inns.length;
    const i = { us, runs: 0, wkts: 0, balls: 0, dec: false, target: 0, luck: clamp(1 + 0.32 * rnd.gauss(), n === 3 ? 0.78 : 0.5, 1.8) };
    if (n) m.gone = Math.min(full(m), Math.ceil(m.gone / 6) * 6 + CHANGE);
    if (n === 3) i.target = T.lead(m, !us) + 1;
    m.inns.push(i);
    openCard(m, i);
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
    if (m.gone + CHANGE >= full(m)) return finish(m, false, true, `Match drawn with ${m.against}`);
    // Well behind on first innings: they can be sent straight back in.
    if (n === 2 && lead <= -shape(m).follow && rnd() < 0.6) {
      m.follow = true;
      return begin(m, i.us, rnd);
    }
    begin(m, !i.us, rnd);
  }

  // Your turn: a fresh innings, coming in at the fall of a wicket.
  function goIn(m, mates) {
    const i = now(m);
    const partner = i.bat && i.bat[i.in.find((k) => k !== m.slot)];
    Object.assign(m, {
      at: true, start: [m.team, m.wkts], mate: partner ? partner.n : mates[m.wkts], bowl: '', next: m.wkts + 2, brk: '',
      runs: 0, balls: 0, fours: 0, sixes: 0, longest: 0, work: 0, seen: 0, out: '', all: 0, over: [], strike: true, due: false,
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
    // Your place in the eleven: you come in once `pos` wickets have gone.
    const slot = base.pos + 1;
    const xi = mates.map((n, k) => (k === slot ? base.me || 'You' : n));
    const m = Object.assign(base, { us, slot, xi, gone: 0, inns: [], my: [], q: rnd.range(0.85, 1.15), at: false, end: null, brk: '', target: 0 });
    begin(m, rnd() < 0.5, rnd);
    T.run(m, rnd, mates);
    return m;
  };

  // Your innings is over: note it down, and play on.
  T.rest = function (m, rnd, mates) {
    mine(m);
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
