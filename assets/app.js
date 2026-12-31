/* All Purpose Exploration Map
   Data: ONE Firestore document per user (users/{uid}) whose "json" field
   holds the entire locations payload as a JSON string. Not one record per pin.
   No local/demo storage of locations. Theme preference only is kept locally. */
'use strict';

const CATEGORIES = {
  'Abandoned building': { color: '#b42318', icon: 'building-2' },
  'Industrial':         { color: '#175cd3', icon: 'factory' },
  'Historical':         { color: '#b54708', icon: 'landmark' },
  'Underground':        { color: '#0e7490', icon: 'flashlight' },
  'Military':           { color: '#027a48', icon: 'shield' },
  'Nature':             { color: '#519444', icon: 'image' },
  'Residential':        { color: '#6941c6', icon: 'home' },
  'Other':              { color: '#44403c', icon: 'map-pin' },
};
const COLORS = ['#b42318', '#dc6803', '#b54708', '#ca8a04', '#027a48', '#519444', '#0e7490', '#175cd3', '#6941c6', '#db2777', '#44403c', '#111111'];
// Compact cloud storage (option 1): enum fields are stored as indexes into these lists.
const CATEGORY_VALUES = Object.keys(CATEGORIES);
const STATUS_VALUES = ['Idea', 'Planned', 'Visited', 'Favourite', 'Archived'];
const ACCESS_VALUES = ['Public', 'Restricted', 'Private', 'Unknown'];
const RISK_VALUES = ['Low', 'Medium', 'High'];
// Clean Lucide icons (same set/style as the rest of the site) offered as pin glyphs,
// grouped in the picker: general markers first, then general place types.
const PIN_ICON_GROUPS = [
  { label: 'Markers', icons: ['map-pin', 'flag', 'triangle-alert', 'star', 'bookmark', 'camera', 'compass', 'eye'] },
  { label: 'Place types', icons: ['home', 'building-2', 'factory', 'tractor', 'landmark', 'shield', 'flashlight', 'image'] },
];
const PIN_ICONS = PIN_ICON_GROUPS.flatMap((g) => g.icons);
const PIN_ICON_LABELS = { 'map-pin': 'Pin', 'triangle-alert': 'Danger', bookmark: 'Saved', eye: 'Viewpoint', home: 'House', 'building-2': 'City', factory: 'Industrial', tractor: 'Agricultural', landmark: 'Historic', shield: 'Government', flashlight: 'Underground', image: 'Scenic' };
const pinIconLabel = (name) => PIN_ICON_LABELS[name] || name.replace(/-/g, ' ');
// Older saved pins used letters/glyphs — map them onto the closest new icon.
const LEGACY_ICONS = { A: 'building-2', I: 'factory', H: 'landmark', U: 'flashlight', M: 'shield', N: 'image', R: 'home', O: 'map-pin', '★': 'star', '●': 'map-pin', '■': 'flag', '▲': 'image', '⚠': 'triangle-alert', '!': 'triangle-alert', mountain: 'image', trees: 'image', warehouse: 'tractor', tent: 'image', castle: 'landmark' };

const $ = (s) => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parseTags = (raw) => Array.isArray(raw)
  ? [...new Set(raw.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean))]
  : [...new String(raw || '').split(/[,;]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean)];
const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; } };

let locations = [];
let selectedId = null;
let selectedColor = COLORS[0], selectedIcon = 'building-2';
let activeMap = null; // null = my own map; otherwise { ownerUid, ownerEmail, role: 'viewer' | 'editor' }
let pickMode = false;
let layerMode = (() => { try { const m = localStorage.getItem('ap-layer'); return ['standard', 'satellite', 'hybrid'].includes(m) ? m : 'standard'; } catch { return 'standard'; } })(); // remembered map mode
let hybridOptions = (() => { try { return { roads: true, places: true, ...JSON.parse(localStorage.getItem('ap-hybrid') || '{}') }; } catch { return { roads: true, places: true }; } })();
function saveHybridOptions() { try { localStorage.setItem('ap-hybrid', JSON.stringify(hybridOptions)); } catch {} }
let hybridExpanded = true; // whether Hybrid's sub-options are showing (clicking Hybrid again toggles this)
let map = null, markers = {}, baseLayers = {}, userMarker = null, spotMapObj = null, coordMarker = null, coordMenuToken = 0, contextForCoordMarker = false, tempPinMarker = null, userLocation = null, contextPersistent = false;
let savedView = (() => { try { const v = JSON.parse(localStorage.getItem('ap-map-view') || 'null'); return v && isFinite(v.lat) && isFinite(v.lng) && isFinite(v.zoom) && Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 180 ? v : null; } catch { return null; } })();
function saveView() {
  if (!map) return;
  const c = map.getCenter();
  savedView = { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
  try { localStorage.setItem('ap-map-view', JSON.stringify(savedView)); } catch {}
}
let customLists = [];       // list names (saved in the same payload)
let listFilter = '';
let contextLatLng = null;
let pickSnapshot = null;
let lpTimer = null, lpStart = null, lpFiredAt = 0;
function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }

const FB = { user: null, auth: null, db: null, sdk: null, ready: false, config: window.FIREBASE_CONFIG || {} };
FB.configured = !!(FB.config.apiKey && !String(FB.config.apiKey).startsWith('YOUR_') && FB.config.projectId && !String(FB.config.projectId).startsWith('YOUR_'));

/* ---------- Theme ---------- */
function applyTheme(theme, persist = true) {
  document.body.dataset.theme = theme;
  document.documentElement.dataset.theme = theme;
  $('#btnTheme').dataset.tip = theme === 'dark' ? 'Light mode' : 'Dark mode';
  if (persist) { try { localStorage.setItem('ap-theme', theme); } catch {} }
  if (map && layerMode === 'standard') refreshBase();
}
function systemTheme() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'light'; }
}
function currentTheme() { return document.body.dataset.theme || 'light'; }

/* ---------- Messages / sync status ---------- */
function message(text, ms = 3200) {
  const el = $('#message');
  const token = (el._mt = (el._mt || 0) + 1);
  el.textContent = text; el.classList.remove('closing'); el.hidden = false;
  clearTimeout(el._h);
  el._h = setTimeout(() => {
    if (el._mt !== token) return;
    el.classList.add('closing');
    setTimeout(() => { if (el._mt === token) { el.hidden = true; el.classList.remove('closing'); } }, 180);
  }, ms);
}
function showLoadingMessage(text) {
  const el = $('#message');
  el._mt = (el._mt || 0) + 1;
  clearTimeout(el._h);
  el.classList.remove('closing');
  el.innerHTML = `<span class="toast-spinner" aria-hidden="true"></span>${esc(text)}`;
  el.hidden = false;
}
function hideLoadingMessage() {
  const el = $('#message');
  if (el.hidden) return;
  const token = (el._mt = (el._mt || 0) + 1);
  el.classList.add('closing');
  setTimeout(() => { if (el._mt === token) { el.hidden = true; el.classList.remove('closing'); } }, 180);
}
function setStatus(text) { const el = $('#syncStatus'); if (el) el.textContent = text; }
function cancelHide(el) { if (!el) return; el._hideToken = (el._hideToken || 0) + 1; el.classList.remove('closing'); }
function animateHide(el, duration = 160) {
  if (!el || el.hidden) return;
  const token = (el._hideToken = (el._hideToken || 0) + 1);
  el.classList.add('closing');
  setTimeout(() => {
    if (el._hideToken !== token) return;
    el.classList.remove('closing');
    el.hidden = true;
  }, duration);
}
function toggleDropdown(el) {
  if (!el) return;
  if (el.hidden) { cancelHide(el); el.hidden = false; } else animateHide(el, 160);
}
function hideLoading() { animateHide($('#loadingGate'), 200); }
function permissionHint(e) {
  return (e && String(e.code || '').includes('permission-denied'))
    ? ' Cloud permissions are not set yet. Reload after the rules are published.'
    : '';
}

/* ---------- Cloud (one Firestore document holding all locations as JSON) ---------- */
function exportPayload() {
  return { app: 'All Purpose Exploration Map', version: 1, exportedAt: new Date().toISOString(), lists: [...customLists], locations };
}
/* Compact form used only for the Firestore document + local cache (backups stay
   in the full readable format above). Short keys, enum indexes instead of
   repeated strings, epoch-second timestamps, empty fields omitted. normalize()
   reads both this and the full format, so old saves and backups still load. */
function compactLocation(l) {
  const ts = (iso) => { const ms = Date.parse(iso); return isFinite(ms) ? Math.floor(ms / 1000) : undefined; };
  const c = {
    i: l.id, n: l.name, la: l.lat, lo: l.lng,
    ca: CATEGORY_VALUES.indexOf(l.category), st: STATUS_VALUES.indexOf(l.status),
    ac: ACCESS_VALUES.indexOf(l.access), ri: RISK_VALUES.indexOf(l.risk),
    ta: l.tags, li: l.lists, co: l.color, sy: l.symbol, de: l.description,
    cr: ts(l.createdAt), up: ts(l.updatedAt),
  };
  if (!c.ta?.length) delete c.ta;
  if (!c.li?.length) delete c.li;
  if (!c.co) delete c.co;
  if (!c.sy) delete c.sy;
  if (!c.de) delete c.de;
  if (c.cr === undefined) delete c.cr;
  if (c.up === undefined) delete c.up;
  return c;
}
function cloudPayload() {
  const p = exportPayload();
  return { ...p, locations: p.locations.map(compactLocation) };
}
function mapDocRef() {
  if (activeMap) return FB.sdk.firestore.doc(FB.db, `users/${activeMap.ownerUid}`);
  const path = (FB.config.mapDocumentPath || 'users/{uid}').replace('{uid}', FB.user.uid);
  return FB.sdk.firestore.doc(FB.db, path);
}
let uploadTimer = null;
/* Local cache of my own map (keyed by uid): first load reads Firestore once and
   stores the payload here; reloads reuse it instead of spending a read.
   Successful saves refresh it. Shared maps are never cached, so revoked
   access takes effect immediately. "Sync from Cloud" (settings) bypasses it. */
const cacheKeyFor = (ownerUid) => `ap-map-cache-${ownerUid}`;
function readMapCache(ownerUid) {
  if (!ownerUid) return null;
  try {
    const c = JSON.parse(localStorage.getItem(cacheKeyFor(ownerUid)) || 'null');
    return c && typeof c.json === 'string' ? c : null;
  } catch { return null; }
}
function writeMapCache(ownerUid, json, updatedAt) {
  if (!ownerUid) return;
  try { localStorage.setItem(cacheKeyFor(ownerUid), JSON.stringify({ json, updatedAt: updatedAt || new Date().toISOString() })); } catch {}
}
function clearMapCache(ownerUid) {
  if (!ownerUid) return;
  try { localStorage.removeItem(cacheKeyFor(ownerUid)); } catch {}
}
function applyParsedPayload(parsed) {
  const arr = Array.isArray(parsed) ? parsed : parsed.locations;
  locations = Array.isArray(arr) ? arr.map(normalize) : [];
  const savedLists = (!Array.isArray(parsed) && Array.isArray(parsed.lists)) ? parsed.lists : [];
  customLists = [...new Set([...savedLists.map((s) => String(s).trim()).filter(Boolean), ...locations.flatMap((l) => l.lists)])];
}
function persist() {
  setStatus('Saving to Cloud…');
  clearTimeout(uploadTimer);
  uploadTimer = setTimeout(uploadCloud, 600);
}
async function uploadCloud() {
  if (!FB.ready || !FB.user) return;
  if (activeMap && activeMap.role === 'viewer') { setStatus('View only — changes are not saved.'); return; }
  const json = JSON.stringify(cloudPayload());
  // Firestore documents are limited to 1 MiB. Warn instead of failing silently.
  if (new TextEncoder().encode(json).length > 1_000_000) {
    setStatus('Save failed — your map is too large. Shorten some descriptions, or download a backup.');
    message('Your map is too large for Cloud storage. Shorten descriptions so everything fits.');
    return;
  }
  try {
    const savedAt = new Date().toISOString();
    await FB.sdk.firestore.setDoc(mapDocRef(), { json, updatedAt: savedAt });
    if (!activeMap) writeMapCache(FB.user.uid, json, savedAt); // remember the change locally too
    setStatus('Saved to Cloud · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  } catch (e) {
    console.error(e);
    setStatus('Save failed — changes are not in the cloud yet. Try again or download a backup now.');
    message('Could not save to the Cloud.' + permissionHint(e) + ' Download a backup from the sidebar to keep these changes.');
  }
}
async function loadCloud(force = false) {
  if (!force && !activeMap) {
    const cached = readMapCache(FB.user && FB.user.uid);
    if (cached) {
      try {
        applyParsedPayload(JSON.parse(cached.json));
        setStatus(locations.length ? `Loaded from Cloud · ${locations.length} location(s)` : 'Connected. No locations yet.');
        return true; // no Firestore read spent
      } catch (e) {
        console.error('Ignored corrupt local map cache', e);
        clearMapCache(FB.user && FB.user.uid);
      }
    }
  }
  try {
    const snap = await FB.sdk.firestore.getDoc(mapDocRef());
    if (!snap.exists()) {
      locations = [];
      if (activeMap) { setStatus('That shared map is unavailable yet.'); return false; }
      setStatus('Connected. Add your first location.');
      await uploadCloud(); // create your single document
      return true;
    }
    const data = snap.data() || {};
    // Preferred: "json" string field. Also accept a raw locations array.
    const parsed = typeof data.json === 'string' ? JSON.parse(data.json) : data;
    applyParsedPayload(parsed);
    if (!activeMap) writeMapCache(FB.user.uid, typeof data.json === 'string' ? data.json : JSON.stringify(parsed), data.updatedAt);
    setStatus(locations.length ? `Loaded from Cloud · ${locations.length} location(s)` : 'Connected. No locations yet.');
    return true;
  } catch (e) {
    console.error(e);
    locations = [];
    setStatus('Could not load from the Cloud. Check your connection or restore a backup below.');
    message('Could not load from the Cloud (' + (e.code || e.message) + ').' + permissionHint(e) + ' Use “Restore backup” if you have a downloaded copy.');
    return false;
  }
}
function normalize(l) {
  const decode = (v, values, fallback) => (Array.isArray(values) && Number.isInteger(v) && values[v]) ? values[v]
    : (values.includes(v) ? v : fallback);
  const ts = (v) => {
    if (typeof v === 'number' && isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
    if (typeof v === 'string' && /^\d+$/.test(v)) { const n = +v; return new Date(n < 1e12 ? n * 1000 : n).toISOString(); }
    return (typeof v === 'string' && v) || new Date().toISOString();
  };
  return {
    id: String(l.i ?? l.id ?? uid()), name: String(l.n ?? l.name ?? 'Untitled'),
    lat: +(l.la ?? l.lat), lng: +(l.lo ?? l.lng),
    category: decode(l.ca ?? l.category, CATEGORY_VALUES, 'Other'),
    status: decode(l.st ?? l.status, STATUS_VALUES, 'Idea'),
    access: decode(l.ac ?? l.access, ACCESS_VALUES, 'Unknown'),
    risk: decode(l.ri ?? l.risk ?? l.danger, RISK_VALUES, 'Low'),
    tags: parseTags(l.ta ?? l.tags), lists: parseTags(l.li ?? l.lists),
    color: l.co ?? l.color ?? '', symbol: l.sy ?? l.icon ?? l.symbol ?? '',
    description: l.de ?? l.description ?? l.notes ?? '',
    createdAt: ts(l.cr ?? l.createdAt), updatedAt: ts(l.up ?? l.updatedAt),
  };
}

/* ---------- Sharing (by email; roles: viewer | editor) ----------
   shares/{ownerUid}      — owner-controlled access list for one map.
   shareIndex/{email}     — that person's "Shared with me" list (discovery only;
                            real access is enforced by firestore.rules on
                            shares/{ownerUid} + users/{ownerUid}). */
const emailKey = (e) => String(e || '').trim().toLowerCase();
const shareDocRef = () => FB.sdk.firestore.doc(FB.db, `shares/${FB.user.uid}`);
const shareIndexRef = (email) => FB.sdk.firestore.doc(FB.db, `shareIndex/${emailKey(email)}`);
const shareRevokeRef = (ownerUid) => FB.sdk.firestore.doc(FB.db, `shareRevoke/${ownerUid}`);
const shareNoticeRef = (ownerUid) => FB.sdk.firestore.doc(FB.db, `shareNotices/${ownerUid}`);
let mySharesCache = [], sharedWithMeCache = [], hiddenSharedCache = [], pendingRevokeItem = null;
// Granular permissions. Viewer group applies to everyone; editor group only
// takes effect for editors. Legacy entries (role + canDelete) migrate here.
function cleanPermissions(raw) {
  const role = raw && raw.role === 'editor' ? 'editor' : 'viewer';
  const p = raw && raw.permissions && typeof raw.permissions === 'object' ? raw.permissions : {};
  const bool = (key, def) => (typeof p[key] === 'boolean' ? p[key] : def);
  return {
    viewSpots: role === 'editor' ? true : bool('viewSpots', true),
    viewDescriptions: role === 'editor' ? true : bool('viewDescriptions', true),
    addSpots: role === 'editor' ? bool('addSpots', true) : false,
    editSpots: role === 'editor' ? bool('editSpots', true) : false,
    editDescription: role === 'editor' ? bool('editDescription', true) : false,
    deleteSpots: role === 'editor' ? bool('deleteSpots', !!(raw && raw.canDelete === true)) : false,
    manageLists: role === 'editor' ? bool('manageLists', true) : false,
  };
}
function normalizeShareEntry(x) {
  if (!x) return null;
  const email = emailKey(x.email);
  if (!email.includes('@')) return null;
  const role = x.role === 'editor' ? 'editor' : 'viewer';
  const permissions = cleanPermissions({ ...x, role });
  return { email, role, permissions, canDelete: permissions.deleteSpots };
}
function cleanShares(entries) {
  const byEmail = new Map();
  (Array.isArray(entries) ? entries : []).forEach((x) => {
    const e = normalizeShareEntry(x);
    if (e) byEmail.set(e.email, e);
  });
  return [...byEmail.values()];
}
function hiddenShareIds() {
  try { const v = JSON.parse(localStorage.getItem(`ap-hidden-shares-${FB.user && FB.user.uid}`) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function setHiddenShareIds(ids) {
  try { localStorage.setItem(`ap-hidden-shares-${FB.user.uid}`, JSON.stringify(ids)); } catch {}
}
async function loadMyShares() {
  const snap = await FB.sdk.firestore.getDoc(shareDocRef());
  mySharesCache = snap.exists() ? cleanShares(snap.data().entries) : [];
  return mySharesCache;
}
async function saveMyShares(entries) {
  mySharesCache = cleanShares(entries);
  await FB.sdk.firestore.setDoc(shareDocRef(), {
    ownerUid: FB.user.uid, ownerEmail: FB.user.email || '', entries: mySharesCache,
    viewerEmails: mySharesCache.filter((s) => s.role === 'viewer' && s.permissions.viewSpots).map((s) => s.email),
    editorEmails: mySharesCache.filter((s) => s.role === 'editor' && s.permissions.viewSpots).map((s) => s.email),
    deleteEmails: mySharesCache.filter((s) => s.permissions.deleteSpots).map((s) => s.email),
    updatedAt: new Date().toISOString(),
  });
}
async function writeShareIndex(email, ownerUid, entryOrNull) {
  const ref = shareIndexRef(email);
  const snap = await FB.sdk.firestore.getDoc(ref);
  let items = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
  items = items.filter((i) => i && i.ownerUid !== ownerUid);
  if (entryOrNull) items.push({ ownerUid, ownerEmail: FB.user.email || '', role: entryOrNull.role === 'editor' ? 'editor' : 'viewer' });
  if (!items.length) {
    await FB.sdk.firestore.deleteDoc(ref);
  } else {
    await FB.sdk.firestore.setDoc(ref, { email: emailKey(email), items, updatedAt: new Date().toISOString() });
  }
}
async function loadSharedWithMe() {
  const myEmail = emailKey(FB.user.email || '');
  const byOwner = new Map();
  const addItem = (ownerUid, ownerEmail, rawEntry) => {
    if (!ownerUid || ownerUid === FB.user.uid) return;
    const base = rawEntry ? normalizeShareEntry({ ...rawEntry, email: myEmail }) : normalizeShareEntry({ email: myEmail, role: 'viewer' });
    byOwner.set(ownerUid, { ownerUid, ownerEmail: ownerEmail || 'Shared map', role: base.role, permissions: base.permissions });
  };
  // 1) Discovery: shares docs that list this email — this recovers maps whose
  //    index entry was removed, as long as the owner still shares them.
  let discoveredOk = 0;
  const queries = ['viewerEmails', 'editorEmails'].map((field) => FB.sdk.firestore.getDocs(
    FB.sdk.firestore.query(FB.sdk.firestore.collection(FB.db, 'shares'), FB.sdk.firestore.where(field, 'array-contains', myEmail))));
  for (const res of await Promise.allSettled(queries)) {
    if (res.status !== 'fulfilled') continue;
    discoveredOk++;
    res.value.forEach((snap) => {
      const data = snap.data() || {};
      const found = cleanShares(data.entries).find((s) => s.email === myEmail);
      addItem(snap.id, data.ownerEmail, found);
    });
  }
  // 2) Index fallback: use the per-email index only if discovery was unavailable.
  if (discoveredOk < 2) {
    try {
      const snap = await FB.sdk.firestore.getDoc(shareIndexRef(FB.user.email || ''));
      const items = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
      items.forEach((i) => { if (i && i.ownerUid && !byOwner.has(i.ownerUid)) addItem(i.ownerUid, i.ownerEmail, { email: myEmail, role: i.role, permissions: i.permissions, canDelete: i.canDelete }); });
    } catch (e) { console.error(e); }
  }
  const hidden = new Set(hiddenShareIds());
  const all = [...byOwner.values()];
  sharedWithMeCache = all.filter((i) => !hidden.has(i.ownerUid));
  hiddenSharedCache = all.filter((i) => hidden.has(i.ownerUid));
  return sharedWithMeCache;
}
function applyActiveMapUI() {
  const bar = $('#activeMapBar');
  if (!bar) return;
  bar.hidden = !activeMap;
  if (activeMap) $('#activeMapLabel').textContent = `Viewing ${activeMap.ownerEmail || 'shared map'} · ${activeMap.role === 'editor' ? 'Can edit' : 'View only'}`;
  $('#btnAdd').hidden = !!activeMap && !canAddActive();
  $('#btnCreateList').hidden = !!activeMap && !canManageListsActive();
}
async function switchActiveMap(next) {
  const prev = activeMap;
  activeMap = next;
  selectedId = null; listFilter = '';
  closeSpotPage(); closeDetail(); applyActiveMapUI();
  let ok = await loadCloud();
  if (!ok && prev !== next) { activeMap = prev; applyActiveMapUI(); await loadCloud(); }
  applyActiveMapUI(); renderAll();
  if (ok && locations.length && map) {
    const b = L.latLngBounds(locations.map((l) => [l.lat, l.lng]));
    if (b.isValid()) map.fitBounds(b.pad(0.25));
  }
  return ok;
}
async function openSharedMap(item) {
  let role = item.role === 'editor' ? 'editor' : 'viewer';
  let permissions = item.permissions ? cleanPermissions({ ...item, role }) : cleanPermissions({ role });
  try {
    const snap = await FB.sdk.firestore.getDoc(FB.sdk.firestore.doc(FB.db, `shares/${item.ownerUid}`));
    const found = snap.exists() ? cleanShares(snap.data().entries).find((s) => s.email === emailKey(FB.user.email)) : null;
    if (!found) { message('That map is no longer shared with you.'); await renderSharePanel(); return false; }
    role = found.role; permissions = found.permissions;
  } catch (e) { console.error(e); }
  if (!permissions.viewSpots) { message('The map owner has turned off spot viewing for your access.'); return false; }
  const ok = await switchActiveMap({ ownerUid: item.ownerUid, ownerEmail: item.ownerEmail || 'Shared map', role, permissions });
  if (ok) { closeShare(); message(`Opened ${item.ownerEmail || 'shared map'} (${role === 'editor' ? 'can edit' : 'view only'}).`); }
  else message('Could not open that shared map — access may have been removed or the Cloud permissions need to be updated.');
  return ok;
}
let permPopupTarget = null, shareDraftPerms = null, shareFormRole = 'viewer';
function defaultSharePerms(role) { return cleanPermissions({ role }); }
function setPermPopupValues(perms, role) {
  const editorKeys = ['addSpots', 'editSpots', 'editDescription', 'deleteSpots', 'manageLists'];
  const viewerKeys = ['viewSpots', 'viewDescriptions'];
  const effective = cleanPermissions({ role, permissions: perms });
  document.querySelectorAll('#permModal input[data-popup-perm]').forEach((i) => {
    const key = i.dataset.popupPerm;
    i.checked = !!effective[key];
    i.disabled = editorKeys.includes(key) ? role !== 'editor' : (viewerKeys.includes(key) ? role === 'editor' : false);
  });
  const roleRadio = document.querySelector(`#permModal input[name="permRole"][value="${role}"]`);
  if (roleRadio) roleRadio.checked = true;
}
function openPermPopup(target) {
  permPopupTarget = target;
  setPermPopupValues(target.permissions, target.role);
  cancelHide($('#permModal'));
  $('#permModal').hidden = false;
  refreshIcons();
}
function closePermPopup() { permPopupTarget = null; animateHide($('#permModal'), 180); }
function closeShare() { animateHide($('#shareModal'), 180); }
function gatherPermPopup() {
  const p = {};
  document.querySelectorAll('#permModal input[data-popup-perm]').forEach((i) => { p[i.dataset.popupPerm] = i.checked; });
  return p;
}
async function savePermPopup() {
  if (!permPopupTarget) return;
  const permissions = cleanPermissions({ role: permPopupTarget.role, permissions: gatherPermPopup() });
  if (permPopupTarget.mode === 'new') {
    shareDraftPerms = permissions;
    shareFormRole = permPopupTarget.role;
    closePermPopup();
    return;
  }
  const email = permPopupTarget.email;
  const old = mySharesCache.find((s) => s.email === email);
  if (!old) { closePermPopup(); return; }
  try {
    if (old.permissions.viewSpots && !permissions.viewSpots) await writeShareIndex(email, FB.user.uid, null); // while still listed
    const entries = mySharesCache.map((s) => s.email === email ? { ...s, role: permPopupTarget.role, permissions } : s);
    await saveMyShares(entries);
    if (permissions.viewSpots) await writeShareIndex(email, FB.user.uid, { role: permPopupTarget.role });
    closePermPopup();
    await renderSharePanel();
    message(`Permissions updated for ${email}.`);
  } catch (err) { console.error(err); message('Could not update permissions (' + (err.code || err.message) + ').' + permissionHint(err)); }
}
async function cleanupAccessNotices(seen) {
  if (!seen.length || activeMap) return;
  const seenKeys = new Set(seen.map((n) => `${n.granteeUid}|${n.revokedAt}`));
  const seenUids = new Set(seen.map((n) => n.granteeUid));
  try {
    const revokeRef = shareRevokeRef(FB.user.uid);
    const rs = await FB.sdk.firestore.getDoc(revokeRef);
    if (rs.exists()) {
      const uids = (rs.data().revokedUids || []).filter((u) => !seenUids.has(u));
      const emails = (rs.data().revokedEmails || []).filter((e) => !seen.some((n) => n.granteeEmail === e));
      if (!uids.length) await FB.sdk.firestore.deleteDoc(revokeRef);
      else await FB.sdk.firestore.setDoc(revokeRef, { ownerUid: FB.user.uid, revokedUids: uids, revokedEmails: emails, updatedAt: new Date().toISOString() });
    }
    const ref = shareNoticeRef(FB.user.uid);
    const ns = await FB.sdk.firestore.getDoc(ref);
    if (ns.exists()) {
      const fresh = Array.isArray(ns.data().entries) ? ns.data().entries : [];
      const remaining = fresh.filter((n) => !seenKeys.has(`${n.granteeUid}|${n.revokedAt}`));
      if (!remaining.length) await FB.sdk.firestore.deleteDoc(ref);
      else await FB.sdk.firestore.setDoc(ref, { ownerUid: FB.user.uid, entries: remaining, updatedAt: new Date().toISOString() });
    }
  } catch (e) { console.error('Access notice cleanup failed', e); }
}
async function renderSharePanel() {
  const viewing = !!activeMap;
  $('#shareMineSection').hidden = viewing;
  $('#shareViewOnlyNote').hidden = !viewing;
  try {
    const withMe = await loadSharedWithMe();
    $('#sharedWithMeList').innerHTML = (withMe.length ? withMe.map((i) => `
      <div class="share-row"><span class="share-email" title="${esc(i.ownerEmail)}">${esc(i.ownerEmail)}</span><span class="role-chip">${i.role === 'editor' ? 'Can edit' : 'Can view'}</span><button class="plain" type="button" data-withme-action="open" data-owner="${esc(i.ownerUid)}">Open</button><button class="danger icon-btn small" type="button" data-withme-action="delete" data-owner="${esc(i.ownerUid)}" aria-label="Delete shared access" data-tip="Delete access"><i data-lucide="trash-2"></i></button></div>`).join('')
      : '<p class="muted share-empty">Nothing shared with you yet.</p>')
      + (hiddenSharedCache.length ? `<p class="share-subhead">Hidden</p>` + hiddenSharedCache.map((i) => `
      <div class="share-row"><span class="share-email" title="${esc(i.ownerEmail)}">${esc(i.ownerEmail)}</span><span class="role-chip">${i.role === 'editor' ? 'Can edit' : 'Can view'}</span><button class="plain" type="button" data-withme-action="restore" data-owner="${esc(i.ownerUid)}">Restore</button></div>`).join('') : '');
  } catch (e) { console.error(e); $('#sharedWithMeList').innerHTML = '<p class="muted share-empty">Could not load. Publish the new firestore.rules, then reopen this.</p>'; }
  if (!viewing) {
    try {
      const entries = await loadMyShares();
      $('#shareList').innerHTML = entries.length ? entries.map((s) => `
        <div class="share-row"><span class="share-email" title="${esc(s.email)}">${esc(s.email)}</span><span class="role-chip">${s.role === 'editor' ? 'Can edit' : 'Can view'}</span><button class="plain" type="button" data-share-action="role" data-email="${esc(s.email)}">${s.role === 'editor' ? 'Make viewer' : 'Make editor'}</button><button class="icon-btn small" type="button" data-share-action="permsettings" data-email="${esc(s.email)}" aria-label="Permissions for ${esc(s.email)}" data-tip="Permissions"><i data-lucide="settings-2"></i></button><button class="icon-btn small" type="button" data-share-action="remove" data-email="${esc(s.email)}" aria-label="Remove access for ${esc(s.email)}" data-tip="Remove access"><i data-lucide="x"></i></button></div>`).join('')
        : '<p class="muted share-empty">No one yet.</p>';
      try {
        const noticeRef = shareNoticeRef(FB.user.uid);
        const noticeSnap = await FB.sdk.firestore.getDoc(noticeRef);
        const notices = noticeSnap.exists() && Array.isArray(noticeSnap.data().entries) ? noticeSnap.data().entries : [];
        $('#accessRemovalsList').innerHTML = notices.length ? notices.map((n) => `
          <div class="share-row"><span class="share-email">${esc(n.granteeEmail || 'A shared person')} removed their own access<br><span class="loc-meta">${esc(fmtDate(n.revokedAt))}</span></span></div>`).join('')
          : '<p class="muted share-empty">None.</p>';
        if (notices.length) cleanupAccessNotices(notices);
      } catch (e) { $('#accessRemovalsList').innerHTML = '<p class="muted share-empty">None.</p>'; }
      try {
        const reqs = await loadDeleteRequests(FB.user.uid);
        $('#deleteRequestsList').innerHTML = reqs.length ? reqs.map((r) => `
          <div class="share-row"><span class="share-email" title="${esc(r.locationName)}">Delete “${esc(r.locationName)}”<br><span class="loc-meta">requested by ${esc(r.requestedByEmail)} · ${esc(fmtDate(r.requestedAt))}</span></span><button class="danger plain" type="button" data-delreq-action="approve" data-req-id="${esc(r.id)}" data-location-id="${esc(r.locationId)}">Approve</button><button class="plain" type="button" data-delreq-action="deny" data-req-id="${esc(r.id)}">Deny</button></div>`).join('')
          : '<p class="muted share-empty">None.</p>';
      } catch (e) { console.error(e); $('#deleteRequestsList').innerHTML = '<p class="muted share-empty">Could not load. Publish the new firestore.rules, then reopen this.</p>'; }
    } catch (e) { console.error(e); $('#shareList').innerHTML = '<p class="muted share-empty">Could not load. Publish the new firestore.rules, then reopen this.</p>'; }
  }
  refreshIcons();
}

/* ---------- Deletion requests (shared editors without delete permission) ----------
   deleteRequests/{ownerUid} — pending requests; the owner approves/denies them
   in the share panel. Rules let listed viewers/editors write requests. */
const deleteRequestsRef = (ownerUid) => FB.sdk.firestore.doc(FB.db, `deleteRequests/${ownerUid}`);
let deleteRequestsCache = [];
async function loadDeleteRequests(ownerUid) {
  const snap = await FB.sdk.firestore.getDoc(deleteRequestsRef(ownerUid));
  const reqs = snap.exists() && Array.isArray(snap.data().requests) ? snap.data().requests : [];
  deleteRequestsCache = reqs.filter((r) => r && r.locationId && r.requestedByEmail);
  return deleteRequestsCache;
}
async function saveDeleteRequests(ownerUid, requests) {
  deleteRequestsCache = requests;
  await FB.sdk.firestore.setDoc(deleteRequestsRef(ownerUid), { ownerUid, requests, updatedAt: new Date().toISOString() });
}
async function requestDeleteLocation(l) {
  if (!activeMap) return;
  try {
    const reqs = await loadDeleteRequests(activeMap.ownerUid);
    if (reqs.some((r) => r.locationId === l.id)) { message(`“${l.name}” already has a pending deletion request.`); return; }
    await saveDeleteRequests(activeMap.ownerUid, [...reqs, {
      id: uid(), locationId: l.id, locationName: l.name,
      requestedByEmail: FB.user.email || '', requestedByUid: FB.user.uid, requestedAt: new Date().toISOString(),
    }]);
    message('Deletion requested — the map owner has to approve it before it’s removed.');
  } catch (e) {
    console.error(e);
    message('Could not send the deletion request (' + (e.code || e.message) + ').' + permissionHint(e));
  }
}

/* ---------- Backup: download / restore ---------- */
function downloadBackup() {
  const blob = new Blob([JSON.stringify(exportPayload(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `all-purpose-map-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  message('Backup downloaded. Keep it somewhere safe — “Restore backup” loads it back into the Cloud.');
}
let pendingRestore = null;
function closeRestore() { pendingRestore = null; animateHide($('#restoreModal'), 180); }
function applyPendingRestore() {
  if (!pendingRestore) return;
  const { cleaned, savedLists } = pendingRestore;
  locations = cleaned;
  customLists = [...new Set([...savedLists.map((s) => String(s).trim()).filter(Boolean), ...cleaned.flatMap((l) => l.lists)])];
  listFilter = '';
  closeRestore();
  persist(); renderAll();
  message(`Restored ${cleaned.length} location(s) to the Cloud.`);
}
async function restoreBackup(file) {
  if (activeMap) { message('Switch back to “My map” before restoring a backup.'); return; }
  try {
    const data = JSON.parse(await file.text());
    const arr = Array.isArray(data) ? data : data.locations;
    if (!Array.isArray(arr)) throw new Error('No locations list found in that file.');
    const cleaned = arr.filter(Boolean).map(normalize).filter((l) => isFinite(l.lat) && isFinite(l.lng));
    const savedLists = Array.isArray(data.lists) ? data.lists : [];
    pendingRestore = { cleaned, savedLists };
    $('#restoreText').textContent = `Restore ${cleaned.length} location(s) from this backup? This replaces the ${locations.length} location(s) currently in your map.`;
    cancelHide($('#restoreModal'));
    $('#restoreModal').hidden = false;
  } catch (e) {
    message('Restore failed: ' + e.message);
  }
}

/* ---------- Filtering / rendering ---------- */
function getFiltered() {
  const q = $('#savedSearch').value.trim().toLowerCase();
  const cat = $('#filterCategory').value, status = $('#filterStatus').value;
  return locations.filter((l) => {
    if (cat && l.category !== cat) return false;
    if (status && l.status !== status) return false;
    if (listFilter && !(l.lists || []).includes(listFilter)) return false;
    if (q && ![l.name, l.category, l.description, (l.tags || []).join(' '), (l.lists || []).join(' ')].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
}
const pinColor = (l) => l.color || (CATEGORIES[l.category] || {}).color || '#44403c';
function pinIcon(l) {
  if (PIN_ICONS.includes(l.symbol)) return l.symbol;
  if (LEGACY_ICONS[l.symbol]) return LEGACY_ICONS[l.symbol];
  return (CATEGORIES[l.category] || {}).icon || 'map-pin';
}
// Standard pin shape (filled with the pin colour) with a white Lucide glyph on top.
function pinBadgeHTML(color, icon, cls = '') {
  return `<span class="pin-badge ${cls}" style="color:${esc(color)}" aria-hidden="true"><svg class="pin-shape" viewBox="0 0 32 36" focusable="false" aria-hidden="true"><path d="M16 35S3 22.6 3 14a13 13 0 1 1 26 0C29 22.6 16 35 16 35Z" fill="currentColor"/></svg><i data-lucide="${esc(icon)}" class="pin-glyph"></i></span>`;
}
// Plain pin silhouette with no glyph — used for temporary/search markers.
function plainPinHTML(color, cls = 'temp-pin') {
  return `<span class="pin-badge ${cls}" style="color:${esc(color)}" aria-hidden="true"><svg class="pin-shape" viewBox="0 0 32 36" focusable="false" aria-hidden="true"><path d="M16 35S3 22.6 3 14a13 13 0 1 1 26 0C29 22.6 16 35 16 35Z" fill="currentColor"/></svg></span>`;
}
// Granular permissions for the map currently being viewed (owner: all true).
const permActive = (k) => !activeMap || !!(activeMap.permissions && activeMap.permissions[k]);
const canViewDescActive = () => !activeMap || !activeMap.permissions || activeMap.permissions.viewDescriptions !== false;
const descVisibleActive = () => canViewDescActive() || permActive('editDescription');
const canAddActive = () => !activeMap || (activeMap.role === 'editor' && permActive('addSpots'));
const canEditInfoActive = () => !activeMap || (activeMap.role === 'editor' && permActive('editSpots'));
const canEditDescActive = () => !activeMap || (activeMap.role === 'editor' && permActive('editDescription'));
const canManageListsActive = () => !activeMap || (activeMap.role === 'editor' && permActive('manageLists'));
const canDeleteActive = () => !activeMap || permActive('deleteSpots'); // owner always; shared editors only if granted
const canEditActive = () => canEditInfoActive() || canEditDescActive();
function ensureCanEdit() {
  if (canEditActive()) return true;
  message('You’re viewing this map — only its owner (or an editor) can make changes.');
  return false;
}

function renderList() {
  const list = getFiltered();
  $('#resultCount').textContent = locations.length ? `${list.length} of ${locations.length} location(s)` : '';
  const el = $('#locationList');
  if (!locations.length) { el.innerHTML = '<p class="empty">No locations yet.</p>'; return; }
  if (!list.length) { el.innerHTML = '<p class="empty">No locations match.</p>'; return; }
  el.innerHTML = list.map((l) => `
    <button class="loc-item ${l.id === selectedId ? 'active' : ''}" data-id="${l.id}">
      ${pinBadgeHTML(pinColor(l), pinIcon(l))}
      <span class="loc-text">
        <h3>${esc(l.name)}</h3>
        <span class="loc-meta">${esc(l.category)} · ${esc(l.status)}${(l.lists || []).length ? '<br>' + l.lists.map(esc).join(' · ') : ''}${l.tags.length ? '<br>#' + l.tags.map(esc).join(' #') : ''}</span>
      </span>
    </button>`).join('');
  refreshIcons();
  el.querySelectorAll('.loc-item').forEach((b) => b.addEventListener('click', () => {
    const l = locations.find((x) => x.id === b.dataset.id);
    if (!l) return;
    selectedId = l.id; renderListActive();
    if (map) map.flyTo([l.lat, l.lng], Math.max(map.getZoom(), 14), { duration: .8 });
    openDetail(l.id); closeSidebarMobile();
  }));
}
function renderListActive() {
  document.querySelectorAll('.loc-item').forEach((el) => el.classList.toggle('active', el.dataset.id === selectedId));
}
function renderMarkers() {
  if (!map) return;
  Object.values(markers).forEach((m) => map.removeLayer(m));
  markers = {};
  getFiltered().forEach((l) => {
    const m = L.marker([l.lat, l.lng], {
      icon: L.divIcon({
        className: 'pin-wrap',
        html: `<div class="map-pin">${pinBadgeHTML(pinColor(l), pinIcon(l))}</div>`,
        iconSize: [30, 34], iconAnchor: [15, 32], popupAnchor: [0, -30],
      }),
    }).addTo(map);
    m.bindTooltip(esc(l.name), { direction: 'top', offset: [0, -32], opacity: 1, className: 'pin-tip' });
    m.on('click', (e) => {
      if (e.originalEvent) e.originalEvent.stopPropagation();
      openDetail(l.id);
    });
    markers[l.id] = m;
  });
  refreshIcons();
}
function renderLists() {
  const wrap = $('#listItems');
  if (!wrap) return;
  if (!customLists.length) {
    wrap.innerHTML = '<p class="list-empty">No lists yet</p>';
  } else {
    wrap.innerHTML = customLists.map((name) => {
      const count = locations.filter((l) => (l.lists || []).includes(name)).length;
      return `<div class="list-row ${listFilter === name ? 'active' : ''}" data-list="${esc(name)}" role="button" tabindex="0">
        <span class="list-name">${esc(name)}</span><span class="list-count">${count}</span>
        <button class="icon-btn small list-delete" type="button" data-delete-list="${esc(name)}" aria-label="Delete list ${esc(name)}" data-tip="Delete list"><i data-lucide="x"></i></button>
      </div>`;
    }).join('');
  }
  const section = document.querySelector('.list-section');
  if (section && !section.classList.contains('collapsed')) wrap.style.maxHeight = wrap.scrollHeight + 'px';
  refreshIcons();
}
function createList() {
  if (!canManageListsActive()) { message('The map owner hasn’t given you permission to manage lists.'); return; }
  const name = (prompt('List name') || '').trim();
  if (!name) return;
  if (customLists.includes(name)) return message('That list already exists.');
  customLists.push(name);
  persist(); renderAll();
  message(`List “${name}” created.`);
}
function deleteList(name) {
  if (!canManageListsActive()) { message('The map owner hasn’t given you permission to manage lists.'); return; }
  if (!confirm(`Delete list “${name}”? Locations stay saved — they are only removed from this list.`)) return;
  customLists = customLists.filter((n) => n !== name);
  locations.forEach((l) => { l.lists = (l.lists || []).filter((n) => n !== name); });
  if (listFilter === name) listFilter = '';
  persist(); renderAll();
  message(`List “${name}” deleted.`);
}
function renderAll() { renderLists(); renderList(); renderMarkers(); }

/* ---------- Detail ---------- */
function openDetail(id) {
  closeContextMenu();
  removeCoordMarker(false);
  const l = locations.find((x) => x.id === id);
  if (!l) return;
  selectedId = id; renderListActive();
  const rows = [
    ['Category', l.category], ['Status', l.status], ['Access', l.access || 'Unknown'], ['Risk', l.risk || 'Low'],
    ['Coordinates', `${l.lat.toFixed(6)}, ${l.lng.toFixed(6)}`],
    ...(l.tags.length ? [['Tags', l.tags.map((t) => '#' + t).join(', ')]] : []),
    ...((l.lists || []).length ? [['Lists', l.lists.join(', ')]] : []),
    ['Updated', fmtDate(l.updatedAt)],
  ];
  $('#detailContent').innerHTML = `<div class="detail-inner">
    <div class="detail-head">${pinBadgeHTML(pinColor(l), pinIcon(l), 'detail-pin')}<h2>${esc(l.name)}</h2><button id="btnCloseDetail" class="icon-btn" type="button" aria-label="Close" data-tip="Close"><i data-lucide="x"></i></button></div>
    <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="detail-actions">
      <button id="dView" class="plain" type="button"><i data-lucide="expand"></i>View spot</button>
      ${canEditActive() ? '<button id="dEdit" class="plain" type="button"><i data-lucide="pencil"></i>Edit</button>' : ''}
      <a class="plain" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}"><i data-lucide="navigation"></i>Directions</a>
      <button id="dCopy" class="plain" type="button"><i data-lucide="copy"></i>Copy coordinates</button>
    </div>
  </div>`;
  cancelHide($('#detailPanel'));
  $('#detailPanel').hidden = false;
  refreshIcons();
  $('#btnCloseDetail').addEventListener('click', closeDetail);
  setupDetailSheetHandle();
  $('#dView').addEventListener('click', () => openSpotPage(l.id));
  const dEdit = $('#dEdit');
  if (dEdit) dEdit.addEventListener('click', () => openEditor(l));
  $('#dCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`${l.lat}, ${l.lng}`); message('Coordinates copied.'); }
    catch { message(`${l.lat}, ${l.lng}`); }
  });
}
function setDetailSheetCollapsed(collapsed) {
  const panel = $('#detailPanel');
  if (panel) panel.classList.toggle('sheet-collapsed', collapsed);
  const handle = $('#detailHandle');
  if (handle) handle.setAttribute('aria-expanded', String(!collapsed));
}
function setupDetailSheetHandle() {
  if (window.innerWidth > 820) return;
  const handle = $('#detailHandle'), panel = $('#detailPanel');
  if (!handle || !panel) return;
  let drag = null;
  handle.onpointerdown = (e) => {
    drag = { y: e.clientY, h: panel.getBoundingClientRect().height, full: panel.scrollHeight, moved: false, collapsed: panel.classList.contains('sheet-collapsed') };
    handle.setPointerCapture(e.pointerId);
  };
  handle.onpointermove = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 4) drag.moved = true;
    panel.style.transition = 'none';
    const maxH = Math.min(window.innerHeight * .86, Math.max(drag.full, 92));
    panel.style.maxHeight = Math.round(Math.min(maxH, Math.max(92, drag.h - dy))) + 'px';
  };
  const end = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y, moved = drag.moved, collapsed = drag.collapsed;
    drag = null; panel.style.transition = ''; panel.style.maxHeight = '';
    if (!moved) { setDetailSheetCollapsed(!collapsed); return; }
    if (dy < -35) setDetailSheetCollapsed(false);
    else if (dy > 35) setDetailSheetCollapsed(true);
    else setDetailSheetCollapsed(collapsed);
  };
  handle.onpointerup = end;
  handle.onpointercancel = end;
}
function closeDetail() { setDetailSheetCollapsed(false); animateHide($('#detailPanel'), 200); }

/* ---------- Full spot page ---------- */
function closeSpotPage() {
  animateHide($('#spotPage'), 180);
  if (spotMapObj) { spotMapObj.remove(); spotMapObj = null; }
}
// Minor description formatting: **bold**, *italic*, __underline__, [link](url),
// "- " bullet lists, "1. " numbered lists, "# " headings. Input is escaped first;
// only http(s)/mailto links are made clickable.
function formatDescription(text) {
  text = String(text || '').replace(/^[-*]\.\s+/gm, '- ').replace(/^(\d+)\.\.\s+/gm, '$1. ');
  const inline = (raw) => esc(raw)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (m, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<u>$1</u>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  let html = '', listType = null, para = [];
  const closeList = () => { if (listType) { html += `</${listType}>`; listType = null; } };
  const flushPara = () => { if (para.length) { html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; } };
  for (const line of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    const bullet = line.match(/^[-*]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (heading) {
      flushPara(); closeList();
      const level = 3 + heading[1].length;
      html += `<h${level}>${inline(heading[2].trim())}</h${level}>`;
    } else if (bullet || numbered) {
      flushPara();
      const type = bullet ? 'ul' : 'ol';
      if (listType !== type) { closeList(); html += `<${type}>`; listType = type; }
      html += `<li>${inline((bullet || numbered)[1])}</li>`;
    } else if (!line.trim()) {
      flushPara(); closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  flushPara(); closeList();
  return html;
}
// Backward repair for old rich-text exports that accidentally serialized bullets
// as "-. text" (or numbered items as "1.. text").
function normalizeDescriptionText(text) {
  return String(text || '').replace(/^[-*]\.\s+/gm, '- ').replace(/^(\d+)\.\.\s+/gm, '$1. ');
}
function openSpotPage(id) {
  const l = locations.find((x) => x.id === id);
  if (!l) return;
  closeSpotPage();
  const rows = [
    ['Category', l.category], ['Status', l.status], ['Access', l.access || 'Unknown'], ['Risk', l.risk || 'Low'],
    ['Coordinates', `${l.lat.toFixed(6)}, ${l.lng.toFixed(6)}`],
    ...(l.tags.length ? [['Tags', l.tags.map((t) => '#' + t).join(', ')]] : []),
    ...((l.lists || []).length ? [['Lists', l.lists.join(', ')]] : []),
    ['Created', fmtDate(l.createdAt)], ['Updated', fmtDate(l.updatedAt)],
  ];
  $('#spotPageContent').innerHTML = `<div class="spot-inner">
    <div class="spot-head">${pinBadgeHTML(pinColor(l), pinIcon(l), 'spot-pin')}<h2>${esc(l.name)}</h2><button id="btnCloseSpot" class="icon-btn" type="button" aria-label="Back" data-tip="Back"><i data-lucide="x"></i></button></div>
    <div id="spotMap" class="spot-map"></div>
    <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <h3 class="spot-desc-head">Description</h3>
    ${!descVisibleActive() ? '<p class="spot-empty muted">Description hidden by the map owner.</p>' : (l.description ? `<div class="spot-desc md-body">${formatDescription(normalizeDescriptionText(l.description))}</div>` : '<p class="spot-empty muted">No description yet.</p>')}
    <div class="spot-actions">
      ${canEditActive() ? '<button id="sEdit" class="plain" type="button"><i data-lucide="pencil"></i>Edit</button>' : ''}
      <a class="plain" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}"><i data-lucide="navigation"></i>Directions</a>
      <button id="sCopy" class="plain" type="button"><i data-lucide="copy"></i>Copy coordinates</button>
    </div>
  </div>`;
  cancelHide($('#spotPage'));
  $('#spotPage').hidden = false;
  $('#spotPage').scrollTop = 0;
  refreshIcons();
  $('#btnCloseSpot').addEventListener('click', closeSpotPage);
  const sEdit = $('#sEdit');
  if (sEdit) sEdit.addEventListener('click', () => openEditor(l));
  $('#sCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`${l.lat}, ${l.lng}`); message('Coordinates copied.'); }
    catch { message(`${l.lat}, ${l.lng}`); }
  });
  if (typeof L !== 'undefined') {
    spotMapObj = L.map('spotMap', { zoomControl: false, attributionControl: false }).setView([l.lat, l.lng], 14);
    const key = layerMode === 'standard' ? (currentTheme() === 'dark' ? 'dark' : 'light') : 'satellite';
    const url = baseLayers[key] && baseLayers[key]._url;
    if (url) L.tileLayer(url, { maxZoom: 19 }).addTo(spotMapObj);
    L.marker([l.lat, l.lng], { icon: L.divIcon({ className: 'pin-wrap', html: `<div class="map-pin">${pinBadgeHTML(pinColor(l), pinIcon(l))}</div>`, iconSize: [30, 34], iconAnchor: [15, 32] }), interactive: false }).addTo(spotMapObj);
    refreshIcons();
    setTimeout(() => spotMapObj && spotMapObj.invalidateSize(), 60);
  }
}
async function deleteLocation(id) {
  const l = locations.find((x) => x.id === id);
  if (!l) return;
  if (!canDeleteActive()) { await requestDeleteLocation(l); closeEditor(); return; }
  if (!ensureCanEdit()) return;
  if (!confirm(`Delete “${l.name}”? This updates the cloud file.`)) return;
  locations = locations.filter((x) => x.id !== id);
  closeSpotPage(); closeDetail(); closeEditor(); selectedId = null;
  persist(); renderAll();
  message(`Deleted “${l.name}”.`);
}

/* ---------- Editor ---------- */
function buildEditorControls() {
  $('#fCategory').innerHTML = Object.keys(CATEGORIES).map((c) => `<option>${esc(c)}</option>`).join('');
  $('#filterCategory').innerHTML = '<option value="">All</option>' + Object.keys(CATEGORIES).map((c) => `<option>${esc(c)}</option>`).join('');
  $('#colorSwatches').innerHTML = COLORS.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')
    + `<label class="swatch custom-swatch" id="customSwatch" title="Custom colour" aria-label="Custom colour"><i data-lucide="plus"></i><input type="color" id="customColor" value="${COLORS[0]}" aria-label="Custom pin colour" /></label>`;
  $('#symbolPicker').innerHTML = PIN_ICON_GROUPS.map((g) => `<div class="sym-group"><span class="sym-group-label">${esc(g.label)}</span><div class="symbols-row">${g.icons.map((s) => `<button type="button" class="sym" data-icon="${esc(s)}" title="${esc(pinIconLabel(s))}" aria-label="Pin icon ${esc(pinIconLabel(s))}"><i data-lucide="${esc(s)}"></i></button>`).join('')}</div></div>`).join('');
  document.querySelectorAll('.swatch[data-color]').forEach((b) => b.addEventListener('click', () => { selectedColor = b.dataset.color; syncPickers(); }));
  $('#customColor').addEventListener('input', (e) => { selectedColor = e.target.value; syncPickers(); });
  document.querySelectorAll('.sym').forEach((b) => b.addEventListener('click', () => { selectedIcon = b.dataset.icon; syncPickers(); }));
  $('#fCategory').addEventListener('change', (e) => {
    const p = CATEGORIES[e.target.value];
    if (p) { selectedColor = p.color; selectedIcon = p.icon; syncPickers(); }
  });
}
function buildListCheckboxes(selected = []) {
  const el = $('#listCheckboxes');
  if (!el) return;
  el.innerHTML = customLists.length
    ? customLists.map((n) => `<label class="list-check"><input type="checkbox" name="listCheck" value="${esc(n)}" ${selected.includes(n) ? 'checked' : ''}>${esc(n)}</label>`).join('')
    : '<span class="muted">No lists yet</span>';
}
function syncPickers() {
  const isCustom = !COLORS.includes(selectedColor);
  document.querySelectorAll('.swatch[data-color]').forEach((b) => b.classList.toggle('sel', b.dataset.color === selectedColor));
  const custom = $('#customSwatch'), customInput = $('#customColor');
  if (custom) {
    custom.classList.toggle('sel', isCustom);
    custom.style.background = isCustom ? selectedColor : '';
    custom.title = isCustom ? `Custom colour ${selectedColor}` : 'Custom colour';
  }
  if (customInput && /^#[0-9a-f]{6}$/i.test(selectedColor)) customInput.value = selectedColor;
  document.querySelectorAll('.sym').forEach((b) => b.classList.toggle('sel', b.dataset.icon === selectedIcon));
  const preview = $('#pinPreview');
  if (preview) { preview.innerHTML = pinBadgeHTML(selectedColor, selectedIcon); refreshIcons(); }
}
let mdUndoStack = [], mdRedoStack = [], mdPrevSnapshot = null, mdLastInputAt = 0, mdHistoryGuard = false;
function mdIsDisabled() {
  const el = $('#fDescription');
  return !el || el.contentEditable === 'false';
}
function mdCaretOffsets() {
  const el = $('#fDescription'), sel = window.getSelection();
  if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return { o: 0, e: 0 };
  const range = sel.getRangeAt(0);
  const cloneTo = (node, off) => { const r = range.cloneRange(); r.selectNodeContents(el); r.setEnd(node, off); return r.toString().length; };
  return { o: cloneTo(range.startContainer, range.startOffset), e: cloneTo(range.endContainer, range.endOffset) };
}
function mdSetCaret(o, e) {
  const el = $('#fDescription');
  if (!el) return;
  const pos = (target) => {
    let remaining = target, node = null, off = 0;
    const walk = (n) => {
      if (node) return;
      if (n.nodeType === 3) {
        if (remaining <= n.nodeValue.length) { node = n; off = remaining; }
        else remaining -= n.nodeValue.length;
      } else for (const child of n.childNodes) { walk(child); if (node) return; }
    };
    walk(el);
    return { node: node || el, off: node ? off : 0 };
  };
  const a = pos(o), b = pos(e);
  const range = document.createRange();
  try { range.setStart(a.node, a.off); range.setEnd(b.node, b.off); } catch { range.selectNodeContents(el); range.collapse(true); }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
function mdSnapshot() {
  const el = $('#fDescription');
  if (!el) return null;
  const { o, e } = mdCaretOffsets();
  return { html: el.innerHTML, o, e };
}
function mdRestore(s) {
  const el = $('#fDescription');
  if (!el || !s) return;
  el.innerHTML = s.html;
  mdSetCaret(s.o || 0, s.e || 0);
}
function formatDescriptionToHtml(text) {
  // Markdown-only input, converted into safe rich-text HTML for the editor.
  const escapedInline = (raw) => esc(raw)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (m, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<u>$1</u>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  let html = '', listType = null, para = [];
  const closeList = () => { if (listType) { html += `</${listType}>`; listType = null; } };
  const flushPara = () => { if (para.length) { html += `<p>${para.map(escapedInline).join('<br>')}</p>`; para = []; } };
  for (const line of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = line.match(/^(#{1,3})\s+(.*)$/), bullet = line.match(/^[-*]\s+(.*)$/), numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (heading) { flushPara(); closeList(); html += `<h${3 + heading[1].length}>${escapedInline(heading[2].trim())}</h${3 + heading[1].length}>`; }
    else if (bullet || numbered) { flushPara(); const type = bullet ? 'ul' : 'ol'; if (listType !== type) { closeList(); html += `<${type}>`; listType = type; } html += `<li>${escapedInline((bullet || numbered)[1])}</li>`; }
    else if (!line.trim()) { flushPara(); closeList(); }
    else { closeList(); para.push(line); }
  }
  flushPara(); closeList();
  return html;
}
function serializeDescription() {
  const root = $('#fDescription');
  if (!root) return '';
  const conv = (node) => {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    const inner = [...node.childNodes].map(conv).join('');
    if (tag === 'br') return '\n';
    if (tag === 'strong' || tag === 'b') return inner.trim() ? `**${inner}**` : inner;
    if (tag === 'em' || tag === 'i') return inner.trim() ? `*${inner}*` : inner;
    if (tag === 'u') return inner.trim() ? `__${inner}__` : inner;
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      return /^(https?:\/\/|mailto:)/i.test(href) ? `[${inner}](${href})` : inner;
    }
    return inner;
  };
  const parts = [];
  root.childNodes.forEach((ch) => {
    if (ch.nodeType === 3) { if (ch.nodeValue.trim()) parts.push(ch.nodeValue.trim()); return; }
    if (ch.nodeType !== 1) return;
    const tag = ch.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      const items = [...ch.querySelectorAll(':scope > li')].map((li, idx) => {
        const prefix = tag === 'ul' ? '- ' : (idx + 1) + '. ';
        return prefix + conv(li).trim();
      });
      if (items.length) parts.push(items.join('\n'));
    } else if (tag === 'h4' || tag === 'h5' || tag === 'h6') {
      parts.push(`${'#'.repeat(+tag[1] - 3)} ${conv(ch).trim()}`);
    } else {
      const t = conv(ch).trim();
      if (t) parts.push(t);
    }
  });
  return parts.join('\n\n').replace(/\n{3,}/g, '\n\n');
}
function updateMdHistoryButtons() {
  const dis = mdIsDisabled();
  const undo = $('#btnMdUndo'), redo = $('#btnMdRedo');
  if (undo) undo.disabled = dis || !mdUndoStack.length;
  if (redo) redo.disabled = dis || !mdRedoStack.length;
  document.querySelectorAll('.md-toolbar button[data-md]').forEach((b) => { b.disabled = dis; });
}
function mdUndo() {
  const ta = $('#fDescription');
  if (!ta || mdIsDisabled() || !mdUndoStack.length) return;
  mdRedoStack.push(mdSnapshot());
  const s = mdUndoStack.pop();
  mdHistoryGuard = true;
  mdRestore(s);
  mdPrevSnapshot = mdSnapshot();
  mdHistoryGuard = false;
  updateMdHistoryButtons();
  ta.focus();
}
function mdRedo() {
  const ta = $('#fDescription');
  if (!ta || mdIsDisabled() || !mdRedoStack.length) return;
  mdUndoStack.push(mdSnapshot());
  const s = mdRedoStack.pop();
  mdHistoryGuard = true;
  mdRestore(s);
  mdPrevSnapshot = mdSnapshot();
  mdHistoryGuard = false;
  updateMdHistoryButtons();
  ta.focus();
}
let linkSelection = null;
function closeLinkPopup() { linkSelection = null; animateHide($('#linkModal'), 180); }
function openLinkPopup() {
  const ta = $('#fDescription');
  if (!ta || mdIsDisabled()) return;
  const sel = window.getSelection();
  linkSelection = (sel && sel.rangeCount && ta.contains(sel.anchorNode)) ? sel.getRangeAt(0).cloneRange() : null;
  const selected = linkSelection ? linkSelection.toString().trim() : '';
  $('#linkText').value = selected;
  $('#linkUrl').value = '';
  $('#btnRemoveLink').hidden = true;
  if (linkSelection) {
    let node = linkSelection.commonAncestorContainer;
    if (node.nodeType === 3) node = node.parentElement;
    const existing = node && node.closest ? node.closest('a') : null;
    if (existing && ta.contains(existing)) {
      $('#linkText').value = existing.textContent;
      $('#linkUrl').value = existing.getAttribute('href') || '';
      $('#btnRemoveLink').hidden = false;
    }
  }
  cancelHide($('#linkModal'));
  $('#linkModal').hidden = false;
  $('#linkModal').style.zIndex = '2200';
  setTimeout(() => $('#linkText').focus(), 50);
}
function applyDescriptionFormat(action) {
  const ta = $('#fDescription');
  if (!ta || mdIsDisabled()) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !ta.contains(sel.anchorNode)) return;
  mdUndoStack.push(mdSnapshot());
  if (mdUndoStack.length > 100) mdUndoStack.shift();
  mdRedoStack = [];
  if (action === 'bold') document.execCommand('bold');
  else if (action === 'italic') document.execCommand('italic');
  else if (action === 'underline') document.execCommand('underline');
  else if (action === 'link') { openLinkPopup(); return; }
  else if (action === 'heading') {
    const range = sel.getRangeAt(0);
    const selectedText = sel.toString().trim();
    if (selectedText) {
      // Selection only: exact highlighted text stays in the exact heading span.
      let ancestor = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
      const inSpan = ancestor && ancestor.closest ? ancestor.closest('[data-heading-level]') : null;
      if (inSpan) {
        const level = +inSpan.dataset.headingLevel;
        if (level < 6) {
          // Re-tag with the next heading level while preserving the exact selected text.
          const nextTag = level === 4 ? 'h5' : 'h6';
          const next = document.createElement(nextTag);
          next.setAttribute('data-heading-level', String(level + 1));
          next.innerHTML = inSpan.innerHTML;
          inSpan.replaceWith(next);
          sel.removeAllRanges();
          const post = document.createRange(); post.selectNodeContents(next); sel.addRange(post);
        } else {
          const plain = document.createElement('span');
          plain.innerHTML = inSpan.innerHTML;
          inSpan.replaceWith(plain);
          sel.removeAllRanges();
          const post = document.createRange(); post.selectNodeContents(plain); sel.addRange(post);
        }
      } else {
        const clone = range.cloneRange();
        const frag = clone.extractContents();
        const wrap = document.createElement('h4');
        wrap.setAttribute('data-heading-level', '4');
        wrap.appendChild(frag);
        clone.insertNode(wrap);
        sel.removeAllRanges();
        const post = document.createRange(); post.selectNodeContents(wrap); sel.addRange(post);
      }
    } else {
      // No selection: toggle/cycle the current block in place.
      const nodeAt = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      const block = nodeAt && nodeAt.closest ? nodeAt.closest('h3,h4,h5,h6,p,div') : null;
      const tag = block ? block.tagName : 'P';
      const next = tag === 'H3' ? 'h4' : tag === 'H4' ? 'h5' : tag === 'H5' ? 'h6' : tag === 'H6' ? 'p' : 'h3';
      document.execCommand('formatBlock', false, next);
    }
  } else if (action === 'bullet') document.execCommand('insertUnorderedList');
  else if (action === 'numbered') document.execCommand('insertOrderedList');
  mdPrevSnapshot = mdSnapshot();
  mdLastInputAt = Date.now();
  updateMdHistoryButtons();
  ta.focus();
}
function openEditor(loc = null, coords = null) {
  if (loc) {
    if (!canEditInfoActive() && !canEditDescActive()) return message('The map owner hasn’t given you permission to edit this spot.');
  } else if (!canAddActive()) {
    return message(activeMap ? 'The map owner hasn’t given you permission to add spots.' : 'You’re viewing this map — only its owner (or an editor) can make changes.');
  }
  $('#editorTitle').textContent = loc ? 'Edit location' : 'Add location';
  $('#fId').value = loc ? loc.id : '';
  $('#fName').value = loc ? loc.name : '';
  $('#fCategory').value = loc ? loc.category : 'Abandoned building';
  $('#fStatus').value = loc ? (loc.status || 'Idea') : 'Idea';
  $('#fLat').value = loc ? loc.lat : (coords ? coords.lat.toFixed(6) : '');
  $('#fLng').value = loc ? loc.lng : (coords ? coords.lng.toFixed(6) : '');
  $('#fAccess').value = loc ? (loc.access || 'Unknown') : 'Unknown';
  $('#fRisk').value = loc ? (loc.risk || 'Low') : 'Low';
  $('#fTags').value = loc ? (loc.tags || []).join(', ') : '';
  const md = $('#fDescription');
  md.innerHTML = formatDescriptionToHtml(normalizeDescriptionText(loc ? (loc.description || '') : ''));
  md.setAttribute('contenteditable', 'true');
  const p = CATEGORIES[$('#fCategory').value] || {};
  selectedColor = (loc && loc.color) || p.color || COLORS[0];
  selectedIcon = loc ? pinIcon(loc) : (p.icon || 'map-pin');
  syncPickers();
  buildListCheckboxes(loc ? (loc.lists || []) : []);
  mdUndoStack = []; mdRedoStack = []; mdLastInputAt = 0;
  mdPrevSnapshot = mdSnapshot();
  // Granular editor permissions: info fields vs description are gated separately.
  const infoEnabled = loc ? canEditInfoActive() : canAddActive();
  const descEnabled = loc ? canEditDescActive() : (canAddActive() && canEditDescActive());
  ['fName', 'fCategory', 'fStatus', 'fLat', 'fLng', 'fAccess', 'fRisk', 'fTags'].forEach((id) => { $('#' + id).disabled = !infoEnabled; });
  $('#btnPickLocation').disabled = !infoEnabled;
  document.querySelectorAll('#listCheckboxes input').forEach((i) => { i.disabled = !infoEnabled; });
  document.querySelectorAll('.swatch[data-color], .sym').forEach((b) => { b.disabled = !infoEnabled; });
  const customInput = $('#customColor');
  if (customInput) customInput.disabled = !infoEnabled;
  md.setAttribute('contenteditable', descEnabled ? 'true' : 'false');
  mdPrevSnapshot = mdSnapshot();
  updateMdHistoryButtons();
  const delBtn = $('#btnDeleteInEditor');
  delBtn.hidden = !loc;
  if (loc) {
    const allowed = canDeleteActive();
    delBtn.innerHTML = allowed ? '<i data-lucide="trash-2"></i>Delete' : '<i data-lucide="trash-2"></i>Request deletion';
    delBtn.classList.toggle('danger', allowed);
    delBtn.classList.toggle('plain', !allowed);
  }
  cancelHide($('#editorModal'));
  $('#editorModal').hidden = false;
  refreshIcons();
  setTimeout(() => $('#fName').focus(), 50);
}
function closeEditor() { animateHide($('#editorModal'), 180); }

/* ---------- Map ----------
   Base tiles: Esri public services (no API key).
   Standard follows the theme; Hybrid stacks Esri reference roads + labels
   over satellite imagery. */
function initMap() {
  if (typeof L === 'undefined') { message('Map failed to load — check your connection and reload.'); return; }
  map = L.map('map', { zoomControl: false, contextmenu: true, attributionControl: false })
    .setView(savedView ? [savedView.lat, savedView.lng] : [48.5, 12], savedView ? savedView.zoom : 4);
  map.on('moveend', saveView); // fires when zoom/pan stops — remember where we ended up
  L.control.attribution({ prefix: false }).addTo(map); // cleaner: provider credit only, no Leaflet badge
  L.control.scale({ imperial: false }).addTo(map);
  // Esri public basemaps — no API key needed (CARTO now requires one).
  // NB: ArcGIS tile URLs are /{z}/{y}/{x} (row before column).
  const esri = (svc, opts) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`, opts);
  const esriAttr = 'Esri, Maxar, Earthstar Geographics';
  baseLayers = {
    light: esri('Canvas/World_Light_Gray_Base', { maxZoom: 19, attribution: esriAttr }),
    dark: esri('Canvas/World_Dark_Gray_Base', { maxZoom: 19, attribution: esriAttr }),
    satellite: esri('World_Imagery', { maxZoom: 19, attribution: esriAttr }),
    roads: esri('Reference/World_Transportation', { maxZoom: 19, attribution: esriAttr, pane: 'shadowPane' }),
    labels: esri('Reference/World_Boundaries_and_Places', { maxZoom: 19, attribution: esriAttr, pane: 'shadowPane' }),
  };
  refreshBase();
  setupLongPress(map.getContainer());
  map.on('click', (e) => {
    if (Date.now() - lpFiredAt < 1200) return; // tap released after a long-press
    closeContextMenu();
    closeDetail();
    if (pickMode) {
      setPickMode(false);
      openEditor(null, { lat: e.latlng.lat, lng: e.latlng.lng });
      if (pickSnapshot) applyPickSnapshot();
    }
  });
  map.on('contextmenu', (e) => {
    if (Date.now() - lpFiredAt < 900) return; // long-press already opened it
    closeDetail();
    openContextMenu(e.latlng, e.originalEvent.clientX, e.originalEvent.clientY);
  });
  map.on('movestart', () => { if (!contextPersistent) closeContextMenu(); });
}
function refreshBase() {
  if (!map) return;
  const wanted = layerMode === 'satellite' ? ['satellite']
    : layerMode === 'hybrid' ? ['satellite', ...(hybridOptions.roads ? ['roads'] : []), ...(hybridOptions.places ? ['labels'] : [])]
    : [currentTheme() === 'dark' ? 'dark' : 'light'];
  Object.entries(baseLayers).forEach(([k, layer]) => { if (wanted.includes(k)) layer.addTo(map); else map.removeLayer(layer); });
}
function syncHybridOptions() {
  const show = layerMode === 'hybrid' && hybridExpanded;
  const ho = $('#hybridOptions');
  if (ho) { if (show) { cancelHide(ho); ho.hidden = false; } else animateHide(ho, 160); }
  const btn = document.querySelector('[data-layer="hybrid"]');
  if (btn) {
    btn.classList.toggle('hybrid-collapsed', layerMode === 'hybrid' && !hybridExpanded);
    btn.setAttribute('aria-expanded', String(show));
  }
}
function setLayerMode(mode) {
  layerMode = mode;
  try { localStorage.setItem('ap-layer', mode); } catch {}
  document.querySelectorAll('.layer-opt').forEach((b) => b.classList.toggle('active', b.dataset.layer === mode));
  syncHybridOptions();
  refreshBase();
}
function setPickMode(on) {
  pickMode = on;
  $('#pickHint').hidden = !on;
  if (map) map.getContainer().style.cursor = on ? 'crosshair' : '';
}
function serializeEditor() {
  return {
    id: $('#fId').value, name: $('#fName').value, category: $('#fCategory').value, status: $('#fStatus').value,
    access: $('#fAccess').value, risk: $('#fRisk').value, tags: $('#fTags').value, description: normalizeDescriptionText(serializeDescription()),
    color: selectedColor, symbol: selectedIcon,
    lists: [...document.querySelectorAll('input[name="listCheck"]:checked')].map((i) => i.value),
  };
}
function applyPickSnapshot() {
  const s = pickSnapshot; pickSnapshot = null;
  if (!s) return;
  $('#fId').value = s.id || ''; $('#fName').value = s.name || ''; $('#fCategory').value = s.category;
  $('#fStatus').value = s.status; $('#fAccess').value = s.access; $('#fRisk').value = s.risk;
  $('#fTags').value = s.tags || '';
  $('#fDescription').innerHTML = formatDescriptionToHtml(normalizeDescriptionText(s.description || ''));
  selectedColor = s.color; selectedIcon = PIN_ICONS.includes(s.symbol) ? s.symbol : selectedIcon;
  syncPickers(); buildListCheckboxes(s.lists || []);
  $('#btnDeleteInEditor').hidden = !s.id;
}

/* ---------- Context menu (right-click / long-press) ---------- */
function fadePinOut(marker) {
  if (!marker || !map) return;
  let badge = null;
  try { badge = marker.getElement()?.querySelector('.temp-pin'); } catch {}
  if (!badge) { map.removeLayer(marker); return; }
  badge.classList.add('pin-out');
  setTimeout(() => { try { map.removeLayer(marker); } catch {} }, 180);
}
function removeTempPin() {
  if (!tempPinMarker) return;
  const marker = tempPinMarker;
  tempPinMarker = null;
  fadePinOut(marker);
}
function removeCoordMarker(animated = false) {
  if (!coordMarker) return;
  const marker = coordMarker;
  coordMarker = null;
  if (animated) fadePinOut(marker);
  else if (map) map.removeLayer(marker);
}
function showTempPin(latlng) {
  removeTempPin();
  if (!map || typeof L === 'undefined') return;
  tempPinMarker = L.marker([latlng.lat, latlng.lng], {
    icon: L.divIcon({ className: 'pin-wrap', html: `<div class="map-pin">${plainPinHTML('#b42318')}</div>`, iconSize: [30, 34], iconAnchor: [15, 32] }),
    interactive: false,
  }).addTo(map);
}
function setContextSheetCollapsed(collapsed) {
  const menu = $('#contextMenu');
  if (menu) menu.classList.toggle('sheet-collapsed', collapsed);
  const handle = $('#ctxHandle');
  if (handle) handle.setAttribute('aria-expanded', String(!collapsed));
}
function openContextMenu(latlng, clientX, clientY, options = {}) {
  const fromCoordMarker = !!(options && options.fromCoordMarker);
  contextLatLng = latlng;
  contextForCoordMarker = fromCoordMarker;
  // On mobile the sheet (and its pin) survives pan/zoom — only a tap elsewhere dismisses it.
  contextPersistent = !!(options.tempPin || fromCoordMarker) && window.innerWidth <= 820;
  if (options && options.tempPin) showTempPin(latlng); else removeTempPin();
  const removeBtn = $('#ctxRemoveMarker');
  if (removeBtn) removeBtn.hidden = !fromCoordMarker;
  closeDetail();
  const menu = $('#contextMenu');
  $('#ctxCoords').textContent = `${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}`;
  animateHide($('#settingsMenu'));
  animateHide($('#layerMenu'));
  cancelHide(menu);
  menu.hidden = false;
  refreshIcons();
  menu.style.animation = 'none'; void menu.offsetWidth; menu.style.animation = '';
  const r = menu.getBoundingClientRect();
  let left = Math.max(8, Math.min(clientX, window.innerWidth - r.width - 8));
  let top = Math.max(8, Math.min(clientY, window.innerHeight - r.height - 8));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  menu.style.maxHeight = '';
  setContextSheetCollapsed(false);
}
function closeContextMenu() {
  removeTempPin();
  contextPersistent = false;
  animateHide($('#contextMenu'), window.innerWidth <= 820 ? 200 : 160);
}
async function copyContextCoords() {
  if (!contextLatLng) return;
  const text = `${contextLatLng.lat}, ${contextLatLng.lng}`;
  try { await navigator.clipboard.writeText(text); } catch {}
  message('Coordinates copied.');
}
function setupLongPress(container) {
  container.addEventListener('contextmenu', (e) => e.preventDefault());
  const pointers = new Set();
  const cancel = () => { clearTimeout(lpTimer); lpTimer = null; lpStart = null; };
  container.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    pointers.add(e.pointerId);
    if (pointers.size > 1) { cancel(); return; } // pinch zoom — stand down
    lpStart = { x: e.clientX, y: e.clientY };
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => {
      if (!lpStart || !map) return;
      const rect = container.getBoundingClientRect();
      const ll = map.containerPointToLatLng(L.point(lpStart.x - rect.left, lpStart.y - rect.top));
      lpFiredAt = Date.now();
      openContextMenu(ll, lpStart.x, lpStart.y, { tempPin: true }); // mobile: finger hides the point, pin marks it
      if (navigator.vibrate) navigator.vibrate(10);
    }, 520);
  });
  container.addEventListener('pointermove', (e) => {
    if (lpStart && Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 12) cancel();
  });
  const end = (e) => { pointers.delete(e.pointerId); cancel(); };
  container.addEventListener('pointerup', end);
  container.addEventListener('pointercancel', end);
}
function fetchUserLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => {
      userLocation = { lat: p.coords.latitude, lng: p.coords.longitude };
      resolve(userLocation);
    }, () => resolve(null), { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 });
  });
}
// Distance sorting only when location permission has already been granted —
// searching never pops a permission prompt of its own.
async function userLocationIfPermitted() {
  if (userLocation) return userLocation;
  try {
    if (!navigator.permissions?.query) return null;
    const st = await navigator.permissions.query({ name: 'geolocation' });
    if (!st || st.state !== 'granted') return null;
  } catch { return null; }
  return fetchUserLocation();
}
function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}
function locateMe() {
  if (!navigator.geolocation) return message('Location is not available on this device.');
  showLoadingMessage('Finding your location…');
  navigator.geolocation.getCurrentPosition((p) => {
    hideLoadingMessage();
    const { latitude: lat, longitude: lng } = p.coords;
    userLocation = { lat, lng };
    if (userMarker) map.removeLayer(userMarker);
    userMarker = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#175cd3', fillOpacity: 1 }).addTo(map).bindPopup('You are here');
    map.flyTo([lat, lng], 15, { duration: 1 });
  }, () => message('Location permission was denied or unavailable.'), { enableHighAccuracy: true, timeout: 8000 });
}

/* ---------- Place search ---------- */
let searchTimer = null, searchAbort = null;
// Accepts decimal ("53.308407, -113.289551", optional ° / NSEW) and DMS
// ("53°18'30\"N 113°17'22\"W") coordinate pairs. Returns {lat,lng} or null.
function parseCoordinates(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const dms = [...s.matchAll(/(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]\s*([NSEW])/gi)];
  if (dms.length >= 2) {
    const val = (m) => { const v = +m[1] + (+m[2] / 60) + (+m[3] / 3600); return /[SW]/i.test(m[4]) ? -v : v; };
    const latM = dms.find((m) => /[NS]/i.test(m[4])), lngM = dms.find((m) => /[EW]/i.test(m[4]));
    if (latM && lngM) {
      const c = { lat: val(latM), lng: val(lngM) };
      if (Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180) return c;
    }
    return null;
  }
  const m = s.match(/^(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSEW])?\s*(?:[,;\s]\s*)(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSEW])?$/i);
  if (!m) return null;
  const applyHemi = (v, h) => !h ? v : (/[SW]/i.test(h) ? -Math.abs(v) : Math.abs(v));
  let lat = applyHemi(parseFloat(m[1]), m[2]), lng = applyHemi(parseFloat(m[3]), m[4]);
  if (!m[2] && !m[4] && Math.abs(lat) > 90 && Math.abs(lng) <= 90) [lat, lng] = [lng, lat]; // pasted as lng,lat
  return (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (String(lat).includes('.') || String(lng).includes('.') || m[2] || m[4])) ? { lat, lng } : null;
}
function goToCoordinates(c) {
  if (!c || !map) return;
  animateHide($('#placeResults'), 140);
  removeCoordMarker(false);
  coordMarker = L.marker([c.lat, c.lng], {
    icon: L.divIcon({ className: 'pin-wrap', html: `<div class="map-pin">${plainPinHTML('#b42318')}</div>`, iconSize: [30, 34], iconAnchor: [15, 32] }),
  }).addTo(map);
  coordMarker.on('click', (e) => {
    if (e.originalEvent) e.originalEvent.stopPropagation(); // keep the map/document click handlers from closing the menu
    openContextMenu(e.latlng, e.originalEvent.clientX, e.originalEvent.clientY, { fromCoordMarker: true });
  });
  map.flyTo([c.lat, c.lng], Math.max(map.getZoom(), 18), { duration: 1.4 });
  // Once the flight lands, open the same options menu as a map right-click.
  const token = ++coordMenuToken;
  let opened = false;
  const openMenu = () => {
    if (opened || token !== coordMenuToken || !map) return;
    opened = true;
    const pt = map.latLngToContainerPoint([c.lat, c.lng]);
    const rect = map.getContainer().getBoundingClientRect();
    openContextMenu(L.latLng(c.lat, c.lng), rect.left + pt.x + 14, rect.top + pt.y - 12, { fromCoordMarker: true });
  };
  map.once('moveend', openMenu);
  setTimeout(openMenu, 1700); // fallback if the flight was already at the destination
}
async function placeSearch(q) {
  const box = $('#placeResults');
  q = q.trim();
  if (q.length < 3) { animateHide(box, 140); return; }
  const coords = parseCoordinates(q);
  const savedAll = locations.filter((l) => (l.name + ' ' + l.category + ' ' + (l.tags || []).join(' ')).toLowerCase().includes(q.toLowerCase()));
  let remote = [];
  if (!coords) {
    try {
      searchAbort && searchAbort.abort();
      searchAbort = new AbortController();
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`, { signal: searchAbort.signal });
      if (res.ok) remote = await res.json();
    } catch {}
  }
  if (!coords && !remote.length && !savedAll.length) { box.innerHTML = `<button disabled>No results for “${esc(q)}”</button>`; cancelHide(box); box.hidden = false; return; }
  const coordsHtml = coords ? `<div class="lbl">Coordinates</div><button data-coords="${coords.lat},${coords.lng}">Go to coordinates<small>${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}</small></button>` : '';
  const here = coords ? null : await userLocationIfPermitted();
  let resultsHtml = '';
  if (here) {
    // Location permission already granted: one combined list, closest first.
    const items = [
      ...savedAll.map((l) => ({ kind: 'save', id: l.id, title: l.name, sub: `${formatDistance(distanceKm(here, l))} away · ${l.category}`, dist: distanceKm(here, l) })),
      ...remote.map((r, i) => { const p = { lat: +r.lat, lng: +r.lon }; return { kind: 'remote', id: i, title: r.display_name.split(',')[0], sub: `${formatDistance(distanceKm(here, p))} away · ${r.display_name}`, dist: distanceKm(here, p) }; }),
    ].sort((a, b) => a.dist - b.dist).slice(0, 8);
    resultsHtml = items.map((it) => `<button data-${it.kind}="${esc(it.id)}">${esc(it.title)}<small>${esc(it.sub)}</small></button>`).join('');
  } else {
    const saved = savedAll.slice(0, 4);
    resultsHtml =
      (saved.length ? '<div class="lbl">Saved locations</div>' + saved.map((l) => `<button data-save="${l.id}">${esc(l.name)}<small>${esc(l.category)} · ${l.lat.toFixed(4)}, ${l.lng.toFixed(4)}</small></button>`).join('') : '') +
      (remote.length ? '<div class="lbl">Places</div>' + remote.map((r, i) => `<button data-remote="${i}">${esc(r.display_name.split(',')[0])}<small>${esc(r.display_name)}</small></button>`).join('') : '');
  }
  box.innerHTML = coordsHtml + resultsHtml;
  cancelHide(box);
  box.hidden = false;
  box.querySelectorAll('[data-coords]').forEach((b) => b.addEventListener('click', () => {
    const [lat, lng] = b.dataset.coords.split(',').map(Number);
    goToCoordinates({ lat, lng });
  }));
  box.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', () => {
    animateHide(box, 140);
    const l = locations.find((x) => x.id === b.dataset.save);
    if (l && map) { map.flyTo([l.lat, l.lng], 15); openDetail(l.id); }
  }));
  box.querySelectorAll('[data-remote]').forEach((b) => b.addEventListener('click', () => {
    const r = remote[+b.dataset.remote]; animateHide(box, 140);
    if (r && map) map.flyTo([+r.lat, +r.lon], 14, { duration: 1 });
  }));
}

/* ---------- Mobile sidebar ---------- */
function openSidebarMobile() { $('#sidebar').classList.add('open'); $('#scrim').hidden = false; setTimeout(() => map && map.invalidateSize(), 250); }
function closeSidebarMobile() { $('#sidebar').classList.remove('open'); $('#scrim').hidden = true; setTimeout(() => map && map.invalidateSize(), 250); }

/* ---------- Legal pages (Privacy / Terms; License links to the repo file) ---------- */
const LEGAL_DOCS = {
  privacy: {
    title: 'Privacy Policy',
    html: `<p class="legal-updated">Last updated December 29, 2026</p>
      <p>All Purpose Exploration Map is a private, sign-in-only map for saving places to explore. This policy explains what information the site uses, where it is stored, and who can see it. It is a plain-language summary for this specific site, not a generic boilerplate.</p>
      <h3>Information used to run the site</h3>
      <ul>
        <li><strong>Google sign-in.</strong> Signing in uses Google to identify your account. Google provides your account email, display name and user ID so the site knows which map is yours. The site does not ask for or store your Google password.</li>
        <li><strong>Your map content.</strong> Location names, coordinates, categories, statuses, tags, lists, descriptions, pin colours and icons that you — or people you have shared your map with — add.</li>
        <li><strong>Sharing settings.</strong> Email addresses and roles (view, edit, delete permission) for people a map is shared with, plus deletion requests and who made them.</li>
        <li><strong>On this device.</strong> Your theme, map layer options, last map position, and a local copy of your own map are kept in browser storage so the site loads faster and keeps you signed in. Signing out clears the cached copy of your map on this device.</li>
      </ul>
      <h3>Third-party services</h3>
      <p>Running the site depends on outside services, and using them sends them request data such as your IP address and browser details:</p>
      <ul>
        <li><strong>Google Cloud services</strong> — sign-in and storage of map documents.</li>
        <li><strong>GitHub Pages</strong> — hosting of the site files.</li>
        <li><strong>Esri</strong> — map tiles.</li>
        <li><strong>OpenStreetMap Nominatim</strong> — place-name search results.</li>
        <li><strong>CDNs (Google Fonts, unpkg)</strong> — fonts and the Leaflet/Lucide libraries. Links to Google Maps are only followed if you click them.</li>
      </ul>
      <h3>Who can see your information</h3>
      <p>Your map is private by default. It is visible only to you and to people whose email you have granted access to, at the role you chose: viewers can look, editors can add and edit, and deleting spots requires your separate permission or your approval of a deletion request. Editors can see everything on the map they can edit, so only share precise locations with people you trust.</p>
      <h3>Cookies and tracking</h3>
      <p>This site does not use advertising or analytics tracking cookies. It uses essential browser storage for sign-in and preferences as described above. Google sign-in and the third-party services above may set their own cookies or storage under their own policies.</p>
      <h3>Retention, export and deletion</h3>
      <p>Your map data is kept while your account and map exist. You can download a backup of your map at any time from the settings menu, and delete individual locations in the editor. To request access to, correction of, or deletion of your account information and cloud data, contact the site owner (altoni0n, via the GitHub project) — requests are handled manually. Be aware that copies of a shared map’s contents may exist in the local cache of devices belonging to people it was shared with.</p>
      <h3>Security and children</h3>
      <p>Access is protected by Google sign-in and database rules that only let an owner (or people they have explicitly shared with) read or write their map document. No online system is perfectly secure. The site is not directed at children under 13; please do not use it if you are not permitted to hold the Google account used to sign in.</p>
      <h3>Changes</h3>
      <p>If this policy changes, the updated version will be posted here with a new date. Continuing to use the site after a change means you accept the updated policy.</p>`,
  },
  terms: {
    title: 'Terms of Service',
    html: `<p class="legal-updated">Last updated December 29, 2026</p>
      <p>These terms govern your use of the hosted All Purpose Exploration Map website. By signing in and using the site, you agree to them. If you do not agree, please do not use the site.</p>
      <h3>The service</h3>
      <p>The site is a personal, free project provided <strong>“as is” and “as available,” without warranty of any kind</strong>. Features may change or stop at any time. Data is stored in a single cloud document per map and can be lost or overwritten — including when two people save at the same time, the last save wins — so keep your own backups using Download backup.</p>
      <h3>Accounts and sharing</h3>
      <ul>
        <li>You are responsible for activity under your Google account. Keep it secure.</li>
        <li>Only share your map with people you trust, at the lowest role they need: view, edit, or edit plus delete permission. Without delete permission, an editor’s delete action sends the map owner a request that must be approved before anything is removed.</li>
        <li>Map owners control who they share with and may change roles or revoke access at any time. Access may also be removed by the site owner where needed to protect the service or other users.</li>
      </ul>
      <h3>Your content</h3>
      <p>You keep ownership of the locations and text you add. You give the site permission to store, process and display that content as needed to run the service and to show it to the people you share your map with. You are responsible for everything added under your account or your sharing grants.</p>
      <h3>Acceptable use</h3>
      <ul>
        <li>Use the site lawfully. Only visit or record places you are legally allowed to access and with whatever permission is required — the site does not encourage or endorse trespassing, and information on the map must be verified independently.</li>
        <li>Do not post other people’s private or sensitive information, abuse or attack the service, try to access maps or accounts that are not yours, or scrape or misuse the third-party services the site relies on.</li>
      </ul>
      <h3>Third-party services and maps</h3>
      <p>Map tiles are provided by Esri and search by OpenStreetMap Nominatim; your use of them is subject to those providers’ terms, and their availability and accuracy are out of our control. Outbound links (such as “Open in Google Maps”) go to third-party sites governed by their own terms.</p>
      <h3>Liability</h3>
      <p>To the maximum extent permitted by law, the site owner is not liable for indirect, incidental or consequential loss, or for lost data, arising from use of this free personal project. Nothing in these terms limits liability that cannot legally be limited.</p>
      <h3>Code licence</h3>
      <p>The source code of this project is governed by the licence in the project repository (see the License link in the sidebar footer). These terms govern use of the hosted website and do not grant any rights in the code beyond that licence, or in third-party map data.</p>
      <h3>Changes and contact</h3>
      <p>These terms may be updated here with a new date; continued use means acceptance of the update. Questions about these terms can be directed to the site owner (altoni0n, via the GitHub project).</p>`,
  },
};
function openLegal(key) {
  const doc = LEGAL_DOCS[key];
  if (!doc) return;
  $('#legalTitle').textContent = doc.title;
  $('#legalBody').innerHTML = doc.html;
  cancelHide($('#legalModal'));
  $('#legalModal').hidden = false;
}
function closeLegal() { animateHide($('#legalModal'), 180); }

/* ---------- Firebase auth ---------- */
function friendlyAuthError(e) {
  const m = {
    'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
    'auth/cancelled-popup-request': 'Google sign-in was cancelled.',
    'auth/popup-blocked': 'The Google sign-in popup was blocked. Allow popups for this site and try again.',
    'auth/account-exists-with-different-credential': 'That Google account is already linked to a different sign-in method on this project.',
    'auth/unauthorized-domain': 'This domain is not authorised. The site owner needs to add this domain to the sign-in authorized domains.',
    'auth/operation-not-allowed': 'Google sign-in is not enabled for this site. Please contact the site owner.',
  };
  return m[e && e.code] || ('Sign-in failed (' + ((e && e.code) || e) + '). See README.');
}
async function initFirebase() {
  const base = 'https://www.gstatic.com/firebasejs/10.14.1/';
  const [appMod, authMod, fsMod] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js'),
  ]);
  const app = appMod.initializeApp(FB.config);
  FB.auth = authMod.getAuth(app);
  FB.db = fsMod.getFirestore(app);
  FB.sdk = { auth: authMod, firestore: fsMod };
  FB.ready = true;
  authMod.onAuthStateChanged(FB.auth, async (user) => {
    if (user) {
      FB.user = user;
      $('#authGate').hidden = true;
      $('#app').hidden = false;
      if (!map) { initMap(); }
      setTimeout(() => map && map.invalidateSize(), 80);
      await loadCloud();
      renderAll();
      if (locations.length && map && !savedView) { // first visit only — afterwards keep the remembered view
        const b = L.latLngBounds(locations.map((l) => [l.lat, l.lng]));
        if (b.isValid()) map.fitBounds(b.pad(0.25));
      }
      hideLoading(); // auth known and app ready — reveal it in one go
    } else {
      FB.user = null; locations = []; selectedId = null; customLists = []; listFilter = ''; activeMap = null; applyActiveMapUI();
      $('#app').hidden = true;
      $('#setupGate').hidden = true;
      $('#authGate').hidden = false;
      hideLoading();
    }
  });
}

/* ---------- Wiring ---------- */
function wireUI() {
  $('#btnTheme').addEventListener('click', () => {
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });
  $('#btnSettings').addEventListener('click', () => {
    animateHide($('#layerMenu'));
    toggleDropdown($('#settingsMenu'));
  });
  $('#btnLayers').addEventListener('click', () => {
    animateHide($('#settingsMenu'));
    toggleDropdown($('#layerMenu'));
  });
  document.querySelectorAll('.layer-opt').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.layer === 'hybrid' && layerMode === 'hybrid') {
      hybridExpanded = !hybridExpanded; // clicking Hybrid again shows/hides its sub-options
      syncHybridOptions();
      return; // keep the layer menu open
    }
    if (b.dataset.layer === 'hybrid') hybridExpanded = true;
    setLayerMode(b.dataset.layer);
    if (b.dataset.layer !== 'hybrid') animateHide($('#layerMenu')); // keep open for Hybrid so its toggles are reachable
  }));
  $('#optRoads').checked = hybridOptions.roads;
  $('#optPlaces').checked = hybridOptions.places;
  $('#optRoads').addEventListener('change', (e) => { hybridOptions.roads = e.target.checked; saveHybridOptions(); if (layerMode === 'hybrid') refreshBase(); });
  $('#optPlaces').addEventListener('change', (e) => { hybridOptions.places = e.target.checked; saveHybridOptions(); if (layerMode === 'hybrid') refreshBase(); });
  $('#btnZoomIn').addEventListener('click', () => map && map.zoomIn());
  $('#btnZoomOut').addEventListener('click', () => map && map.zoomOut());
  document.querySelectorAll('.md-toolbar').forEach((tb) => {
    tb.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // keep the textarea selection
    tb.querySelectorAll('button[data-md]').forEach((b) => b.addEventListener('click', () => applyDescriptionFormat(b.dataset.md)));
  });
  $('#btnMdUndo').addEventListener('click', mdUndo);
  $('#btnMdRedo').addEventListener('click', mdRedo);
  const mdTa = $('#fDescription');
  mdTa.addEventListener('input', () => {
    if (mdHistoryGuard) return;
    const now = Date.now();
    if (now - mdLastInputAt > 800 && mdPrevSnapshot) {
      mdUndoStack.push(mdPrevSnapshot);
      if (mdUndoStack.length > 100) mdUndoStack.shift();
      mdRedoStack = [];
    }
    mdPrevSnapshot = mdSnapshot();
    mdLastInputAt = now;
    updateMdHistoryButtons();
  });
  mdTa.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); mdUndo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); mdRedo(); }
  });
  $('#btnPickLocation').addEventListener('click', () => {
    pickSnapshot = serializeEditor();
    closeEditor();
    setPickMode(true);
    closeSidebarMobile();
  });
  $('#ctxSave').addEventListener('click', () => {
    if (!contextLatLng) return;
    const ll = { lat: contextLatLng.lat, lng: contextLatLng.lng };
    closeContextMenu();
    openEditor(null, ll);
  });
  $('#ctxGoogle').addEventListener('click', () => {
    if (!contextLatLng) return;
    window.open(`https://www.google.com/maps/search/?api=1&query=${contextLatLng.lat},${contextLatLng.lng}`, '_blank');
    closeContextMenu();
  });
  $('#ctxCopy').addEventListener('click', async () => { await copyContextCoords(); closeContextMenu(); });
  $('#ctxCopyHead').addEventListener('click', async () => { await copyContextCoords(); });
  $('#ctxRemoveMarker').addEventListener('click', () => {
    removeCoordMarker(true);
    contextForCoordMarker = false;
    closeContextMenu();
    message('Temporary marker removed.');
  });
  // Mobile bottom sheet: drag the handle, or tap it, to snap between expanded/collapsed.
  (() => {
    const handle = $('#ctxHandle'), menu = $('#contextMenu');
    if (!handle || !menu) return;
    let drag = null;
    handle.addEventListener('pointerdown', (e) => {
      if (window.innerWidth > 820) return;
      drag = { y: e.clientY, h: menu.getBoundingClientRect().height, full: menu.scrollHeight, moved: false, wasCollapsed: menu.classList.contains('sheet-collapsed') };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y;
      if (Math.abs(dy) > 4) drag.moved = true;
      const minH = 92, maxH = Math.max(minH, drag.full);
      menu.style.transition = 'none';
      menu.style.maxHeight = Math.round(Math.min(maxH, Math.max(minH, drag.h - dy))) + 'px';
    });
    const endDrag = (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y, was = drag.moved, wasCollapsed = drag.wasCollapsed;
      drag = null;
      menu.style.transition = '';
      menu.style.maxHeight = '';
      if (!was) { setContextSheetCollapsed(!wasCollapsed); return; } // tap toggles
      if (dy < -35) setContextSheetCollapsed(false);
      else if (dy > 35) setContextSheetCollapsed(true);
      else setContextSheetCollapsed(wasCollapsed); // snap back
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  })();
  $('#btnToggleLists').addEventListener('click', () => {
    const section = document.querySelector('.list-section');
    const collapsed = section.classList.toggle('collapsed');
    $('#btnToggleLists').setAttribute('aria-expanded', String(!collapsed));
    const items = $('#listItems');
    items.style.maxHeight = collapsed ? '0px' : items.scrollHeight + 'px';
  });
  $('#btnCreateList').addEventListener('click', createList);
  $('#listItems').addEventListener('click', (e) => {
    const del = e.target.closest('[data-delete-list]');
    if (del) { deleteList(del.dataset.deleteList); return; }
    const row = e.target.closest('[data-list]');
    if (row) { listFilter = listFilter === row.dataset.list ? '' : row.dataset.list; renderAll(); }
  });
  $('#btnAdd').addEventListener('click', () => { openEditor(null); closeSidebarMobile(); });
  $('#btnCloseEditor').addEventListener('click', closeEditor);
  $('#btnCancelEditor').addEventListener('click', closeEditor);
  $('#btnDeleteInEditor').addEventListener('click', () => deleteLocation($('#fId').value));
  $('#editorModal').addEventListener('click', (e) => { if (e.target.id === 'editorModal') closeEditor(); });

  $('#editorForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const existingId = $('#fId').value;
    if (existingId) {
      if (!canEditInfoActive() && !canEditDescActive()) return message('The map owner hasn’t given you permission to edit this spot.');
    } else if (!canAddActive()) return message('The map owner hasn’t given you permission to add spots.');
    const lat = parseFloat($('#fLat').value), lng = parseFloat($('#fLng').value);
    if (!isFinite(lat) || lat < -90 || lat > 90) return message('Latitude must be between -90 and 90.');
    if (!isFinite(lng) || lng < -180 || lng > 180) return message('Longitude must be between -180 and 180.');
    const fields = {
      name: $('#fName').value.trim(), category: $('#fCategory').value, status: $('#fStatus').value,
      lat, lng, access: $('#fAccess').value, risk: $('#fRisk').value,
      tags: parseTags($('#fTags').value), lists: [...document.querySelectorAll('input[name="listCheck"]:checked')].map((i) => i.value),
      color: selectedColor, symbol: selectedIcon,
      description: canEditDescActive() ? normalizeDescriptionText(serializeDescription()) : normalizeDescriptionText((locations.find((x) => x.id === existingId) || {}).description || ''), updatedAt: new Date().toISOString(),
    };
    const id = $('#fId').value;
    if (id) {
      const i = locations.findIndex((l) => l.id === id);
      if (i >= 0) locations[i] = { ...locations[i], ...fields };
      selectedId = id;
      message('Saved.');
    } else {
      const loc = { id: uid(), createdAt: new Date().toISOString(), ...fields };
      locations.unshift(loc); selectedId = loc.id;
      message('Location added.');
    }
    closeEditor(); persist(); renderAll();
    const saved = locations.find((l) => l.id === selectedId);
    if (saved && map) { map.flyTo([saved.lat, saved.lng], Math.max(map.getZoom(), 13), { duration: .9 }); openDetail(saved.id); }
  });

  ['savedSearch', 'filterCategory', 'filterStatus'].forEach((id) =>
    $('#' + id).addEventListener('input', () => { renderList(); renderMarkers(); }));

  $('#btnSidebarToggle').addEventListener('click', () => {
    if (window.innerWidth <= 820) {
      $('#sidebar').classList.contains('open') ? closeSidebarMobile() : openSidebarMobile();
    } else {
      $('#app').classList.toggle('collapsed');
      setTimeout(() => map && map.invalidateSize(), 300);
    }
  });
  $('#scrim').addEventListener('click', closeSidebarMobile);
  $('#btnLocate').addEventListener('click', locateMe);

  $('#placeSearch').addEventListener('input', (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => placeSearch(e.target.value), 420); });
  $('#placeSearch').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const coords = parseCoordinates(e.target.value);
    if (!coords) return; // plain text searches keep their normal behaviour
    e.preventDefault();
    clearTimeout(searchTimer);
    goToCoordinates(coords);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.place-search')) animateHide($('#placeResults'), 140);
    if (!e.target.closest('.menu-anchor')) { animateHide($('#settingsMenu')); animateHide($('#layerMenu')); }
    if (!e.target.closest('#contextMenu') && !contextPersistent) closeContextMenu(); // persistent mobile sheet: Leaflet tap (map click) dismisses it, drags don't
  });

  $('#btnShare').addEventListener('click', () => {
    animateHide($('#settingsMenu'));
    cancelHide($('#shareModal'));
    $('#shareModal').hidden = false;
    renderSharePanel();
  });
  document.querySelectorAll('[data-legal]').forEach((b) => b.addEventListener('click', () => openLegal(b.dataset.legal)));
  $('#btnCloseLegal').addEventListener('click', closeLegal);
  $('#legalModal').addEventListener('click', (e) => { if (e.target.id === 'legalModal') closeLegal(); });
  $('#btnCloseShare').addEventListener('click', closeShare);
  $('#shareModal').addEventListener('click', (e) => { if (e.target.id === 'shareModal') closeShare(); });
  $('#btnMyMap').addEventListener('click', async () => { if (activeMap) { await switchActiveMap(null); message('Back to your map.'); } });
  function syncShareFormPerms() { shareDraftPerms = defaultSharePerms(shareFormRole); }
  $('#btnSharePerms').addEventListener('click', () => openPermPopup({ mode: 'new', role: shareFormRole, permissions: shareDraftPerms || defaultSharePerms(shareFormRole) }));
  document.querySelectorAll('#permModal input[name="permRole"]').forEach((radio) => radio.addEventListener('change', () => {
    if (!permPopupTarget || !radio.checked) return;
    const role = radio.value;
    permPopupTarget.role = role;
    const gathered = gatherPermPopup();
    const perms = permPopupTarget.mode === 'new'
      ? defaultSharePerms(role)
      : cleanPermissions({ role, permissions: { ...gathered, ...(role === 'editor' ? { addSpots: true, editSpots: true, editDescription: true, deleteSpots: false, manageLists: true } : {}) } });
    setPermPopupValues(perms, role);
  }));
  $('#btnClosePerm').addEventListener('click', closePermPopup);
  $('#btnPermCancel').addEventListener('click', closePermPopup);
  $('#btnPermSave').addEventListener('click', savePermPopup);
  $('#permModal').addEventListener('click', (e) => { if (e.target.id === 'permModal') closePermPopup(); });
  syncShareFormPerms();
  $('#shareForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (activeMap) return message('Switch back to “My map” to share your own map.');
    const email = emailKey($('#shareEmail').value), role = shareFormRole;
    const permissions = shareDraftPerms || defaultSharePerms(role);
    if (!email.includes('@')) return message('Enter a valid email address.');
    if (email === emailKey(FB.user && FB.user.email)) return message('That’s your own email — you already own this map.');
    try {
      const entries = cleanShares([...(await loadMyShares()).filter((s) => s.email !== email), { email, role, permissions }]);
      await saveMyShares(entries);
      const entry = entries.find((s) => s.email === email);
      if (entry && entry.permissions.viewSpots) await writeShareIndex(email, FB.user.uid, { role });
      $('#shareEmail').value = '';
      syncShareFormPerms();
      await renderSharePanel();
      message(`Shared with ${email} — they can ${role === 'editor' ? 'edit' : 'view'} it after signing in with that Google account.`);
    } catch (err) { console.error(err); message('Sharing failed (' + (err.code || err.message) + ').' + permissionHint(err)); }
  });
  $('#shareList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-share-action]');
    if (!btn) return;
    const email = btn.dataset.email;
    try {
      if (btn.dataset.shareAction === 'permsettings') {
        const entry = mySharesCache.find((s) => s.email === email);
        if (entry) openPermPopup({ mode: 'existing', email, role: entry.role, permissions: entry.permissions });
        return;
      }
      if (btn.dataset.shareAction === 'remove') {
        await writeShareIndex(email, FB.user.uid, null); // first, while the email is still listed
        await saveMyShares(mySharesCache.filter((s) => s.email !== email));
        message(`Removed ${email}’s access.`);
      } else {
        const entries = mySharesCache.map((s) => {
          if (s.email !== email) return s;
          const role = s.role === 'editor' ? 'viewer' : 'editor';
          const permissions = role === 'editor'
            ? { viewSpots: s.permissions.viewSpots, viewDescriptions: s.permissions.viewDescriptions, addSpots: true, editSpots: true, editDescription: true, deleteSpots: false, manageLists: true }
            : { ...s.permissions, addSpots: false, editSpots: false, editDescription: false, deleteSpots: false, manageLists: false };
          return { ...s, role, permissions };
        });
        const entry = entries.find((s) => s.email === email);
        await saveMyShares(entries);
        if (entry.permissions.viewSpots) await writeShareIndex(email, FB.user.uid, entry);
        message(`${email} can now ${entry.role === 'editor' ? 'edit' : 'view'} your map.`);
      }
      await renderSharePanel();
    } catch (err) { console.error(err); message('Could not update sharing (' + (err.code || err.message) + ').' + permissionHint(err)); }
  });
  $('#deleteRequestsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delreq-action]');
    if (!btn || activeMap) return;
    const req = deleteRequestsCache.find((r) => r.id === btn.dataset.reqId);
    if (!req) return;
    try {
      if (btn.dataset.delreqAction === 'approve') {
        const l = locations.find((x) => x.id === req.locationId);
        if (l) {
          locations = locations.filter((x) => x.id !== req.locationId);
          if (selectedId === req.locationId) selectedId = null;
          closeSpotPage(); closeDetail(); closeEditor();
          persist(); renderAll();
          message(`Deleted “${l.name}” as requested by ${req.requestedByEmail}.`);
        } else message('That spot is already gone.');
      } else {
        message(`Denied deletion request for “${req.locationName}”.`);
      }
      await saveDeleteRequests(FB.user.uid, deleteRequestsCache.filter((r) => r.id !== req.id));
      await renderSharePanel();
    } catch (err) { console.error(err); message('Could not process that request (' + (err.code || err.message) + ').' + permissionHint(err)); }
  });
  $('#sharedWithMeList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-withme-action]');
    if (!btn) return;
    const item = sharedWithMeCache.find((i) => i.ownerUid === btn.dataset.owner) || hiddenSharedCache.find((i) => i.ownerUid === btn.dataset.owner);
    if (!item) return;
    if (btn.dataset.withmeAction === 'open') { await openSharedMap(item); return; }
    if (btn.dataset.withmeAction === 'delete') {
      pendingRevokeItem = item;
      $('#revokeText').textContent = `Delete your access to “${item.ownerEmail || 'this shared map'}”? You won’t be able to open it unless the owner shares it again.`;
      cancelHide($('#revokeModal')); $('#revokeModal').hidden = false;
      return;
    }
    await renderSharePanel();
  });

  let syncInFlight = false;
  let lastSyncAt = (() => { try { return +(localStorage.getItem('ap-last-sync') || 0); } catch { return 0; } })();
  $('#btnSync').addEventListener('click', async () => {
    const SYNC_COOLDOWN_MS = 120000;
    if (syncInFlight) return message('Syncing…');
    const remaining = SYNC_COOLDOWN_MS - (Date.now() - lastSyncAt);
    if (lastSyncAt && remaining > 0) return message(`Sync is available again in ${Math.ceil(remaining / 1000)}s.`);
    syncInFlight = true;
    lastSyncAt = Date.now();
    try { localStorage.setItem('ap-last-sync', String(lastSyncAt)); } catch {}
    animateHide($('#settingsMenu'));
    try {
      const ok = await loadCloud(true); // bypass the local cache and re-read
      if (ok) { selectedId = null; closeDetail(); renderAll(); message('Synced from Cloud.'); }
    } finally { syncInFlight = false; }
  });
  $('#btnExport').addEventListener('click', downloadBackup);
  $('#importFile').addEventListener('change', (e) => { if (e.target.files[0]) restoreBackup(e.target.files[0]); e.target.value = ''; });
  function closeRevoke() { pendingRevokeItem = null; animateHide($('#revokeModal'), 180); }
  $('#btnCloseRevoke').addEventListener('click', closeRevoke);
  $('#btnRevokeCancel').addEventListener('click', closeRevoke);
  $('#revokeModal').addEventListener('click', (e) => { if (e.target.id === 'revokeModal') closeRevoke(); });
  $('#btnRevokeConfirm').addEventListener('click', async () => {
    if (!pendingRevokeItem) return;
    const item = pendingRevokeItem;
    try {
      // Remove this grantee from the owner's share grant document.
      const ownerSharesRef = FB.sdk.firestore.doc(FB.db, `shares/${item.ownerUid}`);
      const sharesSnap = await FB.sdk.firestore.getDoc(ownerSharesRef);
      if (sharesSnap.exists()) {
        const shareData = sharesSnap.data() || {};
        const entries = cleanShares(shareData.entries).filter((s) => s.email !== emailKey(FB.user.email));
        await FB.sdk.firestore.setDoc(ownerSharesRef, {
          ...shareData,
          ownerUid: item.ownerUid,
          entries,
          viewerEmails: entries.filter((s) => s.role === 'viewer').map((s) => s.email),
          editorEmails: entries.filter((s) => s.role === 'editor').map((s) => s.email),
          updatedAt: new Date().toISOString(),
        });
      }
      // Remove it from this user's own discovery index.
      await writeShareIndex(FB.user.email, item.ownerUid, null);
      setHiddenShareIds(hiddenShareIds().filter((id) => id !== item.ownerUid));
      try {
        const revokeRef = shareRevokeRef(item.ownerUid);
        const rs = await FB.sdk.firestore.getDoc(revokeRef);
        const uids = rs.exists() && Array.isArray(rs.data().revokedUids) ? rs.data().revokedUids : [];
        const emails = rs.exists() && Array.isArray(rs.data().revokedEmails) ? rs.data().revokedEmails : [];
        await FB.sdk.firestore.setDoc(revokeRef, {
          ownerUid: item.ownerUid,
          revokedUids: [...new Set([...uids, FB.user.uid])],
          revokedEmails: [...new Set([...emails, FB.user.email || ''].filter(Boolean))],
          updatedAt: new Date().toISOString(),
        });
        const noticeRef = shareNoticeRef(item.ownerUid);
        const ns = await FB.sdk.firestore.getDoc(noticeRef);
        const entries = ns.exists() && Array.isArray(ns.data().entries) ? ns.data().entries : [];
        await FB.sdk.firestore.setDoc(noticeRef, {
          ownerUid: item.ownerUid,
          entries: [...entries.filter((n) => n && n.granteeUid !== FB.user.uid), {
            granteeUid: FB.user.uid,
            granteeEmail: FB.user.email || '',
            revokedAt: new Date().toISOString(),
          }],
          updatedAt: new Date().toISOString(),
        });
      } catch (e) { console.error('Revoke notice write failed (access already removed)', e); }
      closeRevoke();
      if (activeMap && activeMap.ownerUid === item.ownerUid) await switchActiveMap(null);
      await renderSharePanel();
      message('Shared access deleted. The owner has been notified.');
    } catch (err) {
      console.error(err);
      message('Could not delete shared access (' + (err.code || err.message) + ').' + permissionHint(err));
    }
  });
  $('#btnCloseLink').addEventListener('click', closeLinkPopup);
  $('#btnCancelLink').addEventListener('click', closeLinkPopup);
  $('#linkModal').addEventListener('click', (e) => { if (e.target.id === 'linkModal') closeLinkPopup(); });
  $('#btnRemoveLink').addEventListener('click', () => {
    document.execCommand('unlink', false, null);
    closeLinkPopup();
  });
  $('#linkForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#linkText').value.trim(), url = $('#linkUrl').value.trim();
    if (!text) { $('#linkText').focus(); return; }
    let parsed;
    try { parsed = new URL(url, window.location.origin); } catch { $('#linkUrl').focus(); message('Enter a valid link starting with http:// or https://.'); return; }
    if (!/^https?:$/i.test(parsed.protocol)) { $('#linkUrl').focus(); message('Only http:// and https:// links are allowed.'); return; }
    mdUndoStack.push(mdSnapshot());
    mdRedoStack = [];
    const ta = $('#fDescription');
    ta.focus();
    if (linkSelection) {
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(linkSelection);
      document.execCommand('insertHTML', false, `<a href="${esc(parsed.href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`);
    } else {
      document.execCommand('insertHTML', false, `<a href="${esc(parsed.href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`);
    }
    mdPrevSnapshot = mdSnapshot(); mdLastInputAt = Date.now(); updateMdHistoryButtons();
    closeLinkPopup();
  });
  $('#btnCloseRestore').addEventListener('click', closeRestore);
  $('#btnRestoreCancel').addEventListener('click', closeRestore);
  $('#restoreModal').addEventListener('click', (e) => { if (e.target.id === 'restoreModal') closeRestore(); });
  $('#btnRestoreNoBackup').addEventListener('click', applyPendingRestore);
  $('#btnRestoreWithBackup').addEventListener('click', () => { downloadBackup(); applyPendingRestore(); });
  $('#btnLogout').addEventListener('click', async () => { clearMapCache(FB.user && FB.user.uid); try { await FB.sdk.auth.signOut(FB.auth); } catch {} });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeEditor(); closeSpotPage(); closeRestore(); closeRevoke(); closePermPopup(); closeLinkPopup(); closeLegal(); closeShare(); closeDetail(); setPickMode(false); closeContextMenu(); closeSidebarMobile();
    animateHide($('#placeResults'), 140); animateHide($('#settingsMenu')); animateHide($('#layerMenu'));
  });

  $('#btnGoogle').addEventListener('click', async () => {
    $('#authError').textContent = '';
    try { await FB.sdk.auth.signInWithPopup(FB.auth, new FB.sdk.auth.GoogleAuthProvider()); }
    catch (err) { $('#authError').textContent = friendlyAuthError(err); }
  });
}

/* ---------- Boot ---------- */
(async function boot() {
  buildEditorControls();
  wireUI();
  let savedTheme = null;
  try { savedTheme = localStorage.getItem('ap-theme'); } catch {}
  if (savedTheme === 'dark' || savedTheme === 'light') {
    applyTheme(savedTheme); // explicit choice wins
  } else {
    applyTheme(systemTheme(), false); // no choice yet: follow the OS/browser theme
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onSystemTheme = (e) => {
        let manual = null;
        try { manual = localStorage.getItem('ap-theme'); } catch {}
        if (!manual) applyTheme(e.matches ? 'dark' : 'light', false);
      };
      if (mq.addEventListener) mq.addEventListener('change', onSystemTheme);
      else if (mq.addListener) mq.addListener(onSystemTheme);
    } catch {}
  }
  setLayerMode(layerMode); // restore the remembered Standard/Satellite/Hybrid choice
  refreshIcons();

  if (!FB.configured) {
    $('#setupGate').hidden = false;
    hideLoading();
    return;
  }
  // Keep the loading gate up until onAuthStateChanged resolves, so a saved
  // session goes straight to the app with no sign-in button flash.
  setTimeout(() => { // failsafe: never trap the user on the loader
    const el = $('#loadingGate');
    if (el && !el.hidden) { animateHide(el, 200); $('#authGate').hidden = false; }
  }, 10000);
  try {
    await initFirebase();
  } catch (e) {
    console.error(e);
    $('#authGate').hidden = false;
    hideLoading();
    $('#authError').textContent = 'Could not load the Cloud (' + (e.code || e.message) + '). Please try again.';
    $('#btnGoogle').disabled = true;
  }
})();
window.addEventListener('resize', () => { if (map) setTimeout(() => map.invalidateSize(), 150); });
