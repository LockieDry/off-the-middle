// The online leaderboards: one per level, each player's best attempt.
// The database rules are in supabase/scores.sql. This key is meant to be public:
// all it can do is start an attempt, read a leaderboard and save a finished score.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const URL = 'https://vwrfcnmmxcofmwhifmuk.supabase.co';
  const KEY = 'sb_publishable_dC3p65Axi9MgJsSNJZyDaQ_G5y9JCTc';

  async function call(fn, args) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        signal: stop.signal,
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw Object.assign(new Error((body && body.message) || 'The leaderboard is not answering'), { refused: r.status === 400 });
      return body;
    } finally {
      clearTimeout(timer);
    }
  }

  CK.Scores = {
    start: (level) => call('start_attempt', { p_level: level }),
    top: (level, n = 10) => call('leaderboard', { p_level: level, p_limit: n }),
    save: (attempt, name, s) =>
      call('submit_score', { p_attempt: attempt, p_name: name, p_runs: s.runs, p_balls: s.balls, p_wickets: s.wkts, p_fours: s.fours, p_sixes: s.sixes, p_longest: s.longest || null }),
    sixes: (n = 10) => call('longest_sixes', { p_limit: n }),
    // Careers: the rules are in supabase/careers.sql.
    careers: (n = 10) => call('career_board', { p_limit: n }),
    earnings: (n = 10) => call('top_earners', { p_limit: n }),
    startCareer: (c) => call('start_career', { p_name: c.name, p_country: c.country }),
    openCareer: (name, country, password) => call('open_career', { p_name: name, p_country: country, p_password: password }),
    joinCareer: (name, password) => call('join_career', { p_name: name, p_password: password }),
    loadCareer: (id) => call('load_career', { p_career: id }),
    setPassword: (id, password) => call('set_career_password', { p_career: id, p_password: password }),
    retireCareer: (id) => call('retire_career', { p_career: id }),
    saveDeals: (id, deals) => call('save_deals', { p_career: id, p_deals: deals }),
    saveHand: (id, left) => call('save_hand', { p_career: id, p_left: left }),
    // Opponents, dismissals and results, for match histories. A player's page, by name.
    saveDetails: (id, details) => call('save_details', { p_career: id, p_details: details }),
    player: (name) => call('player_page', { p_name: name }),
    // `n` is which match of the career this is, so sending one twice does no harm.
    saveMatch: (id, n, i) =>
      call('save_match', { p_career: id, p_match: n, p_runs: i.r, p_balls: i.b, p_out: !!i.o, p_fours: i.f, p_sixes: i.x, p_won: !!i.w, p_longest: i.d || null, p_sponsors: i.e || 0,
        ...(i.y && { p_drawn: true }),
        ...(i.t && { p_runs2: i.t.r, p_balls2: i.t.b, p_out2: !!i.t.o, p_fours2: i.t.f, p_sixes2: i.t.x }) }),
  };
})(window);
