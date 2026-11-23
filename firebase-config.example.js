// Firebase web config for Lafiya — SETUP ONLY.
//
// 1. Copy this file to `firebase-config.js` (same folder).
// 2. Fill in the values from the Firebase console:
//    Project settings → General → Your apps → Web app → SDK setup and config.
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
  // Optional: reCAPTCHA v3 site key for App Check (public site key).
  appCheckSiteKey: '',
};
