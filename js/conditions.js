// Pitches and weather in career matches.
//
// Decided when a match starts and kept with it:
//   ground  where it is     pitch  a key of PITCH
//   sky     how cloudy each day is, 0 to 1 (a Test has five, a State match four)
//   rain    [{ at, to }]    balls of match time lost, still to come (Tests and State matches)
// A match from before these existed has none of them, and plays on an ordinary pitch.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { clamp } = CK;

  // For the ball (js/bowling.js), all 1 on an ordinary pitch:
  //   seam: extra chance a fast ball jags about when the pitch is new. turn: for spin.
  //   bounce and pace: off the pitch. wear: a head start on wearing out (days are 0.2).
  // `hard`: how likely everyone else is to get out. `grass` and `dust`: how it looks.
  const PITCH = {
    green: { name: 'Green pitch', tip: 'The fast bowlers will move it early on.', seam: 0.13, turn: 0.8, bounce: 1.03, pace: 1, wear: -0.05, hard: 1.1, grass: 1, dust: 0 },
    bouncy: { name: 'Fast, bouncy pitch', tip: 'Expect it to climb: cut and pull.', seam: 0.03, turn: 0.85, bounce: 1.12, pace: 1.03, wear: 0, hard: 1.02, grass: 0.3, dust: 0 },
    flat: { name: 'Flat pitch', tip: 'A good one to bat on.', seam: 0, turn: 0.8, bounce: 1, pace: 0.98, wear: -0.12, hard: 0.86, grass: 0, dust: 0 },
    dusty: { name: 'Dry, dusty pitch', tip: 'It will turn, and more each day.', seam: 0, turn: 1.3, bounce: 0.96, pace: 0.98, wear: 0.16, hard: 1.03, grass: 0, dust: 1 },
    slow: { name: 'Slow, low pitch', tip: 'The ball won\'t get up much.', seam: 0, turn: 1.1, bounce: 0.88, pace: 0.96, wear: 0.05, hard: 0.98, grass: 0, dust: 0.4 },
    fair: { name: 'Good pitch', tip: 'Something in it for everyone.', seam: 0.02, turn: 1, bounce: 1, pace: 1, wear: 0, hard: 1, grass: 0.2, dust: 0 },
  };

  // Test grounds, and the chance of a day being cloudy or losing time to rain.
  const HOME = {
    Afghanistan: { at: [['Abu Dhabi', 'flat'], ['Sharjah', 'dusty']], cloud: 0.05, rain: 0.01 },
    Australia: { at: [['Perth', 'bouncy'], ['Adelaide', 'flat'], ['Brisbane', 'bouncy'], ['Melbourne', 'fair'], ['Sydney', 'dusty']], cloud: 0.2, rain: 0.06 },
    Bangladesh: { at: [['Mirpur', 'dusty'], ['Chattogram', 'slow']], cloud: 0.25, rain: 0.1 },
    England: { at: [['Leeds', 'green'], ['London', 'green'], ['Birmingham', 'fair'], ['Manchester', 'bouncy'], ['Nottingham', 'flat']], cloud: 0.55, rain: 0.16 },
    India: { at: [['Chennai', 'dusty'], ['Mumbai', 'bouncy'], ['Ahmedabad', 'dusty'], ['Kolkata', 'fair'], ['Delhi', 'slow']], cloud: 0.12, rain: 0.03 },
    Ireland: { at: [['Dublin', 'green'], ['Belfast', 'green']], cloud: 0.6, rain: 0.2 },
    'New Zealand': { at: [['Christchurch', 'green'], ['Wellington', 'green'], ['Hamilton', 'flat']], cloud: 0.45, rain: 0.13 },
    Pakistan: { at: [['Rawalpindi', 'flat'], ['Multan', 'dusty'], ['Karachi', 'flat']], cloud: 0.12, rain: 0.03 },
    'South Africa': { at: [['Johannesburg', 'bouncy'], ['Cape Town', 'fair'], ['Centurion', 'green']], cloud: 0.25, rain: 0.08 },
    'Sri Lanka': { at: [['Galle', 'dusty'], ['Colombo', 'dusty'], ['Kandy', 'fair']], cloud: 0.35, rain: 0.13 },
    'West Indies': { at: [['Barbados', 'bouncy'], ['Antigua', 'slow'], ['Jamaica', 'fair']], cloud: 0.25, rain: 0.1 },
    Zimbabwe: { at: [['Harare', 'slow'], ['Bulawayo', 'flat']], cloud: 0.2, rain: 0.05 },
  };

  const W = { PITCH, HOME };

  // Where your next Test is. `next` is from CK.Championship.view.
  W.venue = function (c, next) {
    const host = next.final ? 'England' : next.home ? c.country : next.against;
    const at = HOME[host].at;
    const [ground, pitch] = next.final ? at.find(([g]) => g === 'London') : at[c.log.length % at.length];
    return { ground, pitch, host };
  };

  // The weather, as { sky, rain }. Rain takes the rest of a session, or of the day.
  W.weather = function (host, days, rnd, day = 540) {
    const { cloud, rain } = HOME[host];
    const sky = [];
    const lost = [];
    for (let d = 0; d < days; d++) {
      const wet = days > 1 && rnd() < rain;
      // Grey days come together.
      const grey = wet || rnd() < cloud * (d && sky[d - 1] > 0.5 ? 1.5 : 0.85);
      sky.push(Math.round((grey ? rnd.range(0.7, 1) : rnd.range(0, 0.25)) * 100) / 100);
      if (!wet) continue;
      const over = 6 * Math.floor(rnd() * 78);
      const at = d * day + over;
      lost.push({ at, to: rnd() < 0.4 ? (d + 1) * day : d * day + (Math.floor(over / (day / 3)) + 1) * (day / 3) });
    }
    return { sky, rain: lost };
  };

  // A match at a lower level: any of the pitches they play on at home.
  W.local = function (country, rnd, days = 1, day = 540) {
    const pitch = rnd() < 0.35 ? 'fair' : rnd.pick(HOME[country].at)[1];
    return { ground: '', pitch, ...W.weather(country, days, rnd, day) };
  };

  const FAIR = PITCH.fair;
  W.pitch = (m) => (m && m.pitch && PITCH[m.pitch]) || { ...FAIR, seam: 0 };
  W.cloud = (m, day = 1) => (m && m.sky ? m.sky[clamp(day - 1, 0, m.sky.length - 1)] : 0);
  W.skyName = (cloud) => (cloud > 0.5 ? 'cloudy' : 'sunny');
  // How worn the pitch is, as CK.crumble wants it. `gone` is how much of the match has.
  W.wear = (m, gone) => clamp(gone + (m && m.pitch ? PITCH[m.pitch].wear : 0), 0, 1);
  W.about = (m, day) => (m && m.pitch ? `${PITCH[m.pitch].name}, ${W.skyName(W.cloud(m, day))}.` : '');

  CK.Conditions = W;
  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
