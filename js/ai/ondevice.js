// Lafiya — on-device transport: Gemini Nano through Chrome's built-in AI
// (the Prompt API). In the shipped architecture this is the on-device leg
// of Firebase AI Logic hybrid inference on Chrome: Firebase AI Logic's
// on-device mode is served by the browser's built-in model, and this
// transport speaks to that same built-in model through the gateway so the
// app has exactly one inference entry point.
//
// Detection is honest: we report 'available', 'downloadable',
// 'downloading', or 'unavailable', and the UI shows the real state. Where
// the model is absent, on-device-only features use the deterministic
// on-device engines (parser + protocol rules) instead — never the cloud.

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

const SYSTEM_PROMPT =
  'You are the on-device assistant inside Lafiya, a visit companion for a trained Community Health Extension Worker in rural Nigeria. ' +
  'You give short, plain, protocol-based help. You never diagnose; you support the worker\'s own judgement and referral decisions.';

/** Generate with Gemini Nano. Throws if the model is not usable. */
export async function generateOnDevice(prompt) {
  const api = languageModelApi();
  if (!api) throw new Error('On-device model API not present in this browser.');
  const { state } = await detectOnDeviceAI();
  if (state !== 'available') {
    throw new Error(`On-device model not ready (state: ${state}).`);
  }
  const session = await api.create({
    initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
  });
  try {
    return await session.prompt(prompt);
  } finally {
    if (typeof session.destroy === 'function') session.destroy();
  }
}
