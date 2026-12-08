// "Nieuwtje voor Google": de eigenaar of manager typt in de team-app een kort bericht
// (bijv. een nieuw bier op de tap) en dat komt meteen als update op het Google Bedrijfsprofiel.
// Alleen eigenaar/manager mag dit. De Make-webhook controleert daarnaast de geheime sleutel,
// dus het webhookadres hieronder is zonder die sleutel waardeloos.
import { SUPABASE_URL, SUPABASE_KEY } from './_push.js';

const MAKE_HOOK = 'https://hook.eu2.make.com/j1jmo3jrjyq6gx9fwkgww8wjtapl2urr';
const SITE = 'https://www.rockvillecafe.nl';
const FOTOS = ['overig', 'quiz', 'karaoke', 'live', 'pool', 'jam', 'feest'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ fout: 'Alleen POST' });
  const tekst = String(req.body?.tekst || '').trim();
  const foto = FOTOS.includes(req.body?.foto) ? req.body.foto : 'overig';
  if (tekst.length < 10) return res.status(400).json({ fout: 'Schrijf iets langer bericht (minstens 10 tekens).' });
  if (tekst.length > 1400) return res.status(400).json({ fout: 'Het bericht is te lang (max. 1400 tekens).' });

  // Wie is dit? Alleen eigenaar of manager.
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return res.status(401).json({ fout: 'Niet ingelogd' });
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: auth } });
  if (!u.ok) return res.status(401).json({ fout: 'Niet ingelogd' });
  const user = await u.json();
  const m = await fetch(`${SUPABASE_URL}/rest/v1/medewerkers?select=rol,actief&user_id=eq.${encodeURIComponent(user.id)}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: auth }
  });
  const ik = m.ok ? (await m.json())[0] : null;
  if (!ik || !ik.actief || !['eigenaar', 'manager'].includes(ik.rol)) {
    return res.status(403).json({ fout: 'Alleen de eigenaar of manager kan iets op Google zetten.' });
  }

  try {
    const r = await fetch(MAKE_HOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sleutel: process.env.GAST_BERICHT_TOKEN,
        tekst: `${tekst}\n\nMeer info: rockvillecafe.nl`,
        foto: `${SITE}/google-${foto}.jpg`
      }),
      signal: AbortSignal.timeout(25000)
    });
    const body = await r.text();
    if (r.ok && body.includes('"gepost":true')) return res.status(200).json({ gepost: true });
    console.error('Make antwoordde', r.status, body.slice(0, 300));
    return res.status(502).json({ fout: 'Google nam het bericht niet aan. Probeer het later nog eens.' });
  } catch (e) {
    console.error(e);
    return res.status(504).json({ fout: 'Geen antwoord van Google. Kijk over een paar minuten of het er toch op staat.' });
  }
}
