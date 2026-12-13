// Flight data lookups, straight from the browser.
//   Aviationstack (free 100/month per key, no card): route, times, delays,
//     gates, terminals and baggage belts.
//   adsb.fi / airplanes.live / adsb.lol (free, no key): live position.
//   Demo: made-up data so the app can be tried without any keys.
// Every lookup returns the same shape (see `blank`).

export function tzOffsetMinutes(tz, date) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
    const g = (t) => Number(parts.find((p) => p.type === t).value);
    return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - date.getTime()) / 60000);
  } catch { return 0; }
}

// "2026-11-24 21:00" local time in `tz` -> ISO UTC
export function localToUtc(localStr, tz) {
  const m = String(localStr || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = guess - tzOffsetMinutes(tz || 'UTC', new Date(guess)) * 60000;
  t = guess - tzOffsetMinutes(tz || 'UTC', new Date(t)) * 60000;
  return new Date(t).toISOString();
}
const utcStr = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z').toISOString() : null);

export function normalizeIdent(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = s.match(/^([A-Z][A-Z0-9]|[0-9][A-Z])(\d{1,4})([A-Z]?)$/) || s.match(/^([A-Z]{3})(\d{1,4})([A-Z]?)$/);
  return m ? m[1] + String(Number(m[2])) + (m[3] || '') : null;
}

const blank = () => ({
  airline: null, origin: null, dest: null,
  sched_out: null, est_out: null, act_out: null, sched_in: null, est_in: null, act_in: null,
  status: 'scheduled', gate_out: null, terminal_out: null, gate_in: null, terminal_in: null, baggage: null,
  aircraft: null, position: null,
});

// JSONP: works even when a service doesn't allow browser requests (CORS).
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = '__ff' + Date.now() + Math.floor(Math.random() * 1e6);
    const s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error('No answer from the flight data service')); }, 15000);
    window[cb] = (data) => { done(); resolve(data); };
    s.onerror = () => { done(); reject(new Error('Could not reach the flight data service')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.head.appendChild(s);
  });
}

// ---------- Aviationstack (delays, gates, baggage) ----------
export async function aviationstack(ident, date, key) {
  const url = `https://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(key)}&flight_iata=${encodeURIComponent(ident)}`;
  let data;
  try {
    const res = await fetch(url);
    data = await res.json();
  } catch {
    data = await jsonp(url);
  }
  if (data.error) { const e = new Error('Aviationstack: ' + (data.error.message || data.error.code)); e.code = data.error.code || ''; throw e; }
  // One flight can be listed several times: once by the airline that flies it and once per partner that
  // sells seats on it (6E 5183 is also sold as a Virgin Atlantic flight). Use the airline that flies it.
  const want = String(ident).toUpperCase();
  const sameDay = (data.data || []).filter((x) => x.flight_date === date);
  const f = sameDay.find((x) => !x.flight?.codeshared && String(x.flight?.iata || '').toUpperCase() === want)
    || sameDay.find((x) => !x.flight?.codeshared) || sameDay[0];
  if (!f) return { found: false, reason: 'not_found' };
  const op = f.flight?.codeshared || null; // a partner's listing: take the real airline from it
  const dt = f.departure?.timezone || 'UTC', at = f.arrival?.timezone || 'UTC';
  // Aviationstack's times are airport-local even though they end in +00:00.
  const loc = (v, tz) => (v ? localToUtc(String(v).slice(0, 16), tz) : null);
  const out = blank();
  const title = (t) => String(t || '').replace(/\b\w/g, (c) => c.toUpperCase()) || null;
  const NAMES = { '6E': 'IndiGo', AI: 'Air India', IX: 'Air India Express', QP: 'Akasa Air', SG: 'SpiceJet', UK: 'Vistara', I5: 'AIX Connect' };
  out.airline = op ? NAMES[String(op.airline_iata || '').toUpperCase()] || title(op.airline_name) : f.airline?.name || null;
  out.origin = f.departure?.iata || null; out.dest = f.arrival?.iata || null;
  out.sched_out = loc(f.departure?.scheduled, dt); out.est_out = loc(f.departure?.estimated, dt); out.act_out = loc(f.departure?.actual, dt);
  out.sched_in = loc(f.arrival?.scheduled, at); out.est_in = loc(f.arrival?.estimated, at); out.act_in = loc(f.arrival?.actual, at);
  out.gate_out = f.departure?.gate || null; out.terminal_out = f.departure?.terminal || null;
  out.gate_in = f.arrival?.gate || null; out.terminal_in = f.arrival?.terminal || null; out.baggage = f.arrival?.baggage || null;
  out.aircraft = f.aircraft?.iata || null;
  out.ident_icao = String((op ? op.flight_icao : f.flight?.icao) || '').toUpperCase() || null;
  out.hex = f.aircraft?.icao24 ? String(f.aircraft.icao24).toLowerCase() : null; // the plane's transponder code, when given
  if (f.live && f.live.latitude != null) {
    out.position = { lat: f.live.latitude, lon: f.live.longitude, heading: Math.round(f.live.direction || 0), alt: Math.round((f.live.altitude || 0) * 3.281),
      speed: Math.round(f.live.speed_horizontal || 0), at: f.live.updated ? new Date(f.live.updated).toISOString() : new Date().toISOString(), fresh: true };
  }
  const st = f.flight_status;
  out.status = st === 'cancelled' ? 'cancelled' : st === 'diverted' ? 'diverted' : st === 'landed' ? 'landed' : st === 'active' ? 'departed' : 'scheduled';
  // The status often lags: an actual take-off or landing time is the stronger signal.
  if (out.act_in && !['cancelled', 'diverted'].includes(out.status)) out.status = 'landed';
  else if (out.act_out && out.status === 'scheduled') out.status = 'departed';
  if (f.departure?.delay && out.sched_out && !out.est_out) out.est_out = new Date(Date.parse(out.sched_out) + f.departure.delay * 60000).toISOString();
  return { found: true, data: out };
}

// ---------- Live position (free, no key) ----------
// IATA airline code -> ICAO code, to build the radio callsign (6E2134 -> IGO2134).
const AIRLINE_ICAO = {
  '6E': 'IGO', AI: 'AIC', IX: 'AXB', UK: 'VTI', SG: 'SEJ', QP: 'AKJ', I5: 'IAD', '9I': 'LLR', G8: 'GOW', S5: 'SNJ',
  EK: 'UAE', EY: 'ETD', QR: 'QTR', FZ: 'FDB', G9: 'ABY', WY: 'OMA', GF: 'GFA', SV: 'SVA', KU: 'KAC', SQ: 'SIA', TR: 'TGW',
  MH: 'MAS', AK: 'AXM', TG: 'THA', CX: 'CPA', BA: 'BAW', VS: 'VIR', LH: 'DLH', LX: 'SWR', AF: 'AFR', KL: 'KLM', TK: 'THY',
  UA: 'UAL', AA: 'AAL', DL: 'DAL', AC: 'ACA', QF: 'QFA', NZ: 'ANZ', JL: 'JAL', NH: 'ANA', KE: 'KAL', UL: 'ALK', BG: 'BBC',
  VN: 'HVN', ET: 'ETH', MS: 'MSR', J9: 'JZR', XY: 'KNE', OV: 'OMS', '3L': 'ADY', PK: 'PIA', AY: 'FIN', SK: 'SAS', LO: 'LOT',
};
export function callsignFor(ident) {
  const m = String(ident).match(/^([A-Z0-9]{2}|[A-Z]{3})(\d+[A-Z]?)$/);
  if (!m) return null;
  if (m[1].length === 3) return m[1] + m[2];
  return AIRLINE_ICAO[m[1]] ? AIRLINE_ICAO[m[1]] + m[2] : null;
}

// Community ADS-B networks (free, no key). Each is tried in turn until one answers.
const ADSB = [
  { name: 'adsb.fi', cs: (c) => `https://opendata.adsb.fi/api/v2/callsign/${c}`, hex: (h) => `https://opendata.adsb.fi/api/v2/hex/${h}`, area: (la, lo, nm) => `https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/${nm}` },
  { name: 'airplanes.live', cs: (c) => `https://api.airplanes.live/v2/callsign/${c}`, hex: (h) => `https://api.airplanes.live/v2/hex/${h}`, area: (la, lo, nm) => `https://api.airplanes.live/v2/point/${la}/${lo}/${nm}` },
  { name: 'adsb.lol', cs: (c) => `https://api.adsb.lol/v2/callsign/${c}`, hex: (h) => `https://api.adsb.lol/v2/hex/${h}`, area: (la, lo, nm) => `https://api.adsb.lol/v2/point/${la}/${lo}/${nm}` },
  { name: 'adsb.one', cs: (c) => `https://api.adsb.one/v2/callsign/${c}`, hex: (h) => `https://api.adsb.one/v2/hex/${h}`, area: (la, lo, nm) => `https://api.adsb.one/v2/point/${la}/${lo}/${nm}` },
];

// Returns { reached, ac[] }: reached is false when no network could be read from this phone.
async function adsbQuery(kind, ...args) {
  for (const src of ADSB) {
    try {
      const res = await fetch(src[kind](...args));
      if (!res.ok) continue;
      const data = await res.json();
      return { reached: true, name: src.name, ac: (data.ac || data.aircraft || []).filter((a) => typeof a.lat === 'number') };
    } catch { /* blocked or offline: try the next network */ }
  }
  return { reached: false, ac: [] };
}

function toPos(ac) {
  const onGround = ac.alt_baro === 'ground';
  const seen = Number(ac.seen_pos ?? ac.seen ?? 0);
  return {
    lat: ac.lat, lon: ac.lon, onGround,
    alt: onGround ? 0 : Math.round(Number(ac.alt_baro || ac.alt_geom || 0)),
    speed: Math.round(Number(ac.gs || 0) * 1.852),
    heading: ac.track != null ? Math.round(ac.track) : ac.true_heading != null ? Math.round(ac.true_heading) : null,
    at: new Date(Date.now() - seen * 1000).toISOString(), fresh: seen < 600,
  };
}

// ---- geometry (km, degrees) ----
const R = 6371, rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
const distKm = (a, b) => {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};
const bearing = (a, b) => {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
};
const angleDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
export function along(a, b, f) { // point a fraction f of the way from a to b (great circle)
  const d = distKm(a, b) / R;
  if (d === 0) return { ...a };
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(rad(a.lat)) * Math.cos(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon));
  const y = A * Math.cos(rad(a.lat)) * Math.sin(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon));
  const z = A * Math.sin(rad(a.lat)) + B * Math.sin(rad(b.lat));
  return { lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) };
}

// Flightradar24 (paid). Called through the family's own relay, which holds the private key.
// Returns { reached, pos, hex, cs, credits, status }: credits = what the call cost (8 per flight returned, 1 if none).
export async function fr24Position(relay, ident) {
  const want = String(ident).toUpperCase().replace(/\s+/g, '');
  let res;
  try { res = await fetch(`${String(relay).replace(/\/+$/, '')}/positions?flights=${encodeURIComponent(want)}`, { cache: 'no-store' }); }
  catch { return { reached: false }; }
  if (!res.ok) return { reached: true, status: res.status, credits: 0 };
  let data;
  try { data = await res.json(); } catch { return { reached: true, status: 502, credits: 0 }; }
  const list = (data.data || []).filter((x) => typeof x.lat === 'number');
  const credits = list.length ? 8 * list.length : 1;
  const f = list.find((x) => String(x.flight || '').toUpperCase().replace(/\s+/g, '') === want) || (list.length === 1 ? list[0] : null);
  if (!f) return { reached: true, pos: null, credits };
  const alt = Number(f.alt || 0), gs = Number(f.gspeed || 0);
  const onGround = alt <= 0 && gs < 60;
  const at = f.timestamp && !isNaN(Date.parse(f.timestamp)) ? new Date(f.timestamp).toISOString() : new Date().toISOString();
  return {
    reached: true, credits,
    pos: { lat: f.lat, lon: f.lon, onGround, alt: onGround ? 0 : Math.round(alt), speed: Math.round(gs * 1.852),
      heading: f.track != null ? Math.round(f.track) : null, at, fresh: Date.now() - Date.parse(at) < 600000,
      est: f.source === 'ESTIMATED', src: 'fr24' },
    hex: f.hex ? String(f.hex).toLowerCase() : null, cs: f.callsign ? String(f.callsign).trim() : null,
    eta: f.eta && !isNaN(Date.parse(f.eta)) ? new Date(f.eta).toISOString() : null, // Flightradar24's expected arrival
    dest: f.dest_iata ? String(f.dest_iata).toUpperCase() : null, // where the plane is actually heading (shows diversions)
    type: f.type || null, reg: f.reg || null, // aircraft type code and registration
  };
}

// Find the plane for a flight:
//  1. by its transponder code (hex) if we matched it earlier,
//  2. by callsign (e.g. IGO7293),
//  3. otherwise by route: many Indian airlines fly with callsigns that don't match the flight number
//     (IGO6YD for 6E 2367), so look for one of the airline's planes on the route, heading for the destination.
// Returns { pos, hex, cs, how, reached }.
export async function findPlane({ hex, callsign, airline, from, to, expect, exclude = [] }) {
  let reached = false;
  const hit = (ac, how, src) => ({ pos: { ...toPos(ac), src }, hex: ac.hex, cs: String(ac.flight || '').trim(), how, reached: true });
  if (hex) {
    const r = await adsbQuery('hex', encodeURIComponent(hex)); reached ||= r.reached;
    if (r.ac[0]) return hit(r.ac[0], 'hex', r.name);
  }
  if (callsign) {
    const r = await adsbQuery('cs', encodeURIComponent(String(callsign).toUpperCase())); reached ||= r.reached;
    if (r.ac[0]) return hit(r.ac[0], 'callsign', r.name);
  }
  if (airline && from && to && expect) {
    const total = distKm(from, to);
    const r = await adsbQuery('area', expect.lat.toFixed(3), expect.lon.toFixed(3), 250); reached ||= r.reached;
    const skip = new Set(exclude.map((x) => String(x).toUpperCase()));
    let best = null;
    for (const ac of r.ac) {
      const cs = String(ac.flight || '').trim().toUpperCase();
      if (!cs.startsWith(airline) || skip.has(cs) || skip.has(String(ac.hex).toUpperCase())) continue;
      if (/^\d+$/.test(cs.slice(airline.length))) continue; // IGO309 is flight 6E 309; only coded callsigns (IGO6YD) can be another flight
      if (ac.alt_baro === 'ground' || Number(ac.alt_baro) < 1500) continue;
      const here = { lat: ac.lat, lon: ac.lon };
      const fromHere = distKm(from, here), toHere = distKm(here, to);
      const offRoute = fromHere + toHere - total; // extra km compared with flying straight
      if (offRoute > 60) continue;
      const trk = ac.track ?? ac.true_heading;
      if (trk == null || angleDiff(trk, bearing(here, to)) > 40) continue;
      const score = offRoute + distKm(here, expect) * 0.15 + angleDiff(trk, bearing(here, to));
      if (!best || score < best.score) best = { ac, score };
    }
    if (best) return hit(best.ac, 'route', r.name);
  }
  return { pos: null, reached };
}

// ---------- Demo data ----------
const DEMO_ROUTES = {
  '6E2134': ['DEL', 'BOM', 130, 'IndiGo'], EK507: ['BOM', 'DXB', 190, 'Emirates'], AI865: ['BOM', 'DEL', 130, 'Air India'],
  SQ422: ['SIN', 'BOM', 335, 'Singapore Airlines'], EK500: ['DXB', 'BOM', 185, 'Emirates'], QP1402: ['BOM', 'BLR', 110, 'Akasa Air'],
  UK955: ['DEL', 'BOM', 135, 'Vistara'], '6E5321': ['BLR', 'DEL', 165, 'IndiGo'],
};
const DEMO_AIRPORTS = ['DEL', 'BOM', 'BLR', 'MAA', 'HYD', 'CCU', 'COK', 'GOI'];
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function demo(ident, date, airports, todayKey) {
  const h = hash(ident);
  const [o, d, mins, airline] = DEMO_ROUTES[ident] || [DEMO_AIRPORTS[h % 8], DEMO_AIRPORTS[(h % 8 + 1 + ((h >> 3) % 7)) % 8], 90 + (h % 80), ident.slice(0, 2)];
  const oTz = (airports[o] || [])[5] || 'Asia/Kolkata';
  const now = Date.now();
  let dep, delay = 0;
  if (date === todayKey && ident === '6E2134') dep = now - 0.62 * mins * 60000;
  else if (date === todayKey && ident === 'EK507') { dep = now + 3 * 3600e3; delay = 40; }
  else dep = Date.parse(localToUtc(`${date} ${String(6 + (h % 15)).padStart(2, '0')}:${h % 2 ? '15' : '45'}`, oTz));
  const out = blank();
  Object.assign(out, {
    airline, origin: o, dest: d,
    sched_out: new Date(dep - delay * 60000).toISOString(), est_out: new Date(dep).toISOString(),
    sched_in: new Date(dep - delay * 60000 + mins * 60000).toISOString(), est_in: new Date(dep + mins * 60000).toISOString(),
    gate_out: String(10 + (h % 30)), terminal_out: o === 'DEL' ? '1' : '2', terminal_in: '2', aircraft: 'A321',
  });
  if (dep < now) { out.act_out = out.est_out; out.status = 'departed'; }
  if (dep + mins * 60000 < now) { out.act_in = out.est_in; out.status = 'landed'; out.baggage = String(1 + (h % 9)); }
  if (out.status === 'departed') {
    const A = airports[o], B = airports[d], t = (now - dep) / (mins * 60000);
    const lat = A[3] + (B[3] - A[3]) * t, lon = A[4] + (B[4] - A[4]) * t;
    const heading = Math.round((Math.atan2((B[4] - A[4]) * Math.cos((lat * Math.PI) / 180), B[3] - A[3]) * 180) / Math.PI + 360) % 360;
    out.position = { lat, lon, heading, alt: 34000, speed: 780, at: new Date().toISOString(), fresh: true };
  }
  return { found: true, data: out };
}
