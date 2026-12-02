// Gedeelde code voor pushmeldingen (Web Push, zonder externe pakketten).
// Bestanden die met _ beginnen worden door Vercel niet als losse functie gepubliceerd.
import crypto from 'node:crypto';

export const SUPABASE_URL = 'https://rylguyuoydducktuvaas.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_AjgrF-O0K3uOz7F8XG84Iw_YJlc-gmd';

const b64u = buf => Buffer.from(buf).toString('base64url');
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));

// Versleutelt de melding volgens RFC 8291 (aes128gcm)
export function versleutel(tekst, p256dh, auth) {
  const uaPubliek = Buffer.from(p256dh, 'base64url');
  const authGeheim = Buffer.from(auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  const asPubliek = ecdh.generateKeys();
  const gedeeld = ecdh.computeSecret(uaPubliek);
  const ikm = hkdf(gedeeld, authGeheim, Buffer.concat([Buffer.from('WebPush: info\0'), uaPubliek, asPubliek]), 32);
  const zout = crypto.randomBytes(16);
  const cek = hkdf(ikm, zout, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, zout, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const versleuteld = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(tekst), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const kop = Buffer.alloc(21); zout.copy(kop, 0); kop.writeUInt32BE(4096, 16); kop.writeUInt8(asPubliek.length, 20);
  return Buffer.concat([kop, asPubliek, versleuteld]);
}

// VAPID: bewijst aan Apple/Google dat de melding van ons komt
export function vapidKop(endpoint, jwk) {
  const aud = new URL(endpoint).origin;
  const kop = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const inhoud = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:reservations@rockvillecafe.nl' }));
  const sleutel = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  const handtekening = crypto.sign('sha256', Buffer.from(`${kop}.${inhoud}`), { key: sleutel, dsaEncoding: 'ieee-p1363' });
  const publiek = b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
  return `vapid t=${kop}.${inhoud}.${b64u(handtekening)}, k=${publiek}`;
}

async function rpc(naam, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${naam}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  if (!r.ok) throw new Error(`${naam}: ${r.status} ${await r.text()}`);
  return r.json();
}

// Haalt op wie welke melding krijgt en verstuurt ze. Geeft het aantal verstuurde meldingen terug.
export async function verstuurPush(soort, id) {
  const token = process.env.GAST_BERICHT_TOKEN;
  const g = await rpc('push_gegevens', { p_token: token, p_soort: soort, p_id: id });
  if (!g?.berichten?.length || !g.vapid) return 0;
  let n = 0;
  const taken = [];
  for (const b of g.berichten) {
    const inhoud = JSON.stringify({ titel: b.titel, tekst: b.tekst, url: b.url });
    for (const a of b.abonnementen || []) {
      taken.push((async () => {
        try {
          const r = await fetch(a.endpoint, {
            method: 'POST',
            headers: { Authorization: vapidKop(a.endpoint, g.vapid), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
            body: versleutel(inhoud, a.p256dh, a.auth)
          });
          if (r.status === 404 || r.status === 410) await rpc('push_abonnement_weg', { p_token: token, p_endpoint: a.endpoint });
          else if (r.ok) n++;
          else console.error('Push geweigerd', r.status, await r.text());
        } catch (e) { console.error('Push mislukt', e); }
      })());
    }
  }
  await Promise.all(taken);
  return n;
}
