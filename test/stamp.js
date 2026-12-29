// Marks each script, stylesheet and picture in index.html with a fingerprint of what's in it, so
// a browser can never run a new page with an old script it had saved. Run it before
// every publish:  node test/stamp.js     (--check only says whether it's needed)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const page = path.join(root, 'index.html');
const was = fs.readFileSync(page, 'utf8');
const now = was.replace(/((?:src|href)=")((?:js|css|img)\/[^"?]+)(?:\?v=\w+)?"/g, (all, start, file) => {
  const mark = require('crypto').createHash('sha1').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 8);
  return `${start}${file}?v=${mark}"`;
});
if (now === was) console.log('index.html is up to date');
else if (process.argv.includes('--check')) {
  console.log('index.html needs stamping: node test/stamp.js');
  process.exitCode = 1;
} else {
  fs.writeFileSync(page, now);
  console.log('stamped index.html');
}
