// Ontvangt antwoorden van gasten (via Resend Inbound) en zet ze in de team-app.
//
// Hoe het werkt:
// 1. Mails aan gasten hebben als antwoordadres  res-<id>@antwoord.rockvillecafe.nl
//    (of quiz-<id>@...). Antwoordt de gast, dan komt die mail bij Resend binnen.
// 2. Resend roept dit adres aan (webhook "email.received").
// 3. We controleren dat het echt Resend is (handtekening), halen de tekst op,
//    en slaan het bericht op bij de juiste reservering.
// 4. Er gaat ook altijd een kopie naar reservations@, zodat er nooit iets zoekraakt.
//
// Benodigde instellingen in Vercel (Environment Variables):
//   RESEND_API_KEY          (bestaat al; voor het versturen van de kopie)
//   RESEND_LEES_KEY         (Resend-sleutel met "Full access", nodig om de tekst van binnengekomen mails op te halen)
//   RESEND_WEBHOOK_SECRET   (uit Resend → Webhooks, begint met whsec_)
//   GAST_BERICHT_TOKEN      (geheime sleutel voor de database)

import crypto from 'node:crypto';
import { verstuurPush } from './_push.js';

const SUPABASE_URL = 'https://rylguyuoydducktuvaas.supabase.co';
const SUPABASE_KEY = 'sb_publishable_AjgrF-O0K3uOz7F8XG84Iw_YJlc-gmd';
const AFZENDER     = 'Rockville Café <reservations@rockvillecafe.nl>';
const EIGEN_ADRES  = 'reservations@rockvillecafe.nl';
const ANTWOORD_DOMEIN = 'antwoord.rockvillecafe.nl';

export const config = { api: { bodyParser: false } };

function leesRuweBody(req) {
  return new Promise((ok, fout) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', d => { data += d; });
    req.on('end', () => ok(data));
    req.on('error', fout);
  });
}

// Handtekening van Resend (Svix) controleren
function echtVanResend(ruw, headers, geheim) {
  const id = headers['svix-id'], tijd = headers['svix-timestamp'], handtekening = headers['svix-signature'];
  if (!id || !tijd || !handtekening || !geheim) return false;
  if (Math.abs(Date.now() / 1000 - Number(tijd)) > 300) return false; // max 5 minuten oud
  const sleutel = Buffer.from(geheim.replace(/^whsec_/, ''), 'base64');
  const verwacht = crypto.createHmac('sha256', sleutel).update(`${id}.${tijd}.${ruw}`).digest('base64');
  return handtekening.split(' ').some(deel => {
    const [, sig] = deel.split(',');
    if (!sig) return false;
    const a = Buffer.from(sig), b = Buffer.from(verwacht);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

// Alleen het nieuwe deel van het antwoord houden (het geciteerde origineel eraf)
function alleenNieuweTekst(tekst) {
  const regels = String(tekst || '').replace(/\r/g, '').split('\n');
  const uit = [];
  for (const r of regels) {
    if (/^\s*>/.test(r)) break;
    if (/^\s*(Op .+(schreef|geschreven)|On .+wrote|Le .+a écrit|Am .+schrieb)/i.test(r)) break;
    if (/^\s*-{2,}\s*(Oorspronkelijk|Original|Doorgestuurd|Forwarded)/i.test(r)) break;
    if (/^\s*(Van|From)\s*:/i.test(r) && uit.length) break;
    if (/^\s*Verzonden (vanaf|met) /i.test(r)) break;
    uit.push(r);
  }
  return uit.join('\n').trim() || String(tekst || '').trim();
}

const htmlNaarTekst = html => String(html || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');

async function stuur(sleutel, bericht) {
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${sleutel}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: AFZENDER, ...bericht })
    });
  } catch (e) { console.error('Kopie versturen mislukt', e); }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ fout: 'Alleen POST' });

  const ruw = await leesRuweBody(req);
  if (!echtVanResend(ruw, req.headers, process.env.RESEND_WEBHOOK_SECRET)) {
    return res.status(401).json({ fout: 'Ongeldige handtekening' });
  }

  let gebeurtenis;
  try { gebeurtenis = JSON.parse(ruw); } catch { return res.status(400).json({ fout: 'Geen JSON' }); }
  if (gebeurtenis.type !== 'email.received') return res.status(200).json({ genegeerd: true });

  const sleutel = process.env.RESEND_API_KEY;
  const d = gebeurtenis.data || {};

  // Inhoud ophalen (zit niet in de webhook zelf)
  let mail = {};
  try {
    const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(d.email_id)}`, {
      headers: { 'Authorization': `Bearer ${process.env.RESEND_LEES_KEY || sleutel}` }
    });
    if (r.ok) mail = await r.json();
    else console.error('Ophalen mislukt', r.status, await r.text());
  } catch (e) { console.error('Ophalen mislukt', e); }

  const van = mail.from || d.from || '';
  const onderwerp = mail.subject || d.subject || '';
  const volledig = mail.text || htmlNaarTekst(mail.html) || '';
  const tekst = alleenNieuweTekst(volledig) || '(De tekst kon niet worden opgehaald — kijk in de mailbox reservations@.)';

  // Bij welke reservering hoort dit? res-<id>@ of quiz-<id>@
  const adressen = [...(d.to || []), ...(d.received_for || []), ...(mail.to || [])].map(a => String(a).toLowerCase());
  let tabel = null, ref = null;
  for (const a of adressen) {
    const m = a.match(/(res|quiz)-([0-9a-f-]{36})@/);
    if (m && a.includes(ANTWOORD_DOMEIN)) { tabel = m[1] === 'res' ? 'reserveringen' : 'quiz_inschrijvingen'; ref = m[2]; break; }
  }

  let uitkomst = 'onbekend';
  if (tabel && ref) {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/gast_bericht_ontvangen`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_token: process.env.GAST_BERICHT_TOKEN, p_tabel: tabel, p_ref: ref, p_van: van, p_onderwerp: onderwerp, p_tekst: tekst })
      });
      uitkomst = r.ok ? await r.json() : 'fout';
      if (!r.ok) console.error('Opslaan mislukt', r.status, await r.text());
    } catch (e) { console.error('Opslaan mislukt', e); uitkomst = 'fout'; }
  }

  // Altijd een kopie naar onze eigen mailbox, zodat er nooit iets zoekraakt
  const inApp = uitkomst === 'ok';
  if (inApp) { try { await verstuurPush('gast-ref', ref); } catch (e) { console.error('Push mislukt', e); } }
  await stuur(sleutel, {
    to: [EIGEN_ADRES],
    reply_to: van || undefined,
    subject: `${inApp ? 'Antwoord van gast' : 'Bericht van gast (niet gekoppeld)'}: ${onderwerp}`,
    text: `${inApp ? 'Dit antwoord staat ook in de team-app (tabblad Reserv.).' : 'Let op: dit bericht kon niet aan een reservering worden gekoppeld en staat NIET in de team-app.'}\n\nVan: ${van}\nOnderwerp: ${onderwerp}\n\n${volledig || tekst}\n\nhttps://www.rockvillecafe.nl/team.html`
  });

  return res.status(200).json({ ontvangen: true, gekoppeld: inApp });
}
