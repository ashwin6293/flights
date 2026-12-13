// Family Flights relay for the Flightradar24 API (a Cloudflare Worker).
//
// It keeps the Flightradar24 key private: the app asks the relay, and the relay
// asks Flightradar24 with the key, which is stored as a secret in Cloudflare.
// Only the family's site may call it, and only for up to 15 flight numbers at a time.
//
// Setup (Cloudflare dashboard):
//   1. Workers & Pages → Create → Create Worker → name it (e.g. family-flights-relay) → Deploy.
//   2. Edit code → replace everything with this file → Deploy.
//   3. Settings → Variables and Secrets → Add → Type: Secret, Name: FR24_TOKEN,
//      Value: your Flightradar24 API token → Deploy.
//   4. Copy the worker's address (https://….workers.dev) into the app:
//      Settings → Developer options → Flightradar24 relay address → Save keys.

const ALLOWED_ORIGINS = ['https://ashwin6293.github.io'];
const FR24 = 'https://fr24api.flightradar24.com/api/live/flight-positions/full';
// A flight number: 2-character airline code (6E, AI) or 3-letter code, then 1–4 digits, maybe a letter.
const FLIGHT = /^([A-Z0-9]{2}|[A-Z]{3})\d{1,4}[A-Z]?$/;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!allowed) return reply(403, { error: 'This relay only answers the Family Flights app.' });
    if (request.method !== 'GET') return reply(405, { error: 'GET only' });

    const url = new URL(request.url);
    if (url.pathname !== '/positions') return reply(404, { error: 'Not found' });
    if (!env.FR24_TOKEN) return reply(500, { error: 'FR24_TOKEN secret is not set' });

    const flights = (url.searchParams.get('flights') || '')
      .toUpperCase().split(',').map((f) => f.replace(/\s+/g, '')).filter(Boolean);
    if (!flights.length || flights.length > 15 || !flights.every((f) => FLIGHT.test(f))) {
      return reply(400, { error: 'Send 1 to 15 flight numbers, e.g. ?flights=6E2367' });
    }

    const res = await fetch(`${FR24}?flights=${flights.join(',')}`, {
      headers: { Accept: 'application/json', 'Accept-Version': 'v1', Authorization: `Bearer ${env.FR24_TOKEN}` },
    });
    return reply(res.status, await res.text());
  },
};
