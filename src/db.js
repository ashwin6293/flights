// Data layer. Two interchangeable back ends with the same methods:
//   FirebaseDB - the real shared database (Firestore + anonymous sign-in).
//   LocalDB    - the demo, kept on this phone; it enforces the same rules.
//
// Firestore layout
//   familyNames/{slug}               { familyId, name, createdAt }      - makes names unique
//   families/{fid}                   { name, slug, createdAt, admins[], people{}, flights{} }
//   families/{fid}/members/{uid}     { joinedAt, personId, label }     - phones in the family
//   families/{fid}/joins/{uid}       { code }   - write-only; rules compare it to the secret
//   secrets/{fid}                    { code }   - only admins can read
//   flightCache/{IDENT_DATE}         shared flight data, so one lookup serves every family
//   meta/config, meta/usage          data keys and lookup counts (shared)
//
// Updates are written as { 'a.b.c': value }, with DELETE and INC(n) helpers.

export const DELETE = { __op: 'delete' };
export const INC = (n) => ({ __op: 'inc', n });
const FIREBASE_VERSION = '13.4.0';

export const slugify = (name) => String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export const newId = (n = 10) => {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return [...a].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
};

export class AppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof o[keys[i]] !== 'object' || o[keys[i]] === null || Array.isArray(o[keys[i]])) o[keys[i]] = {};
    o = o[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (value === DELETE) delete o[last];
  else if (value && value.__op === 'inc') o[last] = (Number(o[last]) || 0) + value.n;
  else o[last] = value === undefined ? null : JSON.parse(JSON.stringify(value));
}
const hasNestedArray = (v) => (Array.isArray(v) ? v.some((x) => Array.isArray(x) || hasNestedArray(x)) : v && typeof v === 'object' && !v.__op ? Object.values(v).some(hasNestedArray) : false);

// ---------------------------------------------------------------- Firebase
export class FirebaseDB {
  constructor(config) { this.config = config; this.kind = 'firebase'; }

  async init() {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
    let appMod, authMod;
    try {
      appMod = await import(`${base}/firebase-app.js`);
      authMod = await import(`${base}/firebase-auth.js`);
      this.fs = await import(`${base}/firebase-firestore.js`);
    } catch {
      throw new AppError('offline', "Couldn't load the app's database. Check the internet connection and try again.");
    }
    const app = appMod.getApps().find((a) => a.name === 'ff') || appMod.initializeApp(this.config, 'ff');
    try { this.db = this.fs.initializeFirestore(app, { localCache: this.fs.persistentLocalCache() }); } catch { this.db = this.fs.getFirestore(app); }
    const auth = authMod.getAuth(app);
    this.uid = await new Promise((resolve, reject) => {
      const stop = authMod.onAuthStateChanged(auth, async (user) => {
        if (user) { stop(); resolve(user.uid); return; }
        try { await authMod.signInAnonymously(auth); } catch (e) {
          stop();
          reject(new AppError('auth', /operation-not-allowed|admin-restricted/.test(e.code || '') ? 'Anonymous sign-in is not turned on in Firebase (see the setup guide, step 1).' : "Couldn't sign in: " + e.message));
        }
      });
    });
    return this.uid;
  }

  ref(path) { return this.fs.doc(this.db, ...path.split('/')); }

  toFs(changes) {
    const out = {};
    for (const [p, v] of Object.entries(changes)) out[p] = v === DELETE ? this.fs.deleteField() : v && v.__op === 'inc' ? this.fs.increment(v.n) : v;
    return out;
  }

  watch(path, cb, onError) {
    return this.fs.onSnapshot(this.ref(path), (s) => cb(s.exists() ? s.data() : null), (e) => onError && onError(e));
  }

  watchMembers(fid, cb, onError) {
    return this.fs.onSnapshot(this.fs.collection(this.db, 'families', fid, 'members'), (qs) => {
      const out = {};
      qs.forEach((d) => { out[d.id] = d.data(); });
      cb(out);
    }, (e) => onError && onError(e));
  }

  async get(path) { const s = await this.fs.getDoc(this.ref(path)); return s.exists() ? s.data() : null; }

  async update(path, changes) {
    if (hasNestedArray(changes)) throw new AppError('bad-data', 'Internal error: nested lists cannot be saved');
    await this.fs.updateDoc(this.ref(path), this.toFs(changes));
  }

  // Create the document if missing, merging the given top-level fields.
  async ensure(path, data) { await this.fs.setDoc(this.ref(path), data, { merge: true }); }

  async findFamily(name) {
    const slug = slugify(name);
    if (!slug) return null;
    const d = await this.get(`familyNames/${slug}`);
    return d ? { familyId: d.familyId, name: d.name, slug } : null;
  }

  async createFamily({ name, code, people }) {
    const slug = slugify(name);
    const fid = newId(20);
    const now = new Date().toISOString();
    const b = this.fs.writeBatch(this.db);
    b.set(this.ref(`familyNames/${slug}`), { familyId: fid, name, createdAt: now });
    b.set(this.ref(`families/${fid}`), { name, slug, createdAt: now, admins: [this.uid], people, flights: {} });
    b.set(this.ref(`secrets/${fid}`), { code });
    b.set(this.ref(`families/${fid}/members/${this.uid}`), { joinedAt: now, personId: Object.keys(people)[0] || null });
    try {
      await b.commit();
    } catch (e) {
      if (/permission|already/i.test(e.code + e.message) && (await this.findFamily(name))) throw new AppError('name-taken', `The name "${name}" is already taken. Try another.`);
      throw e;
    }
    return fid;
  }

  async joinFamily(fid, code) {
    await this.fs.setDoc(this.ref(`families/${fid}/joins/${this.uid}`), { code: String(code), at: new Date().toISOString() });
    try {
      await this.fs.setDoc(this.ref(`families/${fid}/members/${this.uid}`), { joinedAt: new Date().toISOString(), personId: null });
    } catch (e) {
      if (/permission/i.test(e.code + e.message)) throw new AppError('wrong-code', "That code isn't right. Ask the family's admin for it.");
      throw e;
    }
  }

  async setMember(fid, uid, data) { await this.fs.setDoc(this.ref(`families/${fid}/members/${uid}`), data, { merge: true }); }

  async removeMember(fid, uid) {
    const b = this.fs.writeBatch(this.db);
    b.delete(this.ref(`families/${fid}/members/${uid}`));
    b.delete(this.ref(`families/${fid}/joins/${uid}`));
    await b.commit();
  }

  async getCode(fid) { const d = await this.get(`secrets/${fid}`); return d ? d.code : null; }
  async setCode(fid, code) { await this.fs.setDoc(this.ref(`secrets/${fid}`), { code: String(code) }); }

  async deleteFamily(fid, slug, memberUids) {
    const b = this.fs.writeBatch(this.db);
    for (const uid of memberUids) if (uid !== this.uid) b.delete(this.ref(`families/${fid}/members/${uid}`));
    b.delete(this.ref(`secrets/${fid}`));
    b.delete(this.ref(`familyNames/${slug}`));
    await b.commit();
    const b2 = this.fs.writeBatch(this.db);
    b2.delete(this.ref(`families/${fid}`));
    b2.delete(this.ref(`families/${fid}/members/${this.uid}`));
    b2.delete(this.ref(`families/${fid}/joins/${this.uid}`));
    await b2.commit();
  }
}

// ---------------------------------------------------------------- Demo (this phone only)
// Keeps every "document" in localStorage and applies the same checks as the
// Firestore rules, so the app behaves the same way in the demo.
export class LocalDB {
  constructor(key = 'ff_demo_db') { this.key = key; this.kind = 'local'; this.watchers = []; }

  async init() {
    try { this.data = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch { this.data = null; }
    if (!this.data) this.data = { uid: 'me-' + newId(6), docs: {} };
    this.uid = this.data.uid;
    this.save(false);
    return this.uid;
  }

  save(emit = true) {
    localStorage.setItem(this.key, JSON.stringify(this.data));
    if (emit) for (const w of this.watchers) w();
  }

  doc(path) { return this.data.docs[path] || null; }
  isMember(fid, uid = this.uid) { return !!this.doc(`families/${fid}/members/${uid}`); }
  isAdmin(fid, uid = this.uid) { const f = this.doc(`families/${fid}`); return !!f && (f.admins || []).includes(uid); }
  deny(msg = 'Missing or insufficient permissions.') { const e = new Error(msg); e.code = 'permission-denied'; throw e; }

  canRead(path) {
    const p = path.split('/');
    if (p[0] === 'families' && p.length === 2) return this.isMember(p[1]);
    if (p[0] === 'families' && p[2] === 'members') return this.isMember(p[1]);
    if (p[0] === 'families' && p[2] === 'joins') return false;
    if (p[0] === 'secrets') return this.isAdmin(p[1]);
    return true;
  }

  watch(path, cb, onError) {
    let last;
    const fire = () => {
      if (!this.canRead(path)) { if (last !== 'denied') { last = 'denied'; onError && onError(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })); } return; }
      const d = this.doc(path);
      const j = JSON.stringify(d);
      if (j === last) return;
      last = j;
      cb(d ? JSON.parse(j) : null);
    };
    this.watchers.push(fire);
    setTimeout(fire, 0);
    return () => { this.watchers = this.watchers.filter((w) => w !== fire); };
  }

  watchMembers(fid, cb, onError) {
    let last;
    const fire = () => {
      if (!this.isMember(fid)) { if (last !== 'denied') { last = 'denied'; onError && onError(Object.assign(new Error('denied'), { code: 'permission-denied' })); } return; }
      const out = {};
      const prefix = `families/${fid}/members/`;
      for (const [p, d] of Object.entries(this.data.docs)) if (p.startsWith(prefix)) out[p.slice(prefix.length)] = d;
      const j = JSON.stringify(out);
      if (j === last) return;
      last = j;
      cb(JSON.parse(j));
    };
    this.watchers.push(fire);
    setTimeout(fire, 0);
    return () => { this.watchers = this.watchers.filter((w) => w !== fire); };
  }

  async get(path) { if (!this.canRead(path)) this.deny(); const d = this.doc(path); return d ? JSON.parse(JSON.stringify(d)) : null; }

  async update(path, changes) {
    if (hasNestedArray(changes)) throw new AppError('bad-data', 'Internal error: nested lists cannot be saved');
    const d = this.doc(path);
    if (!d) this.deny('No document to update');
    const p = path.split('/');
    if (p[0] === 'families' && p.length === 2) {
      if (!this.isMember(p[1])) this.deny();
      if (Object.keys(changes).some((k) => k === 'admins' || k.startsWith('admins.')) && !this.isAdmin(p[1])) this.deny();
    }
    for (const [k, v] of Object.entries(changes)) setPath(d, k, v);
    this.save();
  }

  async ensure(path, data) {
    const d = this.data.docs[path] || (this.data.docs[path] = {});
    for (const [k, v] of Object.entries(data)) d[k] = JSON.parse(JSON.stringify(v));
    this.save();
  }

  async findFamily(name) {
    const slug = slugify(name);
    const d = slug && this.doc(`familyNames/${slug}`);
    return d ? { familyId: d.familyId, name: d.name, slug } : null;
  }

  async createFamily({ name, code, people }) {
    const slug = slugify(name);
    if (this.doc(`familyNames/${slug}`)) throw new AppError('name-taken', `The name "${name}" is already taken. Try another.`);
    const fid = newId(20), now = new Date().toISOString();
    this.data.docs[`familyNames/${slug}`] = { familyId: fid, name, createdAt: now };
    this.data.docs[`families/${fid}`] = { name, slug, createdAt: now, admins: [this.uid], people, flights: {} };
    this.data.docs[`secrets/${fid}`] = { code: String(code) };
    this.data.docs[`families/${fid}/members/${this.uid}`] = { joinedAt: now, personId: Object.keys(people)[0] || null };
    this.save();
    return fid;
  }

  async joinFamily(fid, code) {
    const s = this.doc(`secrets/${fid}`);
    if (!s || String(s.code) !== String(code)) throw new AppError('wrong-code', "That code isn't right. Ask the family's admin for it.");
    this.data.docs[`families/${fid}/members/${this.uid}`] = { joinedAt: new Date().toISOString(), personId: null };
    this.save();
  }

  async setMember(fid, uid, data) {
    if (uid !== this.uid && !this.isAdmin(fid)) this.deny();
    const path = `families/${fid}/members/${uid}`;
    this.data.docs[path] = { ...(this.doc(path) || {}), ...JSON.parse(JSON.stringify(data)) };
    this.save();
  }

  async removeMember(fid, uid) {
    if (uid !== this.uid && !this.isAdmin(fid)) this.deny();
    delete this.data.docs[`families/${fid}/members/${uid}`];
    this.save();
  }

  async getCode(fid) { if (!this.isAdmin(fid)) this.deny(); return (this.doc(`secrets/${fid}`) || {}).code || null; }
  async setCode(fid, code) { if (!this.isAdmin(fid)) this.deny(); this.data.docs[`secrets/${fid}`] = { code: String(code) }; this.save(); }

  async deleteFamily(fid, slug) {
    if (!this.isAdmin(fid)) this.deny();
    for (const p of Object.keys(this.data.docs)) if (p === `families/${fid}` || p.startsWith(`families/${fid}/`) || p === `secrets/${fid}` || p === `familyNames/${slug}`) delete this.data.docs[p];
    this.save();
  }

  // Demo only: pretend other phones exist.
  seedMember(fid, uid, data) { this.data.docs[`families/${fid}/members/${uid}`] = data; this.save(); }
}

// Firestore security rules (paste into Firebase -> Firestore -> Rules).
export const FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    function signedIn() { return request.auth != null; }
    function famPath(fid) { return /databases/$(db)/documents/families/$(fid); }
    function isMember(fid) { return signedIn() && exists(/databases/$(db)/documents/families/$(fid)/members/$(request.auth.uid)); }
    function isAdmin(fid) { return signedIn() && request.auth.uid in get(famPath(fid)).data.admins; }
    function creatingFamily(fid) {
      return !exists(famPath(fid)) && getAfter(famPath(fid)).data.admins == [request.auth.uid];
    }

    // Family names: anyone signed in can look one up (to join); names are unique.
    match /familyNames/{slug} {
      allow get: if signedIn();
      allow list, update: if false;
      allow create: if signedIn() && creatingFamily(request.resource.data.familyId);
      allow delete: if isAdmin(resource.data.familyId);
    }

    match /families/{fid} {
      allow get: if isMember(fid);
      allow list: if false;
      allow create: if signedIn() && request.resource.data.admins == [request.auth.uid]
        && getAfter(/databases/$(db)/documents/familyNames/$(request.resource.data.slug)).data.familyId == fid;
      // Members can edit people and flights; only admins can change who is admin.
      allow update: if isMember(fid) && (isAdmin(fid) || request.resource.data.admins == resource.data.admins);
      allow delete: if isAdmin(fid);

      // Phones in the family. Joining needs the right code (checked against the secret).
      match /members/{uid} {
        allow read: if isMember(fid);
        allow create: if signedIn() && request.auth.uid == uid && (
          creatingFamily(fid) ||
          get(/databases/$(db)/documents/families/$(fid)/joins/$(uid)).data.code == get(/databases/$(db)/documents/secrets/$(fid)).data.code);
        allow update: if signedIn() && (request.auth.uid == uid || isAdmin(fid));
        allow delete: if signedIn() && (request.auth.uid == uid || isAdmin(fid));
      }
      // The code someone typed when joining. Nobody can read these.
      match /joins/{uid} {
        allow read: if false;
        allow create, update: if signedIn() && request.auth.uid == uid;
        allow delete: if signedIn() && (request.auth.uid == uid || isAdmin(fid));
      }
    }

    // The family code. Only admins can see or change it.
    match /secrets/{fid} {
      allow get, update, delete: if isAdmin(fid);
      allow list: if false;
      allow create: if signedIn() && creatingFamily(fid);
    }

    // Shared flight data and app settings: any signed-in phone.
    match /flightCache/{key} { allow read, write: if signedIn(); }
    match /meta/{doc} { allow read, write: if signedIn(); }
  }
}`;
