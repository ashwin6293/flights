// Family Flights (static version) - screens, shared data and refreshing.

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $toast = document.getElementById('toast');
const $file = document.getElementById('file-input');
const IST = 'Asia/Kolkata';
const AIRLABS_MONTHLY_CAP = 900;   // free plan is 1,000; keep a margin
const AVS_MONTHLY_CAP = 95;        // free plan is 100
const ALERT_KINDS = ['time', 'gate', 'takeoff', 'landed', 'cancelled', 'diverted', 'baggage'];

const ls = {
  get: (k, d = null) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const S = {
  store: null, doc: undefined, mode: null, airports: {},
  filter: sessionStorage.getItem('ff_filter') || 'all',
  me: ls.get('ff_me'),
  theme: document.documentElement.dataset.theme || 'warm',
  maps: [], stopCam: null, scan: null, addPicked: null, showPersonForm: false, editTravellers: false,
  refreshing: false, lastRender: '',
};

// ---------------- helpers ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso, tz = IST) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: tz || IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '--:--');
const dayKey = (iso, tz = IST) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(iso ? new Date(iso) : new Date());
const dayLabel = (key) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z')).replace(',', '');
const todayKey = () => dayKey(null);
const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const pretty = (ident) => String(ident).replace(/^([A-Z0-9]{2}|[A-Z]{3})(?=\d)/, '$1 ');
const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);
const minsAgo = (iso) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
const monthKey = () => new Date().toISOString().slice(0, 7);
const nowIso = () => new Date().toISOString();
const PALETTE = ['#7C3AED', '#0369A1', '#BE185D', '#047857', '#B45309', '#4338CA', '#0F766E', '#A21CAF', '#9F1239', '#1D4ED8'];
const GUEST_COLORS = ['#8A6F5A', '#64748B', '#78716C', '#6B7280'];

const ICON = {
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  plusBig: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  close: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plane: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>',
  people: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.6 3.5 2.8 3.5 6"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  scan: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 8v8M10 8v8M13 8v8M16 8v8"/></svg>',
  image: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>',
  check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  sun: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

function toast(msg, ms = 3500) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($toast.hidden = true), ms);
}

// ---------------- data from the shared document ----------------
function peopleList() {
  return Object.entries((S.doc && S.doc.people) || {})
    .map(([id, p]) => ({ id, name: p.name, is_guest: p.guest ? 1 : 0, color: p.color, created: p.createdAt || '' }))
    .sort((a, b) => a.is_guest - b.is_guest || a.created.localeCompare(b.created));
}
const person = (id) => peopleList().find((p) => p.id === String(id));
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="background:${esc(p.color)}">${esc(p.name.charAt(0).toUpperCase())}</span>`;
const firstName = (p) => p.name.split(' ')[0];

function flightRow(id, f) {
  const d = f.data || {};
  const p = d.position || null;
  return {
    id, ident: f.ident, flight_date: f.date, airline: d.airline || null,
    origin: d.origin || f.from || null, dest: d.dest || f.to || null,
    sched_out: d.sched_out || null, est_out: d.est_out || null, act_out: d.act_out || null,
    sched_in: d.sched_in || null, est_in: d.est_in || null, act_in: d.act_in || null,
    status: f.data ? d.status : 'pending',
    gate_out: d.gate_out, terminal_out: d.terminal_out, gate_in: d.gate_in, terminal_in: d.terminal_in, baggage: d.baggage, aircraft: d.aircraft,
    pos_lat: p ? p.lat : null, pos_lon: p ? p.lon : null, pos_alt: p ? p.alt : null, pos_speed: p ? p.speed : null, pos_heading: p ? p.heading : null, pos_at: p ? p.at : null,
    people: (f.people || []).map((pid) => ({ id: pid, seat: (f.seats || {})[pid] || null })),
    notice: f.notice || null, lookup_note: f.note || null, track: f.track || [], events: f.events || [],
  };
}
const flightRows = () => Object.entries((S.doc && S.doc.flights) || {}).map(([id, f]) => flightRow(id, f));

// ---------------- view model for one flight ----------------
function vm(f) {
  const A = S.airports;
  const O = A[f.origin], D = A[f.dest];
  const oTz = (O && O[5]) || IST, dTz = (D && D[5]) || IST;
  const oCity = (O && O[1]) || f.origin || '';
  const dCity = (D && D[1]) || f.dest || '';
  const dep = f.act_out || f.est_out || f.sched_out;
  const arr = f.act_in || f.est_in || f.sched_in;
  const inAir = f.status === 'departed';
  const delay = !f.act_out && f.est_out && f.sched_out ? Math.round((Date.parse(f.est_out) - Date.parse(f.sched_out)) / 60000) : 0;
  const oPt = O ? [O[3], O[4]] : null, dPt = D ? [D[3], D[4]] : null;
  const pos = inAir && f.pos_lat != null ? { lat: f.pos_lat, lon: f.pos_lon, alt: f.pos_alt, speed: f.pos_speed, at: f.pos_at } : null;

  let statusKey = 'ok', label = 'On schedule', cls = 'st-ok';
  if (f.status === 'cancelled') [statusKey, label, cls] = ['cancelled', 'Cancelled', 'st-bad'];
  else if (f.status === 'diverted') [statusKey, label, cls] = ['diverted', 'Diverted', 'st-bad'];
  else if (f.status === 'landed') [statusKey, label, cls] = ['landed', 'Landed', 'st-ok'];
  else if (inAir) [statusKey, label, cls] = ['air', 'In the air', 'st-air'];
  else if (f.status === 'pending' || !dep) [statusKey, label, cls] = ['pending', 'Waiting for times', 'st-idle'];
  else if (delay >= 15) [statusKey, label, cls] = ['delayed', `Delayed ${delay} min`, 'st-warn'];
  else if (f.notice && /moved|changed/i.test(f.notice)) [statusKey, label, cls] = ['changed', 'Time changed', 'st-warn'];

  let progress = 0;
  if (inAir) {
    if (pos && oPt && dPt) {
      const a = distanceKm(oPt, [pos.lat, pos.lon]), b = distanceKm([pos.lat, pos.lon], dPt);
      progress = a / (a + b || 1);
    } else if (f.act_out && arr) progress = (Date.now() - Date.parse(f.act_out)) / (Date.parse(arr) - Date.parse(f.act_out));
    progress = Math.min(0.99, Math.max(0.01, progress));
  } else if (f.status === 'landed') progress = 1;
  const landsIn = arr ? Math.round((Date.parse(arr) - Date.now()) / 60000) : null;
  const departsIn = dep ? Math.round((Date.parse(dep) - Date.now()) / 60000) : null;

  let mid = '';
  if (inAir) mid = `${Math.round(progress * 100)}% · ${landsIn > 0 ? 'lands in ' + dur(landsIn) : 'landing'}`;
  else if (f.status === 'landed') mid = 'Landed';
  else if (statusKey === 'cancelled') mid = '';
  else if (departsIn != null && departsIn > 0 && departsIn < 24 * 60) mid = `Departs in ${dur(departsIn)}`;
  else if (departsIn != null && departsIn <= 0) mid = 'Departing';

  const local = [];
  if (dep && oTz !== IST) local.push(`Departs ${fmt(dep, oTz)} local time in ${oCity}`);
  if (arr && dTz !== IST) local.push(`Arrives ${fmt(arr, dTz)} local time in ${dCity}`);

  const depKey = dep ? dayKey(dep) : f.flight_date;
  const today = todayKey();
  let group = 'past';
  if (inAir || depKey === today || (f.status === 'landed' && f.act_in && Date.now() - Date.parse(f.act_in) < 6 * 3600e3)) group = 'today';
  else if (depKey > today || (f.status === 'pending' && f.flight_date >= today)) group = depKey === today ? 'today' : 'upcoming';

  const daysAway = Math.round((Date.parse(f.flight_date) - Date.parse(today)) / 864e5);
  const waitNote = f.lookup_note || (daysAway >= 1 ? 'Times appear on the day of travel' : 'Looking up times…');

  return {
    f, id: f.id, code: pretty(f.ident), airline: f.airline || '', o: f.origin || '???', d: f.dest || '???', oCity, dCity, oTz, dTz,
    dep, arr, depText: fmt(dep), arrText: fmt(arr), plus: dep && arr && dayKey(arr) > dayKey(dep) ? '+1' : '',
    statusKey, label, cls, delay, progress, mid, local, group, depKey, oPt, dPt, pos,
    heading: f.pos_heading != null ? f.pos_heading : oPt && dPt ? bearing(oPt, dPt) : 0,
    track: f.track || [], travellers: f.people.map((x) => ({ ...person(x.id), seat: x.seat })).filter((p) => p.id),
    notice: f.notice, note: waitNote,
  };
}

function matchesFilter(v) {
  if (S.filter === 'all') return true;
  if (S.filter === 'guests') return v.travellers.some((p) => p.is_guest);
  return v.travellers.some((p) => p.id === String(S.filter));
}

// ---------------- refreshing flight data ----------------
// Two kinds of lookups:
//   Schedule/status (Aviationstack, 100 free a month, or AirLabs if you have it):
//     used sparingly at fixed moments around each flight.
//   Live position (adsb.fi / airplanes.live / adsb.lol): free, no key, every 5 min in the air.
const usage = () => ((S.doc && S.doc.usage) || {})[monthKey()] || {};
const keys = () => (S.doc && S.doc.keys) || {};
const bestDep = (d) => d && (d.act_out || d.est_out || d.sched_out);
const bestArr = (d) => d && (d.act_in || d.est_in || d.sched_in);

function airlabsInterval(d) {
  if (!d) return 120;
  if (d.status === 'departed') return 20;
  const dep = bestDep(d);
  if (!dep) return 120;
  const h = (Date.parse(dep) - Date.now()) / 3600e3;
  return h > 24 ? 360 : h > 4 ? 120 : 20;
}

// Is a schedule/status lookup due for this flight now?
function statusDue(f, d, now) {
  const last = f.fetchedAt ? Date.parse(f.fetchedAt) : 0;
  const today = todayKey();
  if (S.mode === 'demo') return now - last > 10 * 60000;
  if (d && (d.status === 'cancelled' || (d.status === 'landed' && (d.baggage || now - Date.parse(bestArr(d)) > 3 * 3600e3)))) return false;
  if (!d) {
    // Not found yet: try on the travel day (or the evening before), every few hours.
    const eveningBefore = f.date === addDays(today, 1) && Number(fmt(nowIso()).slice(0, 2)) >= 18;
    if (f.date !== today && f.date !== addDays(today, -1) && !eveningBefore) return false;
    return now - last > (keys().airlabs ? 120 : 240) * 60000;
  }
  if (keys().airlabs) return now - last > airlabsInterval(d) * 60000;
  // Aviationstack only: four lookups per flight - 4 h and 90 min before take-off,
  // just before take-off, and after landing (for the baggage belt).
  const dep = Date.parse(bestDep(d)), arr = Date.parse(bestArr(d));
  const slots = [dep - 4 * 3600e3, dep - 90 * 60000, dep - 15 * 60000, arr + 20 * 60000].filter((t) => !isNaN(t));
  return slots.some((t) => last < t && t <= now);
}

function describeChanges(f, was, now) {
  const ev = [];
  const label = (code) => ((S.airports[code] || [])[1] || code || '');
  if (!was) { if (now.sched_out) ev.push({ kind: 'info', text: `Flight found: departs ${fmt(bestDep(now))} IST` }); return ev; }
  if (now.status === 'cancelled' && was.status !== 'cancelled') ev.push({ kind: 'cancelled', text: 'Flight cancelled by the airline' });
  if (now.status === 'diverted' && was.status !== 'diverted') ev.push({ kind: 'diverted', text: 'Flight has been diverted' });
  if (!was.act_out && now.act_out && now.status !== 'scheduled') ev.push({ kind: 'takeoff', text: `Took off from ${label(now.origin)} at ${fmt(now.act_out)} IST` });
  if (!was.act_in && now.act_in && now.status === 'landed') ev.push({ kind: 'landed', text: `Landed in ${label(now.dest)} at ${fmt(now.act_in)} IST` });
  if (!now.act_out) {
    const b = bestDep(was), a = bestDep(now);
    if (b && a && Math.abs(Date.parse(a) - Date.parse(b)) >= 10 * 60000) {
      const late = Math.round((Date.parse(a) - Date.parse(now.sched_out || b)) / 60000);
      ev.push({ kind: 'time', text: `Departure moved ${fmt(b)} → ${fmt(a)} IST${late >= 15 ? ` (${late} min late)` : ''}` });
    }
    if (now.gate_out && now.gate_out !== was.gate_out) ev.push({ kind: 'gate', text: was.gate_out ? `Gate changed ${was.gate_out} → ${now.gate_out}` : `Departure gate ${now.gate_out}${now.terminal_out ? ', terminal ' + now.terminal_out : ''}` });
  }
  if (now.baggage && now.baggage !== was.baggage) ev.push({ kind: 'baggage', text: `Bags on belt ${now.baggage}` });
  return ev;
}

// Combine two answers (e.g. AirLabs + Aviationstack): later one fills in delays/gates.
function merge(base, extra) {
  if (!extra) return base;
  const out = { ...base };
  for (const k of ['est_out', 'act_out', 'est_in', 'act_in', 'gate_out', 'terminal_out', 'gate_in', 'terminal_in', 'baggage', 'airline', 'ident_icao']) if (extra[k]) out[k] = extra[k];
  for (const k of ['sched_out', 'sched_in', 'origin', 'dest', 'aircraft']) if (!out[k] && extra[k]) out[k] = extra[k];
  const rank = { scheduled: 1, departed: 2, diverted: 3, landed: 4, cancelled: 5 };
  if ((rank[extra.status] || 0) > (rank[out.status] || 0)) out.status = extra.status;
  return out;
}

// Save new data for a flight, log what changed (these become alerts).
function changesFor(id, f, was, data) {
  const ch = {};
  if (was) {
    for (const kf of ['act_out', 'act_in']) if (!data[kf] && was[kf]) data[kf] = was[kf];
    const rank = { scheduled: 1, departed: 2, diverted: 3, landed: 4, cancelled: 5 };
    if ((rank[was.status] || 0) > (rank[data.status] || 0)) data.status = was.status;
    if (!data.position && was.position && data.status === 'departed') data.position = was.position;
  }
  const evs = describeChanges(f, was, data).map((e) => ({ ...e, at: nowIso() }));
  ch[`flights.${id}.data`] = data;
  ch[`flights.${id}.note`] = DELETE;
  if (evs.length) {
    ch[`flights.${id}.events`] = [...evs.reverse(), ...(f.events || [])].slice(0, 30);
    const hot = evs.find((e) => ALERT_KINDS.includes(e.kind));
    if (hot) ch[`flights.${id}.notice`] = hot.text;
  }
  if (data.position && data.status === 'departed') {
    const t = f.track || [];
    const last = t[t.length - 1];
    if (!last || Math.abs(last[0] - data.position.lat) + Math.abs(last[1] - data.position.lon) > 0.05) {
      ch[`flights.${id}.track`] = [...t, [+data.position.lat.toFixed(3), +data.position.lon.toFixed(3)]].slice(-150);
    }
  }
  return ch;
}

async function lookupFlight(id, { force = false } = {}) {
  const f = S.doc.flights[id];
  if (!f) return;
  const k = keys();
  const was = f.data || null;
  const changes = { [`flights.${id}.fetchedAt`]: nowIso() };
  let result = null;
  try {
    if (S.mode === 'demo') {
      result = demo(f.ident, f.date, S.airports, todayKey());
    } else if (k.airlabs && (usage().airlabs || 0) < AIRLABS_MONTHLY_CAP) {
      changes[`usage.${monthKey()}.airlabs`] = INC(1);
      result = await airlabs(f.ident, f.date, k.airlabs, S.airports, k.proxy);
      // With AirLabs as the main source, Aviationstack (if added) fills in delays/gates on the travel day.
      const d = result.found ? result.data : null;
      const lastAvs = f.avsAt ? Date.parse(f.avsAt) : 0;
      const wantAvs = k.aviationstack && (usage().avs || 0) < AVS_MONTHLY_CAP && (f.avsCount || 0) < 4 && (force || Date.now() - lastAvs > 120 * 60000) &&
        d && ((bestDep(d) && Date.parse(bestDep(d)) - Date.now() < 6 * 3600e3 && !d.act_out) || (d.status === 'landed' && !(was && was.baggage)));
      if (wantAvs) {
        changes[`usage.${monthKey()}.avs`] = INC(1);
        changes[`flights.${id}.avsAt`] = nowIso();
        changes[`flights.${id}.avsCount`] = (f.avsCount || 0) + 1;
        try { const r2 = await aviationstack(f.ident, f.date, k.aviationstack); if (r2.found) result.data = merge(result.data, r2.data); } catch (e) { console.warn(e); }
      }
    } else if (k.aviationstack) {
      if ((usage().avs || 0) >= AVS_MONTHLY_CAP) { await S.store.update({ [`flights.${id}.note`]: 'Monthly free lookups used up (resets on the 1st). Live position still works.', [`flights.${id}.fetchedAt`]: nowIso() }); return; }
      changes[`usage.${monthKey()}.avs`] = INC(1);
      result = await aviationstack(f.ident, f.date, k.aviationstack);
    } else {
      await S.store.update({ [`flights.${id}.note`]: 'Add your free Aviationstack key in Settings to get times' });
      return;
    }
  } catch (e) {
    changes[`flights.${id}.note`] = e.message;
    await S.store.update(changes);
    if (force) toast(e.message, 6000);
    return;
  }
  if (!result.found) {
    changes[`flights.${id}.note`] = result.reason === 'other_day' || (!was && f.date > todayKey())
      ? 'Times appear on the day of travel'
      : `Couldn't find ${pretty(f.ident)} on ${dayLabel(f.date)} yet. Check the flight number.`;
    await S.store.update(changes);
    return;
  }
  Object.assign(changes, changesFor(id, f, was, result.data));
  await S.store.update(changes);
}

// Free live position for flights that are (or should be) in the air.
async function refreshPositions(now) {
  if (S.mode === 'demo') return;
  for (const [id, f] of Object.entries(S.doc.flights || {})) {
    const d = f.data;
    if (!d || ['landed', 'cancelled'].includes(d.status)) continue;
    const dep = Date.parse(bestDep(d)), arr = Date.parse(bestArr(d));
    if (isNaN(dep) || now < dep - 20 * 60000 || now > (isNaN(arr) ? dep + 18 * 3600e3 : arr + 90 * 60000)) continue;
    if (f.posCheckedAt && now - Date.parse(f.posCheckedAt) < 4.5 * 60000) continue;
    const cs = d.ident_icao || callsignFor(f.ident);
    const ch = { [`flights.${id}.posCheckedAt`]: nowIso() };
    const p = cs ? await adsbPosition(cs) : null;
    if (p) {
      const data = { ...d, position: p };
      if (!data.act_out && !p.onGround && p.alt > 1500) { data.act_out = p.at; data.status = 'departed'; }
      if (data.act_out && data.status === 'departed' && (p.onGround || p.alt < 300) && p.speed < 120 && (isNaN(arr) || Math.abs(now - arr) < 2 * 3600e3)) {
        data.act_in = p.at; data.status = 'landed'; data.position = null;
      }
      Object.assign(ch, changesFor(id, f, d, data));
    }
    await S.store.update(ch);
  }
}

// Runs every minute on any phone that has the app open. The shared
// "fetchedAt" time means one phone's lookup serves the whole family.
async function refreshDue() {
  if (!S.doc || S.refreshing || document.hidden) return;
  S.refreshing = true;
  try {
    const now = Date.now();
    for (const [id, f] of Object.entries(S.doc.flights || {})) {
      if (f.date > addDays(todayKey(), 1) || f.date < addDays(todayKey(), -1)) continue; // free data only covers today/tomorrow
      if (statusDue(f, f.data, now)) await lookupFlight(id);
    }
    await refreshPositions(now);
  } catch (e) {
    console.warn(e);
  } finally {
    S.refreshing = false;
  }
}

// ---------------- notifications (while the app is open or in the background) ----------------
function notifyNewEvents() {
  if (!S.doc) return;
  const seen = Number(ls.get('ff_seen_' + S.familyId) || 0);
  let newest = seen;
  const fresh = [];
  for (const [id, f] of Object.entries(S.doc.flights || {})) {
    for (const e of f.events || []) {
      const t = Date.parse(e.at);
      if (t > seen && ALERT_KINDS.includes(e.kind)) fresh.push({ id, f, e });
      if (t > newest) newest = t;
    }
  }
  ls.set('ff_seen_' + S.familyId, String(Math.max(newest, Date.now() - 1000)));
  if (!seen || !fresh.length) return;
  for (const { id, f, e } of fresh.slice(0, 3)) {
    const who = (f.people || []).map((p) => person(p)).filter(Boolean).map((p) => firstName(p)).join(', ');
    const title = `${who ? who + ' · ' : ''}${pretty(f.ident)}`;
    showNotification(title, e.text, id);
  }
}

async function showNotification(title, body, id) {
  if (!('Notification' in window) || Notification.permission !== 'granted') { if (!document.hidden) toast(`${title}: ${body}`, 6000); return; }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) return reg.showNotification(title, { body, tag: 'flight-' + id, data: { url: location.pathname + '#/flight/' + id } });
    new Notification(title, { body });
  } catch { toast(`${title}: ${body}`, 6000); }
}

// ---------------- routing ----------------
function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }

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

function route() {
  cleanup();
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  if (!S.store) return renderWelcome(path);
  if (S.doc === undefined) { $app.innerHTML = '<div class="center"><p class="muted">Loading…</p></div>'; return; }
  if (S.doc === null) return renderMissing();
  try {
    if (path === '/whoami') return renderWhoAmI();
    if (path.startsWith('/flight/')) return renderDetail(path.split('/')[2]);
    if (path === '/add') return renderAdd();
    if (path === '/scan') return renderScan();
    if (path === '/confirm') return renderConfirm();
    if (path === '/people') return renderPeople();
    if (path === '/settings') return renderSettings();
    if (params.get('p')) { S.filter = params.get('p'); sessionStorage.setItem('ff_filter', S.filter); }
    return renderHome();
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="center"><p>${esc(e.message)}</p><a class="btn" href="#/">Back to flights</a></div>`;
  }
}

// Re-draw only when something visible changed (keeps maps steady).
function onData(doc) {
  const first = S.doc === undefined;
  S.doc = doc;
  if (S.me && doc && !person(S.me)) { S.me = null; ls.set('ff_me', null); }
  notifyNewEvents();
  const path = location.hash.replace(/^#/, '').split('?')[0];
  const busy = ['/add', '/scan', '/confirm'].includes(path) || (path === '/people' && document.activeElement && document.activeElement.tagName === 'INPUT');
  if (first || !busy) route();
  setTimeout(refreshDue, 500);
}

// ---------------- Home ----------------
function todayCard(v) {
  const t = v.travellers.map((p) => `<span class="tchip">${avatar(p, 'sm')}${esc(p.name)}${p.is_guest ? ' · guest' : ''}</span>`).join('');
  const over = v.pos ? `<div class="over" data-over="${v.pos.lat},${v.pos.lon}">${ICON.pin}<span>Locating…</span></div>` : '';
  const note = v.notice ? `<div class="note">${ICON.clock}${esc(v.notice)}</div>` : '';
  return `<a class="card" href="#/flight/${v.id}">
    <div class="h-row"><div class="grow"><div class="code">${esc(v.code)}</div><div class="muted" style="font-size:13px">${esc(v.airline)}</div></div>
      <span class="status ${v.cls}">${esc(v.label)}</span></div>
    ${v.oPt && v.dPt ? `<div class="minimap" data-map="${v.id}"></div>` : ''}
    ${v.dep ? `<div class="times">
      <div><div class="lbl">${esc(v.o)} · ${esc(v.oCity)}</div><div class="t">${v.depText}<span class="z"> IST</span></div></div>
      <div class="mid">${esc(v.mid)}</div>
      <div style="text-align:right"><div class="lbl">${esc(v.dCity)} · ${esc(v.d)}</div><div class="t">${v.arrText}<span class="z"> IST ${v.plus}</span></div></div>
    </div>` : `<div class="small-line" style="font-size:13px;font-weight:700">${esc(v.note)}</div>`}
    ${v.local.map((l) => `<div class="small-line" style="text-align:right">${esc(l)}</div>`).join('')}
    ${over}${note}
    <div class="travellers">${t}</div></a>`;
}

function upcomingCard(v) {
  const names = v.travellers.map((p) => esc(firstName(p))).join(', ');
  return `<a class="card up" href="#/flight/${v.id}">
    ${routeThumb(v)}
    <div class="grow">
      <div class="h-row" style="justify-content:space-between"><span class="date-tag">${esc(dayLabel(v.depKey))}</span><span class="status ${v.cls}" style="font-size:11px;padding:4px 8px">${esc(v.statusKey === 'pending' ? 'Saved' : v.label)}</span></div>
      <div class="route">${v.f.origin ? `${esc(v.o)} → ${esc(v.d)} ` : ''}<small>${esc(v.code)}</small></div>
      <div style="font-size:13px;font-weight:700">${v.dep ? `${v.depText} – ${v.arrText} IST ${v.plus}` : esc(v.note)}</div>
      ${v.local.map((l) => `<div class="small-line" style="margin-top:0">${esc(l)}</div>`).join('')}
      ${v.notice ? `<div style="font-size:12px;color:var(--note-ink);font-weight:800;margin-top:2px">${esc(v.notice)}</div>` : ''}
      <div class="h-row" style="margin-top:8px;gap:4px">${v.travellers.map((p) => avatar(p, 'sm')).join('')}<span class="muted" style="font-size:12px;font-weight:700;margin-left:4px">${names}</span></div>
    </div></a>`;
}

function renderHome() {
  setNav('home');
  document.title = 'Family Flights';
  const people = peopleList();
  const all = flightRows().map(vm);
  const shown = all.filter(matchesFilter);
  const sortKey = (v) => v.dep || v.depKey + 'T12';
  const today = shown.filter((v) => v.group === 'today').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const upcoming = shown.filter((v) => v.group === 'upcoming').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const hasGuests = people.some((p) => p.is_guest);
  const chips = [{ id: 'all', name: 'Everyone', color: 'var(--accent)' }, ...people.filter((p) => !p.is_guest)]
    .concat(hasGuests ? [{ id: 'guests', name: 'Guests', color: '#8A6F5A' }] : [])
    .map((c) => `<button class="chip" data-act="filter" data-id="${c.id}" aria-pressed="${String(S.filter) === String(c.id)}"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</button>`).join('');
  const n = (k) => `${k} flight${k === 1 ? '' : 's'}`;
  const needKey = S.mode !== 'demo' && !keys().aviationstack && !keys().airlabs;

  let body;
  if (!people.length) {
    body = `<div class="empty" style="margin-top:24px">Start by adding the people in your family.<br><br><a class="btn primary" href="#/people">Add people</a></div>`;
  } else if (!all.length) {
    body = `<div class="empty" style="margin-top:24px">No flights yet.<br><br><a class="btn primary" href="#/add">Add a flight</a></div>`;
  } else {
    body = `
      <div class="section-head"><h2 class="section">Flying today</h2><span class="count">${esc(dayLabel(todayKey()))} · ${n(today.length)}</span></div>
      ${today.length ? `<div class="list">${today.map(todayCard).join('')}</div>` : `<div class="empty">No one${S.filter === 'all' ? '' : ' in this filter'} is flying today.</div>`}
      <div class="section-head" style="margin-top:28px"><h2 class="section">Upcoming</h2><span class="count">${n(upcoming.length)}</span></div>
      ${upcoming.length ? `<div class="list" style="gap:12px">${upcoming.map(upcomingCard).join('')}</div>` : `<div class="empty">No upcoming flights${S.filter === 'all' ? '' : ' for this filter'}.</div>`}`;
  }

  $app.innerHTML = `<div class="screen">
    <div class="top" style="padding-bottom:0">
      <div class="eyebrow" style="padding-top:12px">${esc(S.doc.name || 'Our family')}${S.mode === 'demo' ? ' · demo' : S.mode === 'local' ? ' · this phone only' : ''}</div>
      <div class="h-row">
        <button class="icon-btn" data-act="theme" aria-label="Switch to ${S.theme === 'dark' ? 'warm' : 'dark'} theme">${S.theme === 'dark' ? ICON.sun : ICON.moon}</button>
        <a class="icon-btn" href="#/settings" aria-label="Settings">${ICON.gear}</a>
      </div>
    </div>
    <div class="h-row" style="justify-content:space-between;padding:0 4px">
      <div><h1>Flights</h1><div class="sub">Updated ${fmt(nowIso())} IST</div></div>
      <a class="btn primary pill" href="#/add" style="min-height:44px;font-size:14px;white-space:nowrap;flex:none">${ICON.plus}Add flight</a>
    </div>
    ${needKey ? `<a class="warn-banner" href="#/settings" style="display:block;margin-top:12px;text-decoration:none">Add your free Aviationstack key in Settings to get flight times and delays.</a>` : ''}
    ${people.length ? `<div class="chips">${chips}</div>` : ''}
    ${body}
  </div>`;
  mountMaps();
  fillPlaceNames();
}

function mountMaps() {
  $app.querySelectorAll('[data-map]').forEach((el) => {
    const f = S.doc.flights[el.dataset.map];
    if (!f) return;
    const m = drawFlight(el, vm(flightRow(el.dataset.map, f)), { interactive: el.dataset.interactive === '1', theme: S.theme });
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
    if (p && span) span.textContent = el.dataset.long ? p.text : p.short;
  }
}

// ---------------- Flight detail ----------------
function renderDetail(id) {
  setNav(null);
  const raw = S.doc.flights[id];
  if (!raw) { toast('That flight was removed'); return go('#/'); }
  const flight = flightRow(id, raw);
  const v = vm(flight);
  document.title = `${v.code} · Family Flights`;
  const seenAgo = v.pos && v.pos.at ? minsAgo(v.pos.at) : null;
  const evs = flight.events.map((e) => `<div class="ev ${ALERT_KINDS.includes(e.kind) ? 'hot' : ''}"><i></i><div><b>${esc(e.text)}</b><span>${esc(dayKey(e.at) === todayKey() ? 'Today' : dayLabel(dayKey(e.at)))} ${fmt(e.at)} IST</span></div></div>`).join('');
  const people = peopleList();
  const travellers = S.editTravellers
    ? `<div class="people-pick">${people.map((p) => `<button class="pick" data-act="tt" data-id="${p.id}" aria-pressed="${v.travellers.some((t) => t.id === p.id)}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>
       <button class="btn small block" data-act="edit-done" style="margin-top:12px">Done</button>`
    : v.travellers.map((p) => `<div class="row">${avatar(p, 'lg')}<div class="grow" style="font-weight:800">${esc(p.name)}${p.is_guest ? ' <span class="tag">GUEST</span>' : ''}</div><span class="muted" style="font-size:13px;font-weight:700">${p.seat ? 'Seat ' + esc(p.seat) : ''}</span></div>`).join('');
  const depLbl = flight.act_out ? 'Departed' : 'Departs', arrLbl = flight.act_in ? 'Landed' : 'Arrives';
  const lateBy = flight.sched_out && v.dep ? Math.round((Date.parse(v.dep) - Date.parse(flight.sched_out)) / 60000) : 0;
  const headline = v.statusKey === 'air' ? (v.mid.includes('lands in') ? 'Lands in ' + v.mid.split('lands in ')[1] : 'Landing now')
    : v.statusKey === 'landed' ? `Landed at ${fmt(flight.act_in)} IST`
    : v.statusKey === 'cancelled' ? 'This flight was cancelled'
    : v.dep ? (v.mid || `Departs ${dayLabel(v.depKey)}`) : v.note;
  const sub = (sched, best) => (sched ? (best !== sched ? 'Scheduled ' + fmt(sched) : 'On time') : '');

  $app.innerHTML = `<div class="screen">
    <div class="bar">
      <a class="icon-btn" href="#/" aria-label="Back to flights">${ICON.back}</a>
      <div class="grow"><div style="font-size:20px;font-weight:var(--heavy)">${esc(v.code)}${v.airline ? ' · ' + esc(v.airline) : ''}</div>
        <div class="muted" style="font-size:13px;font-weight:700">${esc(dayLabel(v.depKey))}${flight.origin ? ` · ${esc(v.oCity)} → ${esc(v.dCity)}` : ''}</div></div>
      <span class="status ${v.cls}">${esc(v.label)}</span>
    </div>
    ${v.oPt && v.dPt ? `<div class="bigmap" data-map="${v.id}" data-interactive="1"></div>` : ''}
    ${v.pos ? `<div class="over" data-over="${v.pos.lat},${v.pos.lon}" data-long="1" style="font-size:15px;margin-top:12px">${ICON.pin}<span>Locating…</span></div>
      <div class="small-line" style="margin-top:2px">Live position ${seenAgo <= 1 ? 'just now' : seenAgo + ' min ago'}${seenAgo > 15 ? ' · signal gaps are normal over the sea' : ''}</div>` : ''}
    <section class="panel">
      <div class="h-row" style="justify-content:space-between;align-items:baseline"><div style="font-size:18px;font-weight:var(--heavy)">${esc(headline)}</div>
        ${v.statusKey === 'air' ? `<div style="font-weight:800;color:var(--accent-text)">${Math.round(v.progress * 100)}%</div>` : ''}</div>
      ${['air', 'landed'].includes(v.statusKey) ? `<div class="progress"><div style="width:${Math.round(v.progress * 100)}%"></div></div>` : ''}
      ${v.dep ? `<div class="grid2">
        <div><div class="k">${depLbl} · ${esc(v.o)}</div><div class="v">${v.depText} <span style="font-size:13px" class="muted">IST</span></div>
          <div class="muted" style="font-size:13px">${sub(flight.sched_out, v.dep)}${lateBy >= 5 ? ` · ${lateBy} min late` : ''}</div>
          ${v.oTz !== IST ? `<div class="muted" style="font-size:12px">${fmt(v.dep, v.oTz)} local time</div>` : ''}
          <div style="font-size:13px;font-weight:800;margin-top:6px">${[flight.terminal_out && 'Terminal ' + esc(flight.terminal_out), flight.gate_out && 'Gate ' + esc(flight.gate_out)].filter(Boolean).join(' · ')}</div></div>
        <div style="text-align:right"><div class="k">${arrLbl} · ${esc(v.d)}</div><div class="v">${v.arrText} <span style="font-size:13px" class="muted">IST ${v.plus}</span></div>
          <div class="muted" style="font-size:13px">${sub(flight.sched_in, v.arr)}</div>
          ${v.dTz !== IST && v.arr ? `<div class="muted" style="font-size:12px">${fmt(v.arr, v.dTz)} local time</div>` : ''}
          <div style="font-size:13px;font-weight:800;margin-top:6px">${[flight.terminal_in && 'Terminal ' + esc(flight.terminal_in), flight.baggage && 'Belt ' + esc(flight.baggage)].filter(Boolean).join(' · ')}</div></div>
      </div>` : ''}
      ${v.pos || flight.aircraft ? `<div class="stats">
        ${v.pos && v.pos.alt != null ? `<div class="stat"><div class="k">Altitude</div><b>${Number(v.pos.alt).toLocaleString('en-IN')} ft</b></div>` : ''}
        ${v.pos && v.pos.speed != null ? `<div class="stat"><div class="k">Speed</div><b>${v.pos.speed} km/h</b></div>` : ''}
        ${flight.aircraft ? `<div class="stat"><div class="k">Aircraft</div><b>${esc(flight.aircraft)}</b></div>` : ''}</div>` : ''}
    </section>
    <section class="panel"><div class="h-row" style="justify-content:space-between"><h3 style="margin:0">Travelling</h3>${S.editTravellers ? '' : '<button class="btn small" data-act="edit-travellers" style="min-height:40px">Edit</button>'}</div>
      <div style="margin-top:8px">${travellers}</div></section>
    <section class="panel"><h3>Updates</h3><div class="events">${evs || '<span class="muted">No updates yet.</span>'}</div></section>
    <div style="display:flex;gap:10px;margin:16px 0 24px">
      <button class="btn grow" data-act="refresh" data-id="${id}">Check now</button>
      <button class="btn danger grow" data-act="remove-flight" data-id="${id}">Remove flight</button>
    </div>
  </div>`;
  mountMaps();
  fillPlaceNames();
}

// ---------------- Add flight ----------------
function renderAdd() {
  setNav(null);
  document.title = 'Add flight · Family Flights';
  const pre = S.addPicked || new Set(S.me ? [S.me] : []);
  S.addPicked = pre;
  const picks = peopleList().map((p) => `<button type="button" class="pick" data-act="pick" data-id="${p.id}" aria-pressed="${pre.has(p.id)}">${avatar(p)}${esc(p.name)}${p.is_guest ? ' · guest' : ''}</button>`).join('');
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Close">${ICON.close}</a><h1>Add a flight</h1></div>
    <form class="stack" id="add-form" style="padding-top:8px" novalidate>
      <div><label class="f" for="fn">Flight number</label>
        <input class="input" id="fn" name="ident" placeholder="e.g. 6E 2134" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase" value="${esc(S.addIdent || '')}" required></div>
      <div><label class="f" for="dt">Date of travel</label>
        <input class="input" id="dt" name="date" type="date" value="${esc(S.addDate || todayKey())}" min="${addDays(todayKey(), -1)}" required></div>
      <div><div class="h-row" style="justify-content:space-between;margin-bottom:8px"><span class="f-label" style="margin:0">Who's travelling?</span><span class="muted" style="font-size:12px;font-weight:800" id="picked-count">${pre.size ? pre.size + ' selected' : 'Pick at least one'}</span></div>
        <div class="people-pick">${picks}<a class="pick add" href="#/people?from=add">${ICON.plus}New person</a></div></div>
      <button class="btn primary block" type="submit" id="add-btn">Add flight</button>
      <div class="muted" style="font-size:13px;font-weight:700;text-align:center;margin-top:-6px">Route and times are filled in automatically, in IST.</div>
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

async function addFlight({ ident, date, people, seats = {}, source = 'manual', from = null, to = null }) {
  const id0 = normalizeIdent(ident);
  if (!id0) throw new Error('Type a flight number like 6E 2134 or AI 865');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Pick the date of travel');
  if (!people.length) throw new Error("Pick who's travelling");
  const existing = Object.entries(S.doc.flights || {}).find(([, f]) => f.ident === id0 && f.date === date);
  if (existing) {
    const [id, f] = existing;
    await S.store.update({ [`flights.${id}.people`]: [...new Set([...(f.people || []), ...people])], [`flights.${id}.seats`]: { ...(f.seats || {}), ...seats } });
    return { id, merged: true };
  }
  const id = newId();
  const me = S.me && person(S.me);
  await S.store.update({
    [`flights.${id}`]: {
      ident: id0, date, people, seats, from, to, createdAt: nowIso(),
      events: [{ kind: 'added', text: `Added${me ? ' by ' + firstName(me) : ''}${source === 'scan' ? ' from a boarding pass' : ''}`, at: nowIso() }],
    },
  });
  // Look it up straight away if it's today (tomorrow's flights are looked up on the day, to save free lookups).
  if (S.mode === 'demo' || keys().airlabs ? date <= addDays(todayKey(), 1) && date >= addDays(todayKey(), -1) : date === todayKey()) lookupFlight(id, { force: true });
  return { id, merged: false };
}

async function submitAdd(form) {
  S.addIdent = form.ident.value.trim(); S.addDate = form.date.value;
  const btn = document.getElementById('add-btn');
  btn.disabled = true; btn.textContent = 'Adding…';
  try {
    const r = await addFlight({ ident: S.addIdent, date: S.addDate, people: [...S.addPicked] });
    S.addIdent = S.addDate = null; S.addPicked = null;
    toast(r.merged ? 'Added to the existing flight' : 'Flight added');
    go(`#/flight/${r.id}`);
  } catch (e) {
    toast(e.message);
    btn.disabled = false; btn.textContent = 'Add flight';
  }
}

// ---------------- Boarding pass scan ----------------
function handleBarcode(text) {
  const pass = parseBCBP(text);
  if (!pass) { toast("That barcode isn't a boarding pass. Try again."); return false; }
  const matched = matchPerson(pass, peopleList());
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
  const { pass, personId, others } = S.scan;
  const matched = person(personId);
  const A = S.airports;
  const people = peopleList();
  const legs = pass.legs.map((l) => {
    const o = A[l.from], d = A[l.to];
    return `<div class="panel" style="margin-top:12px">
      <div class="k">From the boarding pass</div>
      <div class="h-row" style="justify-content:space-between;margin-top:10px">
        <div><div class="code" style="font-size:24px">${esc(pretty(l.ident))}</div><div class="muted" style="font-weight:700;font-size:14px">${esc(dayLabel(l.date))}</div></div>
        <div style="text-align:right"><div style="font-size:22px;font-weight:var(--heavy)">${esc(l.from)} → ${esc(l.to)}</div>
          <div class="muted" style="font-weight:700;font-size:14px">${l.seat ? 'Seat ' + esc(l.seat) + ' · ' : ''}PNR ${esc(l.pnr)}</div></div>
      </div>
      <div class="muted" style="font-size:13px;margin-top:8px">${esc((o && o[1]) || l.from)} → ${esc((d && d[1]) || l.to)}. Times are looked up live after you add it.</div>
    </div>`;
  }).join('');
  const who = matched
    ? `<div class="row">${avatar(matched, 'lg')}<div class="grow"><b style="font-size:16px">${esc(matched.name)}</b><div class="muted" style="font-size:12px;font-weight:700">Matched from “${esc(pass.rawName)}”</div></div>
        <button class="btn small" data-act="unmatch">Change</button></div>`
    : `<div style="font-weight:800;margin-bottom:8px">Who is ${esc(pass.fullName || pass.rawName)}?</div>
       <div class="people-pick">${people.map((p) => `<button class="pick" data-act="match" data-id="${p.id}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>
       <div class="duo" style="margin-top:12px"><button class="btn small" data-act="new-from-pass" data-guest="0">Add ${esc(pass.firstName || 'them')} to family</button>
         <button class="btn small" data-act="new-from-pass" data-guest="1">Add as guest</button></div>`;
  const rest = people.filter((p) => p.id !== personId);
  const total = (matched ? 1 : 0) + others.size;
  const firstOther = person([...others][0]);
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/add" aria-label="Back">${ICON.back}</a><h1>Check and confirm</h1></div>
    <div class="ok-banner"><span class="avatar" style="background:var(--ok-fg);color:var(--card)">${ICON.check}</span><div>Boarding pass read${pass.legs.length > 1 ? ` · ${pass.legs.length} flights` : ''}</div></div>
    ${legs}
    <section class="panel"><div class="k" style="margin-bottom:10px">Passenger on the pass</div>${who}
      ${rest.length ? `<div style="height:1px;background:var(--line);margin:14px 0"></div><div style="font-weight:900;font-size:14px">Anyone else on this flight?</div>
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
  let firstId = null;
  try {
    for (const l of pass.legs) {
      const seats = personId && l.seat ? { [personId]: l.seat } : {};
      const r = await addFlight({ ident: l.ident, date: l.date, people, seats, source: 'scan', from: l.from, to: l.to });
      firstId = firstId || r.id;
    }
    S.scan = null;
    if (again) { toast('Added. Scan the next pass.'); go('#/scan'); } else go(`#/flight/${firstId}`);
  } catch (e) { toast(e.message); }
}

// ---------------- People ----------------
function personLine(p) {
  const vs = flightRows().map(vm).filter((v) => v.travellers.some((t) => t.id === p.id) && v.group !== 'past');
  const air = vs.find((v) => v.statusKey === 'air');
  if (air) return `<span class="s" style="color:var(--air-fg)">Flying now · ${esc(air.code)} to ${esc(air.dCity)}</span>`;
  const next = vs.filter((v) => !['landed', 'cancelled'].includes(v.statusKey)).sort((a, b) => (a.dep || a.depKey).localeCompare(b.dep || b.depKey))[0];
  if (!next) return `<span class="s">No upcoming flights</span>`;
  const when = next.depKey === todayKey() && next.dep ? `Today ${next.depText} IST` : dayLabel(next.depKey);
  const warn = next.statusKey === 'delayed' ? ' · delayed' : '';
  const route = next.f.origin ? ` · ${esc(next.o)} → ${esc(next.d)}` : ` · ${esc(next.code)}`;
  return `<span class="s" style="${warn ? 'color:var(--warn-fg)' : ''}">${p.is_guest ? 'Arriving' : 'Next'}: ${esc(when)}${route}${warn}</span>`;
}

function renderPeople() {
  setNav('people');
  document.title = 'People · Family Flights';
  const people = peopleList();
  const fromAdd = location.hash.includes('from=add');
  const showForm = S.showPersonForm || !people.length || fromAdd;
  const fam = people.filter((p) => !p.is_guest), guests = people.filter((p) => p.is_guest);
  const row = (p) => `<div class="prow"><a href="#/?p=${p.id}">${avatar(p, 'lg')}<span class="grow"><b>${esc(p.name)}${p.is_guest ? ' <span class="tag">GUEST</span>' : ''}</b>${personLine(p)}</span></a>
    <button class="icon-btn" style="border:0;background:transparent" data-act="remove-person" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">${ICON.x}</button></div>`;
  $app.innerHTML = `<div class="screen">
    <div class="top" style="align-items:flex-end"><div><div class="eyebrow">${esc(S.doc.name || '')}</div><h1>People</h1></div>
      ${people.length ? `<button class="btn ${showForm ? '' : 'primary'} pill" data-act="toggle-person-form" style="min-height:44px;font-size:14px">${showForm ? 'Close' : ICON.plus + 'Add person'}</button>` : ''}</div>
    ${showForm ? `<form class="panel stack" id="person-form" style="border:2px solid var(--accent);gap:14px" novalidate>
      <div style="font-size:17px;font-weight:var(--heavy)">${people.length ? 'New person' : 'Add your family'}</div>
      <div><label class="f" for="nm">Name</label><input class="input" id="nm" name="name" placeholder="e.g. Priya" autocomplete="off" required></div>
      <div class="duo"><button class="btn primary" type="submit" name="guest" value="0" style="font-size:15px;min-height:50px">Add to family</button>
        <button class="btn" type="submit" name="guest" value="1" style="border:2px solid var(--accent);color:var(--accent-text);min-height:50px">Add as guest</button></div>
      <div class="muted" style="font-size:12px;font-weight:700;margin-top:-4px">A colour is picked automatically. Guests are visitors you want to track.</div>
    </form>` : ''}
    ${fam.length ? `<h2 class="muted" style="font-size:16px;margin:20px 4px 10px">Family · ${fam.length}</h2><div class="plist">${fam.map(row).join('')}</div>` : ''}
    ${guests.length ? `<h2 class="muted" style="font-size:16px;margin:20px 4px 10px">Guests · ${guests.length}</h2><div class="plist guests">${guests.map(row).join('')}</div>` : ''}
    ${fromAdd && people.length ? `<a class="btn block" href="#/add" style="margin-top:16px">Back to adding the flight</a>` : ''}
  </div>`;
  const nm = document.getElementById('nm');
  if (nm && (fromAdd || S.showPersonForm)) nm.focus();
}

async function addPerson(name, guest) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!clean) throw new Error('Type a name first');
  const people = peopleList();
  const n = people.filter((p) => !!p.is_guest === !!guest).length;
  const id = newId(6);
  await S.store.update({ [`people.${id}`]: { name: clean, guest: !!guest, color: guest ? GUEST_COLORS[n % GUEST_COLORS.length] : PALETTE[n % PALETTE.length], createdAt: nowIso() } });
  return { id, name: clean };
}

async function submitPerson(form, guest) {
  try {
    const p = await addPerson(form.name.value, guest);
    if (location.hash.includes('from=add')) { (S.addPicked ||= new Set()).add(p.id); toast(`${p.name} added`); return go('#/add'); }
    toast(`${p.name} added${guest ? ' as a guest' : ''}`);
    if (!S.me && !guest && peopleList().filter((x) => !x.is_guest).length === 1) { S.me = p.id; ls.set('ff_me', p.id); }
    renderPeople();
  } catch (e) { toast(e.message); }
}

// ---------------- Settings ----------------
async function renderSettings() {
  setNav(null);
  const k = keys();
  const u = usage();
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const alerts = perm === 'unsupported' ? '<div class="muted">This browser can\'t show alerts.</div>'
    : isIOS && !standalone ? '<div class="warn-banner">On iPhone, first tap Share → <b>Add to Home Screen</b>, open the app from there, then turn alerts on here.</div>'
    : perm === 'granted' ? '<div style="font-weight:800;color:var(--ok-fg)">Alerts are on for this phone</div><button class="btn small block" data-act="alert-test" style="margin-top:10px">Show a test alert</button>'
    : perm === 'denied' ? '<div class="muted">Alerts are blocked. Allow notifications for this site in your browser settings.</div>'
    : '<button class="btn primary block" data-act="alerts-on">Turn on alerts</button>';
  const link = S.mode === 'firebase' ? makeJoinLink(S.config, S.familyId, S.doc.name) : null;
  $app.innerHTML = `<div class="screen">
    <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>Settings</h1></div>
    ${link ? `<section class="panel"><h3>Share with the family</h3>
      <div class="muted" style="font-size:13px;margin:-6px 0 10px">Anyone who opens this link joins and sees every flight. Share it only with family.</div>
      <div class="duo"><button class="btn primary" data-act="share" style="font-size:15px;min-height:48px">Share link</button><button class="btn" data-act="copy-link">Copy link</button></div></section>`
      : S.mode === 'local' ? `<section class="panel"><h3>Share with the family</h3><div class="muted" style="font-size:13px">This app is set to <b>this phone only</b>. To share with the family, set up a free Firebase family space (see the guide), then choose <b>Start over</b> below.</div></section>` : ''}
    <section class="panel"><h3>Look</h3><div class="seg">
      <button data-act="set-theme" data-theme="warm" aria-pressed="${S.theme === 'warm'}">Warm</button>
      <button data-act="set-theme" data-theme="dark" aria-pressed="${S.theme === 'dark'}">Dark flight board</button></div></section>
    <section class="panel"><h3>Alerts</h3>${alerts}
      <div class="muted" style="font-size:12px;margin-top:8px">Alerts arrive while the app is open or in the background on at least one family phone.</div></section>
    <section class="panel"><h3>Who uses this phone?</h3>
      <div class="muted" style="font-size:13px;margin:-6px 0 10px">Pre-selects you when adding flights.</div>
      <div class="people-pick">${peopleList().filter((p) => !p.is_guest).map((p) => `<button class="pick" data-act="set-me" data-id="${p.id}" aria-pressed="${S.me === p.id}">${avatar(p)}${esc(p.name)}</button>`).join('') || '<span class="muted">Add people first.</span>'}</div></section>
    ${S.mode !== 'demo' ? `<form class="panel stack" id="keys-form" style="gap:14px" novalidate><h3 style="margin:0">Flight data keys</h3>
      <div class="muted" style="font-size:13px;margin-top:-8px">Free, no card. Saved for the whole family.</div>
      <div><label class="f" for="k2">Aviationstack key <span class="muted">(needed)</span></label><input class="input" id="k2" name="aviationstack" value="${esc(k.aviationstack || '')}" autocomplete="off" spellcheck="false" placeholder="Paste from aviationstack.com dashboard" style="font-size:14px">
        <div class="muted" style="font-size:12px;margin-top:4px">${u.avs || 0} of ${AVS_MONTHLY_CAP} lookups used this month · live positions are free and unlimited</div></div>
      <div><label class="f" for="k1">AirLabs key <span class="muted">(optional, if you have one)</span></label><input class="input" id="k1" name="airlabs" value="${esc(k.airlabs || '')}" autocomplete="off" spellcheck="false" placeholder="Leave empty if you don't have one" style="font-size:14px">
        ${k.airlabs ? `<div class="muted" style="font-size:12px;margin-top:4px">${u.airlabs || 0} of ${AIRLABS_MONTHLY_CAP} lookups used this month</div>` : ''}</div>
      <details><summary class="muted" style="font-weight:800;cursor:pointer">Advanced: proxy address</summary>
        <input class="input" name="proxy" value="${esc(k.proxy || '')}" placeholder="Only if the guide tells you to" style="font-size:14px;margin-top:8px"></details>
      <button class="btn primary block" type="submit">Save keys</button></form>` : ''}
    <button class="btn block danger" data-act="leave" style="margin:16px 0 24px">${S.mode === 'firebase' ? 'Leave this family on this phone' : 'Start over'}</button>
  </div>`;
}

// ---------------- First-time setup ----------------
const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /families/{familyId} {
      allow get, create, update: if familyId.size() >= 20;
      allow list, delete: if false;
    }
  }
}`;

function renderWelcome(path) {
  setNav(null);
  if (path === '/setup') {
    $app.innerHTML = `<div class="screen">
      <div class="bar"><a class="icon-btn" href="#/" aria-label="Back">${ICON.back}</a><h1>Family space</h1></div>
      <form class="stack" id="setup-form" novalidate>
        <div class="muted" style="font-weight:700">A free Firebase project keeps everyone's flights in sync. It takes about 5 minutes; the guide has screenshots-free steps.</div>
        <div><label class="f" for="fam">Family name</label><input class="input" id="fam" name="name" placeholder="e.g. Sharma Family" required></div>
        <div><label class="f" for="cfg">Firebase web app config</label>
          <textarea class="input" id="cfg" name="config" rows="7" style="padding:12px;font-size:13px;font-family:var(--mono)" placeholder="Paste the firebaseConfig = { apiKey: ... } block"></textarea></div>
        <details class="panel" style="margin:0"><summary style="font-weight:800;cursor:pointer">Firestore rules to paste (Firestore → Rules)</summary>
          <pre style="white-space:pre-wrap;font-size:12px;font-family:var(--mono)">${esc(RULES)}</pre><button type="button" class="btn small" data-act="copy-rules">Copy rules</button></details>
        <button class="btn primary block" type="submit">Create family space</button>
      </form></div>`;
    return;
  }
  $app.innerHTML = `<div class="center">
    <div style="text-align:center"><h1 style="font-size:34px">Family Flights</h1>
      <p class="muted" style="font-weight:700">Track everyone's flights in one place.</p></div>
    <a class="btn primary block" href="#/setup">Set up for my family</a>
    <button class="btn block" data-act="start-local">Use on this phone only</button>
    <button class="btn block" data-act="start-demo">Try the demo</button>
    <p class="muted" style="text-align:center;font-size:13px">Already set up? Open the family link someone shared with you.</p>
  </div>`;
}

async function createFamily(form) {
  const config = parseFirebaseConfig(form.config.value);
  if (!config) return toast("That doesn't look like a Firebase config. Copy the whole firebaseConfig block.", 6000);
  const name = form.name.value.trim() || 'Our Family';
  const familyId = newId(24);
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = 'Creating…';
  try {
    const store = new FirebaseStore(config, familyId);
    await store.init();
    await Promise.race([store.create({ name, createdAt: nowIso(), people: {}, flights: {}, keys: {}, usage: {} }), new Promise((_, rej) => setTimeout(() => rej(new Error('Firebase did not answer. Check Firestore is created and the rules are published.')), 15000))]);
    ls.set('ff_family', JSON.stringify({ mode: 'firebase', config, familyId }));
    await connect();
    toast('Family space ready. Share the link from Settings.', 6000);
    go('#/people');
  } catch (e) {
    toast(e.message, 8000);
    btn.disabled = false; btn.textContent = 'Create family space';
  }
}

function seedDemo() {
  const now = nowIso(), t = todayKey();
  const p = (name, color, guest = false) => ({ name, color, guest, createdAt: now });
  return {
    name: 'Sharma Family', createdAt: now, keys: {}, usage: {},
    people: { priya: p('Priya', PALETTE[0]), rahul: p('Rahul', PALETTE[1]), meera: p('Meera', PALETTE[2]), arjun: p('Arjun', PALETTE[3]), ravi: p('Ravi Uncle', GUEST_COLORS[0], true) },
    flights: {
      f1: { ident: '6E2134', date: t, people: ['priya', 'arjun'], seats: { priya: '12A', arjun: '12B' }, createdAt: now, events: [{ kind: 'added', text: 'Added by Priya from a boarding pass', at: now }] },
      f2: { ident: 'EK507', date: t, people: ['rahul'], createdAt: now, events: [] },
      f3: { ident: 'AI865', date: addDays(t, 1), people: ['meera'], createdAt: now, events: [] },
      f4: { ident: 'SQ422', date: addDays(t, 5), people: ['ravi'], from: 'SIN', to: 'BOM', createdAt: now, events: [] },
    },
  };
}

// ---------------- Who am I ----------------
function renderWhoAmI() {
  setNav(null);
  const fam = peopleList().filter((p) => !p.is_guest);
  if (!fam.length) return go('#/');
  $app.innerHTML = `<div class="center">
    <div><h1>Who are you?</h1><p class="muted" style="font-weight:700">So the app can pre-select you when you add a flight.</p></div>
    <div class="people-pick">${fam.map((p) => `<button class="pick" data-act="set-me" data-id="${p.id}" data-next="1">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>
    <a class="btn" href="#/">Skip</a></div>`;
}

function renderMissing() {
  setNav(null);
  $app.innerHTML = `<div class="center"><h1>Family not found</h1>
    <p class="muted">This family space is empty or was removed. Ask for a fresh family link.</p>
    <button class="btn" data-act="leave">Start over</button></div>`;
}

function setTheme(t) {
  S.theme = t;
  document.documentElement.dataset.theme = t;
  ls.set('ff_theme', t);
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#0B0E13' : '#FFF7EE';
  route();
}

// ---------------- events ----------------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'A') return;
  e.preventDefault();
  try {
    switch (act) {
      case 'filter':
        S.filter = id; sessionStorage.setItem('ff_filter', S.filter);
        if (location.hash.includes('?')) history.replaceState(null, '', '#/');
        return renderHome();
      case 'theme': return setTheme(S.theme === 'dark' ? 'warm' : 'dark');
      case 'set-theme': return setTheme(el.dataset.theme);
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
      case 'new-from-pass': { const p = await addPerson(S.scan.pass.firstName || S.scan.pass.fullName, el.dataset.guest === '1'); S.scan.personId = p.id; return renderConfirm(); }
      case 'confirm-add': return confirmAdd(el.dataset.again === '1');
      case 'toggle-person-form': S.showPersonForm = !S.showPersonForm; return renderPeople();
      case 'remove-person': {
        const p = person(id);
        if (!p || !confirm(`Remove ${p.name}? Their flights stay for anyone else on them.`)) return;
        const ch = { [`people.${id}`]: DELETE };
        for (const [fid, f] of Object.entries(S.doc.flights || {})) if ((f.people || []).includes(id)) ch[`flights.${fid}.people`] = f.people.filter((x) => x !== id);
        await S.store.update(ch);
        return;
      }
      case 'edit-travellers': S.editTravellers = true; return route();
      case 'tt': {
        const fid = location.hash.split('/')[2];
        const cur = new Set(S.doc.flights[fid].people || []);
        cur.has(id) ? cur.delete(id) : cur.add(id);
        if (!cur.size) return toast('A flight needs at least one traveller');
        await S.store.update({ [`flights.${fid}.people`]: [...cur] });
        return;
      }
      case 'edit-done': S.editTravellers = false; return route();
      case 'refresh': {
        const f = S.doc.flights[id];
        if (f.fetchedAt && Date.now() - Date.parse(f.fetchedAt) < 5 * 60000 && S.mode !== 'demo') return toast('Checked less than 5 minutes ago');
        el.disabled = true; el.textContent = 'Checking…';
        await lookupFlight(id, { force: true });
        return toast('Up to date');
      }
      case 'remove-flight': {
        if (!confirm(`Remove ${pretty(S.doc.flights[id].ident)} for everyone?`)) return;
        go('#/');
        await S.store.update({ [`flights.${id}`]: DELETE });
        return toast('Flight removed');
      }
      case 'set-me':
        S.me = id; ls.set('ff_me', id);
        if (el.dataset.next) return go('#/');
        return renderSettings();
      case 'alerts-on': {
        const r = await Notification.requestPermission();
        toast(r === 'granted' ? 'Alerts turned on' : 'Alerts were not allowed');
        return renderSettings();
      }
      case 'alert-test': return showNotification('Family Flights', 'Alerts are working on this phone.', 'test');
      case 'share': {
        const link = makeJoinLink(S.config, S.familyId, S.doc.name);
        if (navigator.share) return navigator.share({ title: 'Family Flights', text: `Track our family's flights: ${S.doc.name}`, url: link }).catch(() => {});
        await navigator.clipboard.writeText(link); return toast('Link copied');
      }
      case 'copy-link': await navigator.clipboard.writeText(makeJoinLink(S.config, S.familyId, S.doc.name)); return toast('Link copied');
      case 'copy-rules': await navigator.clipboard.writeText(RULES); return toast('Rules copied');
      case 'start-local':
        ls.set('ff_family', JSON.stringify({ mode: 'local' }));
        await connect();
        if (!S.doc) await S.store.create({ name: 'Our Family', createdAt: nowIso(), people: {}, flights: {}, keys: {}, usage: {} });
        return go('#/people');
      case 'start-demo':
        ls.set('ff_family', JSON.stringify({ mode: 'demo' }));
        await connect();
        await S.store.create(seedDemo());
        return go('#/');
      case 'leave':
        if (!confirm(S.mode === 'firebase' ? 'Leave the family on this phone? The family keeps its flights; you can rejoin with the link.' : 'Start over? Flights saved on this phone will be deleted.')) return;
        if (S.mode !== 'firebase') localStorage.removeItem(storeKey());
        ls.set('ff_family', null); S.store = null; S.doc = undefined; S.mode = null;
        return go('#/');
    }
  } catch (err) { console.error(err); toast(err.message || 'Something went wrong'); }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    if (form.id === 'add-form') return submitAdd(form);
    if (form.id === 'person-form') return submitPerson(form, e.submitter ? e.submitter.value === '1' : false);
    if (form.id === 'setup-form') return createFamily(form);
    if (form.id === 'keys-form') {
      await S.store.update({ 'keys.airlabs': form.airlabs.value.trim(), 'keys.aviationstack': form.aviationstack.value.trim(), 'keys.proxy': form.proxy.value.trim() });
      toast('Keys saved for the whole family');
      for (const [id, f] of Object.entries(S.doc.flights || {})) if (!f.data) await S.store.update({ [`flights.${id}.fetchedAt`]: DELETE, [`flights.${id}.note`]: DELETE });
      refreshDue();
    }
  } catch (err) { toast(err.message); }
});

$file.addEventListener('change', () => onUpload($file.files[0]));
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/flight/')) S.editTravellers = false; if (location.hash.startsWith('#join=')) return join(); route(); });
// Every minute: fetch what's due, and refresh the 'lands in X min' text on the home screen.
setInterval(() => { refreshDue(); const p = location.hash.replace(/^#/, '').split('?')[0]; if (!document.hidden && (p === '/' || p === '') && S.doc) route(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDue(); });

// ---------------- start ----------------
const storeKey = () => (S.mode === 'demo' ? 'ff_demo_doc' : 'ff_local_doc');

async function connect() {
  let saved = null;
  try { saved = JSON.parse(ls.get('ff_family') || 'null'); } catch { /* ignore */ }
  if (!saved) { S.store = null; return; }
  S.mode = saved.mode;
  S.doc = undefined;
  if (saved.mode === 'firebase') {
    S.config = saved.config; S.familyId = saved.familyId;
    S.store = new FirebaseStore(saved.config, saved.familyId);
    await S.store.init();
    S.store.subscribe(onData, (err) => { $app.innerHTML = `<div class="center"><h1>Can't open the family</h1><p class="muted">${esc(err.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`; });
  } else {
    S.familyId = saved.mode;
    S.store = new LocalStore(storeKey());
    await S.store.init();
    S.store.subscribe(onData);
  }
}

async function join() {
  const j = readJoinLink(location.hash);
  history.replaceState(null, '', location.pathname + '#/');
  if (!j) return toast("That family link isn't complete. Ask for it again.");
  ls.set('ff_family', JSON.stringify({ mode: 'firebase', config: j.config, familyId: j.familyId }));
  await connect();
  toast(`Joined ${j.name || 'the family'}`);
  if (!S.me) setTimeout(() => peopleList().some((p) => !p.is_guest) && go('#/whoami'), 1500);
}

(async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  document.querySelector('meta[name=theme-color]').content = S.theme === 'dark' ? '#0B0E13' : '#FFF7EE';
  try {
    S.airports = await fetch('data/airports.json').then((r) => r.json());
  } catch {
    $app.innerHTML = '<div class="center"><h1>Can\'t load the app</h1><p class="muted">Check your internet connection and try again.</p></div>';
    return;
  }
  try {
    if (location.hash.startsWith('#join=')) await join();
    else await connect();
  } catch (e) {
    $app.innerHTML = `<div class="center"><h1>Can't connect</h1><p class="muted">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/');
  route();
})();
