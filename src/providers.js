// Flight data lookups, straight from the browser.
//   AirLabs (free, 1,000 lookups/month, no card): route, scheduled times,
//     status and live position.
//   Aviationstack (optional, free 100/month, no card): delays, gates,
//     terminals and baggage belts.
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

async function getJson(url, proxy) {
  const target = proxy ? proxy + (proxy.includes('?') ? '&' : '?') + 'url=' + encodeURIComponent(url) : url;
  const res = await fetch(target);
  return res.json();
}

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

const AIRLINES = {
  '6E': 'IndiGo', AI: 'Air India', IX: 'Air India Express', UK: 'Vistara', SG: 'SpiceJet', QP: 'Akasa Air', I5: 'AIX Connect', '9I': 'Alliance Air',
  EK: 'Emirates', EY: 'Etihad', QR: 'Qatar Airways', FZ: 'flydubai', G9: 'Air Arabia', WY: 'Oman Air', GF: 'Gulf Air', SV: 'Saudia', KU: 'Kuwait Airways',
  SQ: 'Singapore Airlines', TR: 'Scoot', MH: 'Malaysia Airlines', AK: 'AirAsia', TG: 'Thai Airways', CX: 'Cathay Pacific', BA: 'British Airways',
  VS: 'Virgin Atlantic', LH: 'Lufthansa', LX: 'Swiss', AF: 'Air France', KL: 'KLM', TK: 'Turkish Airlines', UA: 'United', AA: 'American', DL: 'Delta',
  AC: 'Air Canada', QF: 'Qantas', NZ: 'Air New Zealand', JL: 'Japan Airlines', NH: 'ANA', KE: 'Korean Air', UL: 'SriLankan', BG: 'Biman', VN: 'Vietnam Airlines',
  ET: 'Ethiopian', MS: 'EgyptAir', J9: 'Jazeera Airways', XY: 'flynas', OV: 'SalamAir',
};

// ---------- AirLabs ----------
export async function airlabs(ident, date, key, airports, proxy) {
  const url = `https://airlabs.co/api/v9/flight?flight_iata=${encodeURIComponent(ident)}&api_key=${encodeURIComponent(key)}`;
  let data;
  try {
    data = await getJson(url, proxy);
  } catch (e) {
    throw new Error(proxy ? 'Could not reach AirLabs through the proxy' : 'Your browser blocked the AirLabs request. Add a proxy in Settings (see the guide).');
  }
  if (data.error) {
    const msg = data.error.message || data.error.code || 'AirLabs error';
    if (/not.?found|no.?data/i.test(msg)) return { found: false, reason: 'not_found' };
    throw new Error('AirLabs: ' + msg);
  }
  const r = data.response;
  if (!r || !r.dep_iata) return { found: false, reason: 'not_found' };
  const depTz = (airports[r.dep_iata] || [])[5] || 'UTC';
  const arrTz = (airports[r.arr_iata] || [])[5] || 'UTC';
  const localDate = String(r.dep_time || '').slice(0, 10);
  if (localDate && localDate !== date) return { found: false, reason: 'other_day', otherDate: localDate };
  const out = blank();
  out.airline = r.airline_name || AIRLINES[r.airline_iata] || r.airline_iata || null;
  out.origin = r.dep_iata; out.dest = r.arr_iata;
  out.sched_out = r.dep_time_utc ? utcStr(r.dep_time_utc) : localToUtc(r.dep_time, depTz);
  out.est_out = r.dep_estimated_utc ? utcStr(r.dep_estimated_utc) : r.dep_estimated ? localToUtc(r.dep_estimated, depTz) : null;
  out.act_out = r.dep_actual_utc ? utcStr(r.dep_actual_utc) : r.dep_actual ? localToUtc(r.dep_actual, depTz) : null;
  out.sched_in = r.arr_time_utc ? utcStr(r.arr_time_utc) : localToUtc(r.arr_time, arrTz);
  out.est_in = r.arr_estimated_utc ? utcStr(r.arr_estimated_utc) : r.arr_estimated ? localToUtc(r.arr_estimated, arrTz) : null;
  out.act_in = r.arr_actual_utc ? utcStr(r.arr_actual_utc) : r.arr_actual ? localToUtc(r.arr_actual, arrTz) : null;
  out.gate_out = r.dep_gate || null; out.terminal_out = r.dep_terminal || null;
  out.gate_in = r.arr_gate || null; out.terminal_in = r.arr_terminal || null; out.baggage = r.arr_baggage || null;
  out.aircraft = r.aircraft_icao || r.model || null;
  const fresh = r.updated && Date.now() / 1000 - r.updated < 20 * 60;
  if (r.lat != null && r.lng != null) {
    out.position = {
      lat: r.lat, lon: r.lng, heading: r.dir != null ? Math.round(r.dir) : null,
      alt: r.alt != null ? Math.round(r.alt * 3.281) : null, speed: r.speed != null ? Math.round(r.speed) : null,
      at: r.updated ? new Date(r.updated * 1000).toISOString() : new Date().toISOString(), fresh: !!fresh,
    };
  }
  if (r.status === 'landed') out.status = 'landed';
  else if (r.status === 'en-route' || (out.position && fresh)) out.status = 'departed';
  else if (r.status === 'cancelled') out.status = 'cancelled';
  if (out.status === 'departed' && !out.act_out) out.act_out = out.est_out || out.sched_out;
  if (out.status === 'landed' && !out.act_in) out.act_in = out.est_in || out.sched_in;
  return { found: true, data: out };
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
  if (data.error) throw new Error('Aviationstack: ' + (data.error.message || data.error.code));
  const f = (data.data || []).find((x) => x.flight_date === date);
  if (!f) return { found: false, reason: 'not_found' };
  const dt = f.departure?.timezone || 'UTC', at = f.arrival?.timezone || 'UTC';
  // Aviationstack's times are airport-local even though they end in +00:00.
  const loc = (v, tz) => (v ? localToUtc(String(v).slice(0, 16), tz) : null);
  const out = blank();
  out.airline = f.airline?.name || null;
  out.origin = f.departure?.iata || null; out.dest = f.arrival?.iata || null;
  out.sched_out = loc(f.departure?.scheduled, dt); out.est_out = loc(f.departure?.estimated, dt); out.act_out = loc(f.departure?.actual, dt);
  out.sched_in = loc(f.arrival?.scheduled, at); out.est_in = loc(f.arrival?.estimated, at); out.act_in = loc(f.arrival?.actual, at);
  out.gate_out = f.departure?.gate || null; out.terminal_out = f.departure?.terminal || null;
  out.gate_in = f.arrival?.gate || null; out.terminal_in = f.arrival?.terminal || null; out.baggage = f.arrival?.baggage || null;
  out.aircraft = f.aircraft?.iata || null;
  out.ident_icao = f.flight?.icao || null;
  if (f.live && f.live.latitude != null) {
    out.position = { lat: f.live.latitude, lon: f.live.longitude, heading: Math.round(f.live.direction || 0), alt: Math.round((f.live.altitude || 0) * 3.281),
      speed: Math.round(f.live.speed_horizontal || 0), at: f.live.updated ? new Date(f.live.updated).toISOString() : new Date().toISOString(), fresh: true };
  }
  const st = f.flight_status;
  out.status = st === 'cancelled' ? 'cancelled' : st === 'diverted' ? 'diverted' : st === 'landed' ? 'landed' : st === 'active' ? 'departed' : 'scheduled';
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

// Community ADS-B networks (free, no key). Tries each until one answers.
const ADSB_SOURCES = [
  (cs) => `https://opendata.adsb.fi/api/v2/callsign/${cs}`,
  (cs) => `https://api.airplanes.live/v2/callsign/${cs}`,
  (cs) => `https://api.adsb.lol/v2/callsign/${cs}`,
];
export async function adsbPosition(callsign) {
  const cs = encodeURIComponent(String(callsign).toUpperCase());
  for (const src of ADSB_SOURCES) {
    let data;
    try {
      const res = await fetch(src(cs));
      if (!res.ok) continue;
      data = await res.json();
    } catch {
      continue; // blocked or offline: try the next network
    }
    const ac = (data.ac || data.aircraft || []).find((a) => typeof a.lat === 'number');
    if (!ac) return null; // network answered: plane not visible right now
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
  return null;
}

// ---------- Demo data ----------
const DEMO_ROUTES = {
  '6E2134': ['DEL', 'BOM', 130, 'IndiGo'], EK507: ['BOM', 'DXB', 190, 'Emirates'], AI865: ['BOM', 'DEL', 130, 'Air India'],
  SQ422: ['SIN', 'BOM', 335, 'Singapore Airlines'], EK500: ['DXB', 'BOM', 185, 'Emirates'], QP1402: ['BOM', 'BLR', 110, 'Akasa Air'],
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
