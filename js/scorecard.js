// The full scorecard of a Test, from T.scorecard in js/testmatch.js: one fold for each
// innings, with batting, bowling and the fall of wickets.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const el = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids.filter((k) => k !== '' && k !== null));
    return e;
  };
  const overs = (b) => `${Math.floor(b / 6)}${b % 6 ? `.${b % 6}` : ''}`;
  const rate = (r, b, per) => (b ? ((r * per) / b).toFixed(per === 6 ? 1 : 0) : '–');

  // `main`: which figure stands out.
  function table(heads, rows, main) {
    const t = el('table');
    const top = t.createTHead().insertRow();
    for (const h of heads) {
      const th = el('th', '', h);
      th.scope = 'col';
      top.append(th);
    }
    const body = t.createTBody();
    for (const [first, cls, ...cells] of rows) {
      const tr = body.insertRow();
      tr.className = cls;
      const th = el('th', '', first);
      th.scope = 'row';
      tr.append(th);
      cells.forEach((c, k) => tr.append(el('td', k === main ? 'main' : '', String(c))));
    }
    return t;
  }

  // `open`: show the innings that is on straight away. False if there's no card to show.
  CK.showScorecard = function (box, m, open) {
    const card = m && CK.TestMatch.scorecard(m);
    box.hidden = !card;
    box.replaceChildren();
    if (!card) return false;
    const folds = card.map((i) => {
      const batters = i.bat.map((b) => [
        el('span', '', b.n, el('small', '', b.how)), `${b.you ? 'me ' : ''}${b.how === 'not out' ? 'in' : ''}`,
        b.r, b.b, b.f, b.x, rate(b.r, b.b, 100),
      ]);
      const bits = [table(['Batting', 'R', 'B', '4s', '6s', 'SR'], batters, 0),
        el('p', 'total', el('b', '', `Total ${i.score}`), ` (${i.overs} overs, ${rate(i.runs, i.balls, 6)} an over)`)];
      if (i.rest.length) bits.push(el('p', 'note', `${i.on ? 'Still to bat' : 'Did not bat'}: ${i.rest.join(', ')}`));
      if (i.bowl.length) bits.push(table(['Bowling', 'O', 'M', 'R', 'W', 'Econ'], i.bowl.map((b) => [b.n, '', overs(b.b), b.m, b.r, b.w, rate(b.r, b.b, 6)]), 3));
      if (i.fow.length) bits.push(el('p', 'note', el('b', '', 'Fall of wickets: '), i.fow.map(([r, n, b], k) => `${k + 1}-${r} (${n}, ${overs(b)})`).join(', ')));
      const d = el('details', 'fold', el('summary', '', `${i.who}, ${i.which} innings`, el('span', '', i.score)), ...bits);
      d.open = open && i.on;
      return d;
    });
    box.append(el('h2', '', m.end ? `Scorecard, ${m.us} v ${m.against}` : `Scorecard, day ${CK.TestMatch.day(m)}, ${CK.TestMatch.session(m)}`), ...folds);
    // Between innings nothing is on: open the latest.
    if (open && !folds.some((f) => f.open)) folds[folds.length - 1].open = true;
    return true;
  };

  if (typeof module !== 'undefined') module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
