// Firebase web config for Lafiya — SETUP ONLY.
//
// 1. Copy this file to `firebase-config.js` (same folder).
// 2. Fill in the values from the Firebase console:
//    Project settings → General → Your apps → Web app → SDK setup and config.
//    (This entry's project is lafiya-f05fb; the apiKey and appId below can
//    only come from that project's console — they exist nowhere else.)
// 3. Enable Firebase AI Logic and App Check on the project.
//
// `firebase-config.js` is listed in .gitignore and must NEVER be committed.
// A web apiKey is a project identifier, not a server secret — but App Check
// debug tokens and service-account keys are secrets and must never appear
// in this repository in any file.
export default {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  appId: 'YOUR_APP_ID',
  // Fraud Defense (reCAPTCHA Enterprise) site key for App Check (public
  // site key). REQUIRED for App Check to initialise: register the web app
  // under App Check in the console and paste the site key here.
  // (reCAPTCHA Classic v3 is deprecated and cannot be registered.)
  appCheckSiteKey: '',
  // Optional, LOCAL TESTING ONLY: an App Check debug token registered in
  // the Firebase console (App Check → Apps → debug tokens). This is a
  // SECRET — it may live only in the never-committed firebase-config.js.
  // Leave empty outside local testing.
  appCheckDebugToken: '',
};
