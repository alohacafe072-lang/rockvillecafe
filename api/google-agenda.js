// Lijst van events die nu op Google gepost mogen worden.
// Make haalt dit elke ochtend op en plaatst elk event ongeveer 10 dagen van tevoren
// als "Evenement"-post op het Google Bedrijfsprofiel (één keer per event; Make onthoudt wat al gepost is).
// Alleen opvraagbaar met de geheime sleutel (GAST_BERICHT_TOKEN in Vercel).

const SUPABASE_URL = 'https://rylguyuoydducktuvaas.supabase.co';
const SUPABASE_KEY = 'sb_publishable_AjgrF-O0K3uOz7F8XG84Iw_YJlc-gmd';
const SITE = 'https://www.rockvillecafe.nl';

// Soort avond herkennen (zelfde regels als de agenda op de website)
const TYPES = [
  { t: 'quiz', test: e => e.soort === 'quiz' || /quiz|kwis/i.test(e.titel),
    tekst: 'Pub- of muziekquiz bij Rockville! Teams van maximaal 5 personen. Schrijf je team in via onze website.' },
  { t: 'karaoke', test: e => /karaoke/i.test(e.titel),
    tekst: 'Alternatieve rockkaraoke bij Rockville. Pak de mic en schitter! Gewoon binnenlopen, reserveren is niet nodig.' },
  { t: 'pool', test: e => /pool|biljart/i.test(e.titel),
    tekst: 'Pooltoernooi bij Rockville. Pak een keu en laat zien wat je kan: van beginner tot vaste speler, iedereen is welkom.' },
  { t: 'jam', test: e => /jam/i.test(e.titel),
    tekst: 'Jamsessie bij Rockville. Neem je instrument mee en speel mee met andere muzikanten.' },
  { t: 'live', test: e => e.soort === 'live' || /live|band|optreden/i.test(e.titel),
    tekst: 'Rauwe livemuziek bij Rockville, het alternatieve rockcafé aan het Verdronkenoord.' },
  { t: 'feest', test: e => /feest|party|thema|dj/i.test(e.titel),
    tekst: 'Feestavond bij Rockville. Kom langs, het wordt een goede!' },
];

// Datum + tijd als ISO met de juiste Nederlandse tijdzone (zomer/winter)
function iso(datum, tijd) {
  const [y, m, d] = datum.split('-').map(Number);
  const [hh, mm] = (tijd || '20:00').split(':').map(Number);
  const gok = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const tz = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Amsterdam', timeZoneName: 'shortOffset' })
    .formatToParts(gok).find(p => p.type === 'timeZoneName').value; // bv. "GMT+1"
  const uur = Number((tz.match(/([+-]\d+)/) || [0, '+1'])[1]);
  const pad = n => String(n).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:00${uur >= 0 ? '+' : '-'}${pad(Math.abs(uur))}:00`;
}
function volgendeDag(datum) {
  const [y, m, d] = datum.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + 1));
  return x.toISOString().slice(0, 10);
}

const DAGEN_VOORUIT = 10;
const ymd = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(d);

export default async function handler(req, res) {
  if ((req.query?.sleutel || '') !== process.env.GAST_BERICHT_TOKEN || !process.env.GAST_BERICHT_TOKEN) {
    return res.status(401).json({ fout: 'Geen toegang' });
  }
  const vandaag = ymd(new Date());
  const tot = ymd(new Date(Date.now() + DAGEN_VOORUIT * 86400000));
  const r = await fetch(`${SUPABASE_URL}/rest/v1/events?select=id,titel,datum,begintijd,eindtijd,soort,omschrijving&op_website=eq.true&datum=gte.${vandaag}&datum=lte.${tot}&order=datum,begintijd`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
  });
  if (!r.ok) return res.status(502).json({ fout: 'Database niet bereikbaar' });
  const events = (await r.json()).map(e => {
    const type = TYPES.find(x => x.test(e)) || { t: 'overig', tekst: 'Kom langs bij Rockville, het alternatieve rockcafé aan het Verdronkenoord in Alkmaar.' };
    const begin = (e.begintijd || '20:00').slice(0, 5);
    let eind = (e.eindtijd || '').slice(0, 5);
    if (!eind) { const [h, m] = begin.split(':').map(Number); eind = `${String(Math.min(h + 3, 23)).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
    const einddatum = eind <= begin ? volgendeDag(e.datum) : e.datum;
    const tekst = `${e.omschrijving ? e.omschrijving.trim() + '\n\n' : ''}${type.tekst}\n\nMeer info en de hele agenda: rockvillecafe.nl`;
    return {
      id: e.id,
      titel: e.titel.slice(0, 58),
      tekst: tekst.slice(0, 1500),
      start: iso(e.datum, begin),
      eind: iso(einddatum, eind),
      foto: `${SITE}/google-${type.t}.jpg`
    };
  });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ events });
}
