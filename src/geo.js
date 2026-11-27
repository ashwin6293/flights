// "Over Udaipur, Rajasthan, India" - works out where a plane is from its
// position, using free Natural Earth data bundled with the app (no API calls).

let data = null;
let loading = null;

export const setGeoData = (d) => { data = d; };

export function loadGeo() {
  if (data) return Promise.resolve(data);
  if (!loading) loading = fetch('data/geo.json').then((r) => r.json()).then((d) => (data = d));
  return loading;
}

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export function distanceKm(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inShape = (lon, lat, polys) => polys.some((p) => inRing(lon, lat, p[0]));

export function describePlace(lat, lon) {
  if (!data) return null;
  const country = data.countries.find((c) => inShape(lon, lat, c.p));
  // Nearest town/city (prefer ones in the same country).
  let best = null, bestD = Infinity;
  for (const p of data.places) {
    if (Math.abs(p[3] - lat) > 4 || Math.abs(p[4] - lon) > 4) continue;
    if (country && p[2] && p[2] !== country.n && !country.n.startsWith(p[2]) && !p[2].startsWith(country.n)) continue;
    const d = distanceKm([lat, lon], [p[3], p[4]]);
    if (d < bestD) { bestD = d; best = p; }
  }
  // State / province from its borders (more reliable than the town's label).
  const state = data.states ? data.states.find((s) => (Math.abs(s.p[0][0][0][1] - lat) < 30) && inShape(lon, lat, s.p)) : null;
  const countryName = country ? country.n : state ? state.c : null;
  if (countryName) {
    const stateName = state ? state.n : best ? best[1] : null;
    if (best && bestD < 150) {
      const where = [best[0], stateName && stateName !== best[0] ? stateName : null, countryName].filter(Boolean).join(', ');
      return { text: (bestD < 30 ? 'Over ' : 'Near ') + where, short: 'Over ' + [stateName || best[0], countryName].join(', ') };
    }
    const where = [stateName, countryName].filter(Boolean).join(', ');
    return { text: 'Over ' + where, short: 'Over ' + where };
  }
  const sea = data.seas.find((s) => inShape(lon, lat, s.p));
  const seaName = sea ? (/^(the )/i.test(sea.n) ? sea.n : 'the ' + sea.n) : 'the sea';
  const off = best && bestD < 200 ? ` · ${Math.round(bestD)} km off ${best[0]}` : '';
  return { text: 'Over ' + seaName + off, short: 'Over ' + seaName };
}
