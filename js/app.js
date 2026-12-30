// The iPhone app is this same game with a little native code around it (see ios/). This
// is the only place the two talk. In a browser there is nobody to talk to, and the game
// falls back to what the browser can do.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const app = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.app;

  CK.App = {
    here: !!app,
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
  };
})(window);
