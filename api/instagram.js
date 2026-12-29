// Instagram-posts voor de website en voor Make (Instagram -> Google).
// Haalt de Behold-feed hooguit één keer per dag op en bewaart die in de cache van Vercel.
// Zo telt niet elke websitebezoeker als "view" bij Behold (gratis plan: 1.200 views per maand).

const FEED = 'https://feeds.behold.so/rIDl73NoXWAcHZKQKjSt';

export default async function handler(req, res) {
  try {
    const r = await fetch(FEED);
    if (!r.ok) throw new Error('Behold ' + r.status);
    const data = await r.json();
    const posts = (data.posts || []).slice(0, 6).map(p => ({
      id: p.id,
      timestamp: p.timestamp,
      permalink: p.permalink,
      mediaType: p.mediaType,
      isReel: p.isReel,
      caption: p.caption || '',
      mediaUrl: p.mediaUrl,
      thumbnailUrl: p.thumbnailUrl,
      sizes: p.sizes,
    }));
    if (!posts.length) throw new Error('Geen posts');
    // 1 dag vers, daarna nog 2 dagen de oude versie tonen terwijl op de achtergrond wordt ververst
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=172800, stale-if-error=604800');
    return res.status(200).json({ posts });
  } catch (e) {
    // Behold gepauzeerd of onbereikbaar: lege lijst, website verbergt het blok. Over 6 uur opnieuw proberen.
    res.setHeader('Cache-Control', 'public, s-maxage=21600');
    return res.status(200).json({ posts: [], fout: String(e.message || e) });
  }
}
