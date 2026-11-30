// Lafiya — the Firebase AI Logic gateway.
//
// This module is the ONLY inference entry point in the app. Feature code
// imports `lafiyaAI` from here and never talks to a model API directly:
//   - cloud generation goes through the Firebase AI Logic SDK
//     (firebase/ai) against the project configured in firebase-config.js;
//   - on-device generation ALSO goes through the Firebase AI Logic SDK,
//     using its hybrid-inference on-device mode
//     (InferenceMode.ONLY_ON_DEVICE, SDK >= 12.3). The SDK serves that
//     mode from Chrome's built-in model (Gemini Nano) under the hood —
//     the app itself never calls the Chrome Prompt API. (The previous
//     build called the Prompt API directly from ondevice.js, and pinned
//     SDK 11.10.0, which contains no on-device API at all; both were
//     fixed on 28 Nov — see the stones review.)
//   - routing and mode enforcement live in router.js.
//
// Because every inference call is an SDK call, the on-device leg needs
// the Firebase project configured (firebase-config.js present), exactly
// like the cloud leg and App Check. Until the config is dropped in, the
// gateway runs unconfigured: on-device-only features degrade to the
// deterministic on-device engines (parser + protocol rules — the record
// is never held hostage by a model), and cloud-only features return
// clearly badged local template drafts (servedBy 'cloud-preview') so the
// complete product can be exercised end to end. The moment a real config
// is dropped in, the same feature code calls the real models — on-device
// and cloud — with no rework.
//
// App Check: initialised alongside the app (a contest requirement) when
// the config carries a Fraud Defense (reCAPTCHA Enterprise) site key.
// reCAPTCHA Classic v3 is deprecated in the Firebase console and cannot
// be registered; the Enterprise provider is its score-based successor.
// A debug token may also be supplied via the config for local testing
// (appCheckDebugToken); debug tokens are secrets and live only in the
// never-committed config file.
// App Check state is reported by getAIStatus() and failures are logged,
// never swallowed silently.

import { createRouter, MODES } from './router.js';
import { detectOnDeviceAI } from './ondevice.js';

const SDK_VERSION = '12.5.0';
const SDK_BASE = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
const CLOUD_MODEL = 'gemini-3.8-flash';

const SYSTEM_PROMPT =
  'You are the on-device assistant inside Lafiya, a visit companion for a trained Community Health Extension Worker in rural Nigeria. ' +
  'You give short, plain, protocol-based help. You never diagnose; you support the worker\'s own judgement and referral decisions.';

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
let appCheckState = 'not-initialised'; // 'initialised' | 'no-site-key' | 'error' | 'not-initialised'

/** Lazily initialise Firebase app + AI Logic + App Check from config. */
async function initialiseFirebase() {
  if (firebaseCache) return firebaseCache;
  const config = await loadFirebaseConfig();
  if (!config) return null;
  const appMod = await import(/* @vite-ignore */ `${SDK_BASE}/firebase-app.js`);
  const aiMod = await import(/* @vite-ignore */ `${SDK_BASE}/firebase-ai.js`);
  const app = appMod.initializeApp(config);
  // App Check is required for Firebase AI Logic in this contest. A debug
  // token, when configured for local testing, must be registered on the
  // global BEFORE the App Check module loads. It is a secret: it only
  // ever comes from the never-committed config file.
  if (config.appCheckDebugToken) {
    globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = config.appCheckDebugToken;
  }
  try {
    const checkMod = await import(/* @vite-ignore */ `${SDK_BASE}/firebase-app-check.js`);
    if (config.appCheckSiteKey) {
      checkMod.initializeAppCheck(app, {
        provider: new checkMod.ReCaptchaEnterpriseProvider(config.appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
      appCheckState = 'initialised';
    } else {
      appCheckState = 'no-site-key';
      console.warn(
        'Lafiya: App Check NOT initialised — firebase-config.js has no appCheckSiteKey. ' +
        'Add the Fraud Defense (reCAPTCHA Enterprise) site key from the Firebase console (App Check → Apps). ' +
        'A debug token alone cannot initialise App Check on web.'
      );
    }
  } catch (err) {
    appCheckState = 'error';
    console.warn('Lafiya: App Check failed to initialise:', err);
  }
  const backend = aiMod.GoogleAIBackend ? new aiMod.GoogleAIBackend() : undefined;
  const ai = aiMod.getAI(app, backend ? { backend } : undefined);
  firebaseCache = { app, ai, aiMod, sdkBase: SDK_BASE };
  return firebaseCache;
}

/** Shared accessor for sibling modules (e.g. Firestore sync). */
export async function getFirebase() {
  return initialiseFirebase();
}

/** Cloud transport: a real Firebase AI Logic call. Throws if unconfigured. */
export async function generateCloud(prompt) {
  const fb = await initialiseFirebase();
  if (!fb) throw new Error('Firebase AI Logic is not configured yet.');
  const model = fb.aiMod.getGenerativeModel(fb.ai, { model: CLOUD_MODEL });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

/**
 * On-device transport: a real Firebase AI Logic call in the SDK's
 * on-device-only hybrid mode. Throws if unconfigured, if the SDK has no
 * on-device mode, or if the local model is unavailable — the router then
 * degrades to the deterministic on-device engines, never to the cloud.
 */
export async function generateOnDevice(prompt) {
  const fb = await initialiseFirebase();
  if (!fb) throw new Error('Firebase AI Logic is not configured yet (on-device mode is an SDK mode).');
  if (!fb.aiMod.InferenceMode) {
    throw new Error('The loaded Firebase AI Logic SDK has no hybrid on-device mode.');
  }
  const model = fb.aiMod.getGenerativeModel(fb.ai, {
    model: CLOUD_MODEL,
    mode: fb.aiMod.InferenceMode.ONLY_ON_DEVICE,
    systemInstruction: SYSTEM_PROMPT,
  });
  const result = await model.generateContent(prompt);
  // Defence in depth: with ONLY_ON_DEVICE the SDK either serves on-device
  // or throws. If a future SDK build reports a cloud source here, refuse
  // the answer rather than badge cloud output as on-device.
  const source = result?.response?.inferenceSource ?? result?.inferenceSource ?? null;
  if (source && fb.aiMod.InferenceSource && source === fb.aiMod.InferenceSource.IN_CLOUD) {
    throw new Error('On-device request was served by the cloud; refusing it in on-device mode.');
  }
  return result.response.text();
}

/** Build the app-wide router wired to the real transports.
 *  Bounded waits are set here: a cloud call that has not answered in
 *  30s, or an on-device call in 20s, is treated as failed and the router
 *  degrades honestly (the live cloud leg stalled past 120s in testing
 *  on 29 Nov 2026 — a dead wait is the one outcome the product refuses). */
export function createLafiyaAI({ previewDraft } = {}) {
  return createRouter({
    onDevice: generateOnDevice,
    cloud: generateCloud,
    previewDraft: previewDraft || null,
    cloudTimeoutMs: 30000,
    onDeviceTimeoutMs: 20000,
  });
}

/** Status snapshot for the UI header: what inference is actually live. */
export async function getAIStatus() {
  const [onDevice, config] = await Promise.all([detectOnDeviceAI(), loadFirebaseConfig()]);
  if (config) await initialiseFirebase(); // settle App Check state for the status line
  return {
    onDevice, // { supported, state } — capability probe only, no inference
    cloudConfigured: Boolean(config),
    cloudModel: CLOUD_MODEL,
    appCheck: config ? appCheckState : 'not-initialised',
  };
}

export { MODES };
