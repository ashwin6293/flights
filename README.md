# Family Flights: GitHub Pages version

A shared family flight tracker that is just a web page. No server and no card details.

**What you need (all free, no card):**

| What | Used for | Free amount |
|---|---|---|
| GitHub account | Hosting the page (GitHub Pages) | Unlimited for a public repo |
| Firebase project (Spark plan) | Sharing the family's flights between phones | 50,000 reads and 20,000 writes a day |
| Aviationstack key | Route, times, delays, gate, terminal, baggage belt | 100 lookups a month |
| Live plane position | adsb.fi / airplanes.live / adsb.lol: free, **no key or sign-up** | Unlimited (about every 5 min per flight) |
| AirLabs key (optional) | Only if you already have one (new sign-ups are on a waiting list) | 1,000 lookups a month |

Want to look around first? Open the page and tap **Try the demo**. It needs no keys or accounts.

---

## 1. Get the free flight data key

1. Go to https://aviationstack.com/signup/free and choose the **Free** plan (100 requests a month). Fill in name, email and password. No card is needed.
2. Confirm your email, log in, and copy the **API Access Key** from the dashboard.

Keep it handy; you'll paste it into the app in step 5. Live plane positions need no key at all.

## 2. Create the family space (Firebase, about 5 minutes)

This is what lets every family member see the same flights.

1. Go to https://console.firebase.google.com, then **Create a project**. Any name works, for example `family-flights`. You can turn Google Analytics off.
2. In the project, click the **</>** (Web) icon to add a web app. Give it any nickname and skip "Firebase Hosting".
3. Firebase shows a block like `const firebaseConfig = { apiKey: "...", ... }`. **Copy the whole block** and keep it for step 5.
4. In the left menu, open **Build → Firestore Database → Create database**. Pick a location (e.g. `asia-south1 (Mumbai)`) and **Start in production mode**.
5. Open the **Rules** tab, replace everything with the rules below, and click **Publish**:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /families/{familyId} {
      allow get, create, update: if familyId.size() >= 20;
      allow list, delete: if false;
    }
  }
}
```

These rules let only people who have your family link open your family's data. Nobody can list or browse other families.

You stay on the free **Spark** plan. Firebase never asks for a card unless you choose to upgrade.

## 3. Put the page on GitHub Pages

1. On GitHub, click **New repository**, name it e.g. `flights`, make it **Public**, and click **Create**.
2. Click **uploading an existing file** and drag in everything from this folder: `index.html`, `sw.js`, `icon.png`, and the `data` and `vendor` folders. Click **Commit changes**.
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, then **main** and **/ (root)**, and click **Save**.
4. After a minute, your app is live at `https://<your-username>.github.io/flights/`.

## 4. First visit: create the family

1. Open your GitHub Pages address and tap **Set up for my family**.
2. Type the family name and paste the `firebaseConfig` block from step 2. Tap **Create family space**.
3. Add the people: type a name, then tap **Add to family** or **Add as guest**.

## 5. Add the keys and share

1. Tap the gear (Settings). Paste the **Aviationstack** key and tap **Save keys**. It's saved for the whole family, so nobody else has to do this.
2. Under **Share with the family**, tap **Share link** and send it on WhatsApp. Anyone who opens it joins your family space.

## 6. On each phone

1. Open the family link.
2. **Add to Home Screen**. On Android: menu ⋮ → *Add to Home screen*. On iPhone: Share → *Add to Home Screen*.
3. Open the app from the home screen, go to Settings → **Turn on alerts**, and pick your name under *Who uses this phone?*

---

## How it works, and what to expect

- **Adding flights:** enter the flight number, date and who's travelling, or **Scan** or **Upload** a boarding pass. Flights can be added any time ahead.
- **When times appear:** the free Aviationstack plan only knows flights around the current day, so trips further ahead show "Times appear on the day of travel" until then.
- **How lookups are spent (100 a month):** each flight uses about **5**: one on the travel day to find it, then 4 hours and 90 minutes before take-off, just before take-off, and once after landing (for the baggage belt). That's roughly **18-20 flights a month**. The app stops at 95 so you never go over. Lookups are shared, so one phone's check updates everyone.
- **Live position, take-off and landing** come from free community aircraft-tracking networks every 5 minutes while the plane is in the air. They cost nothing and don't use lookups.
- **"Check now"** on a flight page uses one lookup. Use it sparingly.
- **Alerts:** delays, gate changes, take-off and landing pop up on phones that have the app open or in the background. With no server, nobody gets alerts while every family member's app is fully closed. Opening the app shows anything that changed.
- **Times** are shown in IST, with local time added for airports outside India.
- **"Over Rajasthan, India"** is worked out on the phone from the bundled map data in `data/geo.json`, so it uses no lookups.

## If live times don't load

Open the flight and look at the message under the times.

- **"Could not reach the flight data service"**: check the Aviationstack key in Settings. If you're using an AirLabs key and see **"Your browser blocked the AirLabs request"**, some services don't allow requests straight from a web page. Fix it with a free Cloudflare Worker (no card needed):
  1. Sign up at https://dash.cloudflare.com, then go to **Workers & Pages → Create → Create Worker** and click **Deploy**.
  2. Click **Edit code**, replace it with the code below, and click **Deploy**:
     ```js
     export default {
       async fetch(request) {
         const url = new URL(request.url).searchParams.get('url');
         if (!url || !url.startsWith('https://airlabs.co/')) return new Response('Not allowed', { status: 400 });
         const res = await fetch(url);
         return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
       },
     };
     ```
  3. Copy the worker's address (like `https://xyz.your-name.workers.dev`). In the app, go to Settings → *Advanced: proxy address*, paste it, and tap **Save keys**.
- **"Couldn't find … yet"**: check the flight number and date. Some codeshare numbers aren't tracked, so use the number of the airline that operates the flight.
- **"Monthly free lookups used up"**: lookups reset on the 1st of the month. Live positions keep working.
- **No plane on the map while it should be flying**: the free tracking networks may not see it yet, especially over the sea. It appears once a receiver picks it up.

## Privacy

- The family link holds your Firebase settings and a long random family code. Share it only with family. If it leaks, create a new family space.
- Firebase's `apiKey` isn't a password. It only identifies your project; the Firestore rules above are what protect the data.
- The flight data keys are stored in your family space, so family phones can use them.

## Files

- `index.html` is the whole app, with code and styles inside.
- `sw.js` lets the app work offline and show alerts.
- `data/airports.json` has airport names, locations and time zones. `data/geo.json` has borders and place names for "Over …".
- `vendor/` holds the map (Leaflet) and barcode reader (ZXing).
- `src/` and `build.py` are only for editing: change files in `src/`, then run `python3 build.py` to rebuild `index.html`.

Credits: Leaflet (BSD-2), ZXing (Apache-2.0), Natural Earth (public domain), mwgg/Airports (MIT). Maps © OpenStreetMap contributors and © CARTO.
