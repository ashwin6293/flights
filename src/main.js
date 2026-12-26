// Family Flights - screens, families, shared flight data and refreshing.

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $toast = document.getElementById('toast');
const $file = document.getElementById('file-input');
const IST = 'Asia/Kolkata';
const AVS_CAP = 95;               // per key; the free plan is 100 a month
const FR24_CAP = 27000;           // Flightradar24 credits a month; the Explorer plan has 30,000
const ALERT_KINDS = ['time', 'gate', 'takeoff', 'landed', 'cancelled', 'diverted', 'baggage'];
// SHA-256 of the developer password (the password itself is not stored in the app).
const DEV_HASH = '72d1b5da6eeaf1789df86487da50ad5e9dadb5ffaecb56b6de592aa286c9c1b8';

const ls = {
  get: (k, d = null) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
  json: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
};

const S = {
  db: null, uid: null, mode: ls.get('ff_mode'), airports: {},
  fams: {},          // fid -> { doc, members, unsubs }
  cache: {},         // flight key -> shared flight data
  cacheUnsubs: {},
  config: {}, usage: {},
  current: ls.get('ff_current') || 'all',
  filter: 'all',
  theme: document.documentElement.dataset.theme || 'warm',
  maps: [], stopCam: null, scan: null, addPicked: null, addFam: null, peopleFam: null,
  showPersonForm: false, editTravellers: false, menuOpen: false, refreshing: false, ready: false,
  seen: ls.json('ff_seen', {}),           // flight key -> time this phone last opened it (for "new" tags)
  notified: ls.json('ff_notified', null),  // flight key -> newest alert already shown
  devUnlocked: sessionStorage.getItem('ff_dev') === '1',
  devShown: ls.get('ff_dev_shown') === '1',   // developer options appear after tapping "Dark flight board" 10 times
  showSrc: ls.get('ff_show_src') === '1',     // show which service found the plane (developer option, this phone only)
  themeTaps: 0, themeTapAt: 0,
  loading: new Set(),   // flights whose first details or first location check are still on the way
  codes: {},          // fid -> code (admins, after tapping Show)
};

// ---------------- helpers ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso, tz = IST) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: tz || IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '--:--');
const tzOf = (code) => { const a = S.airports && S.airports[code]; return (a && a[5]) || IST; };
// Zone label shown after a time: Indian airports say IST, others say local.
const zl = (tz) => (tz === IST ? 'IST' : 'local');
const dayKey = (iso, tz = IST) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(iso ? new Date(iso) : new Date());
const dayLabel = (key) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z')).replace(',', '');
const todayKey = () => dayKey(null);
const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const pretty = (ident) => String(ident).replace(/^([A-Z0-9]{2}|[A-Z]{3})(?=\d)/, '$1 ');
const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);
const minsAgo = (iso) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
const ago = (iso) => { if (!iso) return ''; const m = minsAgo(iso); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''} ago`; };
const monthKey = () => new Date().toISOString().slice(0, 7);
const nowIso = () => new Date().toISOString();
const cacheKeyOf = (ident, date) => `${ident}_${date}`;
const PALETTE = ['#7C3AED', '#0369A1', '#BE185D', '#047857', '#B45309', '#4338CA', '#0F766E', '#A21CAF', '#9F1239', '#1D4ED8'];
const GUEST_COLORS = ['#8A6F5A', '#64748B', '#78716C', '#6B7280'];
const sha256 = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const saveSeen = () => ls.set('ff_seen', JSON.stringify(S.seen));

const ICON = {
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>',
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  plusBig: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  close: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plane: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>',
  people: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.6 3.5 2.8 3.5 6"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  scan: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 8v8M10 8v8M13 8v8M16 8v8"/></svg>',
  image: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>',
  check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  sun: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  refresh: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

function toast(msg, ms = 3500) {
  if (!msg) return;
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($toast.hidden = true), ms);
}

// ---------------- families, people, flights ----------------
const myFamilyIds = () => ls.json('ff_fams', []);
const setMyFamilyIds = (ids) => ls.set('ff_fams', JSON.stringify([...new Set(ids)]));

function famList() {
  return Object.entries(S.fams).filter(([, f]) => f.doc)
    .map(([fid, f]) => ({ fid, name: f.doc.name, slug: f.doc.slug, doc: f.doc, members: f.members || {}, isAdmin: (f.doc.admins || []).includes(S.uid) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
const fam = (fid) => famList().find((f) => f.fid === fid);
const viewFams = () => { const all = famList(); return S.current !== 'all' && all.some((f) => f.fid === S.current) ? all.filter((f) => f.fid === S.current) : all; };
const multi = () => famList().length > 1;
const isAllView = () => multi() && !(S.current !== 'all' && fam(S.current));

function peopleOf(fid) {
  const f = fam(fid);
  return Object.entries((f && f.doc.people) || {})
    .map(([id, p]) => ({ id, fid, name: p.name, is_guest: p.guest ? 1 : 0, color: p.color, created: p.createdAt || '' }))
    .sort((a, b) => a.is_guest - b.is_guest || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}
const personOf = (fid, pid) => peopleOf(fid).find((p) => p.id === String(pid));
const myPersonId = (fid) => { const f = fam(fid); return f && f.members[S.uid] ? f.members[S.uid].personId : null; };
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="background:${esc(p.color)}">${esc(p.name.charAt(0).toUpperCase())}</span>`;
const firstName = (p) => p.name.split(' ')[0];

// One flight = the family's entry (who, seats) + the shared data for that flight.
function flightRow(fid, flid, f) {
  const key = cacheKeyOf(f.ident, f.date);
  const c = S.cache[key] || {};
  const d = c.data || {};
  const p = d.position || null;
  const events = [...(f.events || []), ...(c.events || [])].sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  // Data saved from a partner airline's listing (before this was fixed) shows the wrong airline: hide it.
  const own = callsignFor(f.ident);
  const wrongAirline = own && d.ident_icao && own.slice(0, 3) !== String(d.ident_icao).slice(0, 3);
  return {
    id: flid, fid, key, ident: f.ident, flight_date: f.date, airline: wrongAirline ? null : d.airline || null,
    origin: d.origin || f.from || null, dest: d.dest || f.to || null,
    sched_out: d.sched_out || null, est_out: d.est_out || null, act_out: d.act_out || null, act_out_air: !!d.act_out_air, air_seen: d.air_seen || null,
    sched_in: d.sched_in || null, est_in: d.est_in || null, act_in: d.act_in || null, eta_live: d.eta_live || null,
    status: c.data ? d.status : 'pending',
    gate_out: d.gate_out, terminal_out: d.terminal_out, gate_in: d.gate_in, terminal_in: d.terminal_in, baggage: d.baggage, aircraft: d.aircraft, aircraft_reg: d.aircraft_reg || null, diverted_to: d.diverted_to || null,
    pos_lat: p ? p.lat : null, pos_lon: p ? p.lon : null, pos_alt: p ? p.alt : null, pos_speed: p ? p.speed : null, pos_heading: p ? p.heading : null, pos_at: p ? p.at : null,
    pos_est: !!(p && p.est), pos_src: p ? p.src || null : null,
    people: (f.people || []).map((pid) => ({ id: pid, seat: (f.seats || {})[pid] || null })),
    checked_at: c.fetchedAt || null, notice: c.notice || null, lookup_note: c.note || null,
    pos_note: c.posNote || null, pos_checked: c.posCheckedAt || null, pos_how: (c.adsb && c.adsb.how) || null, pos_cs: (c.adsb && c.adsb.cs) || null,
    track: (c.track || []).map((q) => (Array.isArray(q) ? q : [q.lat, q.lon])), events, changes: c.changes || {},
  };
}

function flightRowsIn(fams) {
  const out = [];
  for (const f of fams) for (const [flid, fl] of Object.entries(f.doc.flights || {})) out.push(flightRow(f.fid, flid, fl));
  return out;
}

// ---------------- view model for one flight ----------------
function vm(f) {
  const A = S.airports;
  const O = A[f.origin], D = A[f.dest];
  const oTz = (O && O[5]) || IST, dTz = (D && D[5]) || IST;
  const oCity = (O && O[1]) || f.origin || '';
  const dCity = (D && D[1]) || f.dest || '';
  const now = Date.now();
  const oPt = O ? [O[3], O[4]] : null, dPt = D ? [D[3], D[4]] : null;
  const dep = bestDep(f);
  const arr = bestArr(f);
  // A plane seen in the air in the last 30 min is still flying, whatever the timetable says (holding, long delay).
  const posFresh = f.pos_at && now - Date.parse(f.pos_at) < 30 * 60000 && f.pos_alt > 0;
  // If nobody had the app open at landing, it was never marked landed: assume it landed 30 min after the expected arrival.
  // Last seen low and close to the destination, and not seen for 12 min: it has landed (trackers lose planes on the ground).
  const V = f.diverted_to ? A[f.diverted_to] : null; // diverted: the airport it is actually going to
  const goalPt = V ? [V[3], V[4]] : dPt;
  const seenNearDest = f.pos_lat != null && f.pos_at && goalPt && distanceKm([f.pos_lat, f.pos_lon], goalPt) < 40 && (f.pos_alt || 0) < 12000
    && now - Date.parse(f.pos_at) > 12 * 60000;
  // Flying only if Flightradar24 or a tracking network has seen it in the air. Aviationstack's word never counts.
  const airSeen = !!(f.air_seen || f.act_out_air || (f.pos_src && f.pos_alt > 0));
  const assumedLanded = f.status === 'departed' && airSeen && !f.act_in && (seenNearDest || (arr && now > Date.parse(arr) + 30 * 60000 && !posFresh));
  const landedKnown = !!f.act_in && ['scheduled', 'departed'].includes(f.status);
  const inAir = f.status === 'departed' && airSeen && !assumedLanded && !landedKnown;
  const delay = !f.act_out && f.est_out && f.sched_out ? Math.round((Date.parse(f.est_out) - Date.parse(f.sched_out)) / 60000) : 0;
  // Position. A tracker sighting from the last 15 min is shown as is. Otherwise, while the plane is known to be
  // flying (the flight data says so, or a tracker saw it take off), estimate where it should be: from where it was
  // last seen (or the departure airport) towards the destination, by time. Like Flightradar24 / FlightAware.
  const seen = f.pos_lat != null && f.pos_at ? { lat: f.pos_lat, lon: f.pos_lon, alt: f.pos_alt, speed: f.pos_speed, at: f.pos_at, src: f.pos_src } : null;
  const seenMins = seen ? (now - Date.parse(seen.at)) / 60000 : Infinity;
  let pos = null;
  // Flightradar24's own estimate (outside its coverage) is shown as an estimate, at the place it gives.
  if (inAir && seen && seenMins <= 15 && f.pos_est) pos = { lat: seen.lat, lon: seen.lon, estimated: true, byFr24: true, seenAt: null, seenPt: null };
  else if (inAir && seen && seenMins <= 15) pos = seen;
  else if (inAir && oPt && dPt && arr) {
    const seenAir = seen && seen.alt > 0 ? seen : null;
    const from = seenAir ? { lat: seenAir.lat, lon: seenAir.lon } : { lat: oPt[0], lon: oPt[1] };
    const t0 = seenAir ? Date.parse(seenAir.at) : Date.parse(f.act_out || dep);
    const t1 = Date.parse(arr);
    if (!isNaN(t0) && t1 > t0) {
      const fr = Math.min(0.97, Math.max(0.01, (now - t0) / (t1 - t0)));
      const p = along(from, { lat: dPt[0], lon: dPt[1] }, fr);
      pos = { lat: p.lat, lon: p.lon, estimated: true, seenAt: seenAir ? seenAir.at : null, seenPt: seenAir ? [seenAir.lat, seenAir.lon] : null };
    }
  }
  // Past its expected arrival but seen flying recently (a delay): show the last sighting rather than nothing.
  if (!pos && inAir && seen && seen.alt > 0) pos = seen;
  // Departure time has passed but nothing shows the plane took off: it may be delayed on the ground.
  const notOff = !inAir && !['landed', 'cancelled', 'diverted'].includes(f.status) && !assumedLanded && !landedKnown && dep && now > Date.parse(dep) + 20 * 60000;

  let statusKey = 'ok', label = 'On schedule', cls = 'st-ok';
  if (f.status === 'cancelled') [statusKey, label, cls] = ['cancelled', 'Cancelled', 'st-bad'];
  else if (f.status === 'diverted') [statusKey, label, cls] = ['diverted', 'Diverted', 'st-bad'];
  else if (f.status === 'landed' || assumedLanded || landedKnown) [statusKey, label, cls] = ['landed', V ? 'Diverted' : 'Landed', V ? 'st-bad' : 'st-ok'];
  else if (inAir) [statusKey, label, cls] = ['air', V ? 'Diverting' : 'In the air', V ? 'st-bad' : 'st-air'];
  else if (f.status === 'pending' || !dep) [statusKey, label, cls] = ['pending', 'Waiting for times', 'st-idle'];
  else if (delay >= 15) [statusKey, label, cls] = ['delayed', 'Delayed', 'st-warn'];
  if (notOff && ['ok', 'delayed'].includes(statusKey)) [statusKey, label, cls] = ['delayed', 'Delayed', 'st-warn'];
  else if (statusKey === 'ok' && dep && now > Date.parse(dep)) [label, cls] = ['Departing', 'st-ok']; // departure time passed, take-off not seen yet
  // Loading: first details or first location check on the way, or a today's flight not looked up yet.
  const loading = S.loading.has(f.key) || (statusKey === 'pending' && !f.checked_at && !f.lookup_note && f.flight_date <= todayKey() && f.flight_date >= addDays(todayKey(), -1));

  let progress = 0;
  if (inAir) {
    if (pos && oPt && dPt) {
      const a = distanceKm(oPt, [pos.lat, pos.lon]), b = distanceKm([pos.lat, pos.lon], dPt);
      progress = a / (a + b || 1);
    } else if ((f.act_out || dep) && arr) progress = (now - Date.parse(f.act_out || dep)) / (Date.parse(arr) - Date.parse(f.act_out || dep));
    progress = Math.min(0.99, Math.max(0.01, progress));
  } else if (statusKey === 'landed') progress = 1;
  const landsIn = arr ? Math.round((Date.parse(arr) - Date.now()) / 60000) : null;
  const departsIn = dep ? Math.round((Date.parse(dep) - Date.now()) / 60000) : null;

  let mid = '';
  // Seen on the ground at the departure airport in the last 15 min: still taxiing out.
  const taxiing = !landedKnown && !assumedLanded && !['landed', 'cancelled', 'diverted'].includes(f.status) && seen && seen.src && seenMins <= 15
    && !(seen.alt > 0) && (inAir || (seen.speed || 0) > 15) && oPt && distanceKm([seen.lat, seen.lon], oPt) < 30;
  if (taxiing) { [label, cls] = ['Departing', 'st-air']; mid = `Taxiing at ${oCity}`; }
  else if (inAir && V) mid = `Diverting to ${V[1] || f.diverted_to}`;
  else if (inAir) mid = `${Math.round(progress * 100)}% · ${landsIn > 0 ? 'lands in ' + dur(landsIn) : 'landing'}`;
  else if (statusKey === 'landed') mid = V ? `Landed in ${V[1] || f.diverted_to}${assumedLanded ? ' (est.)' : ''}` : assumedLanded ? 'Landed (est.)' : 'Landed';
  else if (statusKey === 'cancelled') mid = '';
  else if (departsIn != null && departsIn > 0 && departsIn < 24 * 60) mid = `Departs in ${dur(departsIn)}`;
  else if (notOff) mid = `Yet to take off · ${dur(-departsIn)} past ${fmt(dep, oTz)}`;
  else if (departsIn != null && departsIn <= 0) mid = 'Yet to take off';

  // Shown arrival: a plane still on the ground after its departure time can't arrive before now + flight length.
  let arrShown = arr;
  if (dep && arr && !inAir && ['ok', 'delayed'].includes(statusKey) && now > Date.parse(dep) && f.sched_out && f.sched_in) {
    const earliest = now + (Date.parse(f.sched_in) - Date.parse(f.sched_out));
    if (earliest > Date.parse(arr)) arrShown = new Date(Math.ceil(earliest / 60000) * 60000).toISOString();
  }
  // Times are shown in each airport's local time; for airports outside India, IST goes underneath in brackets.
  const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  const plusOf = (n) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '');
  const intl = oTz !== IST || dTz !== IST;

  const depKey = dep ? dayKey(dep) : f.flight_date;
  const today = todayKey();
  // A flight moves to "Earlier flights" 2 hours after it lands (or should have landed, allowing for delays).
  // Without any times, it moves once its date has passed.
  const finished = arr ? now > Date.parse(arr) + 2 * 3600e3 && !(inAir && posFresh) : f.flight_date < today;
  // Sections by departure day (IST): Today (incl. overnight flights still going), Tomorrow, then Upcoming.
  const group = finished ? 'past' : depKey <= today ? 'today' : depKey === addDays(today, 1) ? 'tomorrow' : 'upcoming';
  if (finished && notOff) { [label, cls] = ['No live data', 'st-idle']; mid = ''; }
  if (loading) { [label, cls] = ['Loading…', 'st-idle loading']; mid = 'Getting the latest details…'; }

  const daysAway = Math.round((Date.parse(f.flight_date) - Date.parse(today)) / 864e5);
  const waitNote = f.lookup_note || (daysAway >= 1 ? 'Times appear on the day of travel' : daysAway < 0 ? 'No times were saved for this flight' : 'Looking up times…');

  // Change tags (delay, gate change, time change). "New" until opened on this phone.
  const seenAt = S.seen[f.key] || '';
  const tags = [];
  const ch = f.changes || {};
  if (!f.act_out && !['cancelled', 'landed'].includes(statusKey)) {
    if (delay >= 15) tags.push({ kind: 'delay', text: `+${dur(delay)} · now ${fmt(f.est_out, oTz)}`, at: (ch.est_out && ch.est_out.at) || f.checked_at || '' });
    else if (ch.est_out && ch.est_out.from && Math.abs(Date.parse(ch.est_out.to) - Date.parse(ch.est_out.from)) >= 10 * 60000) tags.push({ kind: 'time', text: `Time changed · now ${fmt(ch.est_out.to, oTz)}`, at: ch.est_out.at });
    if (ch.gate_out && ch.gate_out.from && ch.gate_out.to === f.gate_out) tags.push({ kind: 'gate', text: `Gate ${ch.gate_out.from} → ${ch.gate_out.to}`, at: ch.gate_out.at });
  }
  for (const t of tags) t.isNew = !!t.at && t.at > seenAt;

  return {
    f, id: f.id, fid: f.fid, key: f.key, code: pretty(f.ident), airline: f.airline || '', o: f.origin || '???', d: f.dest || '???', oCity, dCity, oTz, dTz,
    dep, arr: arrShown, depText: fmt(dep, oTz), arrText: fmt(arrShown, dTz), oZ: zl(oTz), dZ: zl(dTz), intl,
    depIst: fmt(dep), arrIst: fmt(arrShown),
    plus: dep && arrShown ? plusOf(dayDiff(dayKey(arrShown, dTz), dayKey(dep, oTz))) : '',
    plusIst: dep && arrShown ? plusOf(dayDiff(dayKey(arrShown), dayKey(dep))) : '',
    statusKey, label, cls, delay, progress, mid, group, depKey, oPt, dPt, pos: loading ? null : pos, tags, notOff: loading ? false : notOff, loading, posChecked: f.pos_checked || null,
    heading: pos && pos.estimated && dPt ? bearing([pos.lat, pos.lon], dPt) : f.pos_heading != null ? f.pos_heading : oPt && dPt ? bearing(oPt, dPt) : 0,
    track: f.track || [], travellers: f.people.map((x) => ({ ...personOf(f.fid, x.id), seat: x.seat })).filter((p) => p.id)
      .sort((a, b) => a.is_guest - b.is_guest || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    notice: f.notice, note: waitNote, checkedAt: f.checked_at, bestMatch: f.pos_how === 'route' && !!pos && !pos.estimated, famNames: [fam(f.fid) ? fam(f.fid).name : ''],
  };
}

// In "All families", the same flight in two families is shown once.
function mergeDuplicates(vms) {
  const byKey = new Map();
  for (const v of vms) {
    const prev = byKey.get(v.key);
    if (!prev) { byKey.set(v.key, v); continue; }
    prev.travellers = prev.travellers.concat(v.travellers).sort((a, b) => a.is_guest - b.is_guest || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    prev.famNames = [...new Set(prev.famNames.concat(v.famNames))];
  }
  return [...byKey.values()];
}

// The person filter is by name ("n:priya"), so the same person in two families counts once.
const personKey = (p) => 'n:' + String(p.name || '').trim().toLowerCase();
function matchesFilter(v) {
  if (S.filter === 'all') return true;
  if (S.filter === 'guests') return v.travellers.some((p) => p.is_guest);
  return v.travellers.some((p) => !p.is_guest && personKey(p) === S.filter);
}

// ---------------- shared flight data: lookups ----------------
const bestDep = (d) => d && (d.act_out || d.est_out || d.sched_out);
// Best guess at arrival. If the departure is late and the airline hasn't updated the arrival,
// assume the flight still takes its scheduled time: late departure + scheduled duration.
const bestArr = (d) => {
  if (!d) return null;
  if (d.act_in) return d.act_in;
  if (d.eta_live) return d.eta_live; // Flightradar24's expected arrival, from the plane's actual progress
  const given = d.est_in || d.sched_in || null;
  const dep = bestDep(d);
  const dur = d.sched_out && d.sched_in ? Date.parse(d.sched_in) - Date.parse(d.sched_out) : NaN;
  // A take-off time seen by a tracker is about 12 min after leaving the gate (taxiing), so allow for it.
  const fromDep = dep && dur > 0 ? new Date(Date.parse(dep) + dur - (d.act_out_air && dep === d.act_out ? 12 * 60000 : 0)).toISOString() : null;
  if (!given) return fromDep;
  return fromDep && Date.parse(fromDep) > Date.parse(given) ? fromDep : given;
};
const dataKeys = () => ((S.config && S.config.keys) || []).filter((k) => k && k.key);

// Every flight key (ident + date) any of my families tracks, with its ident/date.
function trackedFlights() {
  const out = {};
  for (const f of famList()) for (const fl of Object.values(f.doc.flights || {})) out[cacheKeyOf(fl.ident, fl.date)] = { ident: fl.ident, date: fl.date };
  return out;
}

function statusDue(key, now) {
  const c = S.cache[key];
  if (!c) return false;
  const d = c.data;
  const last = c.fetchedAt ? Date.parse(c.fetchedAt) : 0;
  if (S.mode === 'demo') return now - last > 10 * 60000;
  if (d && (d.status === 'cancelled' || (d.status === 'landed' && (d.baggage || now - Date.parse(bestArr(d)) > 3 * 3600e3)))) return false;
  const today = todayKey();
  if (!d) {
    const eveningBefore = c.date === addDays(today, 1) && Number(fmt(nowIso()).slice(0, 2)) >= 18;
    if (c.date !== today && c.date !== addDays(today, -1) && !eveningBefore) return false;
    return now - last > 240 * 60000;
  }
  // Lookups per flight: 4 h and 90 min before take-off, just before, and after landing (baggage belt).
  const dep = Date.parse(bestDep(d)), arr = Date.parse(bestArr(d));
  // A second try for the baggage belt 40 min after arrival, only if the first one didn't have it.
  const slots = [dep - 4 * 3600e3, dep - 90 * 60000, dep - 15 * 60000, arr + 20 * 60000].filter((t) => !isNaN(t));
  return slots.some((t) => last < t && t <= now);
}

// Flightradar24 through the relay, counting credits and stopping at FR24_CAP for the month.
// Out of credits (402) or a rejected key (401/403) pauses it until next month; the free networks take over.
const fr24Ready = () => {
  const m = monthKey();
  return !!(S.config && S.config.fr24Url) && !((S.config.fr24Off || {})[m]) && (((S.usage || {})[m] || {}).fr24 || 0) < FR24_CAP;
};
async function fr24Try(ident) {
  if (!fr24Ready()) return null;
  const m = monthKey();
  const res = await fr24Position(S.config.fr24Url, ident);
  if (res.credits) await S.db.update('meta/usage', { [`${m}.fr24`]: INC(res.credits) }).catch(() => {});
  if ([401, 402, 403].includes(res.status)) await S.db.update('meta/config', { [`fr24Off.${m}`]: res.status }).catch(() => {});
  return res.reached ? res : null;
}

// Try each Aviationstack key in turn; a key that is used up or rejected is skipped for the rest of the month.
async function avsLookup(ident, date) {
  const keys = dataKeys();
  const m = monthKey();
  const exhausted = ((S.config.exhausted || {})[m]) || {};
  const used = (S.usage || {})[m] || {};
  for (let i = 0; i < keys.length; i++) {
    if (exhausted[i] || (used['k' + i] || 0) >= AVS_CAP) continue;
    await S.db.update('meta/usage', { [`${m}.k${i}`]: INC(1) });
    try {
      return await aviationstack(ident, date, keys[i].key);
    } catch (e) {
      if (/usage_limit|invalid_access_key|missing_access_key|inactive_user|function_access_restricted/.test(e.code || '')) {
        await S.db.update('meta/config', { [`exhausted.${m}.${i}`]: true });
        continue;
      }
      throw e;
    }
  }
  throw new AppError('no-keys', keys.length ? 'Free lookups are used up on all keys this month. Live position still works.' : 'No flight data key yet. Add one in Settings → Developer options.');
}

function describeChanges(was, now) {
  const ev = [];
  const label = (code) => ((S.airports[code] || [])[1] || code || '');
  if (!was) { if (now.sched_out) ev.push({ kind: 'info', text: `Flight found: departs ${fmt(bestDep(now))} IST` }); return ev; }
  if (now.status === 'cancelled' && was.status !== 'cancelled') ev.push({ kind: 'cancelled', text: 'Flight cancelled by the airline' });
  if (now.status === 'diverted' && was.status !== 'diverted') ev.push({ kind: 'diverted', text: 'Flight has been diverted' });
  if (now.diverted_to && now.diverted_to !== was.diverted_to) ev.push({ kind: 'diverted', text: `Diverting to ${label(now.diverted_to)}` });
  if (!was.act_out && now.act_out && now.status !== 'scheduled') ev.push({ kind: 'takeoff', text: `Took off from ${label(now.origin)} at ${fmt(now.act_out)} IST` });
  if (!was.act_in && now.act_in && now.status === 'landed') ev.push({ kind: 'landed', text: `Landed in ${label(now.dest)} at ${fmt(now.act_in)} IST` });
  if (!now.act_out) {
    const b = bestDep(was), a = bestDep(now);
    if (b && a && Math.abs(Date.parse(a) - Date.parse(b)) >= 10 * 60000) {
      const late = Math.round((Date.parse(a) - Date.parse(now.sched_out || b)) / 60000);
      ev.push({ kind: 'time', text: `Departure moved ${fmt(b)} → ${fmt(a)} IST${late >= 15 ? ` (${late} min late)` : ''}`, field: 'est_out', from: b, to: a });
    }
    if (now.gate_out && now.gate_out !== was.gate_out) {
      ev.push({ kind: 'gate', text: was.gate_out ? `Gate changed ${was.gate_out} → ${now.gate_out}` : `Departure gate ${now.gate_out}${now.terminal_out ? ', terminal ' + now.terminal_out : ''}`, field: 'gate_out', from: was.gate_out || null, to: now.gate_out });
    }
  }
  if (now.baggage && now.baggage !== was.baggage) ev.push({ kind: 'baggage', text: `Bags on belt ${now.baggage}` });
  return ev;
}

// Has Flightradar24 or a tracking network seen this plane in the air? (Aviationstack never counts.)
function airSeenIn(d) {
  return !!(d && (d.air_seen || d.act_out_air || (d.position && d.position.src && d.position.alt > 0 && !d.position.onGround)));
}

// Changes to save for new flight data: the data itself, events, what changed, flown path.
function changesFor(key, c, data) {
  const was = c.data || null;
  const ch = {};
  if (was) {
    // Flightradar24 / tracker times always win over Aviationstack's.
    if (was.act_out_air || (!data.act_out && was.act_out)) { data.act_out = was.act_out; data.act_out_air = !!was.act_out_air; }
    if (was.act_in_air || (!data.act_in && was.act_in)) { data.act_in = was.act_in; data.act_in_air = !!was.act_in_air; }
    for (const kf of ['eta_live', 'diverted_to', 'aircraft_reg', 'air_seen']) if (!data[kf] && was[kf]) data[kf] = was[kf];
    const rank = { scheduled: 1, departed: 2, diverted: 3, landed: 4, cancelled: 5 };
    if ((rank[was.status] || 0) > (rank[data.status] || 0)) data.status = was.status;
    if (!data.position && was.position && data.status === 'departed') data.position = was.position;
    if (!data.gate_out && was.gate_out) data.gate_out = was.gate_out;
  }
  // "In the air" only on a tracker's word (Flightradar24 or the free networks saw it airborne).
  if (data.status === 'departed' && !airSeenIn(data)) { data.status = 'scheduled'; data.position = null; }
  // A known landing time means it has landed, whatever the status says.
  if (data.act_in && ['scheduled', 'departed'].includes(data.status)) { data.status = 'landed'; data.position = null; }
  if (data.status === 'landed') delete data.eta_live;
  const now = nowIso();
  const evs = describeChanges(was, data).map((e) => ({ ...e, at: now }));
  ch.data = data;
  ch.note = DELETE;
  if (evs.length) {
    ch.events = [...evs.map(({ field, from, to, ...rest }) => rest).reverse(), ...(c.events || [])].slice(0, 30);
    const hot = evs.find((e) => ALERT_KINDS.includes(e.kind));
    if (hot) ch.notice = hot.text;
    for (const e of evs) if (e.field) ch[`changes.${e.field}`] = { from: e.from, to: e.to, at: now };
  }
  if (data.position && data.status === 'departed') {
    const t = (c.track || []).map((q) => (Array.isArray(q) ? { lat: q[0], lon: q[1] } : q));
    const last = t[t.length - 1];
    if (!last || Math.abs(last.lat - data.position.lat) + Math.abs(last.lon - data.position.lon) > 0.05) {
      ch.track = [...t, { lat: +data.position.lat.toFixed(3), lon: +data.position.lon.toFixed(3) }].slice(-150);
    }
  }
  return ch;
}

// Save; if a full save is refused, still record that a check happened (so nothing retries in a loop).
async function saveCache(key, changes) {
  try {
    await S.db.update(`flightCache/${key}`, changes);
  } catch (e) {
    console.error(e);
    try { await S.db.update(`flightCache/${key}`, { fetchedAt: nowIso(), posCheckedAt: nowIso(), note: "Couldn't save the latest update. It will try again later." }); } catch (e2) { console.error(e2); }
  }
}

// A new flight shows "Loading…" until its first details (and, if it may be flying, its first location) arrive.
function markLoading(key, on) {
  if (on) S.loading.add(key); else S.loading.delete(key);
  scheduleRender();
}

const inflight = new Set();
async function lookupFlight(key, opts = {}) {
  if (inflight.has(key)) return;          // never look the same flight up twice at once
  inflight.add(key);
  try { await lookupFlightNow(key, opts); } finally { inflight.delete(key); }
}

async function lookupFlightNow(key, opts = {}) {
  const c = S.cache[key];
  if (!c) return;
  const first = !c.data;
  if (first) markLoading(key, true);
  try { await lookupTimes(key, c, opts, first); } finally { if (first) markLoading(key, false); }
}

async function lookupTimes(key, c, { force = false } = {}, first = false) {
  const changes = { fetchedAt: nowIso() };
  let result;
  try {
    result = S.mode === 'demo' ? demo(c.ident, c.date, S.airports, todayKey()) : await avsLookup(c.ident, c.date);
  } catch (e) {
    changes.note = e.message;
    await saveCache(key, changes);
    if (force) toast(e.message, 6000);
    return;
  }
  if (!result.found) {
    changes.note = c.date > todayKey() ? 'Times appear on the day of travel' : `Couldn't find ${pretty(c.ident)} on ${dayLabel(c.date)} yet. Check the flight number.`;
    await saveCache(key, changes);
    return;
  }
  Object.assign(changes, changesFor(key, c, result.data));
  await saveCache(key, changes);
  // First details for a flight that may already be flying: find the plane straight away, before showing it.
  const now = Date.now(), fresh = S.cache[key] || c;
  if (first && S.mode !== 'demo' && inAirWindow(changes.data, now) && !(fresh.posCheckedAt && now - Date.parse(fresh.posCheckedAt) < 2 * 60000)) await updatePosition(key, now);
}

function inAirWindow(d, now) {
  if (!d || d.act_in || ['landed', 'cancelled'].includes(d.status)) return false;
  const dep = Date.parse(bestDep(d)), arr = Date.parse(bestArr(d));
  return !isNaN(dep) && now >= dep - 20 * 60000 && now <= (isNaN(arr) ? dep + 18 * 3600e3 : arr + 90 * 60000);
}

// Live position. Returns true if a new position was found.
async function updatePosition(key, now) {
  const first = S.cache[key] && !S.cache[key].posCheckedAt;
  if (first) markLoading(key, true);
  try { return await updatePositionNow(key, now); } finally { if (first) markLoading(key, false); }
}

async function updatePositionNow(key, now) {
  const c = S.cache[key];
  const d = c.data;
  // Callsign from the flight number the family typed (6E5183 -> IGO5183); older saved data may hold a partner airline's code.
  const own = callsignFor(c.ident);
  const cs = own && d.ident_icao && own.slice(0, 3) !== d.ident_icao.slice(0, 3) ? own : d.ident_icao || own;
  const ch = { posCheckedAt: nowIso() };
  // Where the plane should be now, for matching by route when the callsign doesn't match the flight number.
  const A = S.airports[d.origin], B = S.airports[d.dest];
  const from = A && { lat: A[3], lon: A[4] }, to = B && { lat: B[3], lon: B[4] };
  const dep = Date.parse(bestDep(d)), arr = Date.parse(bestArr(d));
  let expect = null;
  if (from && to && !isNaN(dep) && now > dep) {
    const f = isNaN(arr) || arr <= dep ? 0.3 : Math.min(0.95, Math.max(0.05, (now - dep) / (arr - dep)));
    expect = along(from, to, f);
  }
  // Planes already matched to my other flights can't be this one.
  const exclude = [];
  for (const [k, o] of Object.entries(S.cache)) {
    if (k === key || !o || !o.adsb) continue;
    if (o.adsb.hex) exclude.push(o.adsb.hex);
    if (o.adsb.cs) exclude.push(o.adsb.cs);
  }
  const airline = (cs && /^[A-Z]{3}/.test(cs) && cs.slice(0, 3)) || null;
  // Flightradar24 first when it is set up (looked up by flight number, so no callsign mix-ups); the free networks otherwise.
  const fr = await fr24Try(c.ident);
  const r = fr && fr.pos ? { pos: fr.pos, hex: fr.hex, cs: fr.cs, how: 'fr24', reached: true, eta: fr.eta, dest: fr.dest, type: fr.type, reg: fr.reg }
    : await findPlane({ hex: (c.adsb && c.adsb.hex) || d.hex || null, callsign: cs, airline, from, to, expect, exclude });
  const p = r.pos;
  ch.posNote = p ? null : r.reached ? 'Not seen by the free tracking networks yet' : "Couldn't reach the free tracking networks from this phone";
  if (p) {
    ch.adsb = { hex: r.hex || null, cs: r.cs || null, how: r.how === 'hex' && c.adsb ? c.adsb.how : r.how };
    const data = { ...d, position: p };
    if (r.eta && !p.onGround) data.eta_live = r.eta;
    if (r.reg) data.aircraft_reg = r.reg;
    if (r.type && !data.aircraft) data.aircraft = r.type;
    // Flightradar24 shows the plane heading somewhere else: a diversion (or a return to the departure airport).
    if (!p.onGround && p.alt > 1500 && !['landed', 'cancelled'].includes(data.status)) {
      // Seen in the air: it has taken off. Seen climbing near the departure airport without a take-off time:
      // that's (about) when it took off. First seen far away (added mid-air): flying, take-off time unknown.
      if (!data.air_seen) data.air_seen = p.at;
      const nearOrigin = from && distanceKm([from.lat, from.lon], [p.lat, p.lon]) < 60;
      if (!data.act_out_air && nearOrigin) { data.act_out = p.at; data.act_out_air = true; } // Flightradar24's take-off beats Aviationstack's gate time
      data.status = 'departed';
    }
    if (r.dest && d.dest && r.dest !== d.dest && !p.onGround && S.airports[r.dest] && data.air_seen) data.diverted_to = r.dest;
    // Landed = slow on the ground within 30 km of where it is going (never while taxiing out at the departure airport).
    const goingTo = S.airports[data.diverted_to || data.dest];
    const nearGoal = goingTo && distanceKm([p.lat, p.lon], [goingTo[3], goingTo[4]]) < 30;
    if (data.air_seen && data.status === 'departed' && (p.onGround || p.alt < 300) && p.speed < 120 && nearGoal) {
      data.act_in = p.at; data.act_in_air = true; data.status = 'landed'; data.position = null;
    } else if (!data.air_seen && !['landed', 'cancelled'].includes(data.status) && p.onGround && p.speed < 120 && nearGoal
      && !isNaN(dep) && now > dep + 20 * 60000) {
      // First seen already on the ground at the destination (take-off was never reported): it has landed.
      data.act_in = p.at; data.act_in_air = true; data.status = 'landed'; data.position = null;
    }
    Object.assign(ch, changesFor(key, c, data));
  }
  await saveCache(key, ch);
  return !!p;
}

// Refresh button: position is free so always fetched; times only if older than 30 minutes.
// Check now: fetch fresh times (if the last fetch is over 10 min old) and look for the plane (from 60 min
// before departure), then say what changed. Manual time fetches are capped at 6 per flight to protect
// the free monthly lookups; Flightradar24 checks are cheap and not capped.
async function refreshOne(key) {
  const c = S.cache[key];
  if (!c) return '';
  const now = Date.now();
  if (S.mode === 'demo') { await lookupFlight(key, { force: true }); return 'Up to date'; }
  const near = c.date <= addDays(todayKey(), 1) && c.date >= addDays(todayKey(), -1);
  if (!near) return 'Times appear on the day of travel';
  const before = c.data ? { dep: bestDep(c.data), arr: bestArr(c.data), gate: c.data.gate_out, status: c.data.status } : null;
  const last = c.fetchedAt ? Date.parse(c.fetchedAt) : 0;
  let fetched = false;
  if (!c.data || (now - last > 10 * 60000 && (c.manualLookups || 0) < 6)) {
    await lookupFlight(key, { force: true });
    fetched = true;
    if (S.cache[key] && c.data) saveCache(key, { manualLookups: (c.manualLookups || 0) + 1 });
  }
  let found = null;
  const d = S.cache[key] && S.cache[key].data;
  const dep = d ? Date.parse(bestDep(d)) : NaN;
  const posWindow = d && !d.act_in && !['landed', 'cancelled'].includes(d.status) && !isNaN(dep) && now >= dep - 60 * 60000
    && now <= Date.parse(bestArr(d) || bestDep(d)) + 90 * 60000;
  if (posWindow) found = await updatePosition(key, now);
  const a = S.cache[key] && S.cache[key].data;
  if (!a) return 'Still looking for this flight';
  const msgs = [];
  if (before && a.status === 'cancelled' && before.status !== 'cancelled') msgs.push('Cancelled');
  if (before && before.dep && bestDep(a) && Math.abs(Date.parse(bestDep(a)) - Date.parse(before.dep)) >= 60000 && !a.act_out_air) msgs.push(`Departure now ${fmt(bestDep(a), tzOf(a.origin))} (was ${fmt(before.dep, tzOf(a.origin))})`);
  if (before && a.gate_out && a.gate_out !== before.gate) msgs.push(`Gate ${a.gate_out}`);
  if (found) msgs.push('Location updated');
  if (msgs.length) return msgs.join(' · ');
  const when = fetched ? 'just now' : ago(S.cache[key].fetchedAt);
  if (posWindow && !found) return `No change · not seen in the air yet · times checked ${when}`;
  return `No change · departs ${fmt(bestDep(a))} · times checked ${when}`;
}

// Times: every minute while the app is on screen (lookups only when a slot is due).
// Positions: only when the app is opened or brought back to the screen (and by Check now), from 20 min
// before take-off until after landing, and not if any phone checked in the last 2 minutes.
// Nothing runs while the app is in the background. Shared data means one lookup serves every family.
async function refreshDue({ positions = false } = {}) {
  if (!S.db || !S.ready || S.refreshing || document.hidden) return;
  S.refreshing = true;
  try {
    const now = Date.now();
    const keys = Object.keys(trackedFlights());
    for (const key of keys) {
      const c = S.cache[key];
      if (!c || c.date > addDays(todayKey(), 1) || c.date < addDays(todayKey(), -1)) continue;
      if (statusDue(key, now)) await lookupFlight(key);
    }
    if (positions && S.mode !== 'demo') {
      for (const key of keys) {
        const c = S.cache[key];
        if (!c || !inAirWindow(c.data, now)) continue;
        if (c.posCheckedAt && now - Date.parse(c.posCheckedAt) < 2 * 60000) continue;
        await updatePosition(key, now);
      }
    }
  } catch (e) {
    console.warn(e);
  } finally {
    S.refreshing = false;
  }
}

// ---------------- alerts ----------------
function notifyNewEvents() {
  const tracked = trackedFlights();
  const first = S.notified === null;
  const notified = S.notified || {};
  const fresh = [];
  for (const key of Object.keys(tracked)) {
    const c = S.cache[key];
    if (!c) continue;
    const newest = (c.events || []).reduce((m, e) => (e.at > m ? e.at : m), '');
    if (!first && key in notified && newest > (notified[key] || '')) {
      for (const e of c.events || []) if (e.at > (notified[key] || '') && ALERT_KINDS.includes(e.kind)) fresh.push({ key, e });
    }
    if (newest) notified[key] = newest;
  }
  S.notified = notified;
  ls.set('ff_notified', JSON.stringify(notified));
  for (const { key, e } of fresh.slice(0, 3)) {
    const who = [];
    for (const f of famList()) for (const fl of Object.values(f.doc.flights || {})) if (cacheKeyOf(fl.ident, fl.date) === key) for (const pid of fl.people || []) { const p = personOf(f.fid, pid); if (p) who.push(firstName(p)); }
    const c = S.cache[key];
    showNotification(`${[...new Set(who)].join(', ')}${who.length ? ' · ' : ''}${pretty(c.ident)}`, e.text, key);
  }
}

async function showNotification(title, body, key) {
  if (!('Notification' in window) || Notification.permission !== 'granted') { if (!document.hidden) toast(`${title}: ${body}`, 6000); return; }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const target = flightLink(key);
    if (reg) return reg.showNotification(title, { body, tag: 'flight-' + key, data: { url: location.pathname + target + (target.includes('?') ? '&' : '?') + 'from=alert' } });
    new Notification(title, { body });
  } catch { toast(`${title}: ${body}`, 6000); }
}

function flightLink(key) {
  for (const f of famList()) for (const [flid, fl] of Object.entries(f.doc.flights || {})) if (cacheKeyOf(fl.ident, fl.date) === key) return `#/flight/${f.fid}/${flid}`;
  return '#/';
}

// ---------------- live data subscriptions ----------------
function watchFamily(fid) {
  if (S.fams[fid]) return;
  const entry = (S.fams[fid] = { doc: undefined, members: {}, unsubs: [] });
  const gone = (why) => {
    const name = entry.doc && entry.doc.name;
    stopFamily(fid);
    setMyFamilyIds(myFamilyIds().filter((x) => x !== fid));
    if (S.current === fid) { S.current = 'all'; ls.set('ff_current', 'all'); }
    if (why) toast(name ? `You're no longer in ${name}` : why, 5000);
    scheduleRender();
  };
  entry.unsubs.push(S.db.watch(`families/${fid}`, (doc) => {
    if (!doc) return gone('That family was deleted');
    entry.doc = doc;
    syncCacheWatches();
    scheduleRender();
  }, (e) => { if (/permission/i.test(e.code + e.message)) gone('You were removed from a family'); }));
  entry.unsubs.push(S.db.watchMembers(fid, (m) => { entry.members = m; scheduleRender(); }, () => {}));
}

function stopFamily(fid) {
  const e = S.fams[fid];
  if (!e) return;
  e.unsubs.forEach((u) => { try { u(); } catch { /* ignore */ } });
  delete S.fams[fid];
  syncCacheWatches();
}

function syncCacheWatches() {
  const want = trackedFlights();
  for (const [key, info] of Object.entries(want)) {
    if (S.cacheUnsubs[key]) continue;
    S.cacheUnsubs[key] = S.db.watch(`flightCache/${key}`, (doc) => {
      if (!doc) { S.db.ensure(`flightCache/${key}`, { ident: info.ident, date: info.date, createdAt: nowIso() }).catch(() => {}); return; }
      S.cache[key] = doc;
      notifyNewEvents();
      scheduleRender();
      setTimeout(refreshDue, 300);
    }, () => {});
  }
  for (const key of Object.keys(S.cacheUnsubs)) if (!want[key]) { S.cacheUnsubs[key](); delete S.cacheUnsubs[key]; delete S.cache[key]; }
}

// Re-draw after data changes, but not while someone is typing or scanning.
function scheduleRender() {
  clearTimeout(scheduleRender.t);
  scheduleRender.t = setTimeout(() => {
    const path = location.hash.replace(/^#/, '').split('?')[0];
    const typing = document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
    if (['/scan', '/confirm', '/create', '/join', '/add'].includes(path) || typing) return;
    route();
  }, 120);
}

// ---------------- routing ----------------
// ---------------- navigation ----------------
// Each history entry remembers how deep it is (history.state.d; the first screen is 0), so
// "back" and "home" can step back through history instead of adding new entries. That keeps
// the phone's back button from looping between screens.
const depth = () => (history.state && history.state.d) || 0;
function onNav() {
  if (!location.hash.startsWith('#/flight/')) S.editTravellers = false;
  S.menuOpen = false; S.whyMatch = false;
  route();
}
function go(hash, { replace = false } = {}) {
  if (hash === '#/' || hash === '#') return goHome();
  if (location.hash === hash) return route();
  if (replace) history.replaceState({ d: depth() }, '', hash);
  else history.pushState({ d: depth() + 1 }, '', hash);
  onNav();
}
function goHome() {
  const d = depth();
  if (d > 0) { S.after = '#/'; history.go(-d); return; }
  if (location.hash !== '#/') history.replaceState({ d: 0 }, '', '#/');
  onNav();
}
// After saving: show a screen with only Home behind it (so back doesn't return to the form).
function goFromHome(hash) {
  const d = depth();
  if (d > 0) { S.after = '#/'; S.thenPush = hash; history.go(-d); return; }
  if (location.hash !== '#/') history.replaceState({ d: 0 }, '', '#/');
  history.pushState({ d: 1 }, '', hash);
  S.lastDepth = 1;
  onNav();
}
// In-app back arrow: same as the phone's back button, or to the given screen if there's nothing to go back to.
function goBack(fallback) {
  if (depth() > 0) { history.back(); return; }
  go(fallback, { replace: true });
}

function cleanup() {
  S.maps.forEach((m) => { try { m.remove(); } catch { /* gone */ } });
  S.maps = [];
  if (S.stopCam) { try { S.stopCam(); } catch { /* ignore */ } S.stopCam = null; }
}

function setNav(active) {
  if (!active) { $nav.hidden = true; return; }
  $nav.hidden = false;
  $nav.innerHTML = `<div class="in">
    <a href="#/" class="${active === 'home' ? 'on' : ''}">${ICON.plane}Flights</a>
    <a href="#/add" class="plus" aria-label="Add flight">${ICON.plusBig}</a>
    <a href="#/people" class="${active === 'people' ? 'on' : ''}">${ICON.people}People</a></div>`;
}

// ---------------- Usage tracking (PostHog) ----------------
// Sends what people open and do to PostHog (Activity tab, CSV export). People appear by name
// ("Ashi · The Babies"). Recordings hide every word on screen. Only runs on the live site.
const PH_TOKEN = 'phc_CfhNrRgfFRj3WSYKRomFP6Rzan2C3FaQuNiRQGsaq6xH', PH_HOST = 'https://us.i.posthog.com';
const PH_ON = location.hostname === 'ashwin6293.github.io' || location.search.includes('phtest');
const ph = { q: [], ready: false, who: null, screen: '' };
function phLoad() {
  if (!PH_ON) return;
  const s = document.createElement('script');
  s.src = 'vendor/posthog.js'; s.async = true;
  s.onload = () => {
    const P = window.posthog; if (!P) return;
    try {
      P.init(PH_TOKEN, {
        api_host: PH_HOST, defaults: '2026-01-30',
        autocapture: false, capture_pageview: false, capture_pageleave: false, capture_performance: false, capture_dead_clicks: false,
        enable_heatmaps: true, person_profiles: 'identified_only',
        session_recording: { maskAllInputs: true, maskTextSelector: '*' },
        ...(location.search.includes('phtest') ? { opt_out_useragent_filter: true } : {}), // automated tests only
      });
      ph.ready = true; phIdentify();
      // Visitors who never sign in (welcome screen) are sent anonymously after 8 s.
      setTimeout(() => { if (!ph.identified) { ph.identified = true; phFlush(); } }, 8000);
    } catch (e) { console.warn('tracking off', e); }
  };
  document.head.appendChild(s);
}
function track(name, props = {}) {
  if (!PH_ON) return;
  const base = { page: ph.screen || undefined, installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    platform: /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computer' };
  // Events wait until the app knows who this is, so every row carries the person's name.
  if (ph.ready && ph.identified) { try { window.posthog.capture(name, { ...base, ...props }, { timestamp: new Date() }); } catch {} }
  else if (ph.q.length < 100) ph.q.push([name, { ...base, ...props }, new Date()]);
}
function phFlush() {
  for (const [n, pr, at] of ph.q.splice(0)) { try { window.posthog.capture(n, pr, { timestamp: at }); } catch {} }
}
// Who this phone is: the person it picked in each family, e.g. "Ashi · The Babies".
function phIdentify() {
  if (!ph.ready || !S.uid) return;
  // Wait until this phone's families have loaded, so the name is right first time.
  if (myFamilyIds().some((fid) => !S.fams[fid] || S.fams[fid].doc === undefined)) return;
  const names = famList().map((f) => { const p = personOf(f.fid, myPersonId(f.fid)); return p ? `${p.name} · ${f.name}` : null; }).filter(Boolean);
  const who = names.join(', ');
  if (ph.who === who) return;
  const props = { name: who || 'Not in a family yet', families: famList().map((f) => f.name).join(', ') };
  try { if (ph.who === null) window.posthog.identify(S.uid, props); else window.posthog.setPersonProperties(props); } catch {}
  ph.who = who;
  if (!ph.identified) { ph.identified = true; phFlush(); }
}
// Impression: one per page visit (not per redraw), named "Impression - Home".
function trackScreen(name, props = {}) {
  const key = name + '|' + location.hash.split('?')[0];
  if (ph.screen === name && ph.lastKey === key) return;
  ph.screen = name; ph.lastKey = key; ph.flight = props.flight ? props : null;
  track(`Impression - ${name}`, { page: name, ...props });
}
const flightProps = (ident, from, to) => ({ flight: pretty(ident), airline: (ident || '').slice(0, 2), route: from && to ? `${from}-${to}` : undefined });

// Click: every tap on a button, link, card or chip, named "Click - Home - Check now".
// Each click also carries the part of the page it was in (place) and the button's own words (label).
const TAP_WHAT = {
  'toggle-menu': 'Family menu', 'pick-family': 'Family in menu', filter: 'Person filter', theme: 'Theme button', 'set-theme': 'Theme',
  refresh: 'Check now', 'refresh-card': 'Check now', 'why-match': 'Best match info', invite: 'Invite', install: 'Install app',
  'alerts-on': 'Turn on alerts', 'alert-test': 'Test alert', 'edit-travellers': 'Edit travellers', 'edit-done': 'Done editing', tt: 'Traveller',
  upload: 'Upload boarding pass', 'remove-flight': 'Remove flight', 'remove-member': 'Remove member', 'make-admin': 'Make admin',
  'unmake-admin': 'Remove admin', 'change-code': 'Change code', 'show-code': 'Show code', 'hide-code': 'Hide code', 'leave-family': 'Leave family',
  'delete-family': 'Delete family', 'i-am': 'This is me', pick: 'Traveller', 'add-fam': 'Family choice', 'scan-fam': 'Family choice',
  'people-fam': 'Family tab', match: 'Passenger match', unmatch: 'Not this passenger', other: 'Also travelling', 'new-from-pass': 'Add passenger from pass',
  'confirm-add': 'Save flight', 'install-later': 'Install prompt: Not now', 'install-done': 'Install prompt: Already installed', 'toggle-person-form': 'Add person', 'remove-person': 'Remove person', 'dev-hide': 'Hide developer options',
  'toggle-src': 'Data source names', 'dev-lock': 'Lock developer options', 'fr24-test': 'Flightradar24 test', 'copy-rules': 'Copy rules', 'reset-keys': 'Reset keys',
};
// Items whose own words matter (a person's name, a family, a theme) carry them: "Person filter (Neha)".
const TAP_WITH_LABEL = new Set(['filter', 'pick-family', 'pick', 'tt', 'add-fam', 'scan-fam', 'people-fam', 'match', 'other', 'i-am', 'set-theme']);
const NAV_WHAT = { 'Flights': 'Flights tab', 'Add flight': 'Add flight (+)', 'People': 'People tab' };
// The visible words of a control, without avatar initials or icons.
function tapLabel(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll('.avatar, svg, .count, .chev').forEach((x) => x.remove());
  return (el.getAttribute('aria-label') || c.innerText || c.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}
const HREF_WHAT = [[/^#\/flight\//, 'Flight'], [/^#\/add/, 'Add flight'], [/^#\/people/, 'People'], [/^#\/settings/, 'Settings'], [/^#\/scan/, 'Scan boarding pass'],
  [/^#\/how/, 'How to use'], [/^#\/create/, 'Create a family'], [/^#\/join/, 'Join a family'], [/^#\/?$/, 'Flights']];
function tapPlace(el) {
  if (el.closest('#nav')) return 'Bottom bar';
  if (el.closest('.leaflet-container')) return 'Map';
  if (el.closest('.bar, .top')) return 'Top bar';
  if (el.dataset.act === 'people-fam') return 'Family tabs';
  const list = el.closest('.plist');
  if (list) { let h = list.previousElementSibling; while (h && !/^H[23]$/.test(h.tagName)) h = h.previousElementSibling; if (h) return h.textContent.replace(/\s*·.*$/, '').trim(); }
  if (el.closest('.live')) return 'Location box';
  if (el.closest('.install-banner')) return 'Install prompt';
  if (el.closest('.explain')) return 'Best match info';
  if (el.closest('.chips')) return 'Person filter';
  if (el.closest('.fam-switch')) return 'Family menu';
  if (el.closest('details.past')) return 'Earlier flights';
  if (el.closest('.card.up')) return 'Upcoming flight card';
  if (el.closest('.card')) { const sec = el.closest('[data-section]'); return `${sec ? sec.dataset.section : 'Flight'} card`; }
  const pick = el.closest('.people-pick');
  if (pick) { const l = pick.parentElement && pick.parentElement.querySelector('.f-label'); return l ? l.textContent.trim() : "Who's travelling"; }
  const panel = el.closest('.panel, section, form');
  const h = panel && panel.querySelector('h3, h2');
  if (h) return h.textContent.trim().slice(0, 40);
  if (el.closest('form')) return 'Form';
  return 'Page';
}
function tapWhat(el) {
  const act = el.dataset.act, href = el.getAttribute('href') || '';
  const label = tapLabel(el).slice(0, 40);
  if (act && TAP_WHAT[act]) return TAP_WITH_LABEL.has(act) && label ? `${TAP_WHAT[act]} (${label})` : TAP_WHAT[act];
  if (el.closest('.leaflet-control-zoom-in')) return 'Zoom in';
  if (el.closest('.leaflet-control-zoom-out')) return 'Zoom out';
  if (el.closest('.leaflet-container')) return 'Map credit';
  if (el.tagName === 'SUMMARY') { const h = (el.querySelector('h2, h3') || el).textContent.trim().replace(/\s*▾$/, ''); return (el.closest('details').open ? 'Close ' : 'Open ') + h; }
  if (/^Back\b/.test(label)) return 'Back';
  if (/^https?:/.test(href)) { try { return 'Link to ' + new URL(href).hostname.replace(/^www\./, ''); } catch { return 'Link'; } }
  if (/[?&]p=/.test(href)) { const b = el.querySelector('b'); const n = b ? (b.childNodes[0] || b).textContent.trim() : label; return `Person (${n})`; }
  const hrefName = (HREF_WHAT.find(([re]) => re.test(href)) || [])[1];
  if (hrefName === 'Flight') { const f = flightOfTap(el); return f.flight ? `Flight card (${f.flight})` : 'Flight card'; }
  if (hrefName && el.closest('#nav')) return NAV_WHAT[hrefName] || hrefName;
  if (hrefName && el.classList.contains('mini-card')) return hrefName;
  return label || hrefName || el.tagName.toLowerCase();
}
function flightOfTap(el) {
  const a = el.closest('a[href^="#/flight/"]') || el.closest('.card')?.querySelector('a[href^="#/flight/"]');
  if (a) {
    const [, , fid, flid] = a.getAttribute('href').split('?')[0].split('/');
    const fl = fam(fid) && fam(fid).doc.flights && fam(fid).doc.flights[flid];
    if (fl) { const c = S.cache[cacheKeyOf(fl.ident, fl.date)]; return flightProps(fl.ident, c && c.data && c.data.origin, c && c.data && c.data.dest); }
  }
  const ck = el.dataset.act === 'refresh-card' && S.cache[el.dataset.id];
  if (ck) return flightProps(ck.ident, ck.data && ck.data.origin, ck.data && ck.data.dest);
  return ph.screen === 'Flight page' && ph.flight ? { flight: ph.flight.flight, airline: ph.flight.airline, route: ph.flight.route } : {};
}
document.addEventListener('click', (e) => {
  if (!PH_ON) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return; // typing fields, and the repeat click a label sends to its box
  const el = e.target.closest('a, button, [data-act], summary');
  if (!el || el.disabled) return;
  try {
    const item = tapWhat(el), place = tapPlace(el), page = ph.screen || 'Page';
    const label = tapLabel(el);
    const extra = el.dataset.act === 'set-theme' || el.dataset.act === 'theme' ? { theme: el.dataset.theme || (S.theme === 'dark' ? 'warm' : 'dark') } : {};
    track(`Click - ${page} - ${item}`, { item, place, label: label || undefined, ...flightOfTap(el), ...extra });
  } catch {}
}, true);

function route() {
  cleanup();
  phIdentify();
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  try {
    if (path === '/how' && !myFamilyIds().length) return (trackScreen('How to use'), renderHow());
    if (!S.db) {
      // First visit: Create / Join (or an invite link) needs the shared database, so connect first.
      if ((path === '/create' || path === '/join') && CONFIG_OK()) {
        connectLive().then(() => route()).catch((e) => {
          S.db = null; S.mode = null; ls.set('ff_mode', null);
          renderWelcome(); toast(e.message, 7000);
        });
        return;
      }
      return (trackScreen('Welcome'), renderWelcome());
    }
    if (path === '/create') return (trackScreen('Create family'), renderCreate());
    if (path === '/join') return (trackScreen('Join family', { via: params.get('k') ? 'invite link with code' : params.get('f') ? 'invite link' : 'typed' }), renderJoin(params.get('f') || '', params.get('k') || ''));
    if (path.startsWith('/whoami/')) return (trackScreen('Pick who you are'), renderWhoAmI(path.split('/')[2]));
    if (path === '/settings') return (trackScreen('Settings'), renderSettings());
    const ids = myFamilyIds();
    if (!ids.length) return (trackScreen('Welcome'), renderWelcome());
    if (ids.some((fid) => !S.fams[fid] || S.fams[fid].doc === undefined)) { $app.innerHTML = '<div class="center"><p class="muted">Loading…</p></div>'; setNav(null); return; }
    if (path.startsWith('/flight/')) return renderDetail(path.split('/')[2], path.split('/')[3]);
    if (path === '/add') return (trackScreen('Add flight'), renderAdd());
    if (path === '/scan') return (trackScreen('Scan boarding pass'), renderScan());
    if (path === '/confirm') return (trackScreen('Confirm boarding pass'), renderConfirm());
    if (path === '/people') return (trackScreen('People'), renderPeople());
    if (params.get('p')) {
      const pid = params.get('p');
      const p = famList().flatMap((f) => peopleOf(f.fid)).find((x) => x.id === pid);
      if (p) S.filter = p.is_guest ? 'guests' : personKey(p);
    }
    trackScreen('Home');
    return renderHome();
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="center"><p>${esc(e.message)}</p><a class="btn" href="#/">Back to flights</a></div>`;
  }
}

// ---------------- Home ----------------
function famSwitcher() {
  const fams = famList();
  if (fams.length <= 1) return `<div class="eyebrow" style="padding-top:12px">${esc(fams[0] ? fams[0].name : '')}</div>`;
  const label = isAllView() ? 'All families' : fam(S.current).name;
  const items = [{ fid: 'all', name: 'All families' }, ...fams].map((f) => `<button class="menu-item" data-act="pick-family" data-id="${f.fid}" aria-pressed="${(isAllView() ? 'all' : S.current) === f.fid}">${esc(f.name)}</button>`).join('');
  return `<div class="fam-switch"><button class="eyebrow fam-btn" data-act="toggle-menu" aria-expanded="${S.menuOpen}">${esc(label)} <span aria-hidden="true">▾</span></button>
    ${S.menuOpen ? `<div class="menu" role="menu">${items}</div>` : ''}</div>`;
}

// "trackers haven't seen it since 18:04 near Bangalore" / "trackers haven't seen it yet"
function estSeenText(v) {
  const p = v.pos;
  if (!p.seenAt) return 'No live update yet, so this is where it should be';
  let near = '';
  if (p.seenPt && v.oPt && distanceKm(p.seenPt, v.oPt) < 60) near = ` near ${esc(v.oCity)}`;
  else if (p.seenPt && v.dPt && distanceKm(p.seenPt, v.dPt) < 60) near = ` near ${esc(v.dCity)}`;
  return `Last updated ${fmt(p.seenAt)} IST${near}, so this is where it should be`;
}

// Shown when the plane was found by route rather than by its flight number.
function whyMatchBox(flight, v) {
  const usual = callsignFor(flight.ident);
  const plane = v.airline ? `the ${esc(v.airline)} plane` : 'the plane';
  return `<div class="explain">
    <div class="explain-h">Why “best match”?</div>
    <p>This plane isn't broadcasting its flight number${usual ? ` (${esc(usual)})` : ''}, so we're showing ${plane} flying this route right now${flight.pos_cs ? ` (<b>${esc(flight.pos_cs)}</b>)` : ''}.</p>
    <p>It's almost always right. Times, delays and gates aren't affected.</p>
  </div>`;
}

function updatedLine(v) {
  const bits = [];
  if (v.pos && v.pos.estimated) bits.push(v.pos.seenAt ? `Estimated position · last seen ${fmt(v.pos.seenAt)}` : 'Estimated position · not seen by trackers yet');
  else if (v.pos && v.pos.at) bits.push(`Position ${ago(v.pos.at)}${v.bestMatch ? ' · best match' : ''}`);
  if (v.checkedAt) bits.push(`times checked ${ago(v.checkedAt)}`);
  if (!bits.length) return '';
  const t = bits.join(' · ');
  return `<div class="updated">${ICON.clock}<span>${esc(t.charAt(0).toUpperCase() + t.slice(1))}</span></div>`;
}

const srcName = (src) => (src === 'fr24' ? 'Flightradar24' : src);

// "1:45" until Check now comes back.
const waitText = (until) => { const s = Math.max(0, Math.ceil((until - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Location box: when the plane's location was last updated, plus a clear "Check now" button.
// page = true on the flight page (adds the "Best match" explainer and fuller wording).
function liveBox(v, { page = false, flight = null } = {}) {
  if (v.loading) return `<div class="live none loading"><div class="live-info"><div class="live-main"><span class="dot" aria-hidden="true"></span>Checking the flight…</div>
    <div class="live-sub">Times and location appear in a moment</div></div></div>`;
  if (v.statusKey === 'cancelled') return '';
  if (v.statusKey === 'landed') {
    const f = v.f, landed = f.act_in;
    const sub = [landed ? `at ${fmt(landed, v.dTz)} ${v.dZ}` : 'Not confirmed yet', f.baggage ? `Belt ${esc(f.baggage)}` : ''].filter(Boolean).join(' · ');
    return `<div class="live landed"><div class="live-info"><div class="live-main"><span class="dot" aria-hidden="true"></span>${landed ? `Landed ${ago(landed)}` : 'Landed (est.)'}</div>
      <div class="live-sub">${sub}</div></div></div>`;
  }
  const p = v.pos;
  let state, main, sub = [];
  if (p && p.estimated) {
    state = 'est'; main = 'Estimated location';
    sub.push(p.byFr24 ? (S.showSrc ? 'Estimated by Flightradar24' : 'Estimated by live tracking') : page ? estSeenText(v) : p.seenAt ? `Last updated ${fmt(p.seenAt)} IST` : 'No live update yet');
  } else if (p && p.at) {
    const mins = minsAgo(p.at);
    state = mins <= 10 ? 'fresh' : 'stale';
    main = `Location updated ${ago(p.at)}`;
    sub.push(`at ${fmt(p.at)} IST${S.showSrc && p.src ? ' · ' + esc(srcName(p.src)) : ''}`);
    if (v.bestMatch) sub.push(page ? `<button class="info-link" data-act="why-match" aria-expanded="${!!S.whyMatch}">Best match <span aria-hidden="true">ⓘ</span></button>` : 'best match');
  } else {
    state = 'none';
    main = v.checkedAt ? `Times checked ${ago(v.checkedAt)}` : 'Not checked yet';
    if (v.checkedAt) sub.push(`at ${fmt(v.checkedAt)} IST`);
    if (page && flight && flight.pos_note && v.statusKey === 'air') sub.push(esc(flight.pos_note));
  }
  if (page && p && v.checkedAt) sub.push(`times checked ${ago(v.checkedAt)}`);
  // Last update = the newest of: the plane's position time, the last location check, the last times check.
  const last = Math.max(...[p && !p.estimated ? p.at : null, v.statusKey === 'air' ? v.posChecked : null, state === 'none' ? v.checkedAt : null]
    .filter(Boolean).map((t) => Date.parse(t)), 0);
  const readyAt = last + 2 * 60000;
  return `<div class="live ${state}">
    <div class="live-info"><div class="live-main"><span class="dot" aria-hidden="true"></span>${esc(main)}</div>
      ${sub.length ? `<div class="live-sub">${sub.join(' · ')}</div>` : ''}</div>
    <button class="check-btn" data-act="${page ? 'refresh' : 'refresh-card'}" data-id="${v.key}" data-ready-at="${readyAt}"${Date.now() < readyAt ? ' hidden' : ''}>${ICON.refresh}<span>Check now</span></button>
    <span class="check-wait" data-wait-until="${readyAt}"${Date.now() < readyAt ? '' : ' hidden'}>Check again in <b>${waitText(readyAt)}</b></span>
  </div>${page && v.bestMatch && S.whyMatch ? whyMatchBox(flight, v) : ''}`;
}

// Punctuality against the timetable: 15 min or more late = late, 5 min or more early = early, else on time.
function punct(sched, actual) {
  if (!sched || !actual) return null;
  const d = Math.round((Date.parse(actual) - Date.parse(sched)) / 60000);
  if (isNaN(d)) return null;
  if (d >= 15) return { kind: 'late', text: `${dur(d)} late` };
  if (d <= -5) return { kind: 'early', text: `${dur(-d)} early` };
  return { kind: 'ontime', text: 'On time' };
}
// "Sched 13:10 · 23 min late" under a time. Departure: a take-off seen by a tracker includes taxiing, so no tag from it.
function timeNote(v, side, long = false) {
  const f = v.f;
  const sched = side === 'dep' ? f.sched_out : f.sched_in;
  const shown = side === 'dep' ? v.dep : v.arr;
  const tz = side === 'dep' ? v.oTz : v.dTz;
  if (!sched || !shown) return '';
  const basis = side === 'dep' ? (f.act_out && !f.act_out_air ? f.act_out : !f.act_out ? f.est_out || f.sched_out : f.est_out)
    : v.statusKey === 'landed' && !f.act_in ? null : shown; // an unconfirmed landing has no real arrival time to judge
  // Not taken off yet and its departure time has passed: it is at least as late as now.
  const waiting = side === 'dep' && !f.act_out && ['ok', 'delayed'].includes(v.statusKey) && basis && Date.now() > Date.parse(basis);
  const p = basis ? punct(sched, waiting ? new Date().toISOString() : basis) : null;
  const parts = [];
  if (fmt(shown, tz) !== fmt(sched, tz)) parts.push(`<span class="sch">${long ? 'Scheduled' : 'Sched'} ${fmt(sched, tz)}</span>`);
  if (side === 'dep' && f.act_out_air && !p) parts.push('<span class="sch">take-off time</span>');
  if (p) parts.push(`<span class="pt ${p.kind}">${p.text}</span>`);
  return parts.join(long ? ' · ' : '');
}

const tagRow = (v) => (v.tags.length ? `<div class="tags">${v.tags.map((t) => `<span class="chg ${t.kind} ${t.isNew ? 'new' : ''}">${t.isNew ? '<i>NEW</i>' : ''}${esc(t.text)}</span>`).join('')}</div>` : '');
const famTag = (v) => (isAllView() ? `<span class="fam-tag">${esc(v.famNames.join(' + '))}</span>` : '');

function todayCard(v) {
  const t = v.travellers.map((p) => `<span class="tchip">${avatar(p, 'sm')}${esc(p.name)}${p.is_guest ? ' · guest' : ''}</span>`).join('');
  const over = v.pos ? `<div class="over" data-over="${v.pos.lat},${v.pos.lon}"${v.pos.estimated ? ' data-est="1"' : ''}>${ICON.pin}<span>Locating…</span></div>` : '';
  const href = `#/flight/${v.fid}/${v.id}`;
  return `<div class="card">
    <div class="h-row"><a class="grow card-link" href="${href}"><div class="code">${esc(v.code)}</div><div class="muted" style="font-size:11px">${v.depKey < todayKey() ? `<span class="date-tag" style="margin-right:6px">${esc(dayLabel(v.depKey))}</span>` : ''}${esc(v.airline)} ${famTag(v)}</div></a>
      <span class="status ${v.cls}">${esc(v.label)}</span></div>
    <a class="card-link" href="${href}">
    ${tagRow(v)}
    ${v.oPt && v.dPt ? `<div class="minimap" data-map="${v.fid}/${v.id}"></div>` : ''}
    ${v.dep ? `<div class="times">
      <div><div class="lbl">${esc(v.o)} · ${esc(v.oCity)}</div><div class="t">${v.depText}<span class="z"> ${v.oZ}</span></div>${v.oTz !== IST ? `<div class="ist">(${v.depIst} IST)</div>` : ''}<div class="tnote">${timeNote(v, 'dep')}</div></div>
      <div class="mid">${esc(v.mid)}</div>
      <div style="text-align:right"><div class="lbl">${esc(v.dCity)} · ${esc(v.d)}</div><div class="t">${v.arrText}<span class="z"> ${v.dZ} ${v.plus}</span></div>${v.dTz !== IST ? `<div class="ist">(${v.arrIst} IST${v.plusIst ? ' ' + v.plusIst : ''})</div>` : ''}<div class="tnote">${timeNote(v, 'arr')}</div></div>
    </div>` : `<div class="small-line" style="font-size:11px;font-weight:700">${esc(v.note)}</div>`}
    ${over}</a>
    ${liveBox(v)}
    <a class="card-link" href="${href}"><div class="travellers">${t}</div></a></div>`;
}

function upcomingCard(v) {
  const names = v.travellers.map((p) => esc(firstName(p))).join(', ');
  return `<a class="card up" href="#/flight/${v.fid}/${v.id}">
    ${routeThumb(v)}
    <div class="grow">
      <div class="h-row" style="justify-content:space-between"><span class="date-tag">${esc(dayLabel(v.depKey))}</span><span class="status ${v.cls}" style="font-size:11px;padding:4px 8px">${esc(v.statusKey === 'pending' ? (v.group === 'past' ? 'Past' : 'Saved') : v.label)}</span></div>
      <div class="route">${v.f.origin ? `${esc(v.o)} → ${esc(v.d)} ` : ''}<small>${esc(v.code)}</small> ${famTag(v)}</div>
      <div style="font-size:11px;font-weight:700">${!v.dep ? esc(v.note) : v.intl ? `${v.depText} ${v.oZ} – ${v.arrText} ${v.dZ} ${v.plus}` : `${v.depText} – ${v.arrText} IST ${v.plus}`}</div>
      ${v.dep && v.intl ? `<div class="ist" style="margin-top:0">(${v.depIst} – ${v.arrIst} IST${v.plusIst ? ' ' + v.plusIst : ''})</div>` : ''}
      ${tagRow(v)}
      <div class="h-row" style="margin-top:8px;gap:4px">${v.travellers.map((p) => avatar(p, 'sm')).join('')}<span class="muted" style="font-size:11px;font-weight:700;margin-left:4px">${names}</span></div>
    </div></a>`;
}

function renderHome() {
  setNav('home');
  document.title = 'Family Flights';
  const fams = viewFams();
  const all = flightRowsIn(fams).map(vm);
  const merged = isAllView() ? mergeDuplicates(all) : all;
  const shown = merged.filter(matchesFilter);
  const sortKey = (v) => v.dep || v.depKey + 'T12';
  const today = shown.filter((v) => v.group === 'today').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const tomorrow = shown.filter((v) => v.group === 'tomorrow').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const upcoming = shown.filter((v) => v.group === 'upcoming').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const past = shown.filter((v) => v.group === 'past').sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  // Person chips: everyone in the families being viewed, each name once.
  const people = fams.flatMap((f) => peopleOf(f.fid));
  const byName = new Map();
  for (const p of people) if (!p.is_guest && !byName.has(personKey(p))) byName.set(personKey(p), { id: personKey(p), name: p.name, color: p.color });
  const hasGuests = people.some((p) => p.is_guest);
  if (S.filter !== 'all' && !(S.filter === 'guests' ? hasGuests : byName.has(S.filter))) S.filter = 'all';
  const named = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const chips = byName.size + (hasGuests ? 1 : 0) > 1 ? [{ id: 'all', name: 'Everyone', color: 'var(--accent)' }, ...named]
    .concat(hasGuests ? [{ id: 'guests', name: 'Guests', color: '#8A6F5A' }] : [])
    .map((c) => `<button class="chip" data-act="filter" data-id="${c.id}" aria-pressed="${String(S.filter) === String(c.id)}"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</button>`).join('') : '';
  const n = (k) => `${k} flight${k === 1 ? '' : 's'}`;
  const noKey = S.mode !== 'demo' && S.config && !dataKeys().length;
  const anyPeople = fams.some((f) => peopleOf(f.fid).length);

  let body;
  if (!anyPeople) body = `<div class="empty" style="margin-top:24px">Start by adding the people in your family.<br><br><a class="btn primary" href="#/people">Add people</a></div>`;
  else if (!merged.length) body = `<div class="empty" style="margin-top:24px">No flights yet.<br><br><a class="btn primary" href="#/add">Add a flight</a></div>`;
  else body = `
      <div class="section-head"><h2 class="section">Today</h2><span class="count">${esc(dayLabel(todayKey()))} · ${n(today.length)}</span></div>
      ${today.length ? `<div class="list" data-section="Today">${today.map(todayCard).join('')}</div>` : `<div class="empty">No one${S.filter === 'all' ? '' : ' in this filter'} is flying today.</div>`}
      <div class="section-head" style="margin-top:28px"><h2 class="section">Tomorrow</h2><span class="count">${esc(dayLabel(addDays(todayKey(), 1)))} · ${n(tomorrow.length)}</span></div>
      ${tomorrow.length ? `<div class="list" data-section="Tomorrow">${tomorrow.map(todayCard).join('')}</div>` : `<div class="empty">No one${S.filter === 'all' ? '' : ' in this filter'} is flying tomorrow.</div>`}
      <div class="section-head" style="margin-top:28px"><h2 class="section">Upcoming</h2><span class="count">${n(upcoming.length)}</span></div>
      ${upcoming.length ? `<div class="list" style="gap:12px">${upcoming.map(upcomingCard).join('')}</div>` : `<div class="empty">No upcoming flights${S.filter === 'all' ? '' : ' for this filter'}.</div>`}
      ${past.length ? `<details class="past" data-past ${S.pastOpen ? 'open' : ''}>
        <summary class="section-head" style="margin-top:28px"><h2 class="section">Earlier flights</h2><span class="count">${n(past.length)}</span><span class="chev" aria-hidden="true">▾</span></summary>
        <div class="list" style="gap:12px;margin-top:10px">${past.map(upcomingCard).join('')}</div></details>` : ''}`;

  $app.innerHTML = `<div class="screen">
    <div class="top" style="padding-bottom:0">
      ${famSwitcher()}
      <div class="h-row">
        <button class="icon-btn" data-act="theme" aria-label="Switch to ${S.theme === 'dark' ? 'warm' : 'dark'} theme">${S.theme === 'dark' ? ICON.sun : ICON.moon}</button>
        <a class="icon-btn" href="#/settings" aria-label="Settings">${ICON.gear}</a>
      </div>
    </div>
    <div class="h-row" style="justify-content:space-between;padding:0 4px">
      <div><h1>Flights</h1><div class="sub">Updated ${fmt(nowIso())} IST</div></div>
      <a class="btn primary pill" href="#/add" style="min-height:40px;font-size:12px;white-space:nowrap;flex:none">${ICON.plus}Add flight</a>
    </div>
    ${noKey ? `<div class="warn-banner" style="margin-top:12px">Flight times aren't set up yet. The app owner needs to add a data key.</div>` : ''}
    ${installBanner()}
    ${chips ? `<div class="chips">${chips}</div>` : ''}
    ${body}
  </div>`;
  mountMaps();
  fillPlaceNames();
}

function mountMaps() {
  $app.querySelectorAll('[data-map]').forEach((el) => {
    const [fid, flid] = el.dataset.map.split('/');
    const f = fam(fid);
    const fl = f && f.doc.flights[flid];
    if (!fl) return;
    const m = drawFlight(el, vm(flightRow(fid, flid, fl)), { interactive: el.dataset.interactive === '1', theme: S.theme });
    if (m) S.maps.push(m);
  });
}

async function fillPlaceNames() {
  const els = [...$app.querySelectorAll('[data-over]')];
  if (!els.length) return;
  try { await loadGeo(); } catch { els.forEach((e) => e.remove()); return; }
  for (const el of els) {
    const [lat, lon] = el.dataset.over.split(',').map(Number);
    const p = describePlace(lat, lon);
    const span = el.querySelector('span');
    let t = p && (el.dataset.long ? p.text : p.short);
    if (t && el.dataset.est) t = 'Probably ' + t.charAt(0).toLowerCase() + t.slice(1);
    if (t && span) span.textContent = t;
  }
}

// ---------------- Flight detail ----------------
function renderDetail(fid, flid) {
  setNav(null);
  const f = fam(fid);
  const raw = f && f.doc.flights[flid];
  if (!raw) { toast('That flight was removed'); return go('#/'); }
  const flight = flightRow(fid, flid, raw);
  const v = vm(flight);
  trackScreen('Flight page', { ...flightProps(raw.ident, flight.origin, flight.dest), status: v.label, opened_from: new URLSearchParams(location.hash.split('?')[1] || '').get('from') || 'app' });
  // Opening the flight marks its change tags as seen on this phone.
  if (v.tags.some((t) => t.isNew)) { S.seen[v.key] = nowIso(); saveSeen(); }
  document.title = `${v.code} · Family Flights`;
  const seenAgo = v.pos && v.pos.at ? minsAgo(v.pos.at) : null;
  const evs = flight.events.map((e) => `<div class="ev ${ALERT_KINDS.includes(e.kind) ? 'hot' : ''}"><i></i><div><b>${esc(e.text)}</b><span>${esc(dayKey(e.at) === todayKey() ? 'Today' : dayLabel(dayKey(e.at)))} ${fmt(e.at)} IST</span></div></div>`).join('');
  const people = peopleOf(fid);
  const travellers = S.editTravellers
    ? `<div class="people-pick">${people.map((p) => `<button class="pick" data-act="tt" data-id="${p.id}" aria-pressed="${v.travellers.some((t) => t.id === p.id)}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>
       <button class="btn small block" data-act="edit-done" style="margin-top:12px">Done</button>`
    : v.travellers.map((p) => `<div class="row">${avatar(p, 'lg')}<div class="grow" style="font-weight:800">${esc(p.name)}${p.is_guest ? ' <span class="tag">GUEST</span>' : ''}</div><span class="muted" style="font-size:11px;font-weight:700">${p.seat ? 'Seat ' + esc(p.seat) : ''}</span></div>`).join('');
  const depLbl = flight.act_out || ['air', 'landed', 'diverted'].includes(v.statusKey) ? 'Departed' : 'Departs', arrLbl = flight.act_in ? 'Landed' : 'Arrives';
  const lateBy = flight.sched_out && v.dep ? Math.round((Date.parse(v.dep) - Date.parse(flight.sched_out)) / 60000) : 0;
  const headline = v.statusKey === 'air' ? (v.mid.includes('lands in') ? 'Lands in ' + v.mid.split('lands in ')[1] : 'Landing now')
    : v.statusKey === 'landed' ? (flight.act_in ? `Landed at ${fmt(flight.act_in, v.dTz)} ${v.dZ}` : 'Landed (not confirmed yet)')
    : v.statusKey === 'cancelled' ? 'This flight was cancelled'
    : v.dep ? (v.mid || `Departs ${dayLabel(v.depKey)}`) : v.note;
  const ch = flight.changes || {};
  const timeChanged = !flight.act_out && lateBy >= 5;
  const depSub = timeChanged ? `<s>${fmt(flight.sched_out, v.oTz)}</s> ${timeNote(v, 'dep', true).replace(/^<span class="sch">Scheduled [0-9:]+<\/span> · /, '')}` : timeNote(v, 'dep', true);
  const gateChanged = ch.gate_out && ch.gate_out.from && ch.gate_out.to === flight.gate_out;
  const gateHtml = flight.gate_out ? (gateChanged ? `Gate <s>${esc(ch.gate_out.from)}</s> <b class="chg-text">${esc(flight.gate_out)}</b>` : 'Gate ' + esc(flight.gate_out)) : '';
  const famLabel = multi() ? ` · ${esc(f.name)}` : '';

  $app.innerHTML = `<div class="screen">
    <div class="bar">
      <a class="icon-btn" href="#/" aria-label="Back to flights">${ICON.back}</a>
      <div class="grow"><div style="font-size:17px;font-weight:var(--heavy)">${esc(v.code)}${v.airline ? ' · ' + esc(v.airline) : ''}</div>
        <div class="muted" style="font-size:11px;font-weight:700">${esc(dayLabel(v.depKey))}${flight.origin ? ` · ${esc(v.oCity)} → ${esc(v.dCity)}` : ''}${famLabel}</div></div>
      <span class="status ${v.cls}">${esc(v.label)}</span>
    </div>
    ${v.tags.length ? `<div class="tags" style="margin:4px 0 10px">${v.tags.map((t) => `<span class="chg ${t.kind}">${esc(t.text)}</span>`).join('')}</div>` : ''}
    ${v.oPt && v.dPt ? `<div class="bigmap" data-map="${fid}/${flid}" data-interactive="1"></div>` : ''}
    ${v.pos && v.pos.estimated ? `<div class="over" data-over="${v.pos.lat},${v.pos.lon}" data-long="1" data-est="1" style="font-size:13px;margin-top:12px">${ICON.pin}<span>Locating…</span></div>
`
    : v.pos ? `<div class="over" data-over="${v.pos.lat},${v.pos.lon}" data-long="1" style="font-size:13px;margin-top:12px">${ICON.pin}<span>Locating…</span></div>` : ''}
    ${liveBox(v, { page: true, flight })}
    <section class="panel">
      <div class="h-row" style="justify-content:space-between;align-items:baseline"><div style="font-size:15px;font-weight:var(--heavy)">${esc(headline)}</div>
        ${v.statusKey === 'air' ? `<div style="font-weight:800;color:var(--accent-text)">${Math.round(v.progress * 100)}%</div>` : ''}</div>
      ${['air', 'landed'].includes(v.statusKey) ? `<div class="progress"><div style="width:${Math.round(v.progress * 100)}%"></div></div>` : ''}
      ${v.dep ? `<div class="grid2">
        <div><div class="k">${depLbl} · ${esc(v.o)}</div><div class="v ${timeChanged ? 'chg-text' : ''}">${v.depText} <span style="font-size:11px" class="muted">${v.oZ}</span></div>
          ${v.oTz !== IST ? `<div class="ist">(${v.depIst} IST)</div>` : ''}
          <div class="muted" style="font-size:11px">${depSub}</div>
          <div style="font-size:11px;font-weight:800;margin-top:6px">${[flight.terminal_out && 'Terminal ' + esc(flight.terminal_out), gateHtml].filter(Boolean).join(' · ')}</div></div>
        <div style="text-align:right"><div class="k">${arrLbl} · ${esc(v.d)}</div><div class="v">${v.arrText} <span style="font-size:11px" class="muted">${v.dZ} ${v.plus}</span></div>
          ${v.dTz !== IST && v.arr ? `<div class="ist">(${v.arrIst} IST${v.plusIst ? ' ' + v.plusIst : ''})</div>` : ''}
          <div class="muted" style="font-size:11px">${timeNote(v, 'arr', true)}</div>
          <div style="font-size:11px;font-weight:800;margin-top:6px">${[flight.terminal_in && 'Terminal ' + esc(flight.terminal_in), flight.baggage && 'Belt ' + esc(flight.baggage)].filter(Boolean).join(' · ')}</div></div>
      </div>` : ''}
      ${v.pos || flight.aircraft ? `<div class="stats">
        ${v.pos && v.pos.alt != null ? `<div class="stat"><div class="k">Altitude</div><b>${Number(v.pos.alt).toLocaleString('en-IN')} ft</b></div>` : ''}
        ${v.pos && v.pos.speed != null ? `<div class="stat"><div class="k">Speed</div><b>${v.pos.speed} km/h</b></div>` : ''}
        ${flight.aircraft ? `<div class="stat"><div class="k">Aircraft</div><b>${esc(flight.aircraft)}${flight.aircraft_reg ? ` · ${esc(flight.aircraft_reg)}` : ''}</b></div>` : ''}</div>` : ''}
    </section>
    <section class="panel"><div class="h-row" style="justify-content:space-between"><h3 style="margin:0">Travelling</h3>${S.editTravellers ? '' : '<button class="btn small" data-act="edit-travellers" style="min-height:34px">Edit</button>'}</div>
      <div style="margin-top:8px">${travellers}</div></section>
    <section class="panel"><h3>Updates</h3><div class="events">${evs || '<span class="muted">No updates yet.</span>'}</div></section>
    <div style="display:flex;gap:10px;margin:16px 0 24px">
      <button class="btn danger grow" data-act="remove-flight" data-fid="${fid}" data-id="${flid}">Remove flight</button>
    </div>
  </div>`;
  mountMaps();
  fillPlaceNames();
}

// ---------------- Add flight ----------------
function famPicker(act, selected) {
  if (!multi()) return '';
  return `<div><div class="f-label">Family</div><div class="people-pick">${famList().map((f) => `<button type="button" class="pick fam" data-act="${act}" data-id="${f.fid}" aria-pressed="${f.fid === selected}">${esc(f.name)}</button>`).join('')}</div></div>`;
}

function defaultFam() {
  const fams = famList();
  if (!isAllView() && fam(S.current)) return S.current;
  const last = ls.get('ff_last_fam');
  return fams.some((f) => f.fid === last) ? last : fams[0].fid;
}

function renderAdd() {
  setNav(null);
  document.title = 'Add flight · Family Flights';
  if (!S.addFam || !fam(S.addFam)) S.addFam = defaultFam();
  const fid = S.addFam;
  const me = myPersonId(fid);
  const pre = S.addPicked || new Set(me && personOf(fid, me) ? [me] : []);
  S.addPicked = pre;
  const picks = peopleOf(fid).map((p) => `<button type="button" class="pick" data-act="pick" data-id="${p.id}" aria-pressed="${pre.has(p.id)}">${avatar(p)}${esc(p.name)}${p.is_guest ? ' · guest' : ''}</button>`).join('');
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Close">${ICON.close}</a><h1>Add a flight</h1></div>
    <form class="stack" id="add-form" style="padding-top:8px" novalidate>
      ${famPicker('add-fam', fid)}
      <div><label class="f" for="fn">Flight number</label>
        <input class="input" id="fn" name="ident" placeholder="e.g. 6E 2134" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase" value="${esc(S.addIdent || '')}" required></div>
      <div><label class="f" for="dt">Date of travel</label>
        <input class="input" id="dt" name="date" type="date" value="${esc(S.addDate || todayKey())}" min="${addDays(todayKey(), -1)}" required></div>
      <div><div class="h-row" style="justify-content:space-between;margin-bottom:8px"><span class="f-label" style="margin:0">Who's travelling?</span><span class="muted" style="font-size:11px;font-weight:800" id="picked-count">${pre.size ? pre.size + ' selected' : 'Pick at least one'}</span></div>
        <div class="people-pick">${picks}<a class="pick add" href="#/people?from=add">${ICON.plus}New person</a></div></div>
      <button class="btn primary block" type="submit" id="add-btn">Add flight</button>
      <div class="muted" style="font-size:11px;font-weight:700;text-align:center;margin-top:-6px">Route and times are filled in automatically, in each airport's local time.</div>
    </form>
    <div style="padding:24px 0">
      <div class="f-label" style="margin-bottom:10px">Already checked in? Use the boarding pass</div>
      <div class="duo">
        <a class="mini-card" href="#/scan"><span class="ic">${ICON.scan}</span><span><b>Scan</b><span>Use camera</span></span></a>
        <button class="mini-card" data-act="upload"><span class="ic">${ICON.image}</span><span><b>Upload</b><span>Screenshot</span></span></button>
      </div>
    </div>
  </div>`;
}

async function addFlight({ fid, ident, date, people, seats = {}, source = 'manual', from = null, to = null }) {
  const id0 = normalizeIdent(ident);
  if (!id0) throw new Error('Type a flight number like 6E 2134 or AI 865');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Pick the date of travel');
  if (!people.length) throw new Error("Pick who's travelling");
  const f = fam(fid);
  ls.set('ff_last_fam', fid);
  const key = cacheKeyOf(id0, date);
  await S.db.ensure(`flightCache/${key}`, { ident: id0, date });
  const existing = Object.entries(f.doc.flights || {}).find(([, x]) => x.ident === id0 && x.date === date);
  if (existing) {
    const [flid, x] = existing;
    await S.db.update(`families/${fid}`, { [`flights.${flid}.people`]: [...new Set([...(x.people || []), ...people])], [`flights.${flid}.seats`]: { ...(x.seats || {}), ...seats } });
    return { fid, id: flid, merged: true };
  }
  const flid = newId(8);
  const me = personOf(fid, myPersonId(fid));
  await S.db.update(`families/${fid}`, {
    [`flights.${flid}`]: {
      ident: id0, date, people, seats, from, to, createdAt: nowIso(),
      events: [{ kind: 'added', text: `Added${me ? ' by ' + firstName(me) : ''}${source === 'scan' ? ' from a boarding pass' : ''}`, at: nowIso() }],
    },
  });
  // Today's flights are looked up straight away by the regular check (see statusDue);
  // the shared cache means a flight another family already tracks costs nothing.
  setTimeout(refreshDue, 600);
  return { fid, id: flid, merged: false };
}

async function submitAdd(form) {
  S.addIdent = form.ident.value.trim(); S.addDate = form.date.value;
  const btn = document.getElementById('add-btn');
  btn.disabled = true; btn.textContent = 'Adding…';
  try {
    const r = await addFlight({ fid: S.addFam, ident: S.addIdent, date: S.addDate, people: [...S.addPicked] });
    S.addIdent = S.addDate = null; S.addPicked = null;
    toast(r.merged ? 'Added to the existing flight' : 'Flight added');
    goFromHome(`#/flight/${r.fid}/${r.id}`);
  } catch (e) {
    toast(e.message);
    btn.disabled = false; btn.textContent = 'Add flight';
  }
}

// ---------------- Boarding pass scan ----------------
function handleBarcode(text) {
  const pass = parseBCBP(text);
  if (!pass) { toast("That barcode isn't a boarding pass. Try again."); return false; }
  if (!S.addFam || !fam(S.addFam)) S.addFam = defaultFam();
  const matched = matchPerson(pass, peopleOf(S.addFam));
  S.scan = { pass, personId: matched ? matched.id : null, others: new Set() };
  go('#/confirm');
  return true;
}

async function renderScan() {
  setNav(null);
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/add" aria-label="Back">${ICON.back}</a><h1>Scan boarding pass</h1></div>
    <div class="scanner"><video muted playsinline></video><div class="frame"></div></div>
    <p class="muted" style="text-align:center;font-weight:700">Hold the barcode inside the box. For a pass on another phone, turn its brightness up.</p>
    <button class="btn block" data-act="upload">Upload a screenshot instead</button>
  </div>`;
  try {
    S.stopCam = await startCamera($app.querySelector('video'), (text) => { if (!handleBarcode(text)) setTimeout(route, 1200); });
  } catch (e) {
    const sc = $app.querySelector('.scanner');
    if (sc) sc.outerHTML = `<div class="warn-banner">Couldn't open the camera (${esc(e.message || 'permission denied')}). Upload a screenshot or photo of the boarding pass instead.</div>`;
  }
}

async function onUpload(file) {
  if (!file) return;
  toast('Reading the barcode…', 10000);
  const text = await decodeImage(file);
  $file.value = '';
  if (!text) return toast("Couldn't find a barcode in that picture. Try a clearer screenshot.", 5000);
  $toast.hidden = true;
  handleBarcode(text);
}

function renderConfirm() {
  setNav(null);
  if (!S.scan) return go('#/add');
  const fid = S.addFam;
  const { pass, personId, others } = S.scan;
  const matched = personOf(fid, personId);
  const A = S.airports;
  const people = peopleOf(fid);
  const legs = pass.legs.map((l) => {
    const o = A[l.from], d = A[l.to];
    return `<div class="panel" style="margin-top:12px">
      <div class="k">From the boarding pass</div>
      <div class="h-row" style="justify-content:space-between;margin-top:10px">
        <div><div class="code" style="font-size:21px">${esc(pretty(l.ident))}</div><div class="muted" style="font-weight:700;font-size:12px">${esc(dayLabel(l.date))}</div></div>
        <div style="text-align:right"><div style="font-size:19px;font-weight:var(--heavy)">${esc(l.from)} → ${esc(l.to)}</div>
          <div class="muted" style="font-weight:700;font-size:12px">${l.seat ? 'Seat ' + esc(l.seat) + ' · ' : ''}PNR ${esc(l.pnr)}</div></div>
      </div>
      <div class="muted" style="font-size:11px;margin-top:8px">${esc((o && o[1]) || l.from)} → ${esc((d && d[1]) || l.to)}. Times are looked up live after you add it.</div>
    </div>`;
  }).join('');
  const who = matched
    ? `<div class="row">${avatar(matched, 'lg')}<div class="grow"><b style="font-size:14px">${esc(matched.name)}</b><div class="muted" style="font-size:11px;font-weight:700">Matched from “${esc(pass.rawName)}”</div></div>
        <button class="btn small" data-act="unmatch">Change</button></div>`
    : `<div style="font-weight:800;margin-bottom:8px">Who is ${esc(pass.fullName || pass.rawName)}?</div>
       <div class="people-pick">${people.map((p) => `<button class="pick" data-act="match" data-id="${p.id}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>
       <div class="duo" style="margin-top:12px"><button class="btn small" data-act="new-from-pass" data-guest="0">Add ${esc(pass.firstName || 'them')} to family</button>
         <button class="btn small" data-act="new-from-pass" data-guest="1">Add as guest</button></div>`;
  const rest = people.filter((p) => p.id !== personId);
  const total = (matched ? 1 : 0) + others.size;
  const firstOther = personOf(fid, [...others][0]);
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/add" aria-label="Back">${ICON.back}</a><h1>Check and confirm</h1></div>
    <div class="ok-banner"><span class="avatar" style="background:var(--ok-fg);color:var(--card)">${ICON.check}</span><div>Boarding pass read${pass.legs.length > 1 ? ` · ${pass.legs.length} flights` : ''}</div></div>
    ${multi() ? `<div style="margin-top:12px">${famPicker('scan-fam', fid)}</div>` : ''}
    ${legs}
    <section class="panel"><div class="k" style="margin-bottom:10px">Passenger on the pass</div>${who}
      ${rest.length ? `<div style="height:1px;background:var(--line);margin:14px 0"></div><div style="font-weight:900;font-size:12px">Anyone else on this flight?</div>
      <div class="people-pick" style="margin-top:10px">${rest.map((p) => `<button class="pick" data-act="other" data-id="${p.id}" aria-pressed="${others.has(p.id)}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>` : ''}
    </section>
    <div class="stack" style="margin:16px 0 24px;gap:10px">
      <button class="btn primary block" data-act="confirm-add" ${total ? '' : 'disabled'}>Add flight${total ? ` for ${total === 1 ? esc(firstName(matched || firstOther)) : total + ' people'}` : ''}</button>
      <button class="btn block" data-act="confirm-add" data-again="1" ${total ? '' : 'disabled'}>Add and scan another pass</button>
      <a class="btn block" href="#/add" style="border:0;background:transparent">Something's wrong? Enter manually</a>
    </div>
  </div>`;
}

async function confirmAdd(again) {
  const { pass, personId, others } = S.scan;
  const people = [personId, ...others].filter(Boolean);
  if (!people.length) return toast('Choose who this boarding pass belongs to');
  let first = null;
  try {
    for (const l of pass.legs) {
      const seats = personId && l.seat ? { [personId]: l.seat } : {};
      const r = await addFlight({ fid: S.addFam, ident: l.ident, date: l.date, people, seats, source: 'scan', from: l.from, to: l.to });
      first = first || r;
    }
    S.scan = null;
    if (again) { toast('Added. Scan the next pass.'); go('#/scan', { replace: true }); } else goFromHome(`#/flight/${first.fid}/${first.id}`);
  } catch (e) { toast(e.message); }
}

// ---------------- People ----------------
function personLine(fid, p) {
  const vs = flightRowsIn([fam(fid)]).map(vm).filter((v) => v.travellers.some((t) => t.id === p.id) && v.group !== 'past');
  const air = vs.find((v) => v.statusKey === 'air');
  if (air) return `<span class="s" style="color:var(--air-fg)">Flying now · ${esc(air.code)} to ${esc(air.dCity)}</span>`;
  const next = vs.filter((v) => !['landed', 'cancelled'].includes(v.statusKey)).sort((a, b) => (a.dep || a.depKey).localeCompare(b.dep || b.depKey))[0];
  if (!next) return `<span class="s">No upcoming flights</span>`;
  const when = next.depKey === todayKey() && next.dep ? `Today ${next.depText} ${next.oZ}` : dayLabel(next.depKey);
  const warn = next.statusKey === 'delayed' ? ' · delayed' : '';
  const r = next.f.origin ? ` · ${esc(next.o)} → ${esc(next.d)}` : ` · ${esc(next.code)}`;
  return `<span class="s" style="${warn ? 'color:var(--warn-fg)' : ''}">${p.is_guest ? 'Arriving' : 'Next'}: ${esc(when)}${r}${warn}</span>`;
}

function memberName(fid, uid, m) {
  const p = m && m.personId ? personOf(fid, m.personId) : null;
  return p ? p.name : 'New member';
}

function renderPeople() {
  setNav('people');
  document.title = 'People · Family Flights';
  const fams = famList();
  if (!S.peopleFam || !fam(S.peopleFam)) S.peopleFam = !isAllView() && fam(S.current) ? S.current : fams[0].fid;
  const f = fam(S.peopleFam);
  const fid = f.fid;
  const people = peopleOf(fid);
  const fromAdd = location.hash.includes('from=add');
  if (fromAdd && S.addFam && fam(S.addFam)) S.peopleFam = S.addFam;
  const showForm = S.showPersonForm || !people.length || fromAdd;
  const fam1 = people.filter((p) => !p.is_guest), guests = people.filter((p) => p.is_guest);
  const row = (p) => `<div class="prow"><a href="#/?p=${p.id}" data-fam="${fid}">${avatar(p, 'lg')}<span class="grow"><b>${esc(p.name)}${p.is_guest ? ' <span class="tag">GUEST</span>' : ''}</b>${personLine(fid, p)}</span></a>
    <button class="icon-btn" style="border:0;background:transparent" data-act="remove-person" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">${ICON.x}</button></div>`;
  const admins = f.doc.admins || [];
  const memberRows = Object.entries(f.members).sort((a, b) => memberName(fid, a[0], a[1]).localeCompare(memberName(fid, b[0], b[1]), undefined, { sensitivity: 'base' })).map(([uid, m]) => {
    const isAdm = admins.includes(uid), isMe = uid === S.uid;
    const actions = f.isAdmin && !isMe
      ? `<div class="h-row" style="gap:6px">${isAdm ? `<button class="btn small mini" data-act="unmake-admin" data-id="${uid}">Remove admin</button>` : `<button class="btn small mini" data-act="make-admin" data-id="${uid}">Make admin</button>`}
         <button class="btn small mini danger" data-act="remove-member" data-id="${uid}">Remove</button></div>`
      : '';
    return `<div class="prow"><span class="grow"><b>${esc(memberName(fid, uid, m))}${isMe ? ' (you)' : ''} ${isAdm ? '<span class="tag">ADMIN</span>' : ''}</b>
      <span class="s">Joined ${esc(m.joinedAt ? dayLabel(dayKey(m.joinedAt)) : '')}</span></span>${actions}</div>`;
  }).join('');
  $app.innerHTML = `<div class="screen">
    <div class="top" style="align-items:flex-end"><div><div class="eyebrow">${esc(f.name)}</div><h1>People</h1></div>
      ${people.length ? `<button class="btn ${showForm ? '' : 'primary'} pill" data-act="toggle-person-form" style="min-height:40px;font-size:12px">${showForm ? 'Close' : ICON.plus + 'Add person'}</button>` : ''}</div>
    ${multi() ? `<div class="chips" style="padding-top:0">${fams.map((x) => `<button class="chip" data-act="people-fam" data-id="${x.fid}" aria-pressed="${x.fid === fid}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    ${showForm ? `<form class="panel stack" id="person-form" style="border:2px solid var(--accent);gap:14px" novalidate>
      <div style="font-size:15px;font-weight:var(--heavy)">${people.length ? 'New person' : 'Add your family'}${multi() ? ` · ${esc(f.name)}` : ''}</div>
      <div><label class="f" for="nm">Name</label><input class="input" id="nm" name="name" autocomplete="off" required></div>
      <div class="duo"><button class="btn primary" type="submit" name="guest" value="0" style="font-size:13px;min-height:42px">Add to family</button>
        <button class="btn" type="submit" name="guest" value="1" style="border:2px solid var(--accent);color:var(--accent-text);min-height:42px">Add as guest</button></div>
      <div class="muted" style="font-size:11px;font-weight:700;margin-top:-4px">A colour is picked automatically. Guests are visitors you want to track.</div>
    </form>` : ''}
    ${fam1.length ? `<h2 class="muted" style="font-size:14px;margin:20px 4px 10px">Family · ${fam1.length}</h2><div class="plist">${fam1.map(row).join('')}</div>` : ''}
    ${guests.length ? `<h2 class="muted" style="font-size:14px;margin:20px 4px 10px">Guests · ${guests.length}</h2><div class="plist guests">${guests.map(row).join('')}</div>` : ''}
    ${fromAdd && people.length ? `<a class="btn block" href="#/add" style="margin-top:16px">Back to adding the flight</a>` : ''}
    <h2 class="muted" style="font-size:14px;margin:24px 4px 4px">Members · ${Object.keys(f.members).length}</h2>
    <div class="muted" style="font-size:11px;margin:0 4px 10px">Phones that have joined ${esc(f.name)}.${f.isAdmin ? ' As an admin you can remove members or make them admins.' : ''}</div>
    <div class="plist">${memberRows || '<div class="prow"><span class="s">Nobody else yet.</span></div>'}</div>
    <button class="btn block" data-act="invite" style="margin-top:12px">Invite to ${esc(f.name)}</button>
    <div class="duo" style="margin:12px 0 24px"><a class="btn" href="#/join">Join a family</a><a class="btn" href="#/create">Create a family</a></div>
  </div>`;
  const nm = document.getElementById('nm');
  if (nm && (fromAdd || S.showPersonForm)) nm.focus();
}

async function addPerson(fid, name, guest) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!clean) throw new Error('Type a name first');
  const n = peopleOf(fid).filter((p) => !!p.is_guest === !!guest).length;
  const id = newId(6);
  await S.db.update(`families/${fid}`, { [`people.${id}`]: { name: clean, guest: !!guest, color: guest ? GUEST_COLORS[n % GUEST_COLORS.length] : PALETTE[n % PALETTE.length], createdAt: nowIso() } });
  return { id, name: clean };
}

async function submitPerson(form, guest) {
  try {
    const fromAdd = location.hash.includes('from=add');
    const fid = fromAdd && S.addFam ? S.addFam : S.peopleFam;
    const p = await addPerson(fid, form.name.value, guest);
    if (fromAdd) { (S.addPicked ||= new Set()).add(p.id); toast(`${p.name} added`); return go('#/add'); }
    toast(`${p.name} added${guest ? ' as a guest' : ''}`);
    form.name.value = '';
  } catch (e) { toast(e.message); }
}

// ---------------- Settings ----------------
function renderSettings() {
  setNav(null);
  if (!S.db) return go('#/');
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const alerts = perm === 'unsupported' ? '<div class="muted">This browser can\'t show alerts.</div>'
    : isIOS && !standalone ? '<div class="warn-banner">On iPhone, first tap Share → <b>Add to Home Screen</b>, open the app from there, then turn alerts on here.</div>'
    : perm === 'granted' ? '<div style="font-weight:800;color:var(--ok-fg)">Alerts are on for this phone</div><button class="btn small block" data-act="alert-test" style="margin-top:10px">Show a test alert</button>'
    : perm === 'denied' ? '<div class="muted">Alerts are blocked. Allow notifications for this site in your browser settings.</div>'
    : '<button class="btn primary block" data-act="alerts-on">Turn on alerts</button>';
  const install = standalone ? '' : `<section class="panel"><h3>Install the app</h3>${
    S.installPrompt ? '<button class="btn primary block" data-act="install">Install Family Flights</button>'
    : isIOS ? '<div class="muted" style="font-size:13px">In Safari, tap Share → <b>Add to Home Screen</b>.</div>'
    : '<div class="muted" style="font-size:13px">Open your browser menu (⋮) and tap <b>Install app</b> or <b>Add to Home screen</b>.</div>'}
    <div class="muted" style="font-size:11px;margin-top:8px">It opens full screen like a normal app, and alerts work better.</div></section>`;
  const famRows = famList().map((f) => {
    const code = S.codes[f.fid];
    return `<div class="fam-row">
      <div class="h-row" style="justify-content:space-between"><div><b>${esc(f.name)}</b> ${f.isAdmin ? '<span class="tag">ADMIN</span>' : ''}
        <div class="muted" style="font-size:11px">${Object.keys(f.members).length} member${Object.keys(f.members).length === 1 ? '' : 's'} · ${peopleOf(f.fid).length} people</div></div></div>
      ${f.isAdmin ? `<div class="code-row"><span class="muted" style="font-size:12px;font-weight:700">Family code</span>
          <span class="mono code-val">${code ? esc(code) : '••••'}</span>
          <button class="btn small mini" data-act="${code ? 'hide-code' : 'show-code'}" data-id="${f.fid}">${code ? 'Hide' : 'Show'}</button>
          <button class="btn small mini" data-act="change-code" data-id="${f.fid}">Change</button></div>` : ''}
      <div class="h-row" style="gap:8px;margin-top:10px">
        <button class="btn small mini" data-act="invite" data-id="${f.fid}">Invite</button>
        <button class="btn small mini" data-act="leave-family" data-id="${f.fid}">Leave</button>
        ${f.isAdmin ? `<button class="btn small mini danger" data-act="delete-family" data-id="${f.fid}">Delete family</button>` : ''}
      </div></div>`;
  }).join('');
  const m = monthKey();
  const usedRow = (i) => (((S.usage || {})[m] || {})['k' + i] || 0);
  const ex = ((S.config && S.config.exhausted) || {})[m] || {};
  const keys = (S.config && S.config.keys) || [];
  const dev = !S.devShown ? '' : S.devUnlocked
    ? `<form class="panel stack" id="keys-form" style="gap:12px" novalidate><h3 style="margin:0">Developer options</h3>
        <div class="muted" style="font-size:11px;margin-top:-6px">Aviationstack keys, tried in order. If one is used up or stops working, the next is used. Shared by every family.</div>
        ${[0, 1, 2].map((i) => `<div><label class="f" for="key${i}">${i === 0 ? 'Main key' : 'Backup key ' + i}</label>
          <input class="input" id="key${i}" name="key${i}" value="${esc((keys[i] && keys[i].key) || '')}" autocomplete="off" spellcheck="false" style="font-size:13px">
          ${keys[i] && keys[i].key ? `<div class="muted" style="font-size:11px;margin-top:4px">${usedRow(i)} of ${AVS_CAP} used this month${ex[i] ? ' · <b style="color:var(--bad-fg)">used up / not working, skipped until next month</b>' : ''}</div>` : ''}</div>`).join('')}
        <div><label class="f" for="fr24url">Flightradar24 relay address</label>
          <input class="input" id="fr24url" name="fr24url" value="${esc((S.config && S.config.fr24Url) || '')}" placeholder="https://….workers.dev" autocomplete="off" spellcheck="false" inputmode="url" style="font-size:13px">
          <div class="muted" style="font-size:11px;margin-top:4px">${S.config && S.config.fr24Url
            ? `${Number((((S.usage || {})[m] || {}).fr24) || 0).toLocaleString('en-IN')} of ${FR24_CAP.toLocaleString('en-IN')} credits used this month${((S.config.fr24Off || {})[m]) ? ` · <b style="color:var(--bad-fg)">paused until next month (${((S.config.fr24Off || {})[m]) === 402 ? 'out of credits' : 'key rejected'})</b>` : ''}`
            : 'Optional. Live positions from Flightradar24, used before the free networks.'}</div></div>
        ${S.config && S.config.fr24Url ? `<div class="h-row" style="gap:8px"><input class="input grow" id="fr24test" placeholder="Flight number to test, e.g. 6E747" autocomplete="off" style="font-size:13px">
          <button type="button" class="btn small" data-act="fr24-test">Test</button></div>
          ${S.fr24Test ? `<pre class="mono" style="white-space:pre-wrap;font-size:10px;max-height:260px;overflow:auto;margin:0">${esc(S.fr24Test)}</pre>` : ''}` : ''}
        <button class="btn primary block" type="submit">Save keys</button>
        ${Object.keys(ex).length ? '<button type="button" class="btn small block" data-act="reset-keys">Try skipped keys again</button>' : ''}
        <details><summary class="muted" style="font-weight:800;cursor:pointer">Firestore rules (for setup)</summary>
          <pre class="mono" style="white-space:pre-wrap;font-size:10px">${esc(FIRESTORE_RULES)}</pre><button type="button" class="btn small" data-act="copy-rules">Copy rules</button></details>
        <div><button type="button" class="btn small block" data-act="toggle-src" aria-pressed="${S.showSrc}">Show data source names: <b>${S.showSrc ? 'On' : 'Off'}</b></button>
          <div class="muted" style="font-size:11px;margin-top:4px">Adds Flightradar24, adsb.fi and so on to the location line. This phone only.</div></div>
        <button type="button" class="btn small block" data-act="dev-lock">Lock developer options</button>
        <button type="button" class="btn small block" data-act="dev-hide">Hide developer options</button>
      </form>`
    : `<form class="panel" id="dev-form" novalidate><h3>Developer options</h3>
        <div class="h-row"><input class="input grow" name="pw" type="password" inputmode="numeric" placeholder="Password" autocomplete="off"><button class="btn" type="submit">Open</button></div>
        <button type="button" class="btn small block" data-act="dev-hide" style="margin-top:10px">Hide developer options</button></form>`;
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>Settings</h1></div>
    <section class="panel"><h3>Theme</h3><div class="seg">
      <button data-act="set-theme" data-theme="warm" aria-pressed="${S.theme === 'warm'}">Warm</button>
      <button data-act="set-theme" data-theme="dark" aria-pressed="${S.theme === 'dark'}">Dark flight board</button></div></section>
    ${install}
    <section class="panel"><h3>Alerts</h3>${alerts}
      <div class="muted" style="font-size:11px;margin-top:8px">Alerts arrive while the app is open or in the background on this phone.</div></section>
    ${famList().length ? `<section class="panel"><h3>Your families</h3>${famRows}</section>` : ''}
    <div class="duo" style="margin-top:12px"><a class="btn" href="#/join">Join a family</a><a class="btn" href="#/create">Create a family</a></div>
    ${dev}
    <div style="height:24px"></div>
  </div>`;
}

// ---------------- Welcome, create, join ----------------
const CONFIG_OK = () => !!(window.FF_CONFIG && window.FF_CONFIG.firebase && window.FF_CONFIG.firebase.apiKey);

// Install prompt shown on Home and Welcome until the app is installed (or "Not now" for 3 days).
function installBanner() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const later = Number(ls.get('ff_install_later') || 0);
  // Already installed: Android Chrome can tell (S.appInstalled); iPhone can't, so its banner has "Already installed".
  if (standalone || S.appInstalled || ls.get('ff_install_done') === '1' || Date.now() < later) return '';
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const how = S.installPrompt ? '' : isIOS
    ? `Tap <b>Share</b> <span class="ib-ico" aria-hidden="true">${ICON.share}</span> then <b>Add to Home Screen</b>.`
    : `Open the browser menu <b>⋮</b> and tap <b>Install app</b> or <b>Add to Home screen</b>.`;
  return `<div class="install-banner">
    <img src="icon-192.png" alt="" class="ib-icon">
    <div class="grow"><div class="ib-title">Install Family Flights</div>
      <div class="ib-sub">${how || 'Opens full screen like an app, and alerts work better.'}</div>
      ${isIOS ? '<button class="ib-link" data-act="install-done">Already installed</button>' : ''}</div>
    ${S.installPrompt ? '<button class="btn primary small" data-act="install">Install</button>' : ''}
    <button class="ib-close" data-act="install-later" aria-label="Not now">×</button>
  </div>`;
}

function renderWelcome() {
  setNav(null);
  $app.innerHTML = `<div class="center">
    <div style="text-align:center"><h1 style="font-size:30px">Family Flights</h1>
      <p class="muted" style="font-weight:700">Track everyone's flights in one place.</p></div>
    ${CONFIG_OK() ? `<a class="btn primary block" href="#/create" data-act="go-live">Create a family</a>
    <a class="btn block" href="#/join" data-act="go-live">Join a family</a>` : `<div class="warn-banner">This copy of the app isn't connected to a database yet. The app owner needs to fill in <b>config.js</b> (see the setup guide).</div>`}
    <a class="how-link" href="#/how">How to use</a>
    ${installBanner()}
  </div>`;
}

function renderHow() {
  setNav(null);
  const step = (n, h, t) => `<div class="how-step"><div class="how-n">${n}</div><div><div class="how-h">${h}</div><div class="how-t">${t}</div></div></div>`;
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>How to use</h1></div>
    <div class="panel stack" style="gap:16px">
      ${step(1, 'Create or join a family', 'One person creates the family and picks a 4-digit code. Others join with the family name and code, or just tap the invite link.')}
      ${step(2, 'Add a flight', 'Tap <b>+</b>, type the flight number and date, or scan the boarding pass. Choose who is flying.')}
      ${step(3, 'Follow it', 'Everyone in the family sees times, gates, delays and the plane on the map. Open the app to see where it is now.')}
      ${step(4, 'Turn on alerts', 'In Settings, allow alerts for delays, gate changes, take-off and landing.')}
    </div>
    <p class="muted" style="font-size:12px;text-align:center;margin-top:14px">Times are in each airport's local time, with India time (IST) underneath for airports abroad.</p>
  </div>`;
}

function renderCreate() {
  setNav(null);
  if (!S.db) return connectLive().then(() => route()).catch((e) => toast(e.message, 6000));
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>Create a family</h1></div>
    <form class="stack" id="create-form" novalidate>
      <div><label class="f" for="cf-name">Family name</label><input class="input" id="cf-name" name="name" autocomplete="off" maxlength="40" required>
        <div class="muted" style="font-size:11px;margin-top:4px">Must be unique. Others type this name to join.</div></div>
      <div><label class="f" for="cf-code">4-digit family code</label><input class="input mono" id="cf-code" name="code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required style="letter-spacing:.4em">
        <div class="muted" style="font-size:11px;margin-top:4px">Needed to join. Only admins can see or change it later.</div></div>
      <div><label class="f" for="cf-me">Your name</label><input class="input" id="cf-me" name="me" autocomplete="off" maxlength="40" required></div>
      <button class="btn primary block" type="submit">Create family</button>
    </form></div>`;
}

function renderJoin(prefill, linkCode = '') {
  setNav(null);
  if (!S.db) return connectLive().then(() => route()).catch((e) => toast(e.message, 6000));
  // An invite link for a family this phone is already in: just go home (wait for this phone's families to load first).
  if (prefill && myFamilyIds().some((fid) => !S.fams[fid] || S.fams[fid].doc === undefined)) {
    $app.innerHTML = '<div class="center"><p class="muted">Loading…</p></div>';
    clearTimeout(renderJoin.t); renderJoin.t = setTimeout(route, 400); return;
  }
  const already = prefill && famList().find((f) => f.name.trim().toLowerCase() === prefill.trim().toLowerCase());
  if (already) { toast(`You're already in ${already.name}`); return goHome(); }
  if (/^\d{4}$/.test(linkCode) && prefill) {
    // Opened from an invite link that carries the code: one tap to join.
    $app.innerHTML = `<div class="screen">
      <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>Join a family</h1></div>
      <form class="stack" id="join-form" data-invite="1" novalidate>
        <div class="panel" style="text-align:center"><div class="muted" style="font-weight:700">You're invited to</div>
          <div style="font-size:20px;font-weight:var(--heavy);margin-top:4px">${esc(prefill)}</div></div>
        <input type="hidden" name="name" value="${esc(prefill)}"><input type="hidden" name="code" value="${esc(linkCode)}">
        <button class="btn primary block" type="submit">Join ${esc(prefill)}</button>
      </form></div>`;
    return;
  }
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>Join a family</h1></div>
    <form class="stack" id="join-form" novalidate>
      <div><label class="f" for="jf-name">Family name</label><input class="input" id="jf-name" name="name" value="${esc(prefill)}" autocomplete="off" required></div>
      <div><label class="f" for="jf-code">4-digit family code</label><input class="input mono" id="jf-code" name="code" inputmode="numeric" maxlength="4" autocomplete="off" required style="letter-spacing:.4em">
        <div class="muted" style="font-size:11px;margin-top:4px">Ask the family's admin for the code.</div></div>
      <button class="btn primary block" type="submit">Join</button>
    </form></div>`;
  const first = document.getElementById(prefill ? 'jf-code' : 'jf-name');
  if (first) first.focus();
}

function renderWhoAmI(fid) {
  setNav(null);
  const f = fam(fid);
  if (!f) { $app.innerHTML = '<div class="center"><p class="muted">Loading…</p></div>'; return; }
  const taken = new Set(Object.entries(f.members).filter(([uid]) => uid !== S.uid).map(([, m]) => m.personId));
  const people = peopleOf(fid).filter((p) => !p.is_guest && !taken.has(p.id));
  $app.innerHTML = `<div class="screen"><div class="center" style="min-height:70vh">
    <div><div class="eyebrow">${esc(f.name)}</div><h1>Who are you?</h1><p class="muted" style="font-weight:700">So your flights and name show up right.</p></div>
    ${people.length ? `<div class="people-pick">${people.map((p) => `<button class="pick" data-act="i-am" data-fid="${fid}" data-id="${p.id}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>` : ''}
    <form class="stack" id="iam-form" data-fid="${fid}" novalidate style="gap:10px">
      <label class="f" for="iam-name">${people.length ? "Not listed? Add yourself" : 'Your name'}</label>
      <div class="h-row"><input class="input grow" id="iam-name" name="name" autocomplete="off" maxlength="40"><button class="btn primary" type="submit">Add me</button></div>
    </form>
    <a class="btn" href="#/" style="border:0;background:transparent">Skip for now</a></div></div>`;
}

async function createFamily(form) {
  const name = form.name.value.trim().replace(/\s+/g, ' ');
  const code = form.code.value.trim();
  const me = form.me.value.trim().replace(/\s+/g, ' ');
  if (name.length < 3 || !slugify(name)) return toast('Family name needs at least 3 letters or numbers');
  if (!/^\d{4}$/.test(code)) return toast('The code must be exactly 4 digits');
  if (!me) return toast('Type your name');
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = 'Creating…';
  try {
    if (await S.db.findFamily(name)) throw new AppError('name-taken', `The name "${name}" is already taken. Try another.`);
    const pid = newId(6);
    const fid = await S.db.createFamily({ name, code, people: { [pid]: { name: me, guest: false, color: PALETTE[0], createdAt: nowIso() } } });
    setMyFamilyIds([...myFamilyIds(), fid]);
    S.current = fid; ls.set('ff_current', fid); S.peopleFam = fid; S.showPersonForm = true;
    watchFamily(fid);
    toast(`${name} created. Share the name and code with your family.`, 6000);
    go('#/people');
  } catch (e) {
    toast(e.message, 6000);
    btn.disabled = false; btn.textContent = 'Create family';
  }
}

async function joinFamily(form) {
  const name = form.name.value.trim();
  const code = form.code.value.trim();
  if (!name) return toast("Type the family's name");
  if (!/^\d{4}$/.test(code)) return toast('The code is 4 digits');
  // Slow down guessing: after 5 wrong codes, wait 30 s, doubling each time (kept on this phone).
  const tries = ls.json('ff_join_tries', { n: 0, until: 0 });
  if (Date.now() < tries.until) return toast(`Too many wrong codes. Try again in ${Math.ceil((tries.until - Date.now()) / 1000)} s.`, 4000);
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = 'Joining…';
  try {
    const found = await S.db.findFamily(name);
    if (!found) throw new AppError('not-found', `No family called "${name}". Check the spelling.`);
    if (myFamilyIds().includes(found.familyId) && S.fams[found.familyId] && S.fams[found.familyId].doc) { toast(`You're already in ${found.name}`); return go('#/'); }
    await S.db.joinFamily(found.familyId, code);
    ls.set('ff_join_tries', null);
    setMyFamilyIds([...myFamilyIds(), found.familyId]);
    S.current = found.familyId; ls.set('ff_current', found.familyId); S.peopleFam = found.familyId;
    watchFamily(found.familyId);
    toast(`Welcome to ${found.name}`);
    go(`#/whoami/${found.familyId}`);
  } catch (e) {
    if (e.code === 'wrong-code') {
      const n = tries.n + 1;
      ls.set('ff_join_tries', JSON.stringify({ n, until: n >= 5 ? Date.now() + 30000 * 2 ** (n - 5) : 0 }));
    }
    if (e.code === 'wrong-code' && form.dataset.invite) {
      // The code was changed after this link was sent.
      renderJoin(form.name.value, '');
      return toast('This invite link has expired. Ask for a new link, or enter the family code.', 7000);
    }
    toast(e.message, 5000);
    btn.disabled = false; btn.textContent = 'Join';
  }
}

async function leaveFamily(fid) {
  const f = fam(fid);
  const others = Object.keys(f.members).filter((u) => u !== S.uid);
  const otherAdmins = (f.doc.admins || []).filter((u) => u !== S.uid);
  if (f.isAdmin && !otherAdmins.length && others.length) return toast('Make someone else an admin first (People → Members), then leave.', 6000);
  if (!others.length) {
    if (!confirm(`You're the only member of ${f.name}. Leaving will delete the family and all its flights. Continue?`)) return;
    return deleteFamily(fid, true);
  }
  if (!confirm(`Leave ${f.name}? You can rejoin later with the name and code.`)) return;
  if (f.isAdmin) await S.db.update(`families/${fid}`, { admins: otherAdmins });
  await S.db.removeMember(fid, S.uid);
  stopFamily(fid);
  setMyFamilyIds(myFamilyIds().filter((x) => x !== fid));
  if (S.current === fid) { S.current = 'all'; ls.set('ff_current', 'all'); }
  toast(`You left ${f.name}`);
  go('#/');
}

async function deleteFamily(fid, skipConfirm) {
  const f = fam(fid);
  if (!skipConfirm && !confirm(`Delete ${f.name} for everyone? All its people and flights will be removed. This can't be undone.`)) return;
  await S.db.deleteFamily(fid, f.slug, Object.keys(f.members));
  stopFamily(fid);
  setMyFamilyIds(myFamilyIds().filter((x) => x !== fid));
  if (S.current === fid) { S.current = 'all'; ls.set('ff_current', 'all'); }
  toast(`${f.name} was deleted`);
  go('#/');
}

async function invite(fid) {
  const f = fam(fid);
  // The invite carries the plain website link plus the family name and code. The person opens the site,
  // installs it if they like, then taps "Join a family" and types the two details. (Joining inside the
  // installed app matters on iPhone, where the Home Screen app is separate from Safari.)
  // Only admins can read the code; anyone else's invite says to ask an admin.
  let code = null;
  if (f.isAdmin) { try { code = S.codes[fid] || await S.db.getCode(fid); } catch { /* invite without it */ } }
  const site = `${location.origin}${location.pathname}`;
  const text = `Join our family on Family Flights to see everyone's flights.\n\n`
    + `1. Open ${site}\n2. Install it when it asks (recommended)\n3. Tap "Join a family" and enter:\n`
    + `Family name: ${f.name}\nFamily code: ${code || 'ask the family admin'}`;
  if (navigator.share) return navigator.share({ title: 'Family Flights', text }).catch(() => {});
  await navigator.clipboard.writeText(text);
  toast('Invite copied. Paste it in WhatsApp.');
}

function setTheme(t) {
  S.theme = t;
  document.documentElement.dataset.theme = t;
  ls.set('ff_theme', t);
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#05070D' : '#FFF7EE';
  route();
}

// ---------------- events ----------------
document.addEventListener('click', async (e) => {
  if (S.menuOpen && !e.target.closest('.fam-switch')) { S.menuOpen = false; route(); }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'A') return;
  e.preventDefault();
  try {
    switch (act) {
      case 'toggle-menu': S.menuOpen = !S.menuOpen; return route();
      case 'pick-family': S.current = id; ls.set('ff_current', id); S.menuOpen = false; S.filter = 'all'; return route();
      case 'filter':
        S.filter = S.filter === id && id !== 'all' ? 'all' : id;
        if (location.hash.includes('?')) history.replaceState(history.state, '', '#/');
        return renderHome();
      case 'theme': return setTheme(S.theme === 'dark' ? 'warm' : 'dark');
      case 'set-theme': {
        // Tapping "Dark flight board" 10 times in a row shows the developer options on this phone.
        if (el.dataset.theme === 'dark' && !S.devShown) {
          const t = Date.now();
          S.themeTaps = t - S.themeTapAt < 2000 ? S.themeTaps + 1 : 1; S.themeTapAt = t;
          if (S.themeTaps >= 10) { S.devShown = true; S.themeTaps = 0; ls.set('ff_dev_shown', '1'); toast('Developer options are now shown'); }
        }
        return setTheme(el.dataset.theme);
      }
      case 'dev-hide': S.devShown = false; S.devUnlocked = false; ls.set('ff_dev_shown', null); sessionStorage.removeItem('ff_dev'); return renderSettings();
      case 'toggle-src': S.showSrc = !S.showSrc; ls.set('ff_show_src', S.showSrc ? '1' : null); return renderSettings();
      case 'add-fam': S.addIdent = document.getElementById('fn')?.value; S.addDate = document.getElementById('dt')?.value; S.addFam = id; S.addPicked = null; return renderAdd();
      case 'scan-fam': { S.addFam = id; const m = matchPerson(S.scan.pass, peopleOf(id)); S.scan.personId = m ? m.id : null; S.scan.others = new Set(); return renderConfirm(); }
      case 'people-fam': S.peopleFam = id; S.showPersonForm = false; return renderPeople();
      case 'pick': {
        S.addPicked.has(id) ? S.addPicked.delete(id) : S.addPicked.add(id);
        el.setAttribute('aria-pressed', S.addPicked.has(id));
        document.getElementById('picked-count').textContent = S.addPicked.size ? S.addPicked.size + ' selected' : 'Pick at least one';
        return;
      }
      case 'upload': return $file.click();
      case 'match': S.scan.personId = id; S.scan.others.delete(id); return renderConfirm();
      case 'unmatch': S.scan.personId = null; return renderConfirm();
      case 'other': S.scan.others.has(id) ? S.scan.others.delete(id) : S.scan.others.add(id); return renderConfirm();
      case 'new-from-pass': { const p = await addPerson(S.addFam, S.scan.pass.firstName || S.scan.pass.fullName, el.dataset.guest === '1'); S.scan.personId = p.id; return renderConfirm(); }
      case 'confirm-add': return confirmAdd(el.dataset.again === '1');
      case 'toggle-person-form': S.showPersonForm = !S.showPersonForm; return renderPeople();
      case 'remove-person': {
        const fid = S.peopleFam;
        const p = personOf(fid, id);
        if (!p || !confirm(`Remove ${p.name}? Their flights stay for anyone else on them.`)) return;
        const f = fam(fid);
        const ch = { [`people.${id}`]: DELETE };
        for (const [flid, fl] of Object.entries(f.doc.flights || {})) if ((fl.people || []).includes(id)) ch[`flights.${flid}.people`] = fl.people.filter((x) => x !== id);
        await S.db.update(`families/${fid}`, ch);
        return;
      }
      case 'make-admin': { const f = fam(S.peopleFam); await S.db.update(`families/${f.fid}`, { admins: [...new Set([...(f.doc.admins || []), id])] }); return toast('Made admin'); }
      case 'unmake-admin': { const f = fam(S.peopleFam); await S.db.update(`families/${f.fid}`, { admins: (f.doc.admins || []).filter((u) => u !== id) }); return toast('No longer an admin'); }
      case 'remove-member': {
        const f = fam(S.peopleFam);
        const name = memberName(f.fid, id, f.members[id]);
        if (!confirm(`Remove ${name} from ${f.name}? Their phone will lose access straight away.`)) return;
        if ((f.doc.admins || []).includes(id)) await S.db.update(`families/${f.fid}`, { admins: f.doc.admins.filter((u) => u !== id) });
        await S.db.removeMember(f.fid, id);
        return toast(`${name} removed. If they know the code, change it in Settings so they can't rejoin.`, 7000);
      }
      case 'invite': return invite(id || S.peopleFam);
      case 'edit-travellers': S.editTravellers = true; return route();
      case 'tt': {
        const [, , fid, flid] = location.hash.split('?')[0].split('/');
        const cur = new Set(fam(fid).doc.flights[flid].people || []);
        cur.has(id) ? cur.delete(id) : cur.add(id);
        if (!cur.size) return toast('A flight needs at least one traveller');
        await S.db.update(`families/${fid}`, { [`flights.${flid}.people`]: [...cur] });
        return;
      }
      case 'edit-done': S.editTravellers = false; return route();
      case 'refresh':
      case 'refresh-card': {
        if (el.disabled) return;
        el.disabled = true; el.classList.add('spinning');
        try { toast(await refreshOne(id), 4500); } finally { el.disabled = false; el.classList.remove('spinning'); }
        return;
      }
      case 'remove-flight': {
        const fid = el.dataset.fid;
        const fl = fam(fid).doc.flights[id];
        if (!confirm(`Remove ${pretty(fl.ident)} for everyone in ${fam(fid).name}?`)) return;
        go('#/');
        await S.db.update(`families/${fid}`, { [`flights.${id}`]: DELETE });
        return toast('Flight removed');
      }
      case 'i-am': {
        await S.db.setMember(el.dataset.fid, S.uid, { personId: id });
        return go('#/');
      }
      case 'show-code': S.codes[id] = await S.db.getCode(id); return renderSettings();
      case 'hide-code': delete S.codes[id]; return renderSettings();
      case 'change-code': {
        const code = prompt(`New 4-digit code for ${fam(id).name}:`);
        if (code === null) return;
        if (!/^\d{4}$/.test(code.trim())) return toast('The code must be exactly 4 digits');
        await S.db.setCode(id, code.trim());
        S.codes[id] = code.trim();
        toast('Code changed. Existing members stay in.');
        return renderSettings();
      }
      case 'leave-family': return leaveFamily(id);
      case 'delete-family': return deleteFamily(id);
      case 'fr24-test': {
        // Shows exactly what Flightradar24 sends back for one flight (costs 1 credit, or 8 if found).
        const ident = normalizeIdent(document.getElementById('fr24test').value || '');
        if (!ident) return toast('Type a flight number');
        S.fr24Test = 'Asking Flightradar24…'; renderSettings();
        try {
          const res = await fetch(`${S.config.fr24Url}/positions?flights=${encodeURIComponent(ident.replace(/\s+/g, ''))}`, { cache: 'no-store' });
          const text = await res.text();
          let pretty = text; try { pretty = JSON.stringify(JSON.parse(text), null, 1); } catch { /* not JSON */ }
          S.fr24Test = `HTTP ${res.status}\n${pretty}`;
          const n = (() => { try { return (JSON.parse(text).data || []).length; } catch { return 0; } })();
          if (res.ok) await S.db.update('meta/usage', { [`${monthKey()}.fr24`]: INC(n ? 8 * n : 1) }).catch(() => {});
        } catch (e) { S.fr24Test = `Couldn't reach the relay: ${e.message}`; }
        return renderSettings();
      }
      case 'why-match':
        S.whyMatch = !S.whyMatch; return route();
      case 'install-later': ls.set('ff_install_later', String(Date.now() + 3 * 864e5)); return route();
      case 'install-done': ls.set('ff_install_done', '1'); return route();
      case 'install': {
        const pr = S.installPrompt; if (!pr) return;
        S.installPrompt = null; pr.prompt();
        const r = await pr.userChoice.catch(() => ({}));
        if (r.outcome === 'accepted') toast('Installed. Open it from your home screen.');
        return route();
      }
      case 'alerts-on': {
        const r = await Notification.requestPermission();
        toast(r === 'granted' ? 'Alerts turned on' : 'Alerts were not allowed');
        return renderSettings();
      }
      case 'alert-test': return showNotification('Family Flights', 'Alerts are working on this phone.', 'test');
      case 'copy-rules': await navigator.clipboard.writeText(FIRESTORE_RULES); return toast('Rules copied');
      case 'dev-lock': S.devUnlocked = false; sessionStorage.removeItem('ff_dev'); return renderSettings();
      case 'reset-keys': await S.db.update('meta/config', { [`exhausted.${monthKey()}`]: DELETE }); return toast('Skipped keys will be tried again');
    }
  } catch (err) { console.error(err); toast(err.message || 'Something went wrong'); }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    if (form.id === 'add-form') return submitAdd(form);
    if (form.id === 'person-form') return submitPerson(form, e.submitter ? e.submitter.value === '1' : false);
    if (form.id === 'create-form') return createFamily(form);
    if (form.id === 'join-form') return joinFamily(form);
    if (form.id === 'iam-form') {
      const fid = form.dataset.fid;
      const p = await addPerson(fid, form.name.value, false);
      await S.db.setMember(fid, S.uid, { personId: p.id });
      return go('#/');
    }
    if (form.id === 'dev-form') {
      if ((await sha256(form.pw.value.trim())) === DEV_HASH) { S.devUnlocked = true; sessionStorage.setItem('ff_dev', '1'); return renderSettings(); }
      form.pw.value = '';
      return toast('Wrong password');
    }
    if (form.id === 'keys-form') {
      const keys = [0, 1, 2].map((i) => ({ key: form['key' + i].value.trim() })).filter((k) => k.key);
      const fr24Url = form.fr24url.value.trim().replace(/\/+$/, '');
      if (fr24Url && !/^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(fr24Url)) return toast('The relay address should start with https://');
      await S.db.ensure('meta/config', { keys, fr24Url });
      if (fr24Url) await S.db.update('meta/config', { [`fr24Off.${monthKey()}`]: DELETE }).catch(() => {});
      await S.db.update('meta/config', { [`exhausted.${monthKey()}`]: DELETE }).catch(() => {});
      toast('Keys saved for every family');
      for (const key of Object.keys(trackedFlights())) { const c = S.cache[key]; if (c && !c.data) await S.db.update(`flightCache/${key}`, { fetchedAt: DELETE, note: DELETE }); }
      refreshDue();
    }
  } catch (err) { console.error(err); toast(err.message || 'Something went wrong'); }
});

$file.addEventListener('change', () => onUpload($file.files[0]));
// A plain link was followed: give the new entry its depth.
window.addEventListener('hashchange', () => {
  if (!history.state) history.replaceState({ d: (S.lastDepth || 0) + 1 }, '', location.hash);
  S.lastDepth = depth();
  if (S.after) return; // popstate below handles "go home"
  if (S.homeAt && Date.now() - S.homeAt < 800) { S.homeAt = 0; return; } // already shown by popstate
  onNav();
});
window.addEventListener('popstate', () => {
  if (history.state) S.lastDepth = depth();
  if (!S.after) return;
  const target = S.after; S.after = null;
  // The first screen might not be home (e.g. opened from an alert): turn it into home.
  if (location.hash !== target) history.replaceState({ d: 0 }, '', target);
  S.lastDepth = 0; S.homeAt = Date.now();
  if (S.thenPush) { history.pushState({ d: 1 }, '', S.thenPush); S.thenPush = null; S.lastDepth = 1; }
  onNav();
});
// Links: "Back" arrows step back; links to home go back to the first screen.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.defaultPrevented || e.ctrlKey || e.metaKey) return;
  if (a.closest('.leaflet-container')) return; // the map's own + / − buttons are links to "#"; leave them to the map
  const href = a.getAttribute('href');
  if ((a.getAttribute('aria-label') || '').startsWith('Back')) { e.preventDefault(); goBack(href); return; }
  if (href === '#/' || href === '#') { e.preventDefault(); if (location.hash === '#/') route(); else goHome(); }
}, true);
// Every minute: fetch what's due, and refresh the "lands in" / "updated … ago" text.
setInterval(() => { refreshDue(); const p = location.hash.replace(/^#/, '').split('?')[0]; if (!document.hidden && (p === '/' || p === '') && S.ready && !S.menuOpen) route(); }, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ph.hiddenAt = Date.now(); return; }
  if (ph.hiddenAt && Date.now() - ph.hiddenAt > 30 * 60000) { ph.screen = ''; ph.lastKey = ''; route(); } // back after 30 min: a fresh impression
  refreshDue({ positions: true });
});
// "Check now" appears once the location is 2 minutes old, without redrawing the screen.
// Every second: bring Check now back when its wait is over, and count the wait down.
setInterval(() => {
  const now = Date.now();
  for (const b of document.querySelectorAll('[data-ready-at]')) b.hidden = now < Number(b.dataset.readyAt);
  for (const w of document.querySelectorAll('[data-wait-until]')) {
    const until = Number(w.dataset.waitUntil);
    w.hidden = now >= until;
    if (!w.hidden) w.querySelector('b').textContent = waitText(until);
  }
}, 1000);

// ---------------- start ----------------
function startWatching() {
  S.db.watch('meta/config', (d) => { S.config = d || {}; scheduleRender(); }, () => {});
  S.db.watch('meta/usage', (d) => { S.usage = d || {}; }, () => {});
  S.db.ensure('meta/usage', { createdAt: S.usage.createdAt || nowIso() }).catch(() => {});
  for (const fid of myFamilyIds()) watchFamily(fid);
  S.ready = true;
  setTimeout(() => refreshDue({ positions: true }), 1500); // the app was just opened
}

async function connectLive() {
  if (S.db && S.mode === 'live') return;
  if (!CONFIG_OK()) throw new Error("This app isn't connected to a database yet (config.js).");
  $app.innerHTML = '<div class="center"><p class="muted">Connecting…</p></div>';
  S.mode = 'live'; ls.set('ff_mode', 'live');
  S.db = new FirebaseDB(window.FF_CONFIG.firebase);
  S.uid = await S.db.init();
  startWatching();
}

async function startDemo() {
  S.mode = 'demo'; ls.set('ff_mode', 'demo');
  S.db = new LocalDB('ff_demo_db');
  S.uid = await S.db.init();
  if (!myFamilyIds().length) await seedDemo();
  startWatching();
}

async function seedDemo() {
  const now = nowIso(), t = todayKey();
  const p = (name, color, guest = false) => ({ name, color, guest, createdAt: now });
  const a = await S.db.createFamily({ name: 'Sharma Family', code: '1234', people: { priya: p('Priya', PALETTE[0]) } });
  await S.db.update(`families/${a}`, {
    'people.rahul': p('Rahul', PALETTE[1]), 'people.meera': p('Meera', PALETTE[2]), 'people.arjun': p('Arjun', PALETTE[3]), 'people.ravi': p('Ravi Uncle', GUEST_COLORS[0], true),
    'flights.f1': { ident: '6E2134', date: t, people: ['priya', 'arjun'], seats: { priya: '12A', arjun: '12B' }, createdAt: now, events: [{ kind: 'added', text: 'Added by Priya from a boarding pass', at: now }] },
    'flights.f2': { ident: 'EK507', date: t, people: ['rahul'], createdAt: now, events: [{ kind: 'added', text: 'Added by Priya', at: now }] },
    'flights.f3': { ident: 'AI865', date: addDays(t, 1), people: ['meera'], createdAt: now, events: [] },
    'flights.f4': { ident: 'SQ422', date: addDays(t, 5), people: ['ravi'], from: 'SIN', to: 'BOM', createdAt: now, events: [] },
    'flights.f5': { ident: 'UK955', date: addDays(t, -6), people: ['meera', 'rahul'], createdAt: now, events: [] },
  });
  S.db.seedMember(a, 'demo-rahul', { joinedAt: now, personId: 'rahul' });
  S.db.seedMember(a, 'demo-meera', { joinedAt: now, personId: 'meera' });
  // A second family that shares one flight with the first.
  const b = await S.db.createFamily({ name: 'Kapoor Family', code: '5678', people: { neha: p('Neha', PALETTE[4]) } });
  await S.db.update(`families/${b}`, {
    'people.vikram': p('Vikram', PALETTE[5]),
    'flights.g1': { ident: '6E2134', date: t, people: ['neha'], createdAt: now, events: [] },
    'flights.g2': { ident: 'QP1402', date: addDays(t, 3), people: ['vikram'], createdAt: now, events: [] },
    'flights.g3': { ident: '6E5321', date: addDays(t, -12), people: ['neha'], createdAt: now, events: [] },
  });
  S.db.data.docs[`families/${b}`].admins = ['demo-neha'];
  S.db.seedMember(b, 'demo-neha', { joinedAt: now, personId: 'neha' });
  S.db.seedMember(b, S.uid, { joinedAt: now, personId: 'vikram' });
  // Pretend EK 507 changed gate and time a little while ago.
  const before = new Date(Date.now() - 20 * 60000).toISOString();
  await S.db.ensure(`flightCache/EK507_${t}`, { ident: 'EK507', date: t, changes: { gate_out: { from: '14', to: String(10 + ([...'EK507'].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 30)), at: before } } });
  // Earlier flights already have their (landed) times.
  for (const [ident, date] of [['UK955', addDays(t, -6)], ['6E5321', addDays(t, -12)]]) {
    const r = demo(ident, date, S.airports, t);
    await S.db.ensure(`flightCache/${ident}_${date}`, { ident, date, data: r.data, fetchedAt: now });
  }
  setMyFamilyIds([a, b]);
}

document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('[data-past]')) S.pastOpen = e.target.open; }, true);

// Test hook (only with ?debug in the address). The sample-data mode (startDemo) is only reachable from here, for testing.
if (location.search.includes('debug')) window.__ff = { S, startDemo, tapWhat, tapPlace, changesFor, lookupFlight, refreshDue, route, updatePosition, vm, liveBox, timeNote, statusDue };

(async function boot() {
  phLoad();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Android/desktop Chrome: keep the install prompt so Settings can offer an Install button.
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installPrompt = e; route(); });
  addEventListener('appinstalled', () => { S.installPrompt = null; S.appInstalled = true; route(); });
  // Android Chrome: is Family Flights already installed on this phone? Then no install banner in the browser.
  if (navigator.getInstalledRelatedApps) navigator.getInstalledRelatedApps().then((apps) => { if (apps && apps.length) { S.appInstalled = true; route(); } }).catch(() => {});
  document.querySelector('meta[name=theme-color]').content = S.theme === 'dark' ? '#05070D' : '#FFF7EE';
  // The old single-family version stored its data differently; clear it.
  for (const k of ['ff_family', 'ff_local_doc', 'ff_demo_doc', 'ff_me']) ls.set(k, null);
  try {
    S.airports = await fetch('data/airports.json').then((r) => r.json());
  } catch {
    $app.innerHTML = '<div class="center"><h1>Can\'t load the app</h1><p class="muted">Check your internet connection and try again.</p></div>';
    return;
  }
  try {
    if (S.mode === 'demo') {
      // The demo has been removed: clear its sample data from phones that tried it.
      localStorage.removeItem('ff_demo_db');
      for (const k of ['ff_mode', 'ff_fams', 'ff_current', 'ff_notified', 'ff_seen']) ls.set(k, null);
      S.mode = null; S.notified = null; S.seen = {}; S.current = 'all';
    }
    if (S.mode === 'live' || myFamilyIds().length || location.hash.startsWith('#/join')) { if (CONFIG_OK()) await connectLive(); }
  } catch (e) {
    $app.innerHTML = `<div class="center"><h1>Can't connect</h1><p class="muted">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  if (!location.hash || location.hash === '#') history.replaceState({ d: 0 }, '', '#/');
  else if (!history.state) history.replaceState({ d: 0 }, '', location.hash);
  S.lastDepth = depth();
  route();
})();
