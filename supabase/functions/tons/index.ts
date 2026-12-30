// Sends the alerts waiting in the `tons` table to Apple, which passes them to the phones.
// The game knocks after saving a hundred. Anyone may knock: all it does is send what is
// already waiting, and it says nothing about it.
//
// Needs four secrets from the Apple Developer account, set with `supabase secrets set`:
//   APNS_KEY   the text of the .p8 file      APNS_KEY_ID   its ten-letter id
//   APNS_TEAM  the team id                   APNS_TOPIC    the app's bundle id
// Plain JavaScript on purpose, so test/tons.js can run it.
const env = (name) => Deno.env.get(name) || '';
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (s) => new TextEncoder().encode(s);

// Apple wants a signed pass that is under an hour old, and not a new one every time.
let pass = null;
async function getPass() {
  const now = Math.floor(Date.now() / 1000);
  if (pass && now - pass.at < 2400) return pass.jwt;
  const der = Uint8Array.from(atob(env('APNS_KEY').replace(/-----[^-]+-----|\\n|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const body = `${b64(text(JSON.stringify({ alg: 'ES256', kid: env('APNS_KEY_ID') })))}.${b64(text(JSON.stringify({ iss: env('APNS_TEAM'), iat: now })))}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(body));
  pass = { at: now, jwt: `${body}.${b64(sig)}` };
  return pass.jwt;
}

async function database(fn, args) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}

// Says whether the phone is still there.
async function send(jwt, a) {
  const host = a.sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com';
  for (let go = 0; go < 3; go++) {
    try {
      const r = await fetch(`https://${host}/3/device/${a.device}`, {
        method: 'POST',
        headers: { authorization: `bearer ${jwt}`, 'apns-topic': env('APNS_TOPIC'), 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400) },
        body: JSON.stringify({ aps: { alert: { title: a.title, body: a.body }, sound: 'default', 'thread-id': 'tons' }, league: a.league }),
      });
      if (r.ok) return true;
      const why = (await r.json().catch(() => ({}))).reason;
      if (r.status === 410 || why === 'BadDeviceToken') return false;
      if (r.status < 500 && r.status !== 429) {
        console.error('Apple refused an alert:', r.status, why);
        return true;
      }
    } catch (e) {
      console.error('Could not reach Apple:', e.message);
    }
    await new Promise((done) => setTimeout(done, 500 * (go + 1)));
  }
  return true;
}

export async function deliver() {
  // Without a key, leave the alerts where they are.
  if (!['APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM', 'APNS_TOPIC'].every(env)) return;
  const jwt = await getPass();
  for (let round = 0; round < 10; round++) {
    const waiting = await database('take_tons', {});
    if (!waiting || !waiting.length) return;
    const there = await Promise.all(waiting.map((a) => send(jwt, a)));
    const gone = waiting.filter((a, i) => !there[i]).map((a) => a.device);
    if (gone.length) await database('lose_devices', { p_tokens: gone });
  }
}

Deno.serve(async (req) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, content-type' };
  if (req.method === 'POST') {
    try {
      await deliver();
    } catch (e) {
      console.error(e.message);
    }
  }
  return new Response(null, { status: 204, headers });
});
