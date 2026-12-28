// Browser helper: a pretend database, so careers can be tried without the real one.
// Same answers as supabase/careers.sql. Set fake.down = true to go offline.
(() => {
  const rows = [];
  const refuse = (m) => { throw Object.assign(new Error(m), { refused: true }); };
  const net = (f) => async (...a) => { await null; if (fake.down) throw new Error('offline'); return f(...a); };
  const load = (id) => { const c = rows.find((r) => r.id === id); return c && JSON.parse(JSON.stringify({ id, name: c.name, country: c.country, pass: !!c.pass, deals: c.deals || [], left: !!c.left, log: c.log })); };
  window.fake = { rows, down: false };
  const add = (name, country, pass) => { rows.push({ id: 'id' + rows.length, name, country, pass, log: [] }); return rows[rows.length - 1].id; };
  Object.assign(CK.Scores, {
    startCareer: net((c) => add(c.name, c.country, null)),
    openCareer: net((n, c, p) => (rows.some((r) => r.name.toLowerCase() === n.toLowerCase() && !r.retired && (r.pass || r.log.length)) ? refuse('That name already has a career') : add(n, c, p))),
    joinCareer: net((n, p) => { const c = rows.find((r) => r.name.toLowerCase() === n.toLowerCase() && r.pass === p); return c ? { career: load(c.id) } : { error: "That name and password don't match a career" }; }),
    loadCareer: net(load),
    setPassword: net((id, p) => { rows.find((r) => r.id === id).pass = p; return true; }),
    retireCareer: net((id) => { Object.assign(rows.find((r) => r.id === id), { pass: null, retired: true }); return true; }),
    saveMatch: net((id, n, i) => { const c = rows.find((r) => r.id === id); if (n === c.log.length + 1) c.log.push({ s: i.s, r: i.r, b: i.b, o: i.o ? 'out' : '', f: i.f, x: i.x, w: i.w, d: i.d, e: i.e || 0, y: !!i.y, t: i.t ? { ...i.t, o: i.t.o ? 'out' : '' } : null }); }),
    saveDeals: net((id, d) => { rows.find((r) => r.id === id).deals = JSON.parse(JSON.stringify(d)); return true; }),
    saveHand: net((id, left) => { rows.find((r) => r.id === id).left = left; return true; }),
    careers: net(() => []),
    saveDetails: net((id, list) => { const c = rows.find((r) => r.id === id); for (const d of list) { const i = c.log[d.m - 1]; if (i && i.r === d.r) { i.v = i.v || d.v; i.h = i.h || d.h; i.q = i.q || d.q; if (i.t) i.t.h = i.t.h || d.h2; } } return list.length; }),
    player: net((n) => ({ careers: rows.filter((r) => r.name.toLowerCase() === n.toLowerCase() && r.log.length).map((r) => JSON.parse(JSON.stringify({ name: r.name, country: r.country, stage: r.stage || 0, left: !!r.left, retired: !!r.retired, log: r.log }))), scores: [] })),
    earnings: net(() => rows.filter((r) => r.log.length).map((r, k) => ({ place: k + 1, name: r.name, country: r.country, stage: 0, matches: r.log.length, earned: r.log.reduce((a, i) => a + CK.Career.STAGES[i.s].fee + (i.e || 0), 0), sponsors: r.log.reduce((a, i) => a + (i.e || 0), 0) }))),
  });
})();
