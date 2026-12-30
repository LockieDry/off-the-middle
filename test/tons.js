// The sender in supabase/functions/tons, with a pretend Apple and a pretend database.
//   node test/tons.js
const fs = require('fs');
const { webcrypto: wc } = require('crypto');
let bad = 0;
const ok = (is, what) => { console.log(`${is ? 'ok  ' : 'FAIL'} ${what}`); if (!is) bad++; };

(async () => {
  const keys = await wc.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await wc.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END PRIVATE KEY-----\n`;
  const env = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  let answer;
  globalThis.Deno = { env: { get: (n) => env[n] }, serve: (f) => (answer = f) };
  const note = console.error;
  console.error = () => {};
  let waiting = [], calls = [], apple = {};
  globalThis.fetch = async (url, o) => {
    calls.push({ url, ...o, body: JSON.parse(o.body) });
    if (url.endsWith('take_tons')) return Response.json(waiting.splice(0));
    if (url.startsWith('https://db')) return new Response(null, { status: 204 });
    const next = (apple[url.split('/').pop()] || []).shift();
    if (next === 'down') throw new Error('no network');
    return next ? Response.json({ reason: next[1] }, { status: next[0] }) : new Response(null, { status: 200 });
  };
  const src = fs.readFileSync(`${__dirname}/../supabase/functions/tons/index.ts`, 'utf8').replace('export async', 'async');
  new Function(src)();
  const knock = async (method = 'POST') => { calls = []; return (await answer({ method })).status; };
  const to = (host) => calls.filter((c) => c.url.includes(host));
  const alert = (device, sandbox = false) => ({ device, sandbox, league: 'L', title: 'A hundred for Dee', body: '104 for State' });

  waiting = [alert('a')];
  ok(await knock() === 204 && !calls.length && waiting.length === 1, 'without a key, nothing is taken or sent');
  Object.assign(env, { APNS_KEY: pem, APNS_KEY_ID: 'KEY1234567', APNS_TEAM: 'TEAM123456', APNS_TOPIC: 'io.github.lockiedry.stickywicket' });
  ok(await knock('OPTIONS') === 204 && !calls.length, 'a browser may ask first');

  waiting.push(alert('b', true));
  await knock();
  const [a] = to('api.push.apple.com');
  ok(a && a.url.endsWith('/3/device/a') && to('api.sandbox.push').length === 1, 'each phone goes to its own Apple address');
  ok(a.headers['apns-topic'] === env.APNS_TOPIC && a.body.aps.alert.title === 'A hundred for Dee' && a.body.league === 'L', 'the message is right');
  const [head, claims, sig] = a.headers.authorization.replace('bearer ', '').split('.');
  const read = (s) => JSON.parse(Buffer.from(s, 'base64url'));
  ok(read(head).kid === 'KEY1234567' && read(head).alg === 'ES256' && read(claims).iss === 'TEAM123456'
    && await wc.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.publicKey, Buffer.from(sig, 'base64url'), Buffer.from(`${head}.${claims}`)), 'the pass is signed properly');

  waiting = [alert('gone'), alert('badtoken'), alert('busy'), alert('lost'), alert('refused'), alert('fine')];
  apple = { gone: [[410, 'Unregistered']], badtoken: [[400, 'BadDeviceToken']], busy: [[503, 'x']], lost: ['down'], refused: [[403, 'InvalidProviderToken']] };
  await knock();
  const lost = calls.find((c) => c.url.endsWith('lose_devices'));
  ok(lost && lost.body.p_tokens.join() === 'gone,badtoken', 'only phones without the app are forgotten');
  ok(to('/busy').length === 2 && to('/lost').length === 2 && to('/refused').length === 1 && to('/fine').length === 1, 'tries again when Apple is busy, not when refused');
  ok(to('/fine')[0].headers.authorization === a.headers.authorization, 'the same pass is used again');
  console.error = note;
  process.exit(bad ? 1 : 0);
})();
