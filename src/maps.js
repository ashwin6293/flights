// Map drawing with Leaflet + free CARTO/OpenStreetMap tiles.
/* global L */

// OpenStreetMap's own tiles: free, no key. The dark theme darkens them with CSS.
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIB = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;

// Points along the shortest path on the globe between a and b ([lat, lon]).
export function greatCircle(a, b, n = 64) {
  const [la1, lo1, la2, lo2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
  if (d === 0) return [a, b];
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
    const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    pts.push([deg(Math.atan2(z, Math.sqrt(x * x + y * y))), deg(Math.atan2(y, x))]);
  }
  // Keep longitudes continuous across the date line.
  for (let i = 1; i < pts.length; i++) {
    while (pts[i][1] - pts[i - 1][1] > 180) pts[i][1] -= 360;
    while (pts[i][1] - pts[i - 1][1] < -180) pts[i][1] += 360;
  }
  return pts;
}

export function bearing(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

const PLANE_PATH = 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z';

function planeIcon(heading, size = 30, est = false) {
  // The plane drawing points north-east (45°); turn it to the real heading.
  const rot = Math.round((heading || 0) - 45);
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div class="plane-icon${est ? ' est' : ''}" style="width:${size}px;height:${size}px"><svg width="${size * 0.6}" height="${size * 0.6}" viewBox="0 0 24 24" style="transform:rotate(${rot}deg)" aria-hidden="true"><path d="${PLANE_PATH}" fill="currentColor"/></svg></div>`,
  });
}

function airportDot(map, pt, code, filled, style) {
  L.circleMarker(pt, { radius: 5, color: style.ink, weight: 2, fillColor: filled ? style.ink : style.card, fillOpacity: 1 }).addTo(map);
  L.marker(pt, { icon: L.divIcon({ className: 'ap-label', html: code, iconSize: [36, 14], iconAnchor: [-6, 16] }), interactive: false }).addTo(map);
}

function cssVars() {
  const cs = getComputedStyle(document.documentElement);
  return { accent: cs.getPropertyValue('--accent').trim(), ink: cs.getPropertyValue('--ink').trim(), card: cs.getPropertyValue('--card').trim() };
}

// Draw one flight. vm = view model from app.js (needs o, d, track, pos, heading).
export function drawFlight(el, vm, { interactive = false, theme = 'warm' } = {}) {
  if (!window.L || !vm.oPt || !vm.dPt) return null;
  const style = cssVars();
  const map = L.map(el, {
    zoomControl: interactive, attributionControl: true, dragging: interactive, scrollWheelZoom: false,
    doubleClickZoom: interactive, boxZoom: false, keyboard: interactive, touchZoom: interactive, tap: false,
    zoomSnap: 0.25, fadeAnimation: false, zoomAnimation: interactive, markerZoomAnimation: interactive,
  });
  map.attributionControl.setPrefix(false);
  L.tileLayer(TILE_URL, { attribution: ATTRIB, maxZoom: 12, className: 'ff-tiles' }).addTo(map);

  const full = greatCircle(vm.oPt, vm.dPt);
  const pos = vm.pos ? [vm.pos.lat, vm.pos.lon] : null;
  // Fix longitude wrap of the plane relative to the line.
  if (pos) { while (pos[1] - full[0][1] > 180) pos[1] -= 360; while (pos[1] - full[0][1] < -180) pos[1] += 360; }

  const est = vm.pos && vm.pos.estimated;
  if (pos) {
    // Path still to fly: dashed.
    L.polyline(greatCircle(pos, full[full.length - 1], 40), { color: style.accent, weight: 2, opacity: 0.55, dashArray: '5 7' }).addTo(map);
    if (est) {
      // Seen part: solid. Estimated part (since it was last seen, or since take-off): dotted.
      const seen = vm.pos.seenPt;
      if (seen) L.polyline(vm.track && vm.track.length > 1 ? [full[0], ...vm.track, seen] : greatCircle(full[0], seen, 40), { color: style.accent, weight: 4, opacity: 0.95, lineCap: 'round' }).addTo(map);
      L.polyline(greatCircle(seen || full[0], pos, 30), { color: style.accent, weight: 3.5, opacity: 0.8, dashArray: '1 7', lineCap: 'round' }).addTo(map);
    } else {
      // Path flown: the recorded track, else a line from origin.
      const flown = vm.track && vm.track.length > 1 ? [full[0], ...vm.track, pos] : greatCircle(full[0], pos, 40);
      L.polyline(flown, { color: style.accent, weight: 4, opacity: 0.95, lineCap: 'round' }).addTo(map);
    }
  } else if (vm.statusKey === 'landed') {
    // Flown: solid, along the recorded track when there is one.
    L.polyline(vm.track && vm.track.length > 1 ? [full[0], ...vm.track, full[full.length - 1]] : full, { color: style.accent, weight: 4, opacity: 0.95, lineCap: 'round' }).addTo(map);
  } else {
    L.polyline(full, { color: style.accent, weight: 2.5, opacity: 0.7, dashArray: '5 7' }).addTo(map);
  }
  airportDot(map, full[0], vm.o, false, style);
  airportDot(map, full[full.length - 1], vm.d, true, style);
  if (pos) {
    L.marker(pos, { icon: planeIcon(vm.heading, interactive ? 30 : 24, est), interactive: false, zIndexOffset: 500 }).addTo(map);
    if (est) L.marker(pos, { icon: L.divIcon({ className: 'est-label', html: 'Estimated', iconSize: [64, 14], iconAnchor: interactive ? [-18, 7] : [-14, 7] }), interactive: false, zIndexOffset: 600 }).addTo(map);
  } else if (vm.notOff) L.marker(full[0], { icon: planeIcon(bearing(full[0], full[1]), interactive ? 26 : 22, true), interactive: false, zIndexOffset: 500 }).addTo(map);
  else if (vm.statusKey === 'landed') L.marker(full[full.length - 1], { icon: planeIcon(bearing(full[full.length - 2], full[full.length - 1]), 26), interactive: false }).addTo(map);

  const bounds = L.latLngBounds(full);
  if (pos) bounds.extend(pos);
  map.fitBounds(bounds, { padding: interactive ? [40, 40] : [24, 24], maxZoom: 8, animate: false });
  setTimeout(() => { try { if (map._container && map._container.isConnected) map.invalidateSize(false); } catch { /* map was closed */ } }, 50);
  return map;
}

// Tiny route drawing for upcoming cards (no map tiles needed).
export function routeThumb(vm) {
  if (!vm.oPt || !vm.dPt) return `<svg class="thumb" viewBox="0 0 96 80" aria-hidden="true"></svg>`;
  const pts = greatCircle(vm.oPt, vm.dPt, 24);
  const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1]);
  const [minLa, maxLa, minLo, maxLo] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const span = Math.max(maxLa - minLa, (maxLo - minLo) * 0.8, 1);
  const cx = (minLo + maxLo) / 2, cy = (minLa + maxLa) / 2;
  const sx = (lo) => 48 + ((lo - cx) / span) * 60, sy = (la) => 40 - ((la - cy) / span) * 50;
  const d = pts.map((p, i) => (i ? 'L' : 'M') + sx(p[1]).toFixed(1) + ' ' + sy(p[0]).toFixed(1)).join(' ');
  const [o, e] = [pts[0], pts[pts.length - 1]];
  return `<svg class="thumb" viewBox="0 0 96 80" aria-hidden="true">
    <path d="M0 50 C20 36 40 30 56 40 C70 48 80 62 96 60 L96 80 L0 80 Z" fill="var(--map-land)"/>
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.4"${vm.statusKey === 'landed' ? '' : ' stroke-dasharray="3 4"'} stroke-linecap="round"/>
    <circle cx="${sx(o[1]).toFixed(1)}" cy="${sy(o[0]).toFixed(1)}" r="4" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>
    <circle cx="${sx(e[1]).toFixed(1)}" cy="${sy(e[0]).toFixed(1)}" r="4" fill="var(--ink)"/>
  </svg>`;
}
