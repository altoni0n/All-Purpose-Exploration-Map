# All Purpose Exploration Map

A simple map for saving places to explore: abandoned buildings, industrial
sites, historical places, and anywhere else. Add a pin, write notes and a long
description, set a category, tags, colour and symbol, then find it again later
with search and filters.

- Works on desktop and phone.
- Light / dark themes (sun/moon toggle in the sidebar header). The Standard
  map layer follows the theme; the floating layers button offers Standard,
  Satellite and Hybrid (satellite with labels).
- Right-click the map on desktop — or long-press on mobile — to save the
  spot, open it in Google Maps, or copy its coordinates.
- Custom lists in the sidebar: create lists and add a location to several.
- Hosted as a static site on GitHub Pages.
- Sign-in is Google only. Backup/restore and sign-out live in the settings
  menu (gear icon in the sidebar header).

## Where the data lives

Firestore is used (not Cloud Storage — Storage is meant for media/files and,
since February 2026, requires the paid Blaze plan even for small use;
Firestore works on the free Spark plan with no card).

There is still **no record per pin**. All of your locations are stored in
**one Firestore document**, `users/<your-user-id>`, whose `json` field holds
the complete locations list as JSON — the same content the backup file has.
List names are stored alongside the locations in the same payload, and each
location records which lists it belongs to.

- Every add / edit / delete re-saves that one document.
- Sign in with the same Google account on any device and the same map loads.
- **Download backup** (sidebar footer) saves a copy of the JSON to your device.
  If the cloud document is ever lost or damaged, use **Restore backup** to
  upload that copy again. Do this regularly.
- Locations are not kept in the browser. If you are not signed in, the map is locked.
- Note: a Firestore document is limited to 1 MB. For a personal map that is a
  lot of pins/descriptions, but if you ever approach it the app will warn you
  instead of failing silently.

## Firebase setup

You need a Google account. No card is required — stay on the free Spark plan.

1. Go to https://console.firebase.google.com and create a project
   (the name does not matter; you can skip Analytics).
2. **Build > Authentication > Get started.**
   - Open **Sign-in method**, enable **Google**, choose your support email, and Save.
   - That is the only sign-in method the site uses. There is no user to create
     by hand — your account is created the first time you sign in with Google.
     Use the same Google account on every device.
3. **Build > Firestore Database > Create database.**
   - Choose the **Standard edition** (not Enterprise — Enterprise has no free
     tier; Standard is free on the Spark plan for this app's usage).
   - Choose a location close to you (it cannot be changed later; the default is fine)
     and start in **production mode**.
   - Then open the **Rules** tab, replace everything with the contents of
     **`firestore.rules`** in this repo, and click **Publish**.
   This allows only your signed-in account to read/write your one document.
4. Click the gear icon (**Project settings**) > **Your apps** > **Web (`</>`)**.
   Register the app (leave Firebase Hosting unchecked) and copy the
   `firebaseConfig` values into **`assets/firebase-config.js`** in this repo,
   replacing the `YOUR_...` placeholders. Leave
   `mapDocumentPath: "users/{uid}"` as it is.
5. **Authentication > Settings > Authorized domains > Add domain:**
   add `localhost` and `<your-username>.github.io`.
   Without this, sign-in fails on the live site with
   `auth/unauthorized-domain`.

## GitHub Pages deployment

1. Push this folder to a GitHub repository with `index.html` at the root:
   `git add .`, `git commit -m "All Purpose Exploration Map"`, `git push`.
2. Repository **Settings > Pages > Build and deployment**:
   **Deploy from a branch**, branch `main`, folder `/(root)`. Save.
3. After a minute the site is at
   `https://<your-username>.github.io/<repo-name>/`
4. Open it, sign in with Google, add a location, and check in
   **Firebase Console > Firestore Database > Data** that a `users` collection
   with your user-id document was created. Open the same URL on your phone
   and sign in with the same account — the same map should load.

To update the site later, commit and push again; Pages redeploys automatically.

## Troubleshooting

- **"Firebase is not configured yet"** — the placeholders in
  `assets/firebase-config.js` have not been replaced, or the wrong file was edited.
- **`auth/unauthorized-domain`** — add your GitHub Pages domain (step 5).
- **Permission denied on save/load** — the Firestore rules were not published,
  or they differ from `firestore.rules`.
- **"Google sign-in is not enabled" / cancelled popup** — enable the Google
  provider in Authentication > Sign-in method, and allow popups for this site.
- **Map tiles blank / "API key required"** — check your connection; base maps
  are Esri's public services (street, dark-gray, satellite, plus reference
  roads/labels for Hybrid), which need no API key.

## Files

- `index.html` — page structure
- `assets/style.css` — light/dark theme and layout
- `assets/app.js` — map, pins, search, filters, Firestore load/save
- `assets/firebase-config.js` — **your Firebase values go here**
- `firestore.rules` — copy into Firestore Database rules
