// Has a newer version of the game been published since this page was loaded?
// GitHub Pages dates every file with the time it was published, so there is no version
// number to keep up to date.
(function (root) {
  const CK = (root.CK = root.CK || {});
  // The date on the page we are running. Without one, browsers give the time it loaded.
  const mine = Date.parse(document.lastModified);
  const web = /^http/.test(location.protocol);

  CK.Update = {
    // Never throws: with no connection there is just nothing to offer.
    async ready() {
      if (!web) return false;
      try {
        const r = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' });
        return r.ok && Date.parse(r.headers.get('last-modified')) > mine;
      } catch (e) {
        return false;
      }
    },
    // Browsers keep the scripts for ten minutes, so fetch those again first. Otherwise the
    // new page could run with old scripts.
    async go() {
      const files = [...document.querySelectorAll('script[src], link[rel=stylesheet]')].map((el) => el.src || el.href);
      const all = Promise.all(files.map((f) => fetch(f, { cache: 'reload' }).then((r) => r.blob()).catch(() => null)));
      await Promise.race([all, new Promise((done) => setTimeout(done, 8000))]);
      location.reload();
    },
  };
})(window);
