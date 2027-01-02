// Logging in, and private leagues. One name and password covers your career and
// leagues. The database rules are in supabase/players.sql.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { $ } = CK;
  const STORE = 'off-the-middle-player';
  const OFFLINE = "Can't reach the database right now. Check your connection and try again.";
  const why = (e) => (e.refused ? `${e.message}.` : OFFLINE);
  const make = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const button = (text, go, cls = 'plain') => {
    const b = make('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', go);
    return b;
  };

  CK.Players = class {
    constructor(game) {
      this.game = game;
      this.me = null; // { id, name }
      this.leagues = [];
      this.open = null; // the league whose people are showing
      try {
        this.me = JSON.parse(localStorage.getItem(STORE) || 'null');
      } catch (e) { /* storage blocked: log in each time */ }
      if (this.me) this.leagues = this.me.leagues || [];
      this.hidden = (this.me && this.me.hidden) || []; // names you've asked not to see
      this.code = (new URLSearchParams(location.search).get('league') || '').slice(0, 12);

      $('lNew').addEventListener('click', () => this.joining(false));
      $('lHave').addEventListener('click', () => this.joining(true));
      this.joining(false);
      $('lName').value = game.opts.name;
      $('loginForm').addEventListener('submit', (e) => {
        e.preventDefault();
        this.logIn();
      });
      $('inviteJoin').addEventListener('click', () => this.join(this.code, $('inviteNote')));
      $('inviteNo').addEventListener('click', () => this.answered());
      // The App Store forgets where you came from, so the app asks for this when it first opens.
      $('inviteGet').addEventListener('click', () => {
        if (navigator.clipboard) navigator.clipboard.writeText(`${location.origin}${location.pathname}?league=${this.code}`).catch(() => {});
      });
      for (const [show, form] of [['newLeague', 'makeForm'], ['haveCode', 'codeForm']]) {
        $(show).addEventListener('click', () => {
          for (const f of ['makeForm', 'codeForm']) $(f).hidden = f !== form || !$(f).hidden;
          if (!$(form).hidden) $(form).querySelector('input').focus();
        });
      }
      $('alertBtn').addEventListener('click', () => this.setAlerts(!this.game.opts.phone));
      $('makeForm').addEventListener('submit', (e) => {
        e.preventDefault();
        this.makeLeague();
      });
      $('codeForm').addEventListener('submit', (e) => {
        e.preventDefault();
        // People paste the whole link as often as the code.
        const typed = $('codeIn').value.trim();
        this.join((typed.match(/league=([^&\s]+)/i) || [0, typed])[1], $('leagueNote'));
      });
    }

    // The league the leaderboard is showing, or null for everyone, which is only if you
    // ask for it: league is '' then.
    get league() {
      const want = this.game.opts.league;
      if (!this.me || want === '') return null;
      return this.leagues.find((l) => l.id === want) || this.leagues[0] || null;
    }

    keep() {
      try {
        if (this.me) localStorage.setItem(STORE, JSON.stringify({ id: this.me.id, name: this.me.name, leagues: this.leagues, hidden: this.hidden }));
        else localStorage.removeItem(STORE);
      } catch (e) { /* storage blocked */ }
    }

    // What the database says about this player: { id, name, career, leagues }.
    take(p) {
      const had = this.leagues.map((l) => l.id);
      this.me = { id: p.id, name: p.name };
      this.leagues = p.leagues;
      this.hidden = p.hidden || [];
      this.game.opts.name = p.name;
      // Boards open on your own league, and on the newest one you join.
      const news = p.leagues.filter((l) => !had.includes(l.id));
      if (news.length) this.show(news[news.length - 1].id);
      this.keep();
      this.game.save();
    }

    show(id) {
      this.game.opts.league = id;
      this.game.save();
      this.game.boardFor = null;
    }

    // Catch up with the database. Never holds the game up.
    async start() {
      const g = this.game;
      try {
        const p = this.me ? await CK.Scores.me(this.me.id) : g.career && g.career.id ? await CK.Scores.careerPlayer(g.career.id) : null;
        if (p) {
          this.take(p);
          // A career begun on another device.
          if (!g.career && p.career && g.phase === 'menu') await this.fetchCareer(p.career);
        } else if (this.me) {
          // The account was deleted on another device, and its career went with it.
          this.logOut();
          if (g.career && g.career.pass && g.phase === 'menu') {
            g.career = null;
            g.saveCareer();
          }
        }
      } catch (e) { /* offline: carry on with what this device remembers */ }
      if (g.phase === 'menu') g.sync();
      if (this.me && g.opts.phone) CK.App.alerts('renew');
      this.invite();
    }

    async refresh() {
      const p = await CK.Scores.me(this.me.id);
      if (p) this.take(p);
      this.game.sync();
    }

    async fetchCareer(id) {
      const saved = await CK.Scores.loadCareer(id);
      if (!saved || this.game.career) return;
      this.game.career = CK.Career.fromSaved(saved);
      this.game.saveCareer();
    }

    // ---- logging in ---------------------------------------------------------------
    joining(have) {
      this.have = have;
      for (const [id, on] of [['lNew', !have], ['lHave', have]]) {
        $(id).classList.toggle('on', on);
        $(id).setAttribute('aria-pressed', on);
      }
      $('lPass').autocomplete = have ? 'current-password' : 'new-password';
      $('lGo').textContent = have ? 'Log in' : 'Sign up';
      $('lHelp').textContent = have ? '' : 'At least 6 characters, and not one you use elsewhere. Your name goes on the leaderboard.';
      $('lNote').textContent = '';
    }

    async logIn() {
      const g = this.game;
      const say = (text, id) => {
        $('lNote').textContent = text;
        if (id) $(id).focus();
      };
      const name = $('lName').value.trim().replace(/\s+/g, ' ');
      const password = $('lPass').value;
      if (!name) return say('Type a name first.', 'lName');
      if (password.length < (this.have ? 1 : 6)) return say(this.have ? 'Type your password.' : 'Passwords need at least 6 characters.', 'lPass');
      $('lGo').disabled = true;
      say(this.have ? 'Logging in…' : 'Signing you up…');
      try {
        let p;
        if (this.have) {
          const got = await CK.Scores.logIn(name, password);
          if (!got.player) return say(`${got.error}.`, 'lPass');
          p = got.player;
        } else p = await CK.Scores.signUp(name, password);
        this.take(p);
        if (p.career) await this.fetchCareer(p.career).catch(() => {}); // next time, then
        $('lPass').value = '';
        say('');
        g.boardFor = null;
        g.sync();
        if (this.code && !$('invite').hidden) this.join(this.code, $('inviteNote'));
      } catch (e) {
        say(why(e));
      } finally {
        $('lGo').disabled = false;
      }
    }

    logOut() {
      this.setAlerts(false);
      this.me = null;
      this.leagues = [];
      this.hidden = [];
      this.open = null;
      delete this.game.opts.league;
      $('leagueNote').textContent = '';
      this.keep();
      this.joining(true);
    }

    // There is one login form. It goes wherever it is needed.
    place() {
      const at = this.game.page === 'leaguePage' ? 'leagueLogin' : !$('invite').hidden ? 'inviteLogin' : 'careerLogin';
      if ($('loginForm').parentNode !== $(at)) $(at).append($('loginForm'));
      $('loginForm').hidden = !!this.me;
    }

    // ---- invitations --------------------------------------------------------------
    link(l) {
      const here = /^http/.test(location.protocol) ? location.origin + location.pathname : 'https://lockiedry.github.io/off-the-middle/';
      return `${here}?league=${l.code}`;
    }

    // The iPhone app was opened by a link to a league while the game was already going.
    follow(code) {
      this.code = String(code).slice(0, 12);
      this.asked = false;
      $('inviteJoin').hidden = false;
      $('inviteNo').textContent = 'Not now';
      $('inviteNote').textContent = '';
      const g = this.game;
      if (g.phase === 'menu') {
        g.sheet('homePage');
        $('homePage').scrollTop = 0;
      } else $('pauseInvite').hidden = false;
      return this.invite();
    }

    // Someone followed a link to a league.
    async invite() {
      if (!this.code || this.asked) return;
      const mine = this.me && this.leagues.find((l) => l.code === this.code.toUpperCase());
      if (mine) { // in it already
        this.show(mine.id);
        this.answered();
        this.game.sync();
        if (this.game.phase === 'menu') this.game.go('boardPage');
        return;
      }
      this.asked = true;
      const say = (text) => {
        $('invite').hidden = false;
        $('inviteWhat').textContent = text;
        this.place();
      };
      const app = CK.App.invitation(this.code);
      $('inviteApp').hidden = !app;
      if (app) {
        $('inviteGet').href = app.get;
        $('inviteOpen').href = app.open;
      }
      try {
        const l = await CK.Scores.seeLeague(this.code);
        if (!this.code) return;
        if (!l) {
          $('inviteJoin').hidden = true;
          $('inviteNo').textContent = 'OK';
          this.code = '';
          $('inviteApp').hidden = $('pauseInvite').hidden = true;
          say('That invitation has run out. Ask for a new link.');
          $('loginForm').hidden = true;
          return;
        }
        say(`You're invited to join ${l.name}, a private league with ${l.players} player${l.players === 1 ? '' : 's'}.`);
      } catch (e) {
        this.asked = false; // try again when there's a connection
        return;
      }
      this.render();
    }

    answered() {
      this.code = '';
      $('invite').hidden = $('pauseInvite').hidden = true;
      // So a refresh doesn't ask again.
      if (/[?&]league=/.test(location.search)) history.replaceState(null, '', location.pathname);
      this.render();
    }

    // ---- alerts, in the iPhone app ----------------------------------------------------
    // opts.phone is this phone's address for alerts, there only while they are on.
    setAlerts(on) {
      const { opts } = this.game;
      $('alertNote').textContent = '';
      if (on) return CK.App.alerts('ask');
      if (!opts.phone) return;
      if (this.me) CK.Scores.dropDevice(this.me.id, opts.phone).catch(() => {});
      delete opts.phone;
      this.game.save();
      this.render();
    }

    // What the phone said: { token, sandbox }, or { no: 'denied' } or { no: 'failed' }.
    async alerts(got) {
      const { opts } = this.game;
      const note = $('alertNote');
      if (!this.me) return;
      if (got.no) {
        note.textContent = got.no === 'denied' ? 'Alerts are turned off for Sticky Wicket. ' : 'Your phone couldn\'t turn alerts on. Try again later.';
        if (got.no === 'denied') {
          const said = note.textContent;
          this.setAlerts(false);
          note.textContent = said;
          note.append(button('Open Settings', () => CK.App.alerts('settings')));
        }
        return;
      }
      try {
        await CK.Scores.saveDevice(this.me.id, got.token, !!got.sandbox);
        opts.phone = got.token;
        this.game.save();
        note.textContent = '';
      } catch (e) {
        if (!opts.phone) note.textContent = why(e);
      }
      this.render();
    }

    // An alert was tapped: show that league, unless they're batting.
    fromAlert(league) {
      if (this.leagues.some((l) => l.id === league)) this.show(league);
      if (this.game.phase !== 'menu') return;
      this.render();
      this.game.go('boardPage');
    }

    // ---- leagues --------------------------------------------------------------------
    // Do something to a league, then show how things stand.
    async act(note, go, done) {
      if (this.busy || !this.me) return false;
      this.busy = true;
      note.textContent = '';
      try {
        const got = await go();
        if (got && got.error) {
          note.textContent = `${got.error}.`;
          return false;
        }
        await this.refresh();
        note.textContent = done || '';
        return got || true;
      } catch (e) {
        note.textContent = why(e);
        return false;
      } finally {
        this.busy = false;
      }
    }

    async join(code, note) {
      if (!code) return (note.textContent = 'Type the code first.');
      const got = await this.act(note, () => CK.Scores.joinLeague(this.me.id, code));
      if (!got) return;
      if (note === $('inviteNote')) this.answered();
      this.show(got.league);
      $('codeForm').hidden = true;
      $('codeIn').value = '';
      this.game.sync();
      if (this.game.page === 'homePage') this.game.go('boardPage');
      if (this.league) $('leagueNote').textContent = `You're in ${this.league.name}.`;
    }

    async makeLeague() {
      const name = $('leagueName').value.trim();
      if (!name) return ($('leagueNote').textContent = 'Give it a name first.');
      if (await this.act($('leagueNote'), () => CK.Scores.makeLeague(this.me.id, name), `${name} is ready. Now invite your friends.`)) {
        $('leagueName').value = '';
        $('makeForm').hidden = true;
      }
    }

    async share(l, note = $('leagueNote')) {
      const url = this.link(l);
      const text = `Join ${l.name} on Sticky Wicket`;
      if (CK.App.share(text, url)) return;
      if (navigator.share && this.game.input.touch) {
        try {
          return await navigator.share({ title: 'Sticky Wicket', text, url });
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(`${text}: ${url}`);
        note.textContent = 'Link copied. Paste it in your group chat.';
      } catch (e) {
        note.textContent = `Send this link: ${url}`;
      }
    }

    // The leagues sheet, the invitation and the switch above the leaderboards.
    render() {
      const g = this.game;
      this.place();
      $('inviteJoin').hidden = !this.me || !this.code;
      $('boardTitle').textContent = this.league ? this.league.name : 'Overall records';
      $('boardInvite').hidden = !this.league;
      $('boardLeagues').textContent = this.leagues.length ? 'Your leagues' : 'Make a private league';
      $('leagueWhy').hidden = !!this.me;
      $('leagueTools').hidden = !this.me;
      $('alertRow').hidden = !CK.App.here || !this.me || !this.leagues.length;
      $('alertBtn').textContent = g.opts.phone ? 'On' : 'Off';
      $('alertBtn').classList.toggle('on', !!g.opts.phone);
      $('alertBtn').setAttribute('aria-pressed', !!g.opts.phone);
      $('leagueHint').textContent = this.leagues.length === 1 ? this.leagues[0].name : this.leagues.length ? String(this.leagues.length) : 'Play your friends';
      $('leagueList').replaceChildren(...(this.me ? this.leagues : []).map((l) => this.row(l)));
      for (const box of document.querySelectorAll('.scope')) {
        box.hidden = !this.me || !this.leagues.length;
        const small = !!box.closest('#menuBoard');
        // Your leagues are tabs. Overall isn't one of them, so it is a button at the end.
        box.replaceChildren(...[...this.leagues, { id: '', name: 'Overall' }].map((l) => {
          const on = l.id === (this.league ? this.league.id : '');
          const b = button(l.name, () => {
            this.show(l.id);
            this.render();
            g.loadBoard($(small ? 'menuBoard' : 'sumBoard'), 10);
          }, `${on ? 'on' : ''}${l.id ? '' : ' overall'}`.trim());
          b.setAttribute('aria-pressed', on);
          return b;
        }));
      }
    }

    row(l) {
      const li = make('li');
      const open = this.open === l.id;
      const top = make('div', '', 'top');
      const more = button('', () => {
        this.open = open ? null : l.id;
        this.render();
      }, 'name');
      more.append(make('b', l.name), make('span', `${l.members.length} player${l.members.length === 1 ? '' : 's'}`));
      more.setAttribute('aria-expanded', open);
      top.append(more, button('Invite', () => this.share(l), 'invite'));
      li.append(top);
      if (!open) return li;
      const note = $('leagueNote');
      const people = make('ul');
      for (const name of l.members.filter((n) => !this.hides(n))) {
        const p = make('li', name);
        const mine = name.toLowerCase() === this.me.name.toLowerCase();
        if (l.mine && !mine) p.append(this.twice('Remove', 'Sure?', () => this.act(note, () => CK.Scores.removeMember(this.me.id, l.id, name), `${name} is out of ${l.name}. The invite link has changed.`)));
        people.append(p);
      }
      li.append(people, make('p', `Code ${l.code}`, 'note'));
      if (l.mine) {
        const form = make('form');
        const box = make('input');
        Object.assign(box, { type: 'text', maxLength: 24, value: l.name, autocomplete: 'off' });
        box.setAttribute('aria-label', 'League name');
        form.append(box, make('button', 'Rename'));
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          this.act(note, () => CK.Scores.renameLeague(this.me.id, l.id, box.value), 'Renamed.');
        });
        li.append(form);
      } else li.append(this.reporter('league', l.name, note));
      li.append(this.twice(`Leave ${l.name}`, l.members.length > 1 ? 'Click again to leave' : 'Click again to close this league', () => this.act(note, () => CK.Scores.leaveLeague(this.me.id, l.id), `You've left ${l.name}.`), 'plain'));
      return li;
    }

    // ---- names you'd rather not see -------------------------------------------------
    hides(name) {
      return this.hidden.some((n) => n.toLowerCase() === name.toLowerCase());
    }

    async hide(name, on, note) {
      if (!(await this.act(note, () => CK.Scores.hidePlayer(this.me.id, name, on), on ? `You won't see ${name} any more. To undo it, go to Account in the menu.` : ''))) return;
      this.game.boardFor = null;
      if (this.game.reading) this.tools(name, note.textContent);
      else this.game.sync();
    }

    reporter(kind, name, note) {
      return this.twice('Report this name', `Report ${name}? Click again`, async (b) => {
        try {
          await CK.Scores.report(this.me.id, kind, name);
          note.textContent = 'Thanks. We\'ll look at it.';
          b.hidden = true;
        } catch (e) {
          note.textContent = why(e);
        }
      }, 'plain');
    }

    // Under someone else's page.
    tools(name, said = '') {
      const box = $('bioTools');
      box.replaceChildren();
      if (!this.me || name.toLowerCase() === this.me.name.toLowerCase()) return;
      const note = make('p', said, 'note');
      note.setAttribute('role', 'status');
      const on = this.hides(name);
      box.append(button(on ? 'Show this player again' : 'Hide this player', () => this.hide(name, !on, note)), this.reporter('player', name, note), note);
    }

    // On the account sheet, to undo it.
    showHidden() {
      $('hiddenBox').hidden = !this.me || !this.hidden.length;
      $('hiddenList').replaceChildren(...this.hidden.map((name) => {
        const li = make('li', name);
        li.append(button('Show again', () => this.hide(name, false, $('passNote')), ''));
        return li;
      }));
    }

    // Two clicks, because it can't be undone from here.
    twice(text, sure, go, cls = '') {
      const b = button(text, () => {
        if (b.dataset.sure) return go(b);
        b.dataset.sure = 1;
        b.textContent = sure;
      }, cls);
      return b;
    }

    // Who in the league isn't on this board yet.
    missing(rows, key) {
      const l = this.league;
      if (!l || rows.length >= 50) return '';
      const on = new Set(rows.map((r) => r.name.toLowerCase()));
      const out = l.members.filter((n) => !on.has(n.toLowerCase()) && !this.hides(n));
      if (!out.length) return '';
      return `${key === 'sixes' ? 'No six yet' : 'Yet to finish a career match'}: ${out.join(', ')}.`;
    }
  };
})(window);
