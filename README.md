<p align="center">
  <img src="assets/discord-logo.png" width="112" alt="All Purpose Exploration Map logo" />
</p>

<h1 align="center">All Purpose Exploration Map</h1>

<p align="center">
  A clean, private map for saving places you want to explore — abandoned buildings,
  industrial sites, historic spots, nature, and everything in between.
</p>

<p align="center">
  Sign in with Google · Your map in the cloud · Share it with people you trust
</p>

---

## What it is

All Purpose Exploration Map is a lightweight, single-page mapping app for building a personal catalogue of places: drop a pin, add a category, photo-worthy notes, tags, lists and a description, then find it again later with search and filters.

It is designed to be **simple, fast and private**:

- **Private by default** — nobody sees your map unless you sign in and explicitly share it.
- **One document per user** — all of your locations live in a single Firestore document, so storage costs stay near zero on the free Spark plan.
- **Fast reloads** — after the first load, your own map is remembered in your browser and reloads without re-reading the database.
- **No tracking, no ads** — no analytics or advertising cookies. Details live in the in-site **Privacy** page (sidebar footer).

## Features

- **Pins that look like pins** — every spot uses a standard map-pin shape on the map, in the sidebar list, and on its page. Choose a colour (12 presets or your own custom colour) and an icon from the picker, grouped into:
  - **Markers** — Pin, Flag, Danger, Star, Saved, Camera, Compass, Viewpoint
  - **Place types** — House, City, Industrial, Agricultural, Historic, Government, Underground, Scenic
- **Layers** — Standard (Esri Canvas, light or dark to match the theme), Satellite, and Hybrid (satellite with optional road and place-name overlays). Your last layer choice is remembered.
- **Detail card + full spot page** — quick details at a glance, with a **View spot** full page showing a mini-map and the full description.
- **Add places your way** — the Add location button, right-click (desktop), long-press (mobile), or “Choose on map” from the editor.
- **Place search** — search saved spots and web places, or just type coordinates (`53.308407, -113.289551`) and press **Enter** to fly there. The temporary red pin is clickable and removable.
- **Lists, filters and search** — create custom lists per map, filter by category/status/list, and search names, tags and descriptions.
- **Sharing by email** — share your map with specific Google accounts as **viewers** or **editors**. Editors can optionally be given delete permission; otherwise their delete button sends you a **deletion request** to approve or deny. Shared maps appear under “Shared with me” after sign-in.
- **Backups** — download a full JSON backup any time from the settings menu and restore it later.
- **Remembers your view** — last position/zoom, theme, and map layer are restored on reload.
- **Loading screen** — a clean themed loader covers sign-in restoration, so returning users go straight to their map with no button flash.

## Make your own instance

You can host your own copy (as-is, for personal use) on the free tiers. You need a GitHub account and a Google account — **no credit card**.

### 1. Get the files

Clone or download this repository. The site is a static folder — `index.html` at the root, with everything else in `assets/`.

### 2. Create the Firebase project

1. Go to the [Firebase Console](https://console.firebase.google.com), create a project, and skip Analytics.
2. **Build → Authentication → Get started**, then **Sign-in method → Google → Enable** and save. Google is the only sign-in method the site uses.
3. **Build → Firestore Database → Create database**:
   - Choose the **Standard** edition (not Enterprise).
   - Pick a location near you and start in **production mode**.
   - Open the **Rules** tab, delete everything, paste the contents of **`firestore.rules`** from this repo, and click **Publish**. Re-publish whenever that file changes — sharing features depend on the newer rules.

### 3. Connect the site to Firebase

1. In **Project settings → Your apps**, add a **Web** app (`</>`).
2. Copy its `firebaseConfig` values into **`assets/firebase-config.js`**, replacing the placeholders. Leave `mapDocumentPath: "users/{uid}"` as it is — sharing depends on it.
3. **Authentication → Settings → Authorized domains**: add `localhost` and your hosting domain (e.g. `<username>.github.io`, plus any custom domain).
4. Optional but recommended: restrict the web API key in Google Cloud Console to your site’s HTTP referrers.

### 4. Host it

1. Push the folder to a GitHub repository with `index.html` at the root.
2. Repo **Settings → Pages**: deploy from branch `main`, folder `/(root)`.
3. Open your Pages URL, sign in with Google, add a test location, and confirm a `users/<your-uid>` document appears in **Firestore → Data**.
4. Test sharing with a second Google account before inviting anyone else.

For local development, serve the folder with any static server (e.g. `python -m http.server`) and use `http://localhost:8000` — just make sure `localhost` is an authorized domain (step 3.3).

## How your data is stored

| Collection | Contents |
|---|---|
| `users/{uid}` | One owner's whole map as a single compact JSON payload, plus `updatedAt`. |
| `shares/{ownerUid}` | Who that map is shared with, by email, and their role / delete permission. |
| `shareIndex/{email}` | The “Shared with me” discovery list for that email. Grants nothing by itself. |
| `deleteRequests/{ownerUid}` | Pending spot-deletion requests awaiting the owner's approval. |

Rules enforce the table above: owners have full access to their own map, listed viewers can read, listed editors can write, and deletions by shared editors additionally require the owner's delete permission or an approved request.

Things worth knowing:

- **One-document limit:** a Firestore document is capped at 1 MiB. At roughly 400 bytes per spot, 1,000 spots with a few hundred moderate descriptions lands around 350–650 KiB — comfortable, but watch description length at larger scales. The app warns before a save would exceed the limit; keep backups.
- **Compact cloud format, readable backups:** the cloud copy uses shortened keys and numeric codes to save space; downloaded backups are the same data in a full, human-readable format. Both load through the same code.
- **Local cache:** your own map is cached in browser storage after it’s saved, so reloads spend zero database reads. Changes made on another device appear after **Settings → Sync from Firebase**. Shared maps are not cached, so revoked access takes effect immediately.
- **Last save wins:** if two editors save at overlapping times, the later whole-map save overwrites the earlier one.

## Project layout

| File | Purpose |
|---|---|
| `index.html` | Page structure, gates, sidebar, menus, modals |
| `assets/app.js` | Map, pins, editor, lists, sharing, sync/cache, search |
| `assets/style.css` | The whole light/dark theme system |
| `assets/firebase-config.js` | **Your** Firebase web config goes here |
| `firestore.rules` | Paste into Firestore Database → Rules, then Publish |
| `assets/logo.png`, `logo-white.png`, `discord-logo.png` | Site logo exports (1024px PNGs) |

## Troubleshooting

- **“Firebase is not configured yet”** — `assets/firebase-config.js` still has placeholder values.
- **`auth/unauthorized-domain`** — add your hosting domain under Authentication → Settings → Authorized domains.
- **“Missing or insufficient permissions” on load/save/share** — the rules in `firestore.rules` haven’t been published (or a newer version hasn’t), or they were pasted into Realtime Database/Storage rules instead of Firestore. Publish, wait a minute, reload.
- **A shared user can’t see the map** — they must sign in with the exact Google email you shared to, then open it from Share → “Shared with me”.
- **Another device’s changes aren’t showing** — that’s the local cache working as intended; use **Sync from Firebase**.
- **Sign-in popup blocked/cancelled** — allow popups for the site and try again.
- **Map tiles blank** — check your connection; tiles come from Esri’s public services (no API key needed).

## Legal, licence & credits

- In-site **Privacy** and **Terms** pages live in the sidebar footer of the deployed app.
- The software in this repository is © 2026 altoni0n and governed by the [project LICENSE](LICENSE): free to use and view, but not to copy, modify, redistribute, sublicense or sell without the copyright holder’s written permission. The licence covers the code only — map tiles/data remain subject to their providers’ terms.
- Built with [Leaflet](https://leafletjs.com), [Lucide](https://lucide.dev), Esri basemaps, OpenStreetMap Nominatim search, and Google Fonts (Inter). Not affiliated with Google, Esri, GitHub, or OpenStreetMap.

<p align="center"><sub>All Purpose Exploration Map — save the place, keep the story.</sub></p>
