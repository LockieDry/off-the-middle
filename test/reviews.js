// Browser helper, after drive.js: get hit on the pad in front until the finger goes up.
// lbw('not' | 'out' | 'call') also waits for a decision that tracking would call that way.
window.lbw = (want, line = 0) => {
  const g = CK.game;
  for (let i = 0; i < 400; i++) {
    until('flight');
    shot(0, { speed: 0, off: [0.5, 0], ball: { lenZ: -5 - 2 * Math.random(), lineX: line + 0.3 * (Math.random() - 0.5) } });
    if (g.review && (!want || g.review.track.verdict === want)) return { after: i, says: g.review.says, rows: g.review.track.rows, left: g.reviews };
    // Not this one: start the ball again without counting it.
    g.review = null;
    g.umpire = null;
    if (g.inCareer) delete g.match.given;
    g.inn.wkts = 0;
    g.inn.next = 2;
    g.inn.striker = 0;
    g.inn.other = 1;
    g.pending = null;
    g.nextBall(0.1);
  }
  return 'none';
};
