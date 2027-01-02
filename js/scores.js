// The online leaderboards, careers, logins and leagues.
// The database rules are in supabase/*.sql. This key is meant to be public:
// all it can do is read a leaderboard, save a finished match and log in.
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

  // Boards are for everyone, or `who` = { player, league } for one league.
  const only = (who) => (who ? { p_player: who.player, p_league: who.league } : {});

  CK.Scores = {
    sixes: (n = 10, who) => call('longest_sixes', { p_limit: n, ...only(who) }),
    // Careers: the rules are in supabase/careers.sql.
    careers: (n = 10, who) => call('career_board', { p_limit: n, ...only(who) }),
    current: (n = 10, who) => call('career_board', { p_limit: n, ...only(who), p_current: true }), // careers still going
    earnings: (n = 10, who) => call('top_earners', { p_limit: n, ...only(who) }),
    startCareer: (c) => call('start_career', { p_name: c.name, p_country: c.country }),
    beginCareer: (player, country) => call('begin_career', { p_player: player, p_country: country }),
    loadCareer: (id) => call('load_career', { p_career: id }),
    careerPassword: (id, password) => call('set_career_password', { p_career: id, p_password: password }),
    careerPlayer: (id) => call('career_player', { p_career: id }),
    retireCareer: (id) => call('retire_career', { p_career: id }),
    saveDeals: (id, deals) => call('save_deals', { p_career: id, p_deals: deals }),
    // Alerts on the iPhone app: supabase/alerts.sql.
    saveDevice: (player, token, sandbox) => call('save_device', { p_player: player, p_token: token, p_sandbox: sandbox }),
    dropDevice: (player, token) => call('drop_device', { p_player: player, p_token: token }),
    // Someone made a hundred: ask for the alerts to be sent. Nothing waits for it.
    knock: () => fetch(`${URL}/functions/v1/tons`, { method: 'POST', headers: { apikey: KEY }, keepalive: true }).catch(() => {}),
    saveTitles: (id, n) => call('save_titles', { p_career: id, p_titles: n }),
    saveHand: (id, left) => call('save_hand', { p_career: id, p_left: left }),
    // Opponents, dismissals and results, for match histories. A player's page, by name.
    saveDetails: (id, details) => call('save_details', { p_career: id, p_details: details }),
    player: (name) => call('player_page', { p_name: name }),
    // Logging in and leagues: the rules are in supabase/players.sql.
    signUp: (name, password) => call('sign_up', { p_name: name, p_password: password }),
    logIn: (name, password) => call('log_in', { p_name: name, p_password: password }),
    me: (player) => call('my_player', { p_player: player }),
    setPassword: (player, password) => call('set_password', { p_player: player, p_password: password }),
    deletePlayer: (player, password) => call('delete_player', { p_player: player, p_password: password }),
    hidePlayer: (player, name, hide) => call('hide_player', { p_player: player, p_name: name, p_hide: hide }),
    report: (player, kind, about) => call('send_report', { p_player: player, p_kind: kind, p_about: about }),
    seeLeague: (code) => call('see_league', { p_code: code }),
    makeLeague: (player, name) => call('make_league', { p_player: player, p_name: name }),
    joinLeague: (player, code) => call('join_league', { p_player: player, p_code: code }),
    leaveLeague: (player, league) => call('leave_league', { p_player: player, p_league: league }),
    renameLeague: (player, league, name) => call('rename_league', { p_player: player, p_league: league, p_name: name }),
    removeMember: (player, league, name) => call('remove_member', { p_player: player, p_league: league, p_name: name }),
    // `n` is which match of the career this is, so sending one twice does no harm.
    saveMatch: (id, n, i) =>
      call('save_match', { p_career: id, p_match: n, p_runs: i.r, p_balls: i.b, p_out: !!i.o, p_fours: i.f, p_sixes: i.x, p_won: !!i.w, p_longest: i.d || null, p_sponsors: i.e || 0,
        ...(i.y && { p_drawn: true }),
        ...(i.t && { p_runs2: i.t.r, p_balls2: i.t.b, p_out2: !!i.t.o, p_fours2: i.t.f, p_sixes2: i.t.x }) }),
  };
})(window);
