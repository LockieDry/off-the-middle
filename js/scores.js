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
      call('submit_score', { p_attempt: attempt, p_name: name, p_runs: s.runs, p_balls: s.balls, p_wickets: s.wkts, p_fours: s.fours, p_sixes: s.sixes }),
  };
})(window);
