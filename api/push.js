// De team-app meldt hier dat er iets gebeurd is (bijv. een ruilverzoek).
// De database bepaalt zelf wie een melding krijgt en wat erin staat,
// dus de app kan geen eigen teksten of ontvangers opgeven.
import { verstuurPush, SUPABASE_URL, SUPABASE_KEY } from './_push.js';

const SOORTEN = ['ruil', 'oproep', 'afwezig', 'test'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ fout: 'Alleen POST' });
  const { soort, id } = req.body || {};
  if (!SOORTEN.includes(soort) || !/^[0-9a-f-]{36}$/i.test(String(id || ''))) return res.status(400).json({ fout: 'Ongeldig' });

  // Alleen ingelogde teamleden
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return res.status(401).json({ fout: 'Niet ingelogd' });
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_medewerker`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}'
  });
  if (!r.ok || (await r.json()) !== true) return res.status(401).json({ fout: 'Niet ingelogd' });

  // Een testmelding gaat altijd alleen naar jezelf
  let doel = id;
  if (soort === 'test') {
    const ik = await fetch(`${SUPABASE_URL}/rest/v1/rpc/mijn_medewerker_id`, {
      method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}'
    });
    doel = ik.ok ? await ik.json() : null;
    if (!doel) return res.status(401).json({ fout: 'Niet ingelogd' });
  }

  try {
    const n = await verstuurPush(soort, doel);
    return res.status(200).json({ verstuurd: n });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ fout: 'Versturen mislukt' });
  }
}
