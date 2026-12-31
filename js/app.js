// The iPhone app is this same game with a little native code around it (see ios/). This
// is the only place the two talk. In a browser there is nobody to talk to, and the game
// falls back to what the browser can do.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const app = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.app;

  CK.App = {
    here: !!app,
    // The number in the app's App Store address. Until it has one, nobody is told about it.
    store: '',
    // For someone with an iPhone who followed a link to a league in their browser. Getting the
    // app copies the link too: see ios/App/Invite.swift.
    invitation(code) {
      if (app || !this.store || !/iPhone|iPod/.test(navigator.userAgent)) return null;
      return { get: `https://apps.apple.com/app/id${this.store}`, open: `stickywicket://join?league=${encodeURIComponent(code)}` };
    },
    // A tap in the hand: 0 for a soft block up to 1 for one out of the middle.
    buzz(force) {
      if (app) app.postMessage({ buzz: Math.min(1, Math.max(0, force)) });
      else if (navigator.vibrate) navigator.vibrate(force > 0.5 ? 18 : 8);
    },
    // The phone's own share sheet. Says whether there is one.
    share(text, url) {
      if (app) app.postMessage({ share: text, url });
      return !!app;
    },
    // You've gone somewhere else, so the app can put away what it laid over the front page.
    moved() {
      if (app) app.postMessage({ moved: true });
    },
    // Alerts. 'ask' brings up the phone's own question the first time, 'renew' never does,
    // 'settings' opens the phone's settings. Answers go to CK.game.players.alerts().
    alerts(what) {
      if (app) app.postMessage({ alerts: what });
    },
  };
})(window);
