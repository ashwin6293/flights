# Family Flights: GitHub Pages version

A shared flight tracker for families. It's just a web page: no server and no card details.

**What you need (all free, no card):**

| What | Used for | Free amount |
|---|---|---|
| GitHub account | Hosting the page (GitHub Pages) | Unlimited for a public repo |
| Firebase project (Spark plan) | Families, people and flights shared between phones | 50,000 reads and 20,000 writes a day |
| Aviationstack key(s) | Route, times, delays, gate, terminal, baggage belt | 100 lookups a month per key; add backup keys |
| Live plane position | adsb.fi / airplanes.live / adsb.lol: free, **no key or sign-up** | Unlimited (about every 5 min per flight) |

Want to look around first? Open the page and tap **Try the demo**. It needs no keys or accounts.

---

## Setup, in order

### 1. Firebase: turn on anonymous sign-in (new in v2)

Each phone signs in quietly, with no email and no password. This is how the database knows who is a member or admin of a family.

1. Go to https://console.firebase.google.com and open your project (`family-flights-b5ea0`).
2. In the left menu, open **Build → Authentication → Get started**.
3. Open the **Sign-in method** tab, click **Anonymous**, switch on **Enable**, and click **Save**.
4. Open the **Settings** tab, then **Authorized domains**, and check that `ashwin6293.github.io` is in the list. If it isn't, click **Add domain** and add it.

### 2. Firebase: replace the database rules

1. Open **Build → Firestore Database → Rules**.
2. Delete everything there, paste the rules below, and click **Publish**.

```
rules_version = '2';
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
}
```

What these rules do:

- Only members can read a family's flights.
- To join, a phone must send the right 4-digit code. The code is kept in a separate place that members can't read; only admins can.
- Only admins can change who is an admin, remove members, see or change the code, or delete the family.
- Family names are unique: you can't create a second "Sharma Family".

### 3. Firebase: clear the old family

The old single-family data ("The Kittys") doesn't work with v2. To remove it:

1. Open **Firestore Database → Data**.
2. Click the **families** collection, then the **⋮** menu next to it, then **Delete collection**. Confirm.
3. If there is a **meta** collection, you can leave it. Keys are re-entered in step 7.

### 4. Fill in `config.js`

This file tells the app which Firebase project to use. You only do this once, and family members never have to.

1. In Firebase, click the gear icon → **Project settings**. Scroll to **Your apps**, find your web app, and choose **Config**.
2. Copy the values into `config.js` so it looks like this, with your own values:

```js
window.FF_CONFIG = {
  firebase: {
    apiKey: 'AIza…',
    authDomain: 'family-flights-b5ea0.firebaseapp.com',
    projectId: 'family-flights-b5ea0',
    storageBucket: 'family-flights-b5ea0.firebasestorage.app',
    messagingSenderId: '…',
    appId: '1:…:web:…',
  },
};
```

The `apiKey` isn't a password. It only says which project to use; the rules in step 2 are what protect the data. It's safe to put it in a public repo.

### 5. Upload to GitHub

1. Open your repo `ashwin6293/flights` on GitHub.
2. Click **Add file → Upload files**. Drag in `index.html`, `config.js`, `sw.js`, `manifest.json`, `icon.png`, `icon-192.png` and `icon-512.png` (and `data/`, `vendor/` if they aren't there yet). Click **Commit changes**.
   - Or upload `config.js` empty first, then open it on GitHub, click the ✏️ pencil, paste your values, and click **Commit changes**.
3. Wait 1-2 minutes. On the repo page, the **Actions** tab (or the green tick next to the latest commit) shows when it's live.
4. On your phone, open https://ashwin6293.github.io/flights/ and pull down to refresh. If you still see the old app, close it fully and open it again.

### 6. Create your family

1. On the welcome screen, tap **Create a family**.
2. Enter the family name (it must be unique), a 4-digit code, and your name. Tap **Create family**.
3. You're the admin. Add the other people in the **People** tab: type a name and tap **Add to family**, or **Add as guest** for people outside the family.

### 7. Add the Aviationstack keys (Developer options)

1. Tap the gear (**Settings**), scroll to **Developer options**, and enter the developer password.
2. Paste your **Main key**. If you have a second Aviationstack account, paste its key as **Backup key 1** (you can add more). Tap **Save keys**.
3. The keys are shared by every family on this app. They're tried in order. If one is used up for the month, or stops working, the next one is used, and the used-up one is skipped until the 1st of next month. Each key shows how many lookups it has used this month.

To get another free key: sign up at https://aviationstack.com/signup/free with a different email, confirm the email, log in, and copy the **API Access Key**.

### 8. Invite the family

1. **Settings → Your families → Invite** shares a link. Send it on WhatsApp.
2. Tell them the 4-digit code **separately**, for example by phone call. The link doesn't contain the code.
3. They open the link (or tap **Join a family** and type the family name), enter the code, then pick who they are.
4. On each phone, install the app. Android: **Settings → Install Family Flights**, or Chrome menu ⋮ → *Install app*. iPhone: in Safari, Share → *Add to Home Screen*. Then open it from the home screen and go to **Settings → Turn on alerts**.

---

## Flightradar24 live positions (optional, paid)

With a Flightradar24 API key (Explorer plan, $9/month), the app gets plane positions from Flightradar24 first, looked up by flight number, and falls back to the free networks when it can't. The key never goes into the app: it sits in a small free Cloudflare Worker (the relay) that only this site can call.

1. Flightradar24 API: subscribe at https://fr24api.flightradar24.com, keep **Automatic credit top-up** off, and create a token under **Manage access keys**.
2. Cloudflare (free, no card): **Workers & Pages → Create → Create Worker**, name it (e.g. `family-flights-relay`), **Deploy**, then **Edit code**, paste `relay/worker.js` from this repo, and **Deploy**.
3. In the worker: **Settings → Variables and Secrets → Add**, type **Secret**, name `FR24_TOKEN`, value = the Flightradar24 token, then **Deploy**.
4. In the app: **Settings → Developer options → Flightradar24 relay address** = the worker's address (`https://….workers.dev`), then **Save keys**.

The app counts credits (8 per flight found, 1 when none) and stops at 27,000 a month. If Flightradar24 says the credits are used up or the key is rejected, it pauses until the next month and the free networks take over. Developer options shows the credits used.

## Families

- **More than one family:** one phone can join several families. The top left shows the family name when you're in one family, or **All families ▾** when you're in more. Tap it to view one family or all of them.
- **All families view:** a flight added in two families (for example, a grandparent travelling) appears once, tagged with both family names. When adding a flight while viewing all families, you choose which family it belongs to.
- **Admins** (the creator, plus anyone made admin) can:
  - see and change the family code (Settings → Your families → Show / Change),
  - make another member an admin (People → Members → **Make admin**),
  - remove a member (**Remove**). If the removed person knows the code, change the code so they can't rejoin,
  - delete the family. This removes its people and flights for everyone.
- **Leaving:** anyone can leave. If you're the only admin, make someone else admin first. If you're the only member, you'll be offered **Delete family** instead.
- **Codes:** after 5 wrong tries, the app makes you wait a little before trying again.

## Flight updates

- **Tags on the home screen:** a delay, a new time or a gate change shows as a tag on the flight card, marked **NEW** until you open that flight. Inside the flight, the changed time or gate is highlighted, with the old value crossed out.
- **Shared flight cache:** if two families track the same flight, it's looked up only once, and both see the same data.
- **How lookups are spent:** each flight uses about **5**: one on the travel day to find it, then 4 hours, 90 minutes and 15 minutes before take-off, and once after landing (for the baggage belt). That's roughly 18-20 flights a month per key. Each key stops at 95, so it never goes over.
- **Live position, take-off and landing** come from free aircraft-tracking networks every 5 minutes while the plane is in the air. They don't use lookups.
- **Refresh (↻)** on a card checks the latest. It uses a lookup only if the flight data is old enough to need one.
- **Times** are in IST, with local time added in small type for airports outside India.
- **Alerts** pop up on phones that have the app open or in the background. With no server, they don't arrive while the app is fully closed. Opening the app shows anything that changed.

## If something doesn't work

- **"Anonymous sign-in is not turned on in Firebase"**: do step 1.
- **"Missing or insufficient permissions"** when creating or joining: the rules from step 2 aren't published, or an old version is there. Paste them again and click **Publish**.
- **"This app isn't connected to a database yet"**: `config.js` is empty or wasn't uploaded (step 4).
- **"That code isn't right"**: check the code with the family's admin. Admins can see it in Settings.
- **"The name … is already taken"**: pick another name. Names ignore capital letters and extra spaces.
- **"Couldn't find … yet"**: check the flight number and date. Some codeshare numbers aren't tracked, so use the number of the airline that operates the flight.
- **"Free lookups are used up on all keys this month"**: add another key in Developer options, or wait for the 1st of the month. Live positions keep working.
- **No plane on the map while it should be flying**: the free tracking networks may not see it yet, especially over the sea.

## Security, honestly

This is set up for family and friends, not a public app. Things to know:

- **Developer options password:** it's checked on the phone, so someone who reads the page's source code could find it. It keeps the keys out of the way of normal users; it doesn't stop a determined person.
- **Aviationstack keys** are stored in the database, so any phone signed in to the app can read them. At worst, someone could use up your free lookups; they can't charge you anything, because there's no card.
- **4-digit codes** have 10,000 combinations. The app slows down repeated wrong tries, but a determined person writing their own script could still guess one. Only share family names with people you know.

## Files

- `index.html` is the whole app, with code and styles inside.
- `config.js` holds your Firebase settings (step 4).
- `sw.js` lets the app work offline and show alerts.
- `manifest.json` and `icon-192.png` / `icon-512.png` make it installable as an app (PWA).
- `data/airports.json` has airport names, locations and time zones. `data/geo.json` has borders and place names for "Over …".
- `vendor/` holds the map (Leaflet) and the barcode reader (ZXing).
- `relay/worker.js` is the Cloudflare Worker for Flightradar24 (see above).
- `src/` and `build.py` are only for editing: change files in `src/`, then run `python3 build.py` to rebuild `index.html`.

Credits: Leaflet (BSD-2), ZXing (Apache-2.0), Natural Earth (public domain), mwgg/Airports (MIT). Maps © OpenStreetMap contributors.
