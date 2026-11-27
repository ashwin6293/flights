// Where the family's data lives.
//   FirebaseStore: one shared Firestore document per family (free Spark plan,
//                  no card). Every phone sees changes instantly.
//   LocalStore:    this phone only (also used by the demo).
// Both take updates as { 'flights.abc.people': [...], 'people.xyz': DELETE }.

export const DELETE = { __op: 'delete' };
export const INC = (n) => ({ __op: 'inc', n });

const FIREBASE_VERSION = '13.4.0';

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof o[keys[i]] !== 'object' || o[keys[i]] === null) o[keys[i]] = {};
    o = o[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (value === DELETE) delete o[last];
  else if (value && value.__op === 'inc') o[last] = (Number(o[last]) || 0) + value.n;
  else o[last] = value;
}

export class LocalStore {
  constructor(key) { this.key = key; this.doc = null; this.cbs = []; }
  async init() {
    try { this.doc = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch { this.doc = null; }
    window.addEventListener('storage', (e) => {
      if (e.key !== this.key) return;
      try { this.doc = JSON.parse(e.newValue || 'null'); } catch { /* ignore */ }
      this.emit();
    });
  }
  subscribe(cb) { this.cbs.push(cb); cb(this.doc); }
  emit() { this.cbs.forEach((cb) => cb(this.doc)); }
  save() { localStorage.setItem(this.key, JSON.stringify(this.doc)); this.emit(); }
  async create(doc) { this.doc = doc; this.save(); }
  async update(changes) {
    if (!this.doc) this.doc = {};
    for (const [p, v] of Object.entries(changes)) setPath(this.doc, p, v);
    this.save();
  }
}

export class FirebaseStore {
  constructor(config, familyId) { this.config = config; this.familyId = familyId; this.doc = undefined; }
  async init() {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
    let appMod;
    try {
      appMod = await import(`${base}/firebase-app.js`);
      this.fs = await import(`${base}/firebase-firestore.js`);
    } catch {
      throw new Error("Couldn't load Firebase. Check the internet connection and try again.");
    }
    const app = appMod.getApps().find((a) => a.name === 'ff') || appMod.initializeApp(this.config, 'ff');
    let db;
    try {
      db = this.fs.initializeFirestore(app, { localCache: this.fs.persistentLocalCache() });
    } catch {
      db = this.fs.getFirestore(app);
    }
    this.ref = this.fs.doc(db, 'families', this.familyId);
  }
  subscribe(cb, onError) {
    this.fs.onSnapshot(this.ref, (snap) => { this.doc = snap.exists() ? snap.data() : null; cb(this.doc); }, onError);
  }
  async create(doc) { await this.fs.setDoc(this.ref, doc); }
  async update(changes) {
    const out = {};
    for (const [p, v] of Object.entries(changes)) {
      out[p] = v === DELETE ? this.fs.deleteField() : v && v.__op === 'inc' ? this.fs.increment(v.n) : v;
    }
    await this.fs.updateDoc(this.ref, out);
  }
}

// Family link: everything another phone needs to join, packed into the URL.
export function makeJoinLink(config, familyId, name) {
  const packed = btoa(unescape(encodeURIComponent(JSON.stringify({ c: config, f: familyId, n: name }))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return location.origin + location.pathname + '#join=' + packed;
}

export function readJoinLink(hash) {
  const m = String(hash).match(/#join=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const s = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const j = JSON.parse(decodeURIComponent(escape(atob(s + '='.repeat((4 - (s.length % 4)) % 4)))));
    if (!j.c || !j.f) return null;
    return { config: j.c, familyId: j.f, name: j.n || '' };
  } catch {
    return null;
  }
}

// Accepts the snippet Firebase shows ("const firebaseConfig = { apiKey: "...", ... }")
// or plain JSON, without running it as code.
export function parseFirebaseConfig(text) {
  const out = {};
  for (const k of ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId']) {
    const m = String(text).match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`));
    if (m) out[k] = m[1];
  }
  return out.apiKey && out.projectId ? out : null;
}

export const newId = (n = 8) => {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return [...a].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
};
