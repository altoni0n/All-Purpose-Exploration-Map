// Firebase web app config for project "all-purpose-exploration-map".
// Sign-in uses Google only (enable the Google provider in
// Firebase Console > Authentication > Sign-in method).
// Locations live in ONE Firestore document: users/{uid}
// (its "json" field holds every location — no record per pin).
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyC_tAGTsfU1V95q26Rix7fgGoD951IuxB4",
  authDomain: "all-purpose-exploration-map.firebaseapp.com",
  projectId: "all-purpose-exploration-map",
  messagingSenderId: "273863747954",
  appId: "1:273863747954:web:e311d88c34cb962a0815eb",
  mapDocumentPath: "users/{uid}",
};
