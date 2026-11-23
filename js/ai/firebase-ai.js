// Lafiya — the Firebase AI Logic gateway.
//
// This module is the ONLY inference entry point in the app. Feature code
// imports `lafiyaAI` from here and never talks to a model API directly:
//   - cloud generation goes through the Firebase AI Logic SDK
//     (firebase/ai) against the project configured in firebase-config.js;
//   - on-device generation goes through the on-device transport
//     (ondevice.js — Gemini Nano, the on-device leg of Firebase AI Logic
//     hybrid inference on Chrome);
//   - routing and mode enforcement live in router.js.
//
// Until Joseph's Firebase project exists, firebase-config.js is absent and
// the gateway runs unconfigured: on-device features work fully (Nano or the
// deterministic on-device engines), and cloud-only features return clearly
// badged local template drafts (servedBy 'cloud-preview') so the complete
// product can be exercised end to end. The moment a real config is dropped
// in, the same feature code calls the real cloud models with no rework.
//
// App Check: the shipped build initialises App Check (a contest
// requirement) alongside the app — see initialiseFirebase() below. Debug
// tokens, when used locally, live in environment/config that is never
// committed (see .gitignore); no key or token exists in this codebase.

import { createRouter, MODES } from './router.js';
import { detectOnDeviceAI, generateOnDevice } from './ondevice.js';

const SDK_VERSION = '11.10.0';
const CLOUD_MODEL = 'gemini-2.5-flash';

let cachedConfig = null;
let configProbed = false;

/** Read the optional, never-committed firebase-config.js if present. */
export async function loadFirebaseConfig() {
  if (configProbed) return cachedConfig;
  configProbed = true;
  try {
    const mod = await import('../../firebase-config.js');
    cachedConfig = mod.default || mod.firebaseConfig || null;
  } catch (_) {
    cachedConfig = null; // not configured yet — expected before sign-in
  }
  return cachedConfig;
}

let firebaseCache = null;

/** Lazily initialise Firebase app + AI Logic + App Check from config. */
async function initialiseFirebase() {
  if (firebaseCache) return firebaseCache;
  const config = await loadFirebaseConfig();
  if (!config) return null;
  const base = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
  const appMod = await import(/* @vite-ignore */ `${base}/firebase-app.js`);
  const aiMod = await import(/* @vite-ignore */ `${base}/firebase-ai.js`);
  const app = appMod.initializeApp(config);
  // App Check is required for Firebase AI Logic in this contest. A site key
  // is part of the (non-secret) web config; debug tokens are never in code.
  try {
    const checkMod = await import(/* @vite-ignore */ `${base}/firebase-app-check.js`);
    const provider = config.appCheckSiteKey
      ? new checkMod.ReCaptchaV3Provider(config.appCheckSiteKey)
      : null;
    if (provider) checkMod.initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
  } catch (_) {
    /* App Check is wired when a site key is present in the config. */
  }
  const backend = aiMod.GoogleAIBackend ? new aiMod.GoogleAIBackend() : undefined;
  const ai = aiMod.getAI(app, backend ? { backend } : undefined);
  firebaseCache = { app, ai, aiMod };
  return firebaseCache;
}

/** Cloud transport: a real Firebase AI Logic call. Throws if unconfigured. */
export async function generateCloud(prompt) {
  const fb = await initialiseFirebase();
  if (!fb) throw new Error('Firebase AI Logic is not configured yet.');
  const model = fb.aiMod.getGenerativeModel(fb.ai, { model: CLOUD_MODEL });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

/** Build the app-wide router wired to the real transports. */
export function createLafiyaAI({ previewDraft } = {}) {
  return createRouter({
    onDevice: generateOnDevice,
    cloud: generateCloud,
    previewDraft: previewDraft || null,
  });
}

/** Status snapshot for the UI header: what inference is actually live. */
export async function getAIStatus() {
  const [onDevice, config] = await Promise.all([detectOnDeviceAI(), loadFirebaseConfig()]);
  return {
    onDevice, // { supported, state }
    cloudConfigured: Boolean(config),
    cloudModel: CLOUD_MODEL,
  };
}

export { MODES };
