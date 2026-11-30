// Lafiya — on-device CAPABILITY PROBE (no inference happens here).
//
// This module only answers one question for the UI status line: does this
// browser expose Chrome's built-in on-device model, and in what state?
// It performs no generation. All on-device *inference* goes through the
// Firebase AI Logic SDK's hybrid on-device mode in firebase-ai.js — the
// contest requires every inference call to pass through Firebase AI
// Logic, so the direct Prompt API generation that used to live here was
// removed on 28 Nov (see the stones review). Where the model is absent
// or not ready, on-device-only features use the deterministic on-device
// engines (parser + protocol rules) instead — never the cloud.

function languageModelApi() {
  if (typeof globalThis !== 'undefined') {
    if (globalThis.LanguageModel) return globalThis.LanguageModel; // newer Chrome
    if (globalThis.ai && globalThis.ai.languageModel) return globalThis.ai.languageModel; // earlier origin-trial shape
  }
  return null;
}

/** @returns {Promise<{supported: boolean, state: string}>} */
export async function detectOnDeviceAI() {
  const api = languageModelApi();
  if (!api) return { supported: false, state: 'unavailable' };
  try {
    let state = 'unavailable';
    if (typeof api.availability === 'function') state = await api.availability();
    else if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities();
      state = caps && caps.available ? caps.available : 'unavailable';
    }
    // Normalise older vocab ('readily' / 'after-download' / 'no').
    const map = { readily: 'available', available: 'available', 'after-download': 'downloadable', downloadable: 'downloadable', downloading: 'downloading', no: 'unavailable', unavailable: 'unavailable' };
    return { supported: true, state: map[state] || 'unavailable' };
  } catch (_) {
    return { supported: true, state: 'unavailable' };
  }
}
