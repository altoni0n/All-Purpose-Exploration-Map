<p align="center">
  <img src="assets/discord-logo.png" width="112" alt="All Purpose Exploration Map logo" />
</p>

<h1 align="center">All Purpose Exploration Map</h1>

<p align="center">
  A clean, private map for saving the places you want to explore — abandoned
  buildings, industrial sites, historic spots, nature, and everything in between.
</p>

<p align="center">
  Sign in with Google · Save places · Share it with people you trust
</p>

---

## What it is

All Purpose Exploration Map is a personal mapping app for building a catalogue of places worth visiting. Drop a pin, give it a category, colour, icon, tags, lists and a written description, keep notes on access and risk — then find it again later with search and filters, on any device, signed in with the same Google account.

It is designed to be **simple and private**:

- **Private by default** — nobody can see your map unless you share it with their email.
- **Sharing with control** — viewers, editors, and an optional separate delete permission, with owner-approved deletion requests.
- **Customisable pins** — pin-shaped markers in your colour, with icons for markers or place types.
- **Full spot pages** — a quick detail card for the basics, and a full page per spot for the description, details and a mini-map.

## Using the map

### Sign in

Sign in is Google-only, via the settings (gear) menu once you're in. Your map is locked until you sign in, and signing out returns you to the sign-in screen.

### Add a location

There are three ways in:

1. **Add location button** in the sidebar, then fill in the editor (name and coordinates are required; the map button in the editor lets you click the exact spot).
2. **Right-click the map** (desktop) or **long-press** (mobile) — the menu shows the exact coordinates and offers *Save this location*, *Open in Google Maps*, and *Copy coordinates*.

Every spot can carry a category, status (Idea / Planned / Visited / Favourite / Archived), access, risk, tags, custom lists, a description, and its pin colour/icon (below). Deleting a spot lives in the editor — see Sharing for how that works for shared editors.

### Make the pin yours

In the editor:

- **Colour** — 12 presets, or the **+** swatch for a custom colour picker.
- **Icon** — grouped into **Markers** (Pin, Flag, Danger, Star, Saved, Camera, Compass, Viewpoint) and **Place types** (House, City, Industrial, Agricultural, Historic, Government, Underground, Scenic). A live preview shows the result.
- Picking a **category** sets a sensible default colour and icon; override either freely.

### Layers

The layers button (top right of the map) switches between:

- **Standard** — a clean canvas map that follows your light/dark theme.
- **Satellite** — imagery only.
- **Hybrid** — satellite with road and label overlays you can toggle independently (**Roads & street names**, **Place names**). Clicking Hybrid while it's active folds/unfolds those toggles.

### Find a spot

- **Sidebar search & filters** — search saved locations by name, description, tags or lists; filter by category, status, or a clicked list.
- **Place search** (top of the map) — searches your saved spots and web places. Type **coordinates** instead (e.g. `53.308407, -113.289551`, DMS works too) and press **Enter**: the map flies there and drops a temporary red pin. Clicking that pin reopens its options menu (save it as a spot, open in Google Maps, copy, or **Remove marker**).

### Spot details and the full spot page

Clicking a pin or a sidebar item opens the detail card: category, status, access, risk, coordinates, tags, lists and last update, with actions to view the full page, edit, get directions, or copy coordinates.

**View spot** opens the full page for that place — a mini-map, the complete details, and the full description in an easy-to-read layout.

### Lists

Create named lists from the **+** next to the Lists heading in the sidebar. Click a list to filter the map and sidebar to it (click again to clear), hover a list to delete it (spots themselves are kept), and tick lists for a spot in the editor.

### Sharing your map

Open **Share my map** from the settings (gear) menu:

1. Enter an email address, choose **Can view** or **Can edit**, optionally tick **Can delete spots** (editors only), and hit **Share**.
2. That person appears under **People with access** — change their role, toggle delete permission, or remove access entirely at any time.
3. They sign in with that exact Google account and open your map from **Shared with me** (and can remove it from their own list without affecting your grant).

Roles in practice:

- **Viewers** can browse, search, copy coordinates and get directions — nothing can be changed.
- **Editors** can add and edit spots. Deleting is separate: unless you turn on **Delete spots** for them, their editor delete button sends a **deletion request** instead. Requests wait under **Deletion requests** in your Share panel, where you **Approve** (the spot is deleted) or **Deny**.
- Owners can always delete from the editor.
- If two people edit at the same time, the last save wins — use backups for anything precious.

While viewing someone else's map, a bar at the top of the sidebar shows whose map it is and your access level, with a **My map** button to switch back.

### Backups and settings

From the settings (gear) menu:

- **Sync** — refresh the map you're viewing (useful when another editor has made changes).
- **Download backup** — saves your map as a backup file.
- **Restore backup** — replaces your own map's locations with a backup's (you'll be switched back to your own map first if you're viewing a shared one, and prompted to confirm).
- **Sign out**.

## Privacy, terms and licence

The sidebar footer links to the in-site **Privacy** and **Terms** pages, which explain what the site uses, who can see shared maps, and the rules for using it — including that visitors are responsible for accessing places lawfully and verifying map information themselves. The **License** link opens the project licence (© 2026 altoni0n): the code is free to use and view, but not to copy, modify, redistribute or sell without permission. Map tiles remain subject to their providers' terms.

## Troubleshooting

- **A shared user can't see the map** — they must sign in with the exact Google email you shared to, then open it from Share → “Shared with me”.
- **Another device's changes aren't showing yet** — use **Sync** in the settings menu.
- **Sign-in popup blocked/cancelled** — allow popups for the site and try again.
- **“Too large” when saving** — shorten some long descriptions, then save again (and keep a backup).
- **Map tiles blank** — check your connection.

## Project layout

| File | Purpose |
|---|---|
| `index.html` | Page structure, gates, sidebar, menus, modals |
| `assets/app.js` | Map, pins, editor, lists, sharing, sync, search |
| `assets/style.css` | The whole light/dark theme system |
| `assets/logo.png`, `logo-white.png`, `discord-logo.png` | Site logo exports (1024px PNGs) |

## Credits

Built with [Leaflet](https://leafletjs.com), [Lucide](https://lucide.dev), Esri basemaps, OpenStreetMap Nominatim search, and Google Fonts (Inter). Not affiliated with Google, Esri, GitHub, or OpenStreetMap.

<p align="center"><sub>All Purpose Exploration Map — save the place, keep the story.</sub></p>
