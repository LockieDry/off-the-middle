// Ties it together: the over, the innings, the camera and the frame loop.
(function (root) {
  const CK = root.CK;
  const { V, clamp, lerp, smooth, ease, $ } = CK;
  const P = CK.P;

  const XI = ['Hallam', 'Whitlock', 'Ferris', 'Adeyemi', 'Castell', 'Rowntree', 'Bhatt', 'Quill', 'Tranter', 'Moss', 'Eddery'];
  const VIEWS = {
    keeper: { pos: [0.25, 1.78, 3.5], pitch: -0.15, fov: 0.84 },
    helmet: { pos: [0.08, 1.66, 1.35], pitch: -0.27, fov: 1.14 },
  };
  // On a phone the picture is small, so come in close. `side` is half the width of the
  // view (as a slope): enough to see the bat reach the widest ball, and no more.
  const PHONE = {
    keeper: { side: 0.32, tall: -0.2, wide: { pitch: -0.17, fov: 0.74 } },
    helmet: { side: 0.5, tall: -0.3, wide: { pitch: -0.27, fov: 1.04 } },
  };
  // The game's old name. Changing these would lose everyone's saved careers.
  const STORE = 'off-the-middle';
  const CAREER = 'off-the-middle-career';
  const dollars = (n) => `$${Math.round(n).toLocaleString('en-AU')}`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const matches = (n) => `${n} match${n === 1 ? '' : 'es'}`;
  const dp = (n, d = 1) => (n === null ? '–' : n.toFixed(d));
  // What one attempt at the leaderboard is: a short innings in the Backyard,
  // and everywhere else a full innings of ten wickets.
  const ATTEMPT = (level) => (level === 'backyard' ? { wkts: 3, balls: 30 } : { wkts: 10, balls: Infinity });
  const FACE = -Math.PI; // facing the bowler
  const SALUTE_AT = [0, -3.4]; // where the batter stands to celebrate

  class Game {
    constructor() {
      const canvas = $('view');
      this.R = new CK.Renderer(canvas);
      this.input = new CK.Input(canvas);
      this.sound = new CK.Sound();
      this.hud = new CK.Hud();
      this.cam = new CK.Camera();
      this.batCam = new CK.Camera(); // fixed, so the bat never moves unless the mouse does
      this.rnd = CK.rng((Math.random() * 4294967296) >>> 0);
      this.opts = { v: 3, mode: 'score', level: 'backyard', name: '', top: {}, bowler: 'all', feet: 'auto', running: 'auto', view: 'keeper', marker: true, sens: 1 };
      try {
        const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
        // Backyard is newer than some saved settings: start there once.
        if (saved.v < 2 || !saved.v) Object.assign(saved, { level: 'backyard', marker: true });
        if (saved.v !== 3) Object.assign(saved, { v: 3, mode: 'score', top: { ...saved.best, backyard: 0 } });
        Object.assign(this.opts, saved);
      } catch (e) { /* first visit, or storage is blocked */ }
      try {
        const c = JSON.parse(localStorage.getItem(CAREER) || 'null');
        if (c && c.v === 1) this.career = c;
      } catch (e) { /* no career yet, or storage is blocked */ }
      this.phase = 'menu';
      this.page = 'homePage';
      this.paused = false;
      this.gt = 0;
      this.time = 0;
      this.last = performance.now();
      this.lead = 0;
      this.gaps = [];
      this.menuT = 0;
      this.traces = [];
      this.shake = 0;
      this.dust = [];
      this.trail = [];
      this.swoosh = [];
      this.solid = 1;
      this.batSolid = 1;
      this.bat = new CK.Bat(CK.LEVELS.backyard);
      this.left = false;
      this.bowlers = CK.BOWLERS; // as they come at this batter
      this.bowler = this.bowlers[0];
      this.setField(false);
      this.setView();
      this.bindUi();
      this.input.onKey = (c) => this.key(c);
      this.input.onTap = () => this.live() && this.key('Space');
      this.input.onTouch = () => this.sync();
      $('pauseBtn').addEventListener('click', () => this.live() && this.pause());
      this.input.onUnlock = () => this.live() && !this.replay && this.pause();
      $('askYes').addEventListener('click', () => this.decide(true));
      $('askNo').addEventListener('click', () => this.decide(false));
      this.input.onClick = () => this.live() && !this.replay && !this.input.locked && this.input.lock();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) return this.live() && this.pause();
        // Some browsers don't say that the graphics went while the page was hidden.
        if (this.R.gl.isContextLost()) this.R.gone();
        if (this.R.lost) this.waitForPicture();
      });
      this.R.onLost = () => {
        document.body.classList.add('lost');
        if (this.live()) this.pause(true);
        this.waitForPicture();
      };
      this.R.onBack = () => {
        document.body.classList.remove('lost');
        clearTimeout(this.lostT);
        $('lost').hidden = true;
      };
      $('reload').addEventListener('click', () => location.reload());
      requestAnimationFrame((t) => this.frame(t));
    }

    live() {
      return this.phase !== 'menu' && this.phase !== 'summary' && !this.paused;
    }
    get inCareer() {
      return this.opts.mode === 'career';
    }
    // There are no footwork keys on a phone.
    get autoFeet() {
      return this.input.touch || this.opts.feet === 'auto';
    }
    get level() {
      const l = (this.inCareer && this.career ? CK.LEVELS[CK.Career.STAGES[this.career.stage].level] : CK.LEVELS[this.opts.level]) || CK.LEVELS.backyard;
      const mine = this.input.touch ? CK.forTouch(l) : l;
      return this.inCareer && this.career ? CK.aged(mine, CK.Career.fade(this.career)) : mine;
    }

    // Stand right- or left-handed. Only careers have a choice.
    face() {
      const left = !!(this.inCareer && this.career && this.career.left);
      if (left === this.left) return;
      this.left = left;
      this.cam.flip = this.batCam.flip = left ? -1 : 1;
      const k = this.bowlers.indexOf(this.bowler);
      this.bowlers = left ? CK.BOWLERS.map(CK.toLeft) : CK.BOWLERS;
      this.bowler = this.bowlers[Math.max(0, k)];
      this.setView();
      for (const [side, x] of [['leg', left ? 276 : 44], ['off', left ? 44 : 276]]) document.querySelectorAll(`#compass .${side}`).forEach((el) => el.setAttribute('x', x));
      $('compass').setAttribute('aria-label', `Swing directions: up drives it straight along the ground, down ramps it over the keeper, left goes to the ${left ? 'off' : 'leg'} side, right goes to the ${left ? 'leg' : 'off'} side, holding still blocks. Start below the ball to hit it in the air`);
    }

    // In the nets at the easier levels the bowling meets you where you are: two
    // misses running and it slows down a notch, four good hits and it speeds up.
    adapt(good) {
      if (this.opts.mode !== 'nets' || !this.level.adapts) return;
      this.form = good ? Math.max(1, this.form + 1) : Math.min(-1, this.form - 1);
      const step = this.form <= -2 ? -1 : this.form >= 4 ? 1 : 0;
      if (!step) return;
      this.form = 0;
      const was = this.pace;
      this.pace = clamp(was + step, -3, 3);
      if (this.pace !== was) this.hud.hint(step < 0 ? 'Bowler slows down a little' : 'Going well: a little quicker');
    }

    // ---- menus ----------------------------------------------------------------
    bindUi() {
      const save = () => {
        try {
          localStorage.setItem(STORE, JSON.stringify(this.opts));
        } catch (e) { /* storage blocked: options just won't persist */ }
      };
      this.save = save;
      const sync = () => {
        document.querySelectorAll('[data-opt]').forEach((el) => {
          const on = String(this.opts[el.dataset.opt]) === el.dataset.val;
          el.classList.toggle('on', on);
          el.setAttribute('aria-pressed', on);
        });
        document.body.classList.toggle('touch', this.input.touch);
        $('sens').value = this.opts.sens;
        this.setView();
        $('bowlerRow').hidden = this.opts.mode !== 'nets';
        $('levelNote').textContent = {
          backyard: '65 km/h and a big bat. Start here.',
          village: '85 km/h and a wide bat.',
          club: '105 km/h, with some movement.',
          state: '125 km/h.',
          test: 'Up to 148 km/h.',
        }[this.opts.level];
        $('levelRow').hidden = this.inCareer;
        this.showCareer();
        if (this.inCareer) this.sendCareer();
        const b = !this.inCareer && this.opts.top[this.opts.level];
        $('best').textContent = b ? `Your best: ${b}` : '';
        $('modeNote').textContent = {
          score: this.opts.level === 'backyard' ? '5 overs, 3 wickets.' : 'Bat until you lose ten wickets.',
          career: this.career ? '' : 'Start at the local club. Bat your way to Tests for your country.',
          nets: 'Practice. Nothing counts.',
        }[this.opts.mode];
        $('modeRow').hidden = this.inCareer && !!this.career;
        $('homeHow').hidden = !!(this.opts.taught || this.career);
        this.players.render();
        this.fillSheet();
      };
      document.querySelectorAll('[data-opt]').forEach((el) =>
        el.addEventListener('click', () => {
          const v = el.dataset.val;
          this.opts[el.dataset.opt] = v === 'true' ? true : v === 'false' ? false : v;
          if (el.dataset.opt === 'level') this.opts.marker = v === 'backyard' || v === 'village';
          this.applyOpts();
          save();
          if (el.dataset.opt === 'mode') this.board = null;
          sync();
          if (el.closest('#morePage')) this.goHome();
        })
      );
      $('sens').addEventListener('input', (e) => {
        this.opts.sens = +e.target.value;
        this.applyOpts();
        save();
      });
      $('play').addEventListener('click', () => this.start());
      $('resume').addEventListener('click', () => this.resume());
      $('quit').addEventListener('click', () => this.toMenu());
      $('declare').addEventListener('click', () => {
        this.inn.declared = true;
        this.paused = false;
        this.pending = null;
        this.endInnings();
      });
      // An innings can take a while: don't lose one to a stray click.
      window.addEventListener('beforeunload', (e) => {
        if (this.opts.mode === 'score' && this.inn && this.inn.balls && this.phase !== 'menu' && this.phase !== 'summary') e.preventDefault();
      });
      $('again').addEventListener('click', () => this.start());
      $('updateBtn').addEventListener('click', () => this.update());
      $('saveBtn').addEventListener('click', () => this.saveScore());
      $('back').addEventListener('click', () => this.toMenu());
      $('bioBack').addEventListener('click', () => history.back());
      $('myBio').addEventListener('click', () => this.openPlayer(this.career.name));
      history.replaceState(null, ''); // a refresh starts at home, whatever was open
      window.addEventListener('popstate', (e) => {
        if (this.reading) this.closePlayer();
        else if (this.phase === 'menu') this.sheet((e.state && e.state.sheet) || 'homePage');
      });
      document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => this.go(el.dataset.go)));
      document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => history.back()));
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && this.phase === 'menu' && !this.reading && this.page !== 'homePage') history.back();
      });
      $('homeLeague').addEventListener('click', () => this.go(this.players.leagues.length ? 'boardPage' : 'leaguePage'));
      $('boardInvite').addEventListener('click', () => this.players.share(this.players.league, $('menuBoard').querySelector('.note')));
      document.querySelectorAll('[data-board]').forEach((el) => el.addEventListener('click', () => {
        this.board = el.dataset.board;
        const small = !!el.closest('#menuBoard');
        this.boardFor = null;
        this.loadBoard(small ? $('menuBoard') : $('sumBoard'), 10);
      }));
      $('cCountry').append(...['', ...CK.Career.COUNTRIES].map((x) => new Option(x || 'Choose one', x)));
      const press = (ids, k) => ids.forEach((id, i) => {
        $(id).classList.toggle('on', i === k);
        $(id).setAttribute('aria-pressed', i === k);
      });
      this.pressHand = (left) => press(['myRight', 'myLeft'], left ? 1 : 0);
      const newHand = (left) => {
        this.newLeft = left;
        press(['cRight', 'cLeft'], left ? 1 : 0);
      };
      newHand(false);
      $('cRight').addEventListener('click', () => newHand(false));
      $('cLeft').addEventListener('click', () => newHand(true));
      $('myRight').addEventListener('click', () => this.setHand(false));
      $('myLeft').addEventListener('click', () => this.setHand(true));
      $('newCareer').addEventListener('submit', (e) => {
        e.preventDefault();
        this.beginCareer();
      });
      $('passForm').addEventListener('submit', (e) => {
        e.preventDefault();
        this.savePassword();
      });
      $('changePass').addEventListener('click', () => {
        this.changing = !this.changing;
        this.showCareer();
        if (this.changing) $('newPass').focus();
      });
      // Two clicks each, because these put the career away.
      const twice = (id, warn, go) => $(id).addEventListener('click', () => {
        if (this.sure !== id) {
          this.showCareer();
          this.sure = id;
          $(id).textContent = warn();
        } else go();
      });
      const putAway = () => {
        this.career = null;
        this.saveCareer();
        sync();
        if (this.phase === 'menu') this.goHome();
      };
      twice('leave', () => (this.career && this.career.live ? 'The match you are in will be lost. Click again to log out' : 'Click again to log out'), async () => {
        const c = this.career;
        if (c) {
          await this.sendCareer();
          if (c !== this.career) return;
          if (c.sent < c.log.length) {
            this.showCareer();
            $('passNote').textContent = 'Your last matches haven\'t been saved online yet. Check your connection and try again.';
            return;
          }
        }
        this.players.logOut();
        this.boardFor = null;
        putAway();
      });
      twice('retire', () => `Really end ${this.career.name}'s career for good? Click again to retire`, async () => {
        const c = this.career;
        if (c.id) {
          try {
            await this.sendCareer();
            await CK.Scores.retireCareer(c.id);
          } catch (e) {
            if (c.pass) {
              this.showCareer();
              $('passNote').textContent = 'Couldn\'t reach the database. Check your connection and try again.';
              return;
            }
          }
        }
        if (c === this.career) putAway();
      });
      this.sync = sync;
      this.players = new CK.Players(this);
      this.applyOpts();
      sync();
      this.players.start();
    }

    // ---- the sheets over the ground --------------------------------------------
    sheet(name) {
      this.page = name;
      document.querySelectorAll('#menu .sheet').forEach((el) => (el.hidden = el.id !== name));
      $(name).scrollTop = 0;
      $('top').classList.toggle('deep', name !== 'homePage');
      this.players.place();
      this.fillSheet();
    }

    // Open one, so that the phone's own back button closes it again.
    go(name) {
      const depth = ((history.state && history.state.depth) || 0) + 1;
      history.pushState({ sheet: name, depth }, '');
      this.sheet(name);
      const close = $(name).querySelector('[data-close]');
      if (close) close.focus({ preventScroll: true });
    }

    goHome() {
      const depth = history.state && history.state.depth;
      this.sheet('homePage');
      if (depth) history.go(-depth);
    }

    // Fetch what the open sheet shows, if it isn't there already.
    fillSheet() {
      if (this.page === 'boardPage' && this.boardFor !== this.boardAt) this.loadBoard($('menuBoard'), 10);
      if (this.page === 'homePage' && this.phase === 'menu' && !this.placed) this.showPlace();
    }

    // Anything that puts a leaderboard out of date puts your place in the league out too.
    set boardFor(at) {
      this.boardIs = at;
      if (at === null) this.placed = false;
    }
    get boardFor() {
      return this.boardIs;
    }

    // One line on the home sheet: where you stand in your league.
    async showPlace() {
      const { me, leagues } = this.players;
      const say = (what, why) => {
        $('placeWhat').textContent = what;
        $('placeWhy').textContent = why;
      };
      const l = this.players.league || leagues[0];
      if (!me || !l) return say('Play your friends', 'Make a private league, or join one');
      this.placed = true;
      say(l.name, plural(l.members.length, 'player'));
      try {
        const rows = await CK.Scores.careers(100, { player: me.id, league: l.id });
        const now = this.players.league || this.players.leagues[0];
        if (!now || now.id !== l.id) return;
        const i = rows.findIndex((r) => r.name.toLowerCase() === me.name.toLowerCase());
        if (i < 0) return say(l.name, rows.length ? `${rows[0].name} leads. You're yet to finish a match` : 'Nobody has finished a career match yet');
        const other = rows[i ? i - 1 : 1];
        const nth = `${i + 1}${['st', 'nd', 'rd'][i % 10 > 2 || (i > 9 && i < 13) ? 3 : i % 10] || 'th'}`;
        const gap = other && Math.abs(other.runs - rows[i].runs);
        say(`${nth} in ${l.name}`, !other ? 'Nobody else has finished a match yet'
          : other.stage !== rows[i].stage ? (i ? `${other.name} is ahead, playing ${CK.Career.STAGES[other.stage].name} cricket` : `${other.name} is next, playing ${CK.Career.STAGES[other.stage].name} cricket`)
          : `${plural(gap, 'run')} ${i ? 'behind' : 'ahead of'} ${other.name}`);
      } catch (e) {
        this.placed = false; // try again next time
      }
    }

    // ---- career ---------------------------------------------------------------
    saveCareer() {
      try {
        if (this.career) localStorage.setItem(CAREER, JSON.stringify(this.career));
        else localStorage.removeItem(CAREER);
      } catch (e) { /* storage blocked: the career lasts as long as the page */ }
    }

    setHand(left) {
      const c = this.career;
      if (!c || !!c.left === left) return;
      c.left = left;
      c.handDue = true;
      this.saveCareer();
      this.showCareer();
      // Anything already on its way to the database left without this.
      Promise.resolve(this.sending).then(() => c === this.career && this.sendCareer());
    }

    // Start a career for whoever is logged in.
    async beginCareer() {
      const say = (text) => ($('cNote').textContent = text);
      const me = this.players.me;
      const country = $('cCountry').value;
      if (!me || this.career) return;
      if (!country) {
        say('Choose a country first.');
        return $('cCountry').focus();
      }
      $('cGo').disabled = true;
      say('Starting your career…');
      try {
        const c = CK.Career.create(me.name, country, this.newLeft);
        c.id = await CK.Scores.beginCareer(me.id, country);
        c.pass = true;
        this.career = c;
        this.saveCareer();
        say('');
        this.boardFor = null;
        this.sync();
      } catch (e) {
        say(e.refused ? `${e.message}.` : "Can't reach the database right now. Check your connection and try again.");
      } finally {
        $('cGo').disabled = false;
      }
    }

    async savePassword() {
      const c = this.career;
      const note = $('passNote');
      const password = $('newPass').value;
      if (password.length < 6) {
        note.textContent = 'Passwords need at least 6 characters.';
        return $('newPass').focus();
      }
      $('passBtn').disabled = true;
      note.textContent = 'Saving…';
      try {
        const me = this.players.me;
        if (me) await CK.Scores.setPassword(me.id, password);
        else { // a career from before logins
          await this.sendCareer();
          if (!c.id) throw new Error('offline');
          await CK.Scores.careerPassword(c.id, password);
          c.pass = true;
          if (c !== this.career) return;
          this.saveCareer();
          await this.players.start();
        }
        this.changing = false;
        this.showCareer();
        note.textContent = `Saved. Log in anywhere as ${this.opts.name || c.name} with your password.`;
      } catch (e) {
        note.textContent = e.refused ? `${e.message}.` : "Can't reach the database right now. Check your connection and try again.";
      } finally {
        $('passBtn').disabled = false;
      }
    }

    // Keep this device and the database in step: bring in matches played elsewhere, then
    // send any it hasn't seen. If it can't be reached they wait for next time. Never
    // holds the game up.
    sendCareer() {
      if (!this.career) return Promise.resolve();
      if (!this.sending) this.sending = this.syncCareer().finally(() => (this.sending = null));
      return this.sending;
    }

    async syncCareer() {
      const C = CK.Career;
      const c = this.career;
      const keep = () => c === this.career && this.saveCareer();
      // Never change a career in the middle of an innings.
      const resting = () => this.phase === 'menu' || this.phase === 'summary';
      try {
        if (!c.id) {
          c.id = await CK.Scores.startCareer(c);
          keep();
        }
        const saved = await CK.Scores.loadCareer(c.id);
        const together = saved && resting();
        if (together) {
          const changed = CK.Career.merge(c, saved);
          keep();
          if (c === this.career && this.phase === 'menu' && changed) this.showCareer();
        }
        // Out of step and mid-innings: wait until the innings is over.
        if (saved && saved.log.length > c.sent) return;
        while (c.sent < c.log.length) {
          await CK.Scores.saveMatch(c.id, c.sent + 1, c.log[c.sent]);
          c.sent++;
          keep();
        }
        if (together && !CK.Sponsors.same(CK.Sponsors.tidy(c), saved.deals)) await CK.Scores.saveDeals(c.id, CK.Sponsors.tidy(c));
        if (c.handDue) {
          const left = !!c.left;
          await CK.Scores.saveHand(c.id, left);
          if (left === !!c.left) c.handDue = false;
          keep();
        }
        while ((c.told || 0) < c.sent) {
          const news = C.details(c);
          const some = news.filter((d) => d.v);
          if (some.length) await CK.Scores.saveDetails(c.id, some);
          c.told = (c.told || 0) + news.length;
          keep();
        }
      } catch (e) { /* try again after the next match */ }
    }

    // What the selectors see: runs towards the next level and your last five scores.
    showForm(box) {
      const C = CK.Career;
      const c = this.career;
      const st = C.want(c);
      const { inns: form, runs: sum, spared } = C.form(c);
      const make = (tag, cls, ...kids) => {
        const el = document.createElement(tag);
        el.className = cls;
        el.append(...kids);
        return el;
      };
      const top = st.need === Infinity;
      const goal = make('div', 'goal', top ? 'Last five innings' : c.stage === 2 ? `To play for ${c.country}` : `To reach ${C.STAGES[c.stage + 1].name}`,
        make('b', '', top ? plural(sum, 'run') : `${sum} of ${st.need} runs`));
      const bar = make('div', 'bar', make('i', ''));
      bar.firstChild.style.width = `${top ? 0 : clamp((100 * sum) / st.need, 0, 100)}%`;
      bar.hidden = top;
      const last = make('ol', '', ...[0, 1, 2, 3, 4].map((i) => make('li', form[i] === undefined ? 'none' : '', form[i] === undefined ? '–' : `${form[i].r}${form[i].o ? '' : '*'}`)));
      last.setAttribute('aria-label', spared ? 'The last five innings that count' : 'Your last five innings');
      box.replaceChildren(goal, bar, last, make('p', 'order', C.orderNote(c)));
      if (spared) last.after(make('p', 'order', `Not outs under ${C.STAGES[c.stage].up} are left out when they\'d count against you.`));
      if (st.floor && form.length > 1 && sum < st.floor * 1.6) box.append(make('p', 'risk', C.safe(c) ? 'You won\'t be dropped from this high in the order, but low scores move you down it' : `Under ${st.floor} from five and ${c.stage ? 'you\'re dropped' : 'nobody will pick you'}`));
    }

    showCareer() {
      const C = CK.Career;
      const c = this.career;
      const on = this.inCareer;
      this.sure = null;
      this.face();
      $('careerBox').hidden = !on;
      const me = this.players.me;
      $('careerLogin').hidden = !!c;
      $('newCareer').hidden = !!c || !me;
      $('myCareer').hidden = !c;
      $('retire').textContent = 'Retire and start a new career';
      $('leave').textContent = 'Log out';
      $('changePass').textContent = this.changing ? 'Keep my password' : 'Change password';
      for (const id of ['sponsorFold', 'wtcFold', 'statsFold']) $(id).hidden = !on || !c;
      $('accountFold').hidden = !me && !(on && c);
      $('accountHint').textContent = me ? me.name : 'Set a password';
      $('accountHint').className = me ? '' : 'new';
      $('retire').hidden = !on || !c;
      $('login').hidden = !me;
      $('loginRow').hidden = !!me;
      $('homeSponsor').hidden = $('nums').hidden = true;
      $('moreName').textContent = me ? me.name : c ? c.name : 'Menu';
      $('moreSide').textContent = '';
      $('passNote').textContent = '';
      $('newPass').value = '';
      $('passForm').hidden = me ? !this.changing : !c;
      $('passUser').value = me ? me.name : c ? c.name : '';
      $('passWhy').textContent = this.changing ? 'New password, at least 6 characters' : 'Set a password to play on any device and join leagues. At least 6 characters, and not one you use elsewhere.';
      $('play').hidden = on && (!c || !!c.done);
      $('myHandRow').hidden = !on || !c;
      $('play').textContent = !on ? 'Go out to bat' : c && c.live ? (c.live.wait ? 'Start your second innings' : `Carry on batting, ${c.live.runs} not out`) : 'Play the next match';
      if (!on || !c) return;
      this.pressHand(!!c.left);
      const S = CK.Sponsors;
      const stuck = S.active(c).length;
      const offer = !!S.offer(c);
      this.showSponsors($('menuSponsors'));
      $('sponsorFold').hidden = $('menuSponsors').hidden;
      $('sponsorHint').textContent = offer ? 'New offer' : `${stuck} on your bat`;
      $('sponsorHint').className = offer ? 'new' : '';
      $('homeSponsor').hidden = !offer;
      $('moreSide').textContent = `Age ${C.age(c)}, ${c.done ? 'not selected' : c.stage === 3 ? `Tests for ${c.country}` : `${C.STAGES[c.stage].name} cricket`}`;
      const T = CK.TestMatch;
      const tests = c.stage === 3 || c.log.some((i) => i.s === 3);
      const wtc = tests ? CK.Championship.view(c) : null;
      const up = c.stage === 3 && wtc.next;
      const spot = up && CK.Conditions.venue(c, up);
      const live = c.live && c.live.inns && c.live;
      $('cSide').textContent = `${c.name}, age ${C.age(c)}`;
      $('cTitle').textContent = c.done ? 'A career to look back on' : live ? `${live.stage === 3 ? c.country : T.kind(live)} v ${live.against}` : up ? `${c.country} v ${up.against}` : `${C.STAGES[c.stage].name} cricket`;
      $('cLive').textContent = c.done ? 'Nobody is picking you any more, so your playing days are over. Your record stays on the leaderboard. To start again, retire under Account in the menu.' : live ? `Day ${T.day(live)}. ${T.stand(live)}. ${CK.Conditions.about(live, T.day(live))}` : up ? `${CK.Championship.about(up, spot.ground)}. ${CK.Conditions.PITCH[spot.pitch].name}. ${CK.Conditions.PITCH[spot.pitch].tip}` : '';
      $('wtcFold').hidden = !tests;
      if (tests) {
        this.showWtc($('menuWtc'), wtc);
        const p = wtc.rows.findIndex((r) => r.team === c.country);
        $('wtcHint').textContent = wtc.champions ? `${wtc.champions.join(' and ')} won` : up && up.final ? 'In the final' : p >= 0 && wtc.rows[p].m ? `${c.country} ${['1st', '2nd', '3rd'][p] || `${p + 1}th`}` : wtc.years;
      }
      this.showForm($('cForm'));
      if (c.done) $('cForm').replaceChildren();
      const rows = C.STAGES.map((st, i) => [st.name, C.stats(c.log.filter((x) => x.s === i))]).filter(([, t]) => t.matches);
      const all = C.stats(c.log);
      if (rows.length !== 1) rows.push(['Career', all]);
      $('cTable').tBodies[0].replaceChildren(...rows.map(([name, t]) => {
        const tr = document.createElement('tr');
        tr.className = name === 'Career' ? 'all' : '';
        for (const v of [name, t.matches, t.runs, dp(t.average), dp(t.rate, 0), t.fifties, t.hundreds, t.matches ? `${t.best}${t.bestOut ? '' : '*'}` : '–']) tr.insertCell().textContent = v;
        return tr;
      }));
      $('nums').hidden = !all.matches;
      $('nums').replaceChildren(...[[all.runs.toLocaleString('en-AU'), 'runs'], [dp(all.average), 'average'], [all.hundreds, 'hundreds'], [`${all.best}${all.bestOut ? '' : '*'}`, 'best']].map(([n, what]) => {
        const d = document.createElement('div');
        const b = document.createElement('b');
        b.textContent = n;
        d.append(b, what);
        return d;
      }));
      $('cMore').textContent = all.matches ? `${plural(all.wins, 'win')}, ${all.draws ? `${plural(all.draws, 'draw')}, ` : ''}${plural(all.fours, 'four')}, ${all.sixes} ${all.sixes === 1 ? 'six' : 'sixes'}, ${plural(all.ducks, 'duck')}` : '';
      $('statsFold').hidden = !all.matches;
      $('statsHint').textContent = `${plural(all.runs, 'run')}, average ${dp(all.average)}`;
      const cash = C.money(c);
      const total = document.createElement('b');
      total.textContent = dollars(cash.total);
      $('cMoney').replaceChildren(...(cash.total ? ['Earned ', total, cash.sponsors ? `, ${dollars(cash.sponsors)} of it from sponsors` : ''] : []));
    }

    // The bat with its stickers, how each deal is going, and any offer to choose from.
    showSponsors(box, news = []) {
      const S = CK.Sponsors;
      const c = this.career;
      const offer = c && S.offer(c);
      const deals = c ? S.active(c) : [];
      box.hidden = !offer && !deals.length && !news.length;
      const make = (tag, text, cls) => {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (cls) el.className = cls;
        return el;
      };
      box.replaceChildren();
      if (box.hidden) return;
      box.append(make('h2', 'Sponsors'));
      for (const line of news) box.append(make('p', line));
      if (deals.length) {
        const bat = make('canvas', '', 'bat');
        bat.setAttribute('role', 'img');
        bat.setAttribute('aria-label', `The back of your bat, with stickers from ${deals.map((d) => d.sponsor.name).join(', ')}`);
        S.picture(bat, deals);
        const list = make('ul');
        for (const d of deals) {
          const li = make('li', d.sponsor.name);
          li.append(make('span', d.runs >= d.ask ? `${dollars(S.pay(d.sponsor).bonus)} bonus in ${matches(d.left)}` : `${d.runs} of ${d.ask} runs, ${matches(d.left)} left`));
          list.append(li);
        }
        box.append(bat, list);
      }
      if (!offer) return;
      const who = offer.picks.length > 1 ? 'Two sponsors want' : 'A sponsor wants';
      box.append(make('p', `${who} your bat${offer.over ? `, in place of ${offer.over.sponsor.name}${offer.over.runs >= offer.over.ask ? ` and the ${dollars(S.pay(offer.over.sponsor).bonus)} bonus` : ''}` : ''}. You have ${S.TERM} matches to make the runs.`));
      const row = make('div', '', 'deals');
      const choose = (id) => {
        S.sign(c, id);
        this.saveCareer();
        if (this.phase === 'menu') this.showCareer();
        else this.showSponsors(box);
        if (this.page === 'sponsorPage' && box.hidden) history.back(); // nothing left to see
        // Anything already on its way to the database left without this.
        Promise.resolve(this.sending).then(() => c === this.career && this.sendCareer());
      };
      for (const s of offer.picks) {
        const b = make('button');
        b.type = 'button';
        const art = make('canvas');
        art.width = 300;
        art.height = 140;
        S.paint(art.getContext('2d'), s, 300, 140);
        b.append(art, make('b', s.name), make('small', `${dollars(S.pay(s).match)} a match`), make('small', `${dollars(S.pay(s).bonus)} for ${S.ask(s)} runs`));
        b.addEventListener('click', () => choose(s.id));
        row.append(b);
      }
      const no = make('button', 'Not this time', 'plain');
      no.type = 'button';
      no.addEventListener('click', () => choose(''));
      box.append(row, no);
    }

    // A payslip for the match.
    showPay(fee, paid) {
      const match = paid.reduce((a, p) => a + p.match, 0);
      const bonus = paid.reduce((a, p) => a + p.bonus, 0);
      const parts = [`${dollars(fee)} match fee`];
      if (match) parts.push(`${dollars(match)} from sponsors`);
      if (bonus) parts.push(`${dollars(bonus)} in bonuses`);
      const total = document.createElement('b');
      total.textContent = dollars(fee + match + bonus);
      $('sumPay').replaceChildren('You earned ', total, parts.length > 1 ? `: ${parts.join(', ')}.` : ', your match fee.');
    }

    // What the sponsors made of the match just finished.
    sponsorNews(before) {
      const after = CK.Sponsors.active(this.career);
      return before.map((d) => {
        const now = after.find((x) => x.s === d.s);
        if (!now) return `${d.sponsor.name} have left. They wanted ${d.ask} runs.`;
        return now.terms > d.terms ? `${d.sponsor.name} paid your ${dollars(CK.Sponsors.pay(d.sponsor).bonus)} bonus and are staying on.` : '';
      }).filter(Boolean);
    }

    // The innings of a Test so far, on the summary or the pause screen.
    showInnings(m, table = $('sumInns')) {
      // The full card has the totals too, so there is no need for both.
      table.hidden = !m || (table.id === 'sumInns' && CK.showScorecard($('sumFull'), m, false));
      if (!m) $('sumFull').hidden = true;
      if (table.id === 'sumInns') $('sumBoard').hidden = !!m && !m.end;
      if (!m) return;
      table.caption.textContent = m.end ? `${CK.TestMatch.kind(m)} against ${m.against}` : `${CK.TestMatch.kind(m)}, day ${CK.TestMatch.day(m)}, ${CK.TestMatch.session(m)}`;
      table.tBodies[0].replaceChildren(...CK.TestMatch.card(m).map((i) => {
        const tr = document.createElement('tr');
        const who = tr.insertCell();
        const small = document.createElement('small');
        small.textContent = `${i.which} innings${i.you ? `, you made ${i.you}` : ''}`;
        who.append(i.who, small);
        const at = tr.insertCell();
        const overs = document.createElement('small');
        overs.textContent = `${i.overs} overs`;
        at.append(i.score, overs);
        return tr;
      }));
    }

    // The World Test Championship table, with what just happened above it.
    showWtc(box, v) {
      const us = this.career.country;
      const news = document.createElement('p');
      const inIt = CK.Championship.member(us);
      const said = v.news.slice();
      if (!inIt) {
        if (v.champions) said.push(`${v.champions.join(' and ')} ${v.champions.length > 1 ? 'shared it' : 'are the champions'}.`);
        said.push(`As in real life, ${us} aren't in the championship, so your Tests don't count towards it.`);
      }
      news.textContent = said.join(' ');
      const table = document.createElement('table');
      table.createCaption().textContent = `World Test Championship ${v.years}${v.champions ? ', final table' : ''}`;
      const head = table.createTHead().insertRow();
      for (const h of ['', 'M', 'W', 'L', 'D', 'T', 'Ded', 'Pts', 'PCT']) {
        const th = document.createElement('th');
        th.textContent = h;
        head.append(th);
      }
      const body = table.createTBody();
      v.rows.forEach((r, i) => {
        const tr = body.insertRow();
        tr.className = `${r.team === us ? 'me' : ''}${i === 1 ? ' cut' : ''}`;
        for (const x of [`${i + 1} ${r.team}`, r.m, r.w, r.l, r.d, r.t, r.ded, r.pts, r.m ? r.pct.toFixed(1) : '–']) tr.insertCell().textContent = x;
      });
      const key = document.createElement('p');
      key.className = 'note';
      key.textContent = 'Win 12 points, tie 6, draw 4. Ranked by percentage of possible points (PCT). Ded is points lost for slow over rates. The top two play the final at Lord\'s.';
      box.replaceChildren(news, table, key);
      news.hidden = !news.textContent;
      box.hidden = false;
    }

    // Between your two innings of a Test.
    showRest() {
      const m = this.career.live;
      const a = m.my[m.my.length - 1];
      this.saveCareer();
      this.phase = 'summary';
      this.input.unlock();
      this.hud.hint('');
      $('sumTotal').textContent = `${a.r}${a.o ? '' : ' not out'}`;
      $('sumNote').textContent = `Off ${plural(a.b, 'ball')}${a.o ? `, ${a.o}` : ''}.${a.d ? ` Longest six ${a.d.toFixed(1)} m.` : ''}`;
      this.showInnings(m);
      $('sumNews').className = '';
      $('sumNews').textContent = `${m.follow ? (CK.TestMatch.lead(m) < 0 ? 'You have to follow on. ' : 'They followed on. ') : ''}${CK.TestMatch.stand(m)}. ${m.wkts ? `You're in next, at ${m.team} for ${m.wkts}` : 'You open the innings'}.`;
      $('sumPay').textContent = '';
      $('sumForm').replaceChildren();
      $('sumWtc').hidden = $('sumSponsors').hidden = $('sumTable').hidden = $('saveForm').hidden = true;
      $('saveNote').textContent = '';
      $('again').textContent = 'Second innings';
      $('again').hidden = false;
      $('back').textContent = 'Carry on later';
      this.screen('summary');
      this.offerUpdate();
    }

    endMatch() {
      const C = CK.Career;
      const c = this.career;
      const was = C.age(c);
      const T = CK.TestMatch;
      if (C.rest(c.live, this.rnd)) return this.showRest();
      const deals = CK.Sponsors.active(c);
      const { m, result, move, fee, paid, was: from, spot } = C.finish(c, this.rnd);
      this.saveCareer();
      this.phase = 'summary';
      this.input.unlock();
      this.hud.hint('');
      this.showInnings(m.inns ? m : null);
      $('sumTotal').textContent = m.inns ? m.inns.filter((i) => i.you).map((i) => i.you).join(' and ') : `${m.runs}${m.out ? '' : ' not out'}`;
      $('sumNote').textContent = m.inns ? `${result}${m.end.drawn ? '' : `, on day ${T.day(m)}`}.` : `Off ${plural(m.balls, 'ball')}${m.out ? `, ${m.out}` : ''}. ${m.longest ? `Longest six ${m.longest.toFixed(1)} m. ` : ''}${result}.`;
      const news = $('sumNews');
      news.className = move > 0 ? 'up' : '';
      news.textContent = move > 0 ? `You've been picked for ${C.stageName(c)}!` : c.done ? `At ${C.age(c)}, you've been left out by the local club, and nobody else is calling. That's the end of a career of ${matches(c.log.length)}.` : move < 0 ? `You've been dropped to ${C.stageName(c)}.` : '';
      if (move && !c.done) news.append(` You start at No. ${spot}.`);
      else if (spot !== from && !c.done) news.append(`${news.textContent ? ' ' : ''}${spot > from ? `You slip down the order to No. ${spot}.` : spot === 2 ? 'You\'ve been moved up to open the batting!' : `You've been moved up to No. ${spot}.`}`);
      if (!move && spot < from) news.className = 'up';
      const age = C.age(c);
      if (age > was && !c.done) news.append(`${news.textContent ? ' ' : ''}You turn ${age}.${age === C.FADE + 1 ? ' The ball is starting to seem a little quicker.' : age === C.DOUBT ? ' From now on the selectors want more runs from you each year.' : ''}`);
      $('sumWtc').hidden = true;
      if (m.inns && m.stage === 3) this.showWtc($('sumWtc'), CK.Championship.view(c));
      this.showForm($('sumForm'));
      if (c.done) $('sumForm').replaceChildren();
      if (move > 0) this.sound.cheer(1);
      this.showPay(fee, paid);
      this.showSponsors($('sumSponsors'), this.sponsorNews(deals));
      $('sumTable').hidden = $('saveForm').hidden = true;
      $('saveNote').textContent = '';
      $('again').textContent = 'Next match';
      $('again').hidden = !!c.done;
      $('back').textContent = 'My career';
      this.screen('summary');
      this.offerUpdate();
      this.boardFor = null;
      const show = () => this.phase === 'summary' && this.inCareer && this.loadBoard($('sumBoard'), 10);
      this.sendCareer().then(show);
    }

    // ---- leaderboards ---------------------------------------------------------
    // Careers first in a league: that's what everyone is playing for.
    get boardKey() {
      const b = this.board || (this.inCareer || this.players.league ? 'career' : 'score');
      return b === 'score' ? this.opts.level : b;
    }
    get boardAt() {
      return `${this.boardKey} ${this.players.league ? this.players.league.id : ''}`;
    }

    // Batting averages the way scorecard sites set them out: a row for each level played.
    levelTable(levels) {
      const table = document.createElement('table');
      const head = table.createTHead().insertRow();
      for (const h of ['', 'Mat', 'Runs', 'HS', 'Ave', 'SR', '100', '50']) {
        const th = document.createElement('th');
        th.textContent = h;
        head.append(th);
      }
      const body = table.createTBody();
      for (const l of levels) {
        const tr = body.insertRow();
        const ave = l.average === null ? '–' : (+l.average).toFixed(1);
        for (const v of [CK.Career.STAGES[l.stage].name, l.matches, l.runs, `${l.best}${l.best_not_out ? '*' : ''}`, ave, Math.round(l.rate), l.hundreds, l.fifties]) tr.insertCell().textContent = v;
      }
      return table;
    }

    async loadBoard(box, n) {
      const key = this.boardKey;
      const at = this.boardAt;
      const league = this.players.league;
      const who = league && { player: this.players.me.id, league: league.id };
      const mine = this.players.me ? this.players.me.name : this.inCareer ? this.career && this.career.name : this.opts.name;
      if (league) n = 50; // the whole league
      const rich = key === 'money';
      const career = key === 'career';
      const small = box === $('menuBoard');
      if (small) this.boardFor = at;
      const sixes = key === 'sixes';
      box.querySelectorAll('[data-board]').forEach((el) => {
        const on = el.dataset.board === (sixes || rich || career ? key : 'score');
        el.classList.toggle('on', on);
        el.setAttribute('aria-pressed', on);
      });
      box.querySelector('h2').textContent = sixes ? 'Longest sixes, all levels' : rich ? 'Career earnings' : career ? 'Careers' : `Best scores at ${CK.LEVELS[key].name} level`;
      const list = box.querySelector('ol');
      const note = box.querySelector('.note');
      list.replaceChildren();
      note.textContent = 'Loading…';
      try {
        const rows = await (rich ? CK.Scores.earnings(n, who) : sixes ? CK.Scores.sixes(n, who) : career ? CK.Scores.careers(n, who) : CK.Scores.top(key, n, who));
        if (at !== this.boardAt) return;
        note.textContent = this.players.missing(rows, key) || (rows.length ? '' : 'Nobody yet. You could be first.');
        const played = (r) => `${CK.Career.STAGES[r.stage].name}, age ${CK.Career.ageAfter(r.matches)}, ${matches(r.matches)}`;
        const mineIs = (r) => mine && r.name.toLowerCase() === mine.toLowerCase();
        list.replaceChildren(...rows.map((r) => {
          const li = document.createElement('li');
          li.classList.toggle('me', !!mineIs(r));
          const off = sixes ? (r.level ? CK.LEVELS[r.level].name : CK.Career.STAGES[r.stage].name)
            : rich ? played(r)
            : career && r.levels
            ? played(r)
            : career // the database hasn't got the record by level yet
            ? `${played(r)}, average ${r.average === null ? '–' : (+r.average).toFixed(1)}, best ${r.best}`
            : `${r.balls} balls`;
          for (const [cls, text] of [['at', r.place], ['who', r.name], ['runs', rich ? dollars(r.earned) : sixes ? `${(+r.metres).toFixed(1)} m` : career ? plural(r.runs, 'run') : r.runs], ['off', off]]) {
            const el = document.createElement('span');
            el.className = cls;
            el.textContent = text;
            li.append(el);
          }
          const bio = document.createElement('button');
          bio.type = 'button';
          bio.className = 'bio';
          bio.textContent = 'Full bio';
          bio.setAttribute('aria-label', `Full bio of ${r.name}`);
          li.append(bio);
          li.addEventListener('click', () => this.openPlayer(r.name)); // anywhere on the row
          // Only the levels that count for most; the rest are on the player's page.
          const best = career && r.levels ? r.levels.filter((l) => l.stage >= 2) : [];
          if (best.length) li.append(this.levelTable(best));
          return li;
        }));
      } catch (e) {
        if (at !== this.boardAt) return;
        note.textContent = "Can't reach the leaderboard right now.";
        if (small) this.boardFor = null; // try again next time
      }
    }

    // ---- a player's page --------------------------------------------------------
    async openPlayer(name) {
      if (this.phase !== 'menu' && this.phase !== 'summary') return;
      const from = this.phase === 'menu' ? $(this.page) : $(this.phase);
      this.reading = { name, from: this.phase, top: from.scrollTop };
      const mine = this.reading;
      const box = $('bio');
      const say = (text) => {
        const h = document.createElement('h1');
        h.textContent = name;
        const p = document.createElement('p');
        p.className = 'note';
        p.textContent = text;
        box.replaceChildren(h, p);
      };
      say('Loading…');
      this.screen('player');
      $('player').scrollTop = 0;
      $('bioBack').focus({ preventScroll: true });
      // So the phone's own back button closes it.
      history.pushState({ ...history.state, player: true }, '');
      const c = this.career;
      try {
        const data = await CK.Scores.player(name);
        if (this.reading === mine) CK.Player.show(box, name, data);
      } catch (e) {
        if (this.reading !== mine) return;
        // Your own career is on this device, so it can always be shown.
        if (c && c.log.length && c.name.toLowerCase() === name.toLowerCase()) CK.Player.show(box, name, { careers: [c], scores: [] });
        else say("Can't reach the leaderboard right now. Check your connection and try again.");
      }
    }

    closePlayer() {
      const r = this.reading;
      if (!r) return;
      this.reading = null;
      if (this.phase !== r.from) return;
      this.screen(r.from);
      (r.from === 'menu' ? $(this.page) : $(r.from)).scrollTop = r.top;
    }

    // After a match, offer the new version if one has been published.
    async offerUpdate() {
      $('update').hidden = true;
      if (!(await CK.Update.ready()) || this.phase !== 'summary') return;
      $('updateNote').textContent = 'A new version of the game is out.';
      $('updateBtn').textContent = 'Refresh to update';
      $('updateBtn').disabled = false;
      this.warned = false;
      $('update').hidden = false;
    }

    // Careers are already saved on this device. A high score isn't until its form is sent.
    update() {
      if (!$('saveForm').hidden && !this.warned) {
        this.warned = true;
        $('updateNote').textContent = 'Save your score first, or refreshing will lose it.';
        $('updateBtn').textContent = 'Refresh without saving';
        return;
      }
      $('updateBtn').disabled = true;
      $('updateBtn').textContent = 'Updating…';
      CK.Update.go();
    }

    // Whoever is logged in has it saved for them. Anyone else is asked to.
    async saveScore() {
      const me = this.players.me;
      const note = $('saveNote');
      const n = this.inn;
      this.players.place();
      $('saveWhy').hidden = !!me;
      $('saveBtn').hidden = !me;
      if (!me) return;
      $('saveBtn').disabled = true;
      note.textContent = 'Saving…';
      try {
        const id = await n.attempt;
        if (!id) throw Object.assign(new Error('This innings started without a connection, so it can\'t go on the leaderboard.'), { refused: true });
        const place = await CK.Scores.save(id, me, n);
        if (n !== this.inn || this.phase !== 'summary') return;
        $('saveForm').hidden = true;
        if (this.warned) this.offerUpdate();
        const best = place && n.runs >= (this.opts.top[this.opts.level] || 0);
        note.textContent = best ? `Saved. ${me.name} is number ${place} of everyone at ${this.level.name} level.` : 'Saved.';
      } catch (e) {
        if (n !== this.inn || this.phase !== 'summary') return;
        note.textContent = e.refused ? e.message : "Couldn't reach the leaderboard. Check your connection and try again.";
        $('saveForm').hidden = false;
        $('saveBtn').disabled = false;
      }
      this.boardFor = null;
      this.board = 'score';
      this.players.render();
      this.loadBoard($('sumBoard'), 10);
    }

    // Logged in from the end of an innings.
    loggedIn() {
      this.players.render();
      this.saveScore();
    }

    applyOpts() {
      this.input.sens = +this.opts.sens;
      this.setView();
    }

    setView() {
      const v = VIEWS[this.opts.view] || VIEWS.keeper;
      this.batCam.pos = v.pos.slice();
      this.batCam.pitch = v.pitch;
      // In tall, narrow windows widen the view so both sides of the wicket stay in shot.
      const aspect = this.aspect || 1.6;
      this.batCam.fov = Math.max(v.fov, 2 * Math.atan((Math.tan(v.fov / 2) * 1.2) / Math.max(0.5, aspect)));
      const cam = this.batCam;
      if (this.input.touch && Math.min(this.input.w, this.input.h) < 600) {
        const near = PHONE[this.opts.view] || PHONE.keeper;
        cam.fov = aspect < 1 ? clamp(2 * Math.atan(near.side / aspect), 0.8, 1.75) : near.wide.fov;
        cam.pitch = aspect < 1 ? near.tall : near.wide.pitch;
      }
      this.batCam.yaw = 0;
      // Where the bat waits when no finger is moving it.
      const [rx, ry] = cam.toScreen([0.08, 0.3, CK.planeAt(0)], aspect);
      this.input.rest = [((rx + 1) / 2) * this.input.w, ((1 - ry) / 2) * this.input.h];
    }

    screen(name) {
      for (const s of ['menu', 'pauseBox', 'summary', 'player']) $(s).classList.toggle('on', s === name);
      this.hud.show(!name || name === 'pauseBox');
      document.body.classList.toggle('playing', !name);
    }

    toMenu() {
      this.phase = 'menu';
      this.salute = this.mile = null;
      this.endReview();
      this.paused = false;
      this.input.unlock();
      this.hud.clearCall();
      this.hud.hint('');
      this.screen('menu');
      this.sheet('homePage');
      this.sync();
    }

    // The graphics are gone. They are usually back in a moment; if not, offer a reload.
    waitForPicture() {
      if (document.hidden) return;
      $('lost').hidden = false;
      $('reload').hidden = true;
      $('lostSays').textContent = 'Getting the picture back';
      clearTimeout(this.lostT);
      this.lostT = setTimeout(() => {
        const batting = this.phase !== 'menu' && this.phase !== 'summary';
        $('lostSays').textContent = `The picture hasn't come back. ${!batting ? 'Reloading should fix it.' : this.inCareer ? "Reload, and you'll carry on from your last ball." : this.opts.mode === 'score' ? ($('declare').hidden ? "Reloading should fix it, but you'll lose this innings." : 'Declare first to save your score, then reload.') : 'Reloading should fix it.'}`;
        $('reload').hidden = false;
      }, 4000);
    }

    // `now`: even with a ball on its way, because it can't be seen.
    pause(now) {
      if (this.paused) return;
      // On the leaderboard you can't stop the ball once it has been bowled.
      if (!now && this.opts.mode !== 'nets' && (this.phase === 'flight' || this.phase === 'play')) {
        this.pauseNext = true;
        return this.hud.hint('Pausing after this ball');
      }
      this.pauseNext = false;
      this.paused = true;
      this.input.unlock();
      // A full innings can be declared, to bank the score and stop.
      $('declare').hidden = this.opts.mode !== 'score' || this.opts.level === 'backyard' || !this.inn.balls;
      $('quit').textContent = this.opts.mode === 'score' ? 'Leave without saving' : this.inCareer ? 'Leave, and carry on later' : 'Leave the ground';
      const test = this.inCareer && this.match.inns ? this.match : null;
      // The full card says everything the short one does.
      this.showInnings(CK.showScorecard($('pauseCard'), test, true) ? null : test, $('pauseInns'));
      $('pauseBox').scrollTop = 0;
      $('pauseStand').textContent = test ? `${CK.TestMatch.stand(test)}. You're ${test.runs} not out. ${CK.Conditions.about(test, CK.TestMatch.day(test))}` : this.inCareer && this.match ? CK.Conditions.about(this.match) : '';
      this.screen('pauseBox');
      this.sync();
    }

    resume() {
      this.paused = false;
      this.screen(null);
      this.sound.start();
      if (!this.replay) this.input.lock();
      // Never drop the player back in with a ball already on its way.
      if (this.phase === 'runup' || this.phase === 'flight') this.nextBall(1.4);
    }

    start() {
      if (this.inCareer && (!this.career || this.career.done)) return this.toMenu();
      this.face();
      this.sound.start();
      this.input.lock();
      this.screen(null);
      this.paused = false;
      this.board = null;
      this.bat = new CK.Bat(this.level);
      this.bat.rnd = this.rnd;
      this.traces = [];
      this.shots = []; // what the captain has seen
      this.plan = CK.newPlan();
      this.book = []; // what the bowlers have seen
      this.field = null;
      this.spread = false;
      this.pace = this.form = 0;
      this.nets = { balls: 0, runs: 0, outs: 0, swings: 0, middled: 0 };
      const score = this.opts.mode === 'score';
      const short = this.opts.level === 'backyard';
      this.pauseNext = false;
      this.inn = {
        runs: 0, wkts: 0, balls: 0, fours: 0, sixes: 0, longest: 0, limit: ATTEMPT(this.opts.level), declared: false, over: [], recent: [], striker: 0, other: 1, next: 2,
        bats: (short ? XI.map(() => 'You') : XI).map((name) => ({ name, runs: 0, balls: 0, fours: 0, out: null })),
        bowls: this.bowlers.map((b) => ({ b, runs: 0, balls: 0, wkts: 0 })),
        pair: [0, 1], spell: [0, 0], end: 0,
      };
      const deals = this.inCareer ? CK.Sponsors.active(this.career) : [];
      this.R.stickers(deals.length ? CK.Sponsors.sheet(deals, this.left) : null);
      if (this.inCareer) {
        // One wicket, and pick up where you were if you left in the middle.
        const m = CK.Career.mend(this.career.live || CK.Career.open(this.career, this.rnd));
        this.match = m;
        m.wait = false;
        // Closed in the middle of a review: the umpire's decision stands.
        if (m.given) {
          CK.Career.ball(m, 0, `lbw b ${m.given}`);
          delete m.given;
        }
        const { runs, balls, fours, sixes } = m;
        Object.assign(this.inn, { runs, balls, fours, sixes, limit: { wkts: 1, balls: balls + CK.Career.left(m) } });
        // In a Test, whoever has been bowling carries on.
        if (m.inns) this.inn.pair = CK.TestMatch.ends(m);
        Object.assign(this.inn.bats[0], { name: this.career.name, runs, balls, fours });
        this.saveCareer();
      }
      // Tell the leaderboard an attempt has begun. The game never waits for it.
      if (score) this.inn.attempt = CK.Scores.start(this.opts.level).catch(() => null);
      this.hud.card(null);
      this.hud.over([]);
      this.pickBowler();
      this.setField(false);
      this.nextBall(2);
      this.refresh();
      if (this.inCareer) {
        const m = this.match;
        // Left just after a ball: finish what it started.
        if (!CK.Career.ended(m) && m.due) this.partnerBats();
        if (CK.Career.ended(m)) return this.endInnings();
        this.hud.over(m.all % 6 ? m.over : []);
        this.refresh();
        const T = CK.TestMatch;
        const inAt = m.start[1] ? `You come in at ${m.team} for ${m.wkts}` : 'You open the batting';
        const say = m.inns ? `${m.tie && !m.my.length && !m.balls ? `${CK.Championship.about(m.tie, m.ground)}. ` : ''}${T.which(m)}, day ${T.day(m)}. ${m.balls ? `You're ${m.runs} not out` : (m.inns.length > 1 ? T.stand(m) : inAt)}` : m.balls ? `Back at the crease on ${m.runs}` : m.target ? `Chasing ${m.target}. ${inAt}` : `Batting first. ${inAt}`;
        const gone = m.inns ? CK.crumble(this.worn()) : 0;
        const about = CK.Conditions.about(m, m.inns ? T.day(m) : 1);
        const pitch = gone > 0.35 ? `. The pitch is ${gone > 0.75 ? 'crumbling' : 'wearing'}: watch for turn and seam.` : about && `. ${about}`;
        return this.hud.call(`Against ${m.against}`, say + pitch, '', pitch ? 4200 : 3200);
      }
      const small = this.opts.mode === 'nets' ? 'No wickets, no pressure. Find the middle.' : short ? '30 balls, 3 wickets. Score as many as you can.' : 'Ten wickets. Bat as long as you can.';
      this.hud.call(this.opts.mode === 'nets' ? 'Nets' : 'Take guard', small, '', 2400);
    }

    // ---- bowling changes and field ----------------------------------------------
    pickBowler() {
      if (this.opts.mode === 'nets') {
        const all = this.bowlers;
        this.bowler = this.opts.bowler === 'all' ? all[Math.floor(this.nets.balls / 6) % all.length] : all[+this.opts.bowler];
        return;
      }
      this.bowler = this.bowlers[this.inn.pair[this.inn.end]];
    }

    // How old the innings is, in overs. In a match your partner faces some of them.
    age() {
      if (this.opts.mode === 'nets') return 10;
      // A Test side takes a new ball every 80 overs.
      if (this.inCareer && this.match.inns) return (CK.TestMatch.now(this.match).balls / 6) % 80;
      return this.inCareer ? this.match.all / 6 + 3 * this.match.start[1] : this.inn.balls / 6;
    }

    // How worn the pitch is, from 0 to 1, over the five days of a Test.
    worn() {
      return this.inCareer && this.match ? CK.Conditions.wear(this.match, this.match.inns ? this.match.gone / CK.TestMatch.FULL : 0) : 0;
    }

    // The pitch and today's sky, in career matches.
    get pitch() {
      return this.inCareer && this.match ? CK.Conditions.pitch(this.match) : null;
    }
    get cloud() {
      const m = this.inCareer && this.match;
      return m ? CK.Conditions.cloud(m, m.inns ? CK.TestMatch.day(m) : 1) : 0;
    }

    changeEnds() {
      const n = this.inn;
      const e = n.end;
      n.spell[e]++;
      const long = CK.BOWLERS[n.pair[e]].spin ? 7 : 5;
      if (n.spell[e] >= long || (n.spell[e] >= 2 && this.rnd() < 0.12)) {
        const overs = this.age();
        const free = CK.BOWLERS.map((_, i) => i).filter((i) => !n.pair.includes(i) && (overs > 8 || !CK.BOWLERS[i].spin));
        // On a pitch that has started to go, captains turn to spin.
        const turners = free.filter((i) => CK.BOWLERS[i].spin);
        if (free.length) n.pair[e] = this.rnd.pick(turners.length && this.rnd() < 0.6 * CK.crumble(this.worn()) ? turners : free);
        n.spell[e] = 0;
      }
      n.end = 1 - e;
      this.pickBowler();
      const late = n.recent.slice(-18).reduce((a, b) => a + b, 0);
      this.think();
      this.setField(late >= (this.spread ? 10 : 16) && n.recent.length > 11);
    }

    // The captain has a think between overs.
    think() {
      this.plan = CK.captain(this.plan, this.shots, this.level);
    }

    setField(spread) {
      const was = this.field;
      const same = was && this.lastSpin === !!this.bowler.spin;
      this.lastSpin = !!this.bowler.spin;
      this.spread = spread;
      this.field = CK.setField(this.bowler, this.level, spread, this.plan);
      this.news = same ? CK.fieldNews(was.men, this.field.men) : '';
      this.men = this.field.men;
      this.resetMen();
    }
    resetMen() {
      for (const m of this.men) {
        m.cx = m.x;
        m.cz = m.z;
        m.run = 0;
        m.ph = m.x;
      }
    }

    // ---- a fifty or a hundred ---------------------------------------------------
    startSalute() {
      const m = this.mile;
      this.mile = null;
      this.salute = { kind: m.kind, t0: this.gt };
      this.deadT = CK.SALUTE[m.kind];
      this.ball = this.res = this.hit = this.held = this.broken = this.umpire = null;
      this.run = { queue: 0, done: 0, p: 0, active: false };
      this.trail = [];
      this.resetMen();
      this.hud.call(m.big, m.small, 'big', this.deadT * 1000 - 300);
      this.sound.cheer(1);
      this.cheerT = this.time;
    }

    // ---- one ball -------------------------------------------------------------
    nextBall(wait = 1.25) {
      this.phase = 'wait';
      this.wait = wait;
      this.salute = this.mile = null;
      this.endReview();
      // Sharpness only ever changes between balls.
      if (this.nextQuality) {
        this.R.quality = this.nextQuality;
        this.nextQuality = 0;
        this.gaps.length = 0;
      }
      this.ball = null;
      this.path = this.res = this.hit = null;
      this.broken = null;
      this.held = null;
      this.report = null;
      this.umpire = null;
      this.trail = [];
      this.landing = null;
      this.run = { queue: 0, done: 0, p: 0, active: false };
      this.bat.reset();
      this.bat.side = 0;
      this.bat.footTarget = 0;
      this.rel = CK.releasePoint(this.bowler);
      const v = this.bowler.spin ? 3 : 6.6;
      this.runT = this.bowler.runUp / v;
      this.bt = -this.runT - wait;
      this.stepN = -1;
      this.resetMen();
      if (this.news) this.hud.hint(this.news);
      // The first few balls ever on a phone: say how the bat works.
      else if (this.input.touch && !(this.opts.taught >= 4)) {
        const n = (this.opts.taught = (this.opts.taught || 0) + 1);
        this.hud.hint(['Slide a finger anywhere to move the bat', 'Put the ring where the ball will be', 'Flick through the ball to hit it', 'Flick up to drive, sideways to cut or pull'][n - 1]);
        this.save();
      }
      this.news = '';
    }

    release() {
      const overs = this.age();
      this.ball = CK.planDelivery(this.bowler, { level: { ...this.level, pace: this.level.pace * (1 + 0.07 * this.pace) }, rnd: this.rnd, over: overs, rel: this.rel, book: this.book, men: this.men, wear: this.worn(), pitch: this.pitch, cloud: this.cloud });
      // It only seems quicker when you're older: the speed gun says what it always did.
      this.ball.kph = Math.round(this.ball.kph / (this.level.haste || 1));
      this.ball.start = this.gt;
      this.bat.level = CK.uneven(this.level, CK.crumble(this.worn()));
      this.bat.done = false;
      this.bat.best = null;
      this.bat.watch(this.ball, this.gt);
      this.ideal = CK.idealFoot(this.ball.lenZ);
      this.bat.idealFoot = this.ideal;
      this.cross = null;
      this.passed = false;
      this.phase = 'flight';
      this.tape = this.reviews === null ? null : []; // filmed, in case of an lbw
      this.hud.hint('');
      this.seam = V.norm([1, this.bowler.spin ? 0.6 : 0.12, this.bowler.spin ? 0.5 : (this.ball.curve || 0) * -0.8]);
      this.seamSpin = this.bowler.spin ? 14 : 3;
      const land = CK.cloneBall(this.ball);
      for (let t = 0; t < 2 && !land.pitched; t += 0.004) CK.stepDelivery(land, 0.004);
      this.landing = land.pitched;
    }

    // One millisecond of play. `real` is the wall-clock time it corresponds to,
    // so the mouse is read at the right instant rather than once per frame.
    step(dt, real) {
      this.gt += dt;
      const bat = this.bat;
      const k = this.input.keys;
      const dir = this.cam.flip * ((k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0));
      if (this.phase !== 'play') bat.side = clamp(bat.side + dir * 1.5 * dt, -0.35, 0.6);
      const want = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      if (want) bat.footTarget = want;
      else if (this.autoFeet) bat.footTarget = this.phase === 'flight' && this.gt - this.ball.start > 0.1 ? this.ideal : this.phase === 'flight' || this.phase === 'play' ? bat.footTarget : 0;
      else if (this.phase !== 'play') bat.footTarget = 0;

      const [nx, ny] = this.input.at(real);
      bat.eye = this.batCam.pos;
      const [wx, wy] = this.batCam.toPlane(nx, ny, this.aspect, bat.planeZ);
      if (this.input.placed) {
        this.input.placed = false;
        this.swoosh = [];
        bat.place(wx, wy);
      }
      bat.step(dt, wx, wy, this.gt);

      if (this.phase === 'wait' || this.phase === 'runup') {
        // Pick the bat up as the bowler gathers.
        bat.ready = smooth(-0.5, -0.05, this.bt);
        this.bt += dt;
        if (this.phase === 'wait' && this.bt >= -this.runT) this.phase = 'runup';
        if (this.bt >= 0) this.release();
        return;
      }
      if (this.bt !== undefined) this.bt += dt;
      if (this.phase === 'flight') this.flight(dt);
      else if (this.loose) this.looseBall(dt);
      if (this.report && this.gt >= this.report.at) this.makeCard();
    }

    flight(dt) {
      const b = this.ball;
      const bat = this.bat;
      const ev = CK.stepDelivery(b, dt);
      if (ev === 'pitch') {
        this.sound.bounce(clamp(b.kph / 140, 0.3, 1));
        this.dust.push({ p: b.p.slice(), t: this.time });
        this.mark = { p: b.p.slice(), t: this.time };
      }
      if (!this.cross && b.p[2] >= bat.planeZ) {
        this.cross = { t: this.gt, x: b.p[0], y: b.p[1] };
        const [u, v] = bat.offset(b.p[0], b.p[1]);
        this.cross.u = u;
        this.cross.v = v;
        this.report = { at: this.gt + 0.24 };
      }
      const hit = bat.track(b, this.gt);
      if (hit) return this.onHit(hit);

      if (bat.done && !this.passed && b.p[2] > bat.planeZ + 0.12 && b.p[2] < 1.1) {
        const part = CK.hitsBody(bat, b.p);
        if (part) return this.onBody(part);
      }
      if (bat.touch) return; // on the bat, about to come off it
      if (!this.passed && b.p[2] >= P.STUMPS_Z) {
        this.passed = true;
        if (CK.hitsStumps(b.p[0], b.p[1])) {
          this.breakStumps(b.p[0], 1);
          b.v = [b.v[0] + (this.rnd() - 0.5) * 3, 2, b.v[2] * 0.45];
          this.loose = b;
          return this.wicket('b', 'Bowled', bat.trace.length && this.swung() ? 'Through the gate' : 'Left alone, and it hit');
        }
      }
      const kp = this.men.find((m) => m.keeper);
      if (b.p[2] >= kp.z - 0.35) {
        this.sound.gloves();
        this.held = { man: kp, p: b.p.slice() };
        const t = this.tally();
        if (this.swung()) {
          this.sound.gasp();
          this.finish(0, 'Beaten', t);
        } else this.finish(0, 'Left alone', '');
      }
    }

    swung() {
      return this.bat.energy > 1.6 || (this.bat.best && this.bat.best.energy > 1.6);
    }

    tally() {
      const c = this.cross;
      if (!c) return '';
      const cm = Math.round((Math.abs(c.u) - this.bat.hw) * 100);
      return cm > 0 ? `Past the ${c.u > 0 ? 'outside' : 'inside'} edge by ${cm} cm` : 'Over the top of the bat';
    }

    onHit(hit) {
      if (this.input.touch && navigator.vibrate) navigator.vibrate(hit.commit > 0.5 ? 18 : 8);
      const b = this.ball;
      this.hit = hit;
      this.path = CK.simulateHit(hit.p, hit.out);
      // The bowler fields from wherever his follow-through has taken him.
      const bw = this.men.find((m) => m.bowler);
      const at = CK.bowlerPose(this.bowler, this.bt);
      bw.x = bw.cx = at.x;
      bw.z = bw.cz = at.z;
      this.res = CK.resolveShot(this.path, this.field, this.level, this.rnd);
      this.phase = 'play';
      this.tp = 0;
      this.trail = [];
      b.p = hit.p.slice();
      this.sound.bat(hit.kind, hit.middle, clamp(hit.batSpeed / 28, 0, 1));
      this.shake = clamp(hit.speed / 38, 0.05, 1) * (hit.middle > 0.6 ? 1 : 0.55);
      this.nets.swings += hit.commit > 0.4 ? 1 : 0;
      this.nets.middled += hit.commit > 0.4 && hit.middle > 0.72 ? 1 : 0;
      if (!this.report) this.report = { at: this.gt + 0.24 };
      if (!this.cross) this.cross = { t: this.gt, x: hit.p[0], y: hit.p[1], u: hit.u, v: hit.v };
      if (this.opts.running === 'auto' && this.res.type === 'fielded') this.run.queue = CK.safeRuns(this.res.back);
      const tr = { pts: [], runs: 0 };
      const end = Math.min(this.res.t, this.path.T);
      for (let t = 0; t <= end; t += 0.12) {
        const p = CK.pathAt(this.path, t);
        tr.pts.push([p[0], p[2]]);
      }
      const e = this.res.p;
      if (e) tr.pts.push([e[0], e[2]]);
      this.trace = tr;
      this.traces.push(tr);
      if (this.traces.length > 24) this.traces.shift();
      if (this.res.type === 'fielded' && this.opts.running === 'manual' && this.res.back > 2.6) this.hud.hint(this.input.touch ? 'Tap to run' : 'Space to run');
    }

    onBody(part) {
      const b = this.ball;
      const shot = this.swung();
      this.sound.pad();
      const film = part === 'pad' && this.tape;
      const verdict = film ? CK.Review.umpire(CK.Review.facts(b, shot), this.rnd) : part === 'pad' ? CK.lbw(b, shot) : null;
      const r = film && verdict.out ? this.film(b, shot) : null;
      b.v = [(this.rnd() - 0.3) * 3, 1 + this.rnd(), -1.5 - this.rnd() * 2];
      this.loose = b;
      if (r && this.reviews > 0) return this.given(r);
      if (r) return this.wicket('lbw', 'LBW', `${this.truth(r)}. No reviews left`);
      if (verdict && verdict.out) return this.wicket('lbw', 'LBW', 'Hitting the stumps');
      if (verdict) this.sound.gasp();
      this.finish(0, verdict ? 'Not out' : 'On the body', verdict ? `Struck on the pad, ${verdict.why}` : 'Get in line or get out of the way');
    }

    // ---- reviewing an lbw ---------------------------------------------------------
    // How many you have left. Null where there are none and the umpire is never wrong.
    // An innings of ten wickets has three; in a career Test you get one for the match. State cricket has none.
    get reviews() {
      if (this.inCareer) return this.match && this.match.inns && this.match.stage === 3 ? this.match.reviews ?? 1 : null;
      return this.opts.mode === 'score' && this.opts.level === 'test' ? this.inn.reviews ?? 3 : null;
    }

    film(b, shot) {
      const { Review } = CK;
      this.tape.push(Review.snap(this.gt, b.p, this.bat));
      const f = Review.facts(b, shot);
      const land = b.pitched && this.tape.find((s) => s.p[2] >= b.pitched[1]);
      const landed = land && { p: b.pitched, t: land.t };
      // Which pad it gets to first, as drawn: the front one, if it is in the way.
      const [fx, fz] = this.bat.feet.at[0];
      const stop = Math.min(b.p[2] - 0.3, Math.abs(b.p[0] - fx) < 0.17 ? fz - 0.36 : 9);
      return { stop, tape: this.tape, path: Review.path(b), landed, track: Review.track(f), says: Review.partner(f, this.rnd).say };
    }

    truth(r) {
      const { verdict, why } = r.track;
      return verdict === 'not' ? `Replays had it ${why.replace(/^hit you/, 'hitting you').replace(/^pitched/, 'pitching')}` : verdict === 'call' ? "Replays had it as umpire's call" : 'Hitting the stumps';
    }

    // The finger goes up. The wicket only counts once you have decided.
    given(r) {
      this.phase = 'dead';
      this.deadT = 99;
      this.umpire = 'out';
      this.celebrate = this.gt;
      this.sound.cheer(0.7);
      this.hud.call('LBW', 'Given out', 'out', 1400);
      this.review = { ...r, stage: 'given', t: 0 };
      // Closing the game now doesn't undo it.
      if (this.inCareer) {
        this.match.given = this.bowler.name;
        this.saveCareer();
      }
    }

    reviewing(dt) {
      const r = this.review;
      const { Review } = CK;
      r.t += dt;
      const first = Math.max(r.tape[0].t, r.tape[r.tape.length - 1].t - 0.62); // as it comes past the camera
      const last = r.tape[r.tape.length - 1].t;
      if (r.stage === 'given') {
        if (r.t < 1.4) return;
        r.stage = 'ask';
        r.t = 0;
        this.hud.clearCall();
        this.hud.card(null);
        this.input.unlock(); // so the mouse can reach the buttons
        const who = this.inCareer ? this.match.mate : this.inn.bats[this.inn.other].name;
        this.hud.ask({ who, says: r.says, left: this.reviews });
      }
      if (r.stage === 'ask') {
        // Round and round in slow motion, with a pause as it hits the pad.
        const T = (last - first) / 0.35;
        r.at = first + Math.min(1, (r.t % (T + 1)) / T) * (last - first);
        const left = Math.ceil(Review.THINK - r.t);
        this.hud.count(left);
        if (left <= 0) this.decide(false);
        return;
      }
      if (r.stage !== 'track') return;
      const T = (last - first) / 0.45;
      r.at = first + Math.min(1, r.t / T) * (last - first);
      const since = r.t - T;
      r.on = clamp((since - 2) / 0.9, 0, 1);
      const rows = since > 3.3 ? 3 : since > 1.2 ? 2 : since > 0.4 ? 1 : 0;
      if (rows !== r.rows) this.hud.tracking(r.track.rows, (r.rows = rows));
      if (since < 4.5) return;
      r.stage = 'done';
      this.umpire = null;
      const { verdict, why } = r.track;
      if (verdict === 'not') {
        this.settle();
        this.sound.cheer(0.4);
        return this.finish(0, 'Not out', `${why[0].toUpperCase()}${why.slice(1)}. You keep your review`);
      }
      if (verdict === 'out') (this.inCareer ? this.match : this.inn).reviews = this.reviews - 1;
      this.settle();
      this.wicket('lbw', 'Out', verdict === 'call' ? "Umpire's call. You keep your review" : 'Hitting the stumps. Review lost');
    }

    decide(yes) {
      const r = this.review;
      if (!r || r.stage !== 'ask' || this.paused) return;
      this.hud.ask(null);
      this.input.lock();
      if (yes) {
        Object.assign(r, { stage: 'track', t: 0, on: 0, rows: 0 });
        return this.hud.tracking(r.track.rows, 0);
      }
      this.settle();
      this.review = null;
      this.snap = true;
      this.wicket('lbw', 'LBW', this.truth(r));
    }

    settle() {
      if (this.inCareer) delete this.match.given;
    }

    // Showing the replay, rather than play itself.
    get replay() {
      const r = this.review;
      return r && r.stage !== 'given' && this.phase === 'dead' ? r : null;
    }

    endReview() {
      this.review = null;
      this.hud.ask(null);
      this.hud.tracking(null);
    }

    looseBall(dt) {
      const b = this.loose;
      CK.flightStep(b, dt);
      if (b.p[1] < P.BALL_R) {
        b.p[1] = P.BALL_R;
        b.v[1] = Math.abs(b.v[1]) * 0.35;
        b.v[0] *= 0.7;
        b.v[2] *= 0.7;
      }
    }

    breakStumps(x, dir) {
      this.broken = { x, dir, t0: this.gt, t: 0 };
      this.sound.stumps();
    }

    // Ball in the field, updated once a frame.
    play(dt) {
      this.tp += dt;
      const { res, tp, run } = this;
      this.ball.p = tp < res.t || res.type === 'four' || res.type === 'six' ? CK.pathAt(this.path, tp) : this.ball.p;

      if (tp > 0.3 && !run.active && run.queue > run.done && res.type === 'fielded') {
        run.active = true;
        run.p = 0;
      }
      if (run.active) {
        run.p += dt / (run.done ? CK.RUN_NEXT : CK.RUN_FIRST);
        if (run.p >= 1) {
          run.done++;
          run.active = false;
          run.p = 0;
        }
      }

      if (tp >= res.t) {
        if (res.type === 'caught') {
          this.held = { man: res.man, p: res.p };
          this.sound.gloves();
          const who = res.man.name;
          return this.wicket(who === 'bowler' ? 'c & b' : 'c', 'Caught', who === 'bowler' ? 'Straight back to the bowler' : who === 'keeper' ? 'Edged and taken behind' : `By ${who}`);
        }
        if (res.type === 'playedon') {
          this.breakStumps(this.ball.p[0], 1);
          this.loose = this.ball;
          this.ball.v = [1, 1, 5];
          return this.wicket('b', 'Played on', 'Off the edge and into the stumps');
        }
        if (res.type === 'four' || res.type === 'six') {
          const six = res.type === 'six';
          this.umpire = six ? 'six' : 'four';
          this.metres = six ? Math.round(CK.carry(this.hit.p, this.hit.out) * 10) / 10 : 0;
          return this.finish(six ? 6 : 4, six ? `Six, ${Math.round(this.metres)} m` : 'Four', this.shotLine());
        }
        if (res.type === 'dead') return this.finish(run.done, 'No run', '');
        if (!this.held && tp < res.t + res.pickup) {
          this.held = { man: res.man, p: res.p };
          if (res.dropped) {
            this.sound.gasp();
            this.hud.call('Dropped', `${res.man.name} puts it down`, '', 1500);
          }
        }
        // Throw to whichever end is closer.
        const end = [0.2, 0.8, res.toBowler ? P.STUMPS_FAR + 0.2 : P.STUMPS_Z - 0.2];
        const t0 = res.t + res.pickup;
        if (tp >= t0) {
          const f = clamp((tp - t0) / Math.max(0.1, res.back - 0.2 - t0), 0, 1);
          this.held = f < 1 ? null : { p: end };
          const from = V.add(res.man ? [res.p[0], 0, res.p[2]] : res.p, [0, 1.5, 0]);
          this.ball.p = V.add(V.lerp(from, end, f), [0, Math.sin(f * Math.PI) * V.len(V.sub(end, from)) * 0.05, 0]);
        }
        if (tp >= res.back) {
          if (run.active && run.p < 0.95) {
            this.breakStumps(0, 1);
            this.broken.far = res.toBowler;
            return this.wicket('run out', 'Run out', `The throw from ${res.man.name} beat you home`, run.done);
          }
          if (!run.active) return this.endRuns();
        } else if (!run.active && run.queue <= run.done && (this.opts.running === 'auto' || res.back < CK.RUN_FIRST) && tp > res.t + 0.35 && tp > 0.9) return this.endRuns();
      }
    }

    endRuns() {
      const n = this.run.done;
      const h = this.hit;
      const soft = h.commit < 0.35;
      const big = n ? `${n} run${n > 1 ? 's' : ''}` : soft ? 'Defended' : h.kind === 'edge' ? 'Edged' : 'No run';
      this.finish(n, big, n || !soft ? this.shotLine() : '');
    }

    shotLine() {
      const e = this.res.p;
      const h = this.hit;
      if (h.kind === 'edge' || h.kind === 'thick') return `Off the ${this.edgeName(h)}, ${CK.regionName(e[0], e[2])}`;
      return `${h.kind === 'middle' ? 'Out of the middle, ' : ''}${CK.regionName(e[0], e[2])}`.replace(/^./, (c) => c.toUpperCase());
    }

    edgeName(h) {
      if (Math.abs(h.theta) > 0.8) return h.edgeSide > 0 ? 'top edge' : 'bottom edge';
      return h.edgeSide > 0 ? 'outside edge' : 'inside edge';
    }

    wicket(how, big, small, runs = 0) {
      this.umpire = 'out';
      if (this.trace) this.trace.out = true;
      this.sound.cheer(this.opts.mode === 'nets' ? 0.15 : 0.7);
      this.celebrate = this.gt;
      this.finish(runs, big, small, how);
    }

    finish(runs, big, small, how) {
      this.phase = 'dead';
      this.hud.hint('');
      if (this.hit || this.swung()) this.adapt(this.hit && !/edge|glove/.test(this.hit.kind));
      const four = runs === 4 && !this.run.done;
      const six = runs === 6;
      if (this.trace) this.trace.runs = runs;
      const h = this.hit;
      this.shots.push(h
        ? { a: (Math.atan2(h.out[0], -h.out[2]) * 180) / Math.PI, runs, out: how === 'c', soft: h.commit < 0.35 }
        : { a: 0, runs: 0, soft: true });
      if (this.shots.length > 60) this.shots.shift();
      const edge = !!h && /edge|glove/.test(h.kind);
      this.book.push({ kind: this.ball.kind, spin: !!this.bowler.spin, threat: CK.threat({ out: how && how !== 'run out', edge, beaten: !h && this.swung(), runs }) });
      if (this.book.length > 80) this.book.shift();
      this.trace = null;
      if (four || six) this.sound.cheer(six ? 1 : 0.6);
      if (four || six) this.cheerT = this.time;
      this.hud.call(big, small, how ? 'out' : four || six ? 'big' : '', how ? 2600 : four || six ? 2200 : 1500);

      if (this.opts.mode === 'nets') {
        const n = this.nets;
        n.balls++;
        n.runs += runs;
        n.outs += how ? 1 : 0;
        if (!this.hit && this.swung()) n.swings++;
        if (n.balls % 6 === 0) this.pending = () => { this.pickBowler(); this.think(); this.setField(false); };
      } else this.scoreBall(runs, how, four, six);
      this.refresh();
      this.deadT = how ? 2.5 : four || six ? 2.1 : this.hit ? 1.0 : 1.25;
    }

    scoreBall(runs, how, four, six) {
      const n = this.inn;
      const bat = n.bats[n.striker];
      const bw = n.bowls.find((x) => x.b === this.bowler);
      n.balls++;
      n.runs += runs;
      bat.runs += runs;
      bat.balls++;
      bat.fours += four ? 1 : 0;
      n.fours += four ? 1 : 0;
      n.sixes += six ? 1 : 0;
      if (six) n.longest = Math.max(n.longest, this.metres);
      // In the short game it is just you, always on strike.
      const solo = n.limit.balls < Infinity;
      bw.runs += runs;
      bw.balls++;
      n.recent.push(runs);
      n.over.push(how ? 'W' : runs ? String(runs) : '•');
      if (how) {
        n.wkts++;
        const fielder = this.res && this.res.man && how === 'c' ? this.res.man.name : '';
        bat.out = how === 'run out' ? 'run out' : how === 'c' ? `c ${fielder} b ${this.bowler.name}` : `${how} ${how === 'lbw' ? 'b ' : ''}${this.bowler.name}`;
        if (how !== 'run out') bw.wkts++;
        if (this.inCareer) {
          this.match.bowl = this.bowler.name;
          CK.Career.ball(this.match, runs, bat.out);
        }
        if (this.inCareer) this.saveCareer();
        if (n.wkts >= n.limit.wkts) {
          this.pending = () => this.endInnings();
          this.hud.over(n.over);
          return;
        }
        n.striker = n.next++;
      } else if (runs % 2 && !solo) [n.striker, n.other] = [n.other, n.striker];
      if (this.inCareer && !how) {
        this.match.bowl = this.bowler.name;
        CK.Career.ball(this.match, runs, '', four, six, this.metres);
        this.saveCareer();
      }
      const mile = [50, 100, 150, 200].find((m) => bat.runs >= m && bat.runs - runs < m);
      if (mile && !how) {
        // The celebration comes once the ball is dead, before the next one.
        this.mile = { kind: mile % 100 ? 'bat' : 'helmet', big: mile === 50 ? 'Fifty' : String(mile), small: `${bat.name}, off ${bat.balls} balls` };
        this.sound.cheer(1);
      }
      this.hud.over(this.inCareer ? this.match.over : n.over);
      if (n.balls >= n.limit.balls || (this.inCareer && CK.Career.ended(this.match))) this.pending = () => this.endInnings();
      else if (this.inCareer) {
        if (this.match.due) this.pending = () => {
          const said = this.partnerBats();
          const m = this.match;
          const score = `${m.team} for ${m.wkts}`;
          // Overnight the sky can change, which matters: cloud means swing.
          const day = CK.TestMatch.dayDone(m);
          const sky = [day, day + 1].map((d) => CK.Conditions.skyName(CK.Conditions.cloud(m, d)));
          const change = /Rain/.test(m.brk) ? ` ${plural(m.wet, 'over')} lost.` : m.brk === 'Stumps' && day < 5 && sky[0] !== sky[1] ? ` Tomorrow will be ${sky[1]}${sky[1] === 'cloudy' ? ', so expect swing' : ''}.` : '';
          if (m.brk) this.hud.call(m.brk, `Day ${CK.TestMatch.dayDone(m)}, ${score}. ${said}${change && `.${change}`}`, '', change ? 4400 : 3400);
          else this.hud.call(score, said, '', 3000);
          m.brk = '';
          if (CK.Career.ended(this.match)) this.endInnings();
        };
      } else if (n.balls % 6 === 0)
        this.pending = () => {
          if (!solo) [n.striker, n.other] = [n.other, n.striker];
          n.over = [];
          this.changeEnds();
          this.hud.over([]);
          this.refresh();
        };
    }

    // The balls you don't face, up to when you are next on strike.
    partnerBats() {
      const m = this.match;
      const { said } = CK.Career.others(m, this.rnd, () => {
        this.changeEnds();
        return this.bowler.name;
      });
      this.saveCareer();
      this.hud.over(m.all % 6 ? m.over : []);
      this.refresh();
      return said;
    }

    endInnings() {
      this.endReview();
      if (this.inCareer) return this.endMatch();
      this.showInnings(null);
      $('sumNews').textContent = '';
      $('sumWtc').hidden = $('sumSponsors').hidden = true;
      $('sumPay').textContent = '';
      $('sumForm').replaceChildren();
      $('again').textContent = 'Bat again';
      $('again').hidden = false;
      $('back').textContent = 'Change settings';
      const n = this.inn;
      const short = n.limit.balls < Infinity;
      const kept = this.opts.top;
      const best = kept[this.opts.level] || 0;
      const record = n.runs > best;
      if (record) kept[this.opts.level] = n.runs;
      this.save();
      this.phase = 'summary';
      this.input.unlock();
      this.hud.hint('');
      const mine = record && best ? ' Your best yet.' : best ? ` Your best is ${best}.` : '';
      $('sumTotal').textContent = short ? `${n.runs} run${n.runs === 1 ? '' : 's'}` : n.declared ? `${n.runs} for ${n.wkts} declared` : `${n.runs} all out`;
      $('sumNote').textContent = `${short ? `Off ${n.balls} ball${n.balls === 1 ? '' : 's'}` : `${Math.floor(n.balls / 6)}.${n.balls % 6} overs`} at ${this.level.name} level, with ${n.fours} four${n.fours === 1 ? '' : 's'} and ${n.sixes} six${n.sixes === 1 ? '' : 'es'}${n.longest ? `, the longest ${n.longest.toFixed(1)} m` : ''}.${mine}`;
      $('sumTable').hidden = short;
      $('sumCard').innerHTML = short ? '' : n.bats.map((b, i) => (b.balls || b.out || i === n.other || i === n.striker ? `<tr><td>${b.name}</td><td>${b.out || 'not out'}</td><td>${b.runs}</td><td>${b.balls}</td></tr>` : '')).join('');
      // Nothing to save without a ball faced.
      $('saveForm').hidden = !!this.players.me || !n.balls;
      $('saveNote').textContent = '';
      this.screen('summary');
      this.offerUpdate();
      this.board = 'score';
      this.boardFor = null;
      this.players.render();
      if (n.balls) this.saveScore();
      if (!this.players.me || !n.balls) this.loadBoard($('sumBoard'), 10);
    }

    refresh() {
      if (this.opts.mode === 'nets') {
        const n = this.nets;
        const pct = n.swings ? Math.round((100 * n.middled) / n.swings) + '%' : '–';
        this.hud.board([['Balls', n.balls], ['Runs', n.runs], ['Middled', pct], ['Out', n.outs]], [[this.bowler.name, this.bowler.style, true]]);
        return;
      }
      const n = this.inn;
      const a = n.bats[n.striker];
      const o = n.bats[n.other];
      const w = n.bowls.find((x) => x.b === this.bowler);
      if (this.inCareer) {
        const m = this.match;
        if (m.inns) {
          const T = CK.TestMatch;
          const lead = T.lead(m);
          const overs = Math.ceil(T.left(m) / 6);
          this.hud.board(
            [['You', m.runs], [m.us, `${m.team}/${m.wkts}`], ['Overs left', overs]],
            [[T.which(m), `Day ${T.day(m)}, ${T.session(m)}`, true],
              m.target ? [`Chasing ${m.target}`, `${Math.max(0, m.target - m.team)} to win`, true]
                : m.inns.length === 1 ? ['Batting first', `v ${m.against}`, true]
                : lead ? [`${lead < 0 ? 'Behind' : 'Ahead of'} ${m.against}`, `by ${Math.abs(lead)}`, true] : ['Scores level', `v ${m.against}`, true],
              ['With you', m.mate], [this.bowler.name, this.bowler.style]]
          );
          return;
        }
        this.hud.board(
          [['Runs', m.runs], ['Balls left', CK.Career.left(m)], ['Team', `${m.team}/${m.wkts}`]],
          [m.target ? ['To win', `${Math.max(0, m.target - m.team)} more`, true] : ['Against', m.against, true], ['With you', m.mate], [this.bowler.name, this.bowler.style]]
        );
        return;
      }
      if (n.limit.balls < Infinity) {
        const top = this.opts.top[this.opts.level];
        this.hud.board(
          [['Runs', n.runs], ['Wickets left', n.limit.wkts - n.wkts], ['Balls left', n.limit.balls - n.balls]],
          [['Your best', top || '–', true], [this.bowler.name, this.bowler.style]]
        );
        return;
      }
      this.hud.board(
        [['Total', n.runs], ['Wickets', n.wkts], ['Overs', `${Math.floor(n.balls / 6)}.${n.balls % 6}`]],
        [[a.name, `${a.runs} (${a.balls})`, true], [o.name, `${o.runs} (${o.balls})`], [`${w.b.name}, ${w.b.style.toLowerCase()}`, `${w.wkts} for ${w.runs}`]]
      );
    }

    // What just happened between bat and ball, in terms you can act on.
    makeCard() {
      this.report = null;
      const b = this.ball;
      const c = this.cross;
      const h = this.hit;
      const bat = this.bat;
      const t = bat.timing(c.t, c.x, c.y);
      const length = CK.lengthName(b.lenZ);
      const line = b.pitched || length !== 'full toss' ? CK.lineName(c.x) : '';
      const card = {
        ball: `${b.kph} km/h ${b.label}, ${length}${line && `, ${line}`}`,
        hw: bat.hw,
        flip: this.cam.flip,
        u: h ? h.u : c.u,
        v: h ? h.v : c.v,
        hit: !!h,
        ms: t.swung ? t.ms : undefined,
      };
      if (h) {
        card.verdict = h.kind === 'glove' ? 'Off the glove' : h.kind === 'edge' ? `Thin ${this.edgeName(h)}` : h.kind === 'thick' ? `Thick ${this.edgeName(h)}` : h.commit < 0.35 ? 'Solid in defence' : h.middle > 0.72 ? 'Out of the middle' : h.v > 0.09 ? 'Off the toe' : h.v < -0.16 ? 'High on the bat' : 'Good contact';
        card.shot = CK.shotName(h);
      } else card.verdict = t.swung ? 'Missed' : 'No contact';
      if (t.swung && Math.abs(t.ms) > 30 && (!h || h.kind === 'edge' || h.kind === 'thick')) card.tip = t.ms > 0 ? 'Start the swing sooner' : 'Let it come to you';
      else if (!h && t.swung) card.tip = Math.abs(c.u) > Math.abs(c.v) ? (c.u > 0 ? 'Ball was outside your swing' : 'Ball was inside your swing') : 'Swing passed at the wrong height';
      else if (h && !this.autoFeet && Math.abs(bat.foot - this.ideal) > 1.1) card.tip = this.ideal > 0 ? 'Get forward to that length' : 'Get back to that length';
      else if (h && h.ramp && h.middle < 0.6) card.tip = 'Get right behind the line to ramp it';
      else if (h && h.commit > 0.5 && h.dirY > 0.4 && h.under > 0.5 && !(this.res && this.res.type === 'six')) card.tip = 'You got under it, so it went up';
      this.hud.card(card);
    }

    key(code) {
      if (this.reading) return code === 'Escape' && history.back();
      if (code === 'Escape' || code === 'KeyP') {
        if (this.live()) this.pause();
        else if (this.paused && code === 'KeyP') this.resume();
        return;
      }
      if (code === 'KeyM') return this.sound.setMuted(!this.sound.muted);
      if (!this.live()) return;
      if (this.replay) return code === 'KeyR' ? this.decide(true) : code === 'KeyN' && this.decide(false);
      if (code === 'KeyV') {
        this.opts.view = this.opts.view === 'keeper' ? 'helmet' : 'keeper';
        this.applyOpts();
        this.save();
      }
      if (code === 'Space') {
        if (this.phase === 'wait') this.bt = Math.max(this.bt, -this.runT - 0.1);
        // Only when running is your call: a stray tap must not run you out.
        else if (this.opts.running === 'manual' && this.phase === 'play' && this.res.type === 'fielded' && this.tp < this.res.back) {
          this.run.queue = Math.max(this.run.queue, this.run.done + (this.run.active ? 1 : 0)) + 1;
          this.hud.hint('');
        }
      }
    }

    // ---- frame ------------------------------------------------------------------
    frame(t) {
      requestAnimationFrame((q) => this.frame(q));
      // Keep time by the screen's own clock, so every frame is an even step. The
      // mouse is read up to this very moment, which is a little later.
      this.keepUp(t - this.last);
      this.lead += (clamp(performance.now() - t, 0, 12) - this.lead) * 0.15;
      this.advance(Math.max(t, this.last));
    }

    // On a machine that can't keep up with its screen, draw a little less finely
    // rather than stutter. If that doesn't help, the cause is elsewhere: put it back.
    keepUp(gap) {
      if (gap <= 0 || gap > 200 || document.hidden || !this.live()) return;
      const g = this.gaps;
      g.push(gap);
      if (g.length < 360) return;
      const beat = g.slice().sort((a, b) => a - b)[36];
      const missed = g.filter((x) => x > beat * 1.6).length / g.length;
      g.length = 0;
      const R = this.R;
      if (this.trial) {
        if (missed > this.trial.missed * 0.8) {
          this.nextQuality = this.trial.from;
          this.settled = true;
        }
        this.trial = null;
      }
      if (!this.settled && missed > 0.06 && R.quality > 0.7) {
        this.trial = { missed, from: R.quality };
        this.nextQuality = Math.max(0.7, R.quality * 0.9);
      }
    }

    advance(now) {
      const gap = now - this.last;
      const dt = clamp(gap / 1000, 0, 0.05);
      this.time += dt;
      this.input.measure();
      if (this.input.touch && (this.phase === 'wait' || this.phase === 'runup')) this.input.settle(dt, now);
      // Clear the screen for the ball: small screens hide the panels until it is over.
      const busy = this.live() && (this.phase === 'runup' || this.phase === 'flight');
      if (busy !== this.busy) document.body.classList.toggle('busy', (this.busy = busy));
      document.body.classList.toggle('salute', !!this.salute);
      document.body.classList.toggle('review', !!this.replay);
      const aspect = this.input.w / this.input.h;
      if (aspect !== this.aspect) {
        this.aspect = aspect;
        this.setView();
      }
      if (this.live() && !this.R.lost) {
        const n = Math.max(1, Math.round(dt * 1000));
        if (!this.replay) for (let i = 1; i <= n; i++) this.step(dt / n, now + this.lead - dt * 1000 * (1 - i / n));
        if (this.phase === 'play') this.play(dt);
        if (this.phase === 'dead' && this.review && this.review.stage !== 'done') this.reviewing(dt);
        else if (this.phase === 'dead') {
          this.deadT -= dt;
          if (this.deadT <= 0 && !this.cutting) {
            this.cutting = true;
            this.hud.cut(() => {
              this.cutting = false;
              if (this.phase !== 'dead') return;
              this.loose = this.salute = null;
              if (this.mile) return this.startSalute();
              const p = this.pending;
              this.pending = null;
              if (p) p();
              if (this.phase === 'summary') return;
              this.nextBall();
              this.refresh();
              this.snap = true;
              if (this.pauseNext) this.pause();
            });
          }
        }
      }
      this.last = now;
      this.draw(dt);
    }

    // ---- drawing ------------------------------------------------------------------
    moveCamera(dt) {
      const c = this.cam;
      if (this.phase === 'menu' || this.phase === 'summary') {
        this.menuT += dt;
        const a = 0.55 + Math.sin(this.menuT * 0.05) * 0.5;
        c.pos = [Math.sin(a) * 25, 5.2, P.BOUND.z + Math.cos(a) * 29];
        const to = [-c.pos[0], 0, P.BOUND.z - 5 - c.pos[2]];
        c.yaw = Math.atan2(to[0], -to[2]) - 0.2;
        c.pitch = -0.085;
        c.fov = 0.72;
        if (this.phase === 'menu' && this.aspect < 0.8) {
          // On a phone the sheet covers the bottom half: look down the pitch above it.
          const sway = Math.sin(this.menuT * 0.12);
          c.pos = [sway * 2.2, 4.6, 13];
          c.yaw = -sway * 0.075;
          c.pitch = -0.3;
          c.fov = 1.02;
        }
        return;
      }
      if (this.replay) return CK.Review.camera(c, this.aspect);
      if (this.salute) {
        // In front of the batter, far enough back for the raised bat to fit.
        const a = 0.22 - (this.gt - this.salute.t0) * 0.05;
        c.pos = [SALUTE_AT[0] + Math.sin(a) * 4.4, 1.35, SALUTE_AT[1] + Math.cos(a) * 4.4];
        c.yaw = -a;
        c.pitch = 0.09;
        c.fov = 0.92;
        return;
      }
      const base = this.batCam;
      let pos = base.pos.slice();
      let yaw = 0;
      let pitch = base.pitch;
      let fov = base.fov;
      let tau = 0.1;
      if ((this.phase === 'play' && this.tp > 0.2) || (this.phase === 'dead' && this.hit)) {
        const p = this.ball.p;
        const far = Math.hypot(p[0], p[2]);
        const up = smooth(8, 45, far);
        pos = [base.pos[0], lerp(base.pos[1], 4.6, up), lerp(base.pos[2], 3.5, up)];
        const d = V.sub(p, pos);
        const flat = Math.hypot(d[0], d[2]);
        yaw = Math.atan2(d[0], -d[2]);
        pitch = Math.atan2(d[1] * 0.8 - 0.25, flat);
        if (far < 5) {
          yaw *= 0.3;
          pitch = lerp(base.pitch, pitch, 0.35);
        }
        // Upright screens are narrow: show more so the fielders are in the picture.
        fov = clamp(2 * Math.atan(9 / Math.min(1, this.aspect * 1.4) / Math.max(6, flat)), 0.24, base.fov);
        tau = this.phase === 'play' ? lerp(0.32, 0.15, smooth(0.2, 0.6, this.tp)) : 0.16;
      }
      if (this.snap) {
        tau = 1e-6;
        this.snap = false;
      }
      const k = ease(dt, tau);
      c.pos = V.lerp(c.pos, pos, k);
      c.yaw += CK.clampAngle(yaw - c.yaw) * k;
      c.pitch += (pitch - c.pitch) * k;
      c.fov += (fov - c.fov) * ease(dt, tau * 2);
    }

    draw(dt) {
      const R = this.R;
      this.moveCamera(dt);
      const cam = this.cam;
      this.shake *= Math.exp(-dt / 0.06);
      const sh = this.shake * 0.006;
      cam.pitch += sh * Math.sin(this.time * 170);
      cam.yaw += sh * Math.cos(this.time * 143);

      if (this.broken) this.broken.t = this.gt - this.broken.t0;
      CK.drawStumps(R, P.STUMPS_Z, this.broken && !this.broken.far ? this.broken : null);
      CK.drawStumps(R, P.STUMPS_FAR, this.broken && this.broken.far ? this.broken : null);
      R.cheer += (clamp(1 - (this.time - (this.cheerT ?? -99)) / 2.6, 0, 1) - R.cheer) * ease(dt, 0.15);
      R.wear = this.opts.mode === 'nets' || !this.inn ? 0.35 : this.inCareer && this.match && this.match.inns ? this.worn() : clamp(this.inn.balls / 360, 0, 1);

      R.cloud = this.cloud;
      R.grass = this.pitch ? this.pitch.grass || 0 : 0;
      R.dust = this.pitch ? this.pitch.dust || 0 : 0;

      const playing = this.phase !== 'menu' && this.phase !== 'summary';
      this.drawField(dt, playing);

      const bat = this.bat;
      if (this.replay) this.drawReplay(this.replay);
      else if (this.salute && playing) CK.drawSalute(R, bat, this.salute.kind, this.gt - this.salute.t0, SALUTE_AT);
      else if (playing) {
        // In the helmet the bat is right in front of you, so its arc is shallower.
        const inHelmet = this.opts.view === 'helmet';
        CK.moveFeet(bat, dt, this.autoFeet);
        const pose = CK.batPose(bat, this.batCam.pos, inHelmet ? 0.5 : 1);
        const running = this.run && (this.run.active || this.run.done);
        if (!running) {
          // See-through only while the ball is on its way, so nothing hides it. The
          // bat fades at the top of the backlift and is solid by the time it arrives.
          const live = (this.phase === 'flight' && !bat.follow) || (this.phase === 'runup' && this.bt > -0.6);
          this.solid += ((live ? 0.4 : 1) - this.solid) * ease(dt, 0.09);
          // The bat sits right on the line of the ball, so you look through it until
          // they meet. From inside the helmet it is even more in the way.
          const up = bat.follow ? 0 : smooth(0.45, 0.9, bat.stroke.lift);
          const seeThrough = live && !bat.touch ? lerp(0.5, 0.64, up) : 0;
          const most = inHelmet ? Math.max(seeThrough, 0.86 * up) : seeThrough;
          this.batSolid += (1 - most - this.batSolid) * ease(dt, bat.touch ? 0.01 : 0.03);
          const batAlpha = this.batSolid > 0.97 ? 1 : this.batSolid;
          CK.drawBat(R, bat, pose, batAlpha);
          const inside = inHelmet && this.phase !== 'dead' && !(this.phase === 'play' && this.tp > 0.25);
          CK.drawBatter(R, bat, pose, { alpha: inHelmet ? 0.24 : this.solid > 0.97 ? 1 : this.solid, legAlpha: inHelmet ? 0 : 0.8, handsOnly: inside, batAlpha });
          this.arc(pose);
          if (!bat.follow && (this.phase === 'flight' || this.phase === 'runup')) this.sight(0.55 + 0.45 * smooth(0.25, 0.7, bat.stroke.lift));
        }
      }

      if (this.tape && this.phase === 'flight') this.tape.push(CK.Review.snap(this.gt, this.ball.p, bat));
      if (playing && this.opts.marker && !this.salute && !this.replay) this.zone(dt);
      if (playing && !this.replay) this.drawTheBall(dt);

      this.dust = this.dust.filter((d) => this.time - d.t < 0.4);
      for (const d of this.dust) {
        const a = (this.time - d.t) / 0.4;
        for (let i = 0; i < 6; i++) {
          const an = i * 1.05;
          R.ball([d.p[0] + Math.cos(an) * a * 0.16, 0.02 + a * 0.09 * (1 + (i % 3)) * (1 - a * 0.6), d.p[2] + Math.sin(an) * a * 0.14], 0.012 * (1 - a), [0.78, 0.67, 0.47], { list: 'plain' });
        }
      }
      R.render(cam, this.time);
      // The little map only needs redrawing now and then, or while the ball is in play.
      this.mapDue = (this.mapDue || 0) - dt;
      if (playing && this.phase !== 'flight' && this.mapDue <= 0) {
        this.mapDue = this.phase === 'play' ? 0.03 : 0.25;
        this.hud.radar({
          flip: this.cam.flip, men: this.men, traces: this.traces, ballP: this.phase === 'play' ? this.ball.p : null,
          runnersZ: this.runners(), fieldLabel: this.field.label + ' field',
        });
      }
    }

    // Where on the pitch a swing connects. It lights up as the ball comes over it:
    // a cue for when to swing. Where to swing is still up to you.
    zone(dt) {
      const live = this.phase === 'flight' && !this.bat.done;
      const { front, back } = this.level;
      const z = this.bat.planeZ;
      const inside = live && this.ball.p[2] > z - front && this.ball.p[2] < z + back;
      const a = inside ? 0.42 : live || this.phase === 'runup' ? 0.13 : 0;
      this.glow = (this.glow || 0) + (a - (this.glow || 0)) * ease(dt, inside ? 0.015 : 0.12);
      if (this.glow < 0.01) return;
      const c = [1, 0.9, 0.55, this.glow];
      const [x0, x1, near, far] = [-0.75, 1.05, Math.min(1, z + back), z - front];
      this.R.sheet([x0, 0.012, near], [x1, 0.012, near], [x1, 0.012, far], [x0, 0.012, far], c, c);
    }

    // The middle of the bat, always under the mouse. It stays clear when the bat fades.
    sight(a) {
      if (a < 0.02) return;
      const { x, y, planeZ } = this.bat;
      const c = [1, 0.95, 0.8, 0.8 * a];
      // Same spot on screen, but nearer the eye, so the bat never covers it.
      const eye = this.batCam.pos;
      const at = (i, r) => {
        const p = [x + Math.cos((i * Math.PI) / 12) * r, y + Math.sin((i * Math.PI) / 12) * r, planeZ];
        return V.lerp(eye, p, 0.55);
      };
      const [r0, r1] = this.input.touch ? [0.066, 0.086] : [0.05, 0.062];
      for (let i = 0; i < 24; i++) this.R.sheet(at(i, r0), at(i, r1), at(i + 1, r1), at(i + 1, r0), c, c);
    }

    // A faint blur behind the blade when it is moving fast, so the arc reads.
    arc(pose) {
      const blade = (d) => V.mad(pose.S, pose.L, d);
      const last = this.swoosh[this.swoosh.length - 1];
      const toe = blade(this.bat.toe);
      const speed = last ? V.len(V.sub(toe, last.toe)) / Math.max(1e-3, this.time - last.t) : 0;
      this.swoosh.push({ t: this.time, toe, top: blade(-0.3), v: speed });
      this.swoosh = this.swoosh.filter((s) => this.time - s.t < 0.075);
      for (let i = 1; i < this.swoosh.length; i++) {
        const a = this.swoosh[i - 1];
        const b = this.swoosh[i];
        const c = (q) => [0.98, 0.93, 0.78, 0.2 * smooth(5, 14, b.v) * (1 - (this.time - q.t) / 0.075)];
        this.R.sheet(a.top, a.toe, b.toe, b.top, c(a), c(b));
      }
    }

    runners() {
      // The other batter backs up on the opposite side to the bowler.
      const side = this.bowler.arm > 0 ? -1 : 1;
      const r = this.run;
      if (!r) return [[0, -0.6], [1.6 * side, -17.6]];
      const f = r.done % 2 ? 1 - r.p : r.p;
      // Keep well clear of a fielder coming for the ball, so it is plain who has it.
      const c = this.res && this.res.man && this.res.p;
      const near = c && !r.active && !r.done ? smooth(2, 1, Math.abs(c[0] - 1.6 * side)) * smooth(7, 4, Math.abs(c[2] + 17.6)) : 0;
      const dodge = near * smooth(0, 0.45, this.tp || 0) * (c && c[0] * side > 1.6 ? -1.5 : 1.5);
      return [[-0.9 * side * Math.min(1, r.p * 4 + (r.done ? 1 : 0)), -0.6 - 17 * f], [(1.6 + dodge) * side, -17.6 + 17 * f]];
    }

    drawTheBall(dt) {
      const R = this.R;
      const cam = this.cam;
      let p = null;
      if (this.phase === 'wait' || this.phase === 'runup') p = this.handP;
      else if (this.held) p = this.held.man && this.held.man.hand ? this.held.man.hand : this.held.p;
      else if (this.ball) p = this.phase === 'flight' && this.bat.touch ? this.bat.touch.p : this.ball.p;
      if (!p) return;
      const live = this.phase === 'flight' || this.phase === 'play';
      if (live) {
        this.seamA = (this.seamA || 0) + this.seamSpin * dt;
        this.trail.push({ p: p.slice(), t: this.time });
      }
      this.trail = this.trail.filter((q) => this.time - q.t < (this.phase === 'play' ? 0.3 : 0.085));
      const d = V.len(V.sub(p, cam.pos));
      // Keep the ball at least a few pixels wide so it can be picked up from the hand.
      const px = (2 * Math.tan(cam.fov / 2)) / Math.max(400, R.canvas.clientHeight);
      const minR = d * px * (this.phase === 'play' ? 2.8 : 3.4) * (this.input.touch ? 1.25 : 1);
      if (this.trail.length > 1 && live)
        R.ribbon(this.trail.map((q) => {
          const k = clamp(1 - (this.time - q.t) / (this.phase === 'play' ? 0.3 : 0.085), 0, 1);
          return { p: q.p, w: Math.max(P.BALL_R, minR) * 0.8 * k, c: this.phase === 'play' ? [1, 0.93, 0.8, 0.4 * k] : [0.62, 0.1, 0.08, 0.28 * k] };
        }), cam);
      const s = this.seam || [1, 0.1, 0];
      const wob = Math.sin((this.seamA || 0) * 2) * 0.12;
      CK.drawBall(R, p, V.norm([s[0], s[1] + wob, s[2] + wob]), minR);
      if (this.phase === 'flight' && this.opts.marker && this.landing && !this.ball.pitched) {
        const [x, z] = this.landing;
        R.ring([x, 0.02, z], 0.11, 0.17, [1, 0.96, 0.8, 0.6]);
      }
    }

    drawReplay(r) {
      const R = this.R;
      const cam = this.cam;
      let p;
      if (r.stage === 'ask') {
        // Just what a camera at the bowler's end saw.
        const s = CK.Review.at(r.tape, r.at);
        // Stop it on the front of the pad, not inside it.
        const z = r.stop;
        const k = r.tape.findIndex((q) => q.p[2] > z);
        p = s.p[2] > z && k > 0 ? V.lerp(r.tape[k - 1].p, r.tape[k].p, (z - r.tape[k - 1].p[2]) / (r.tape[k].p[2] - r.tape[k - 1].p[2])) : s.p;
        const pose = CK.batPose(s.bat, this.batCam.pos, 1);
        CK.drawBat(R, s.bat, pose, 1);
        CK.drawBatter(R, s.bat, pose, { alpha: 1 });
      } else p = CK.Review.draw(R, cam, r, r.at, r.on);
      const px = (2 * Math.tan(cam.fov / 2)) / Math.max(400, R.canvas.clientHeight);
      CK.drawBall(R, p, V.norm(this.seam || [1, 0.1, 0]), V.len(V.sub(p, cam.pos)) * px * 3);
    }

    drawField(dt, playing) {
      const R = this.R;
      if (this.replay && this.replay.stage !== 'ask') return; // tracking shows only the pitch, stumps and ball
      const target = this.ball && playing ? this.ball.p : [0, 1, -1];
      const inPlay = this.phase === 'play';
      const party = !this.replay && this.umpire === 'out' && this.phase === 'dead' && this.gt - this.celebrate > 0.15;
      // Once the bowler goes after the ball he is a fielder like any other.
      const r0 = this.res;
      const fielding = playing && r0 && r0.man && r0.man.bowler && (this.phase === 'dead' || (inPlay && this.tp > Math.min(r0.man.react, r0.t - 0.28)));
      for (const m of this.men) {
        let run = 0;
        const chosen = this.res && this.res.man === m;
        // The bowler is drawn below, unless this ball is his to field.
        if (m.bowler && !fielding) continue;
        if (inPlay && chosen) {
          const r = this.res;
          const T = Math.max(0.05, r.t - m.react);
          const f = clamp((this.tp - m.react) / T, 0, 1);
          const dx = r.p[0] - m.x;
          const dz = r.p[2] - m.z;
          const l = Math.hypot(dx, dz) || 1;
          const go = Math.max(0, l - 0.45);
          const nx = m.x + (dx / l) * go * f;
          const nz = m.z + (dz / l) * go * f;
          run = clamp(Math.hypot(nx - m.cx, nz - m.cz) / Math.max(dt, 1e-3) / 6, 0, 1);
          m.cx = nx;
          m.cz = nz;
        } else if (inPlay && this.tp > 0.45 && this.res.type !== 'caught') {
          // Everyone else drifts towards the ball to back up.
          const dx = target[0] - m.cx;
          const dz = target[2] - m.cz;
          const l = Math.hypot(dx, dz) || 1;
          if (l > 9 && l < 48 && !m.keeper) {
            run = 0.45;
            m.cx += (dx / l) * 2.6 * dt;
            m.cz += (dz / l) * 2.6 * dt;
          }
        }
        m.ph += run * dt * 11;
        const face = Math.atan2(target[0] - m.cx, target[2] - m.cz);
        let hands = null;
        let crouch = (playing && !inPlay && this.phase !== 'dead' ? (m.keeper ? 0.95 : 0.62) : 0.18) * (1 - run);
        const near = chosen && inPlay && this.tp > this.res.t - 0.28 && this.tp < this.res.t + this.res.pickup;
        const holding = this.held && this.held.man === m;
        m.hand = null;
        if (near || (holding && !party)) {
          const at = this.held && holding ? this.held.p : this.res ? this.res.p : target;
          const d = Math.hypot(at[0] - m.cx, at[2] - m.cz) || 1;
          const k = Math.min(1, 0.52 / d);
          const y = clamp(at[1], 0.12, 2.15);
          const hp = [m.cx + (at[0] - m.cx) * k, y, m.cz + (at[2] - m.cz) * k];
          crouch = y < 0.6 ? 0.9 : y < 1 ? 0.45 : 0;
          hands = [V.add(hp, [-0.05, 0, 0]), V.add(hp, [0.05, 0, 0])];
          if (holding) m.hand = hp;
        } else if (party) {
          const j = Math.abs(Math.sin((this.gt - this.celebrate) * 5 + m.x));
          crouch = 0;
          hands = [[m.cx - 0.28, 1.95 + 0.12 * j, m.cz], [m.cx + 0.28, 1.95 + 0.12 * j, m.cz]];
          if (holding) m.hand = hands[1];
        }
        else if (this.salute && playing) {
          // Everyone gives a good innings a clap.
          const gap = 0.05 + 0.09 * Math.abs(Math.sin(this.gt * 8 + m.x));
          const s = [Math.sin(face), Math.cos(face)];
          crouch = 0;
          hands = [1, -1].map((k) => [m.cx + s[0] * 0.36 + s[1] * gap * k, 1.25, m.cz + s[1] * 0.36 - s[0] * gap * k]);
        }
        // Standing up to spin, the keeper is where the camera is: you see past him.
        if (m.keeper && playing && this.opts.view === 'keeper' && m.cz > 0 && m.cz < 4) continue;
        CK.person(R, {
          pos: [m.cx, m.cz], face, crouch, run, phase: m.ph, hands,
          gloves: m.keeper ? [0.78, 0.2, 0.14] : null, pads: m.keeper,
          col: m.bowler ? { skin: this.bowler.skin || CK.COL.skin, hat: this.bowler.arm > 0 ? null : CK.COL.hair } : { skin: Math.abs(Math.round(m.x * 7)) % 3 === 0 ? CK.COL.skin2 : CK.COL.skin },
          helmet: m.name === 'short leg' ? CK.COL.cap : null,
        });
      }

      // Umpires, in white coats, and the batter at the other end. The bowler runs in on
      // one side of the stumps, so the umpire always stands on the other.
      const u = [this.bowler.arm > 0 ? -0.55 : 0.55, -21.6];
      let uh = null;
      if (this.phase === 'dead' && this.umpire === 'out' && this.gt - this.celebrate > 0.5) uh = [[u[0] - 0.1, 0.85, u[1] + 0.1], [u[0] - 0.22, 2.02, u[1] + 0.18]].reverse();
      else if (this.phase === 'dead' && this.umpire === 'six') uh = [[u[0] + 0.24, 2, u[1]], [u[0] - 0.24, 2, u[1]]];
      else if (this.phase === 'dead' && this.umpire === 'four') uh = [[u[0] + 0.25, 0.85, u[1]], [u[0] - 0.4 + 0.35 * Math.sin(this.time * 8), 1.25, u[1] + 0.4]];
      const coat = { shirt: [0.93, 0.92, 0.88], pants: [0.13, 0.13, 0.15], hat: [0.93, 0.91, 0.84], boot: [0.1, 0.1, 0.1] };
      CK.person(R, { pos: u, face: 0, col: coat, wide: true, hands: uh });
      CK.person(R, { pos: [-21, 0.6], face: Math.PI / 2, col: coat, wide: true });
      const rr = this.runners();
      const moving = playing && this.run && this.run.active ? 1 : 0;
      const back = this.run && this.run.done % 2;
      const kit = { gloves: CK.COL.glove, helmet: CK.COL.batCap, pads: true };
      const n = [rr[1][0], rr[1][1]];
      const nh = [[n[0] + 0.14, 0.92, n[1] + 0.2], [n[0] + 0.05, 0.9, n[1] + 0.24]];
      CK.person(R, { pos: n, face: back ? FACE : 0, run: moving, phase: this.time * 11, ...kit, hands: moving ? null : nh });
      R.limb([n[0] + 0.1, 0.9, n[1] + 0.24], [n[0] + 0.24, 0.06, n[1] + 0.5], 0.04, CK.COL.willow);
      if (!playing || (this.run && (this.run.active || this.run.done))) {
        const s = playing ? rr[0] : [-0.32, 0];
        CK.person(R, { pos: s, face: playing ? (back ? 0 : FACE) : Math.PI / 2 + 0.3, run: moving, phase: this.time * 11 + 1, crouch: playing ? 0 : 0.2, ...kit });
      }

      // The bowler.
      const t = playing ? this.bt : -this.bowler.runUp / 6.6;
      const pose = CK.bowlerPose(this.bowler, t);
      if (this.phase === 'runup' && pose.run) {
        const k = Math.floor(pose.phase / Math.PI);
        if (k !== this.stepN) {
          this.stepN = k;
          this.sound.step(smooth(-26, -18, pose.z));
        }
      }
      if (fielding) return;
      this.handP = CK.drawBowler(R, this.bowler, t);
      const bw = this.men.find((m) => m.bowler);
      bw.cx = pose.x;
      bw.cz = pose.z;
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    try {
      CK.game = new Game();
    } catch (e) {
      console.error(e);
      // Old scripts with a new page can't start: fetch them all again, once.
      try {
        const last = +sessionStorage.getItem('refetched') || 0;
        if (/^http/.test(location.protocol) && Date.now() - last > 60000) {
          sessionStorage.setItem('refetched', Date.now());
          CK.Update.go();
          return;
        }
      } catch (x) { /* storage blocked: just say what's wrong */ }
      const el = $('fatal');
      el.hidden = false;
      el.textContent = `Couldn't start the game: ${e.message}. Refresh the page to try again.`;
    }
  });
})(window);
