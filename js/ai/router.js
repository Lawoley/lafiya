// Lafiya — hybrid inference router (pure routing logic).
//
// Every AI call in Lafiya passes through this router with a declared mode:
//   'on-device-only'   — must run on the handset. The cloud transport is
//                        NEVER invoked in this mode (enforced here, in
//                        code, not just promised in the README). Used for
//                        anything containing patient-identifiable detail.
//   'prefer-on-device' — on-device first; if the local model is missing or
//                        fails, fall back to the cloud. Used for everyday
//                        features that must work in both worlds.
//   'cloud-only'       — heavy, long-context work that only ever happens
//                        back at the health centre, in range.
//
// Transports are injected, so this module is unit-testable in Node and the
// browser gateway (firebase-ai.js) wires in the real ones. No transport in
// this file talks to any model API directly — the only model path in the
// product is the Firebase AI Logic gateway that supplies the transports.
//
// Bounded waits: a transport that hangs is treated exactly like a
// transport that fails. The cloud leg stalled past 120s in live testing
// on 29 Nov 2026; a health worker at a centre with weak signal must never
// watch a dead spinner. Every call races a timeout (defaults: 30s cloud,
// 20s on-device) and then degrades along the same honest path as an
// error — preview draft, cloud fallback, or the deterministic engines.

export const MODES = Object.freeze({
  ON_DEVICE_ONLY: 'on-device-only',
  PREFER_ON_DEVICE: 'prefer-on-device',
  CLOUD_ONLY: 'cloud-only',
});

export class InferenceUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InferenceUnavailableError';
  }
}

export class InferenceTimeoutError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InferenceTimeoutError';
  }
}

/** Race a transport call against a bounded wait. Rejects with
 *  InferenceTimeoutError when the wait expires; the underlying call is
 *  abandoned (its late result is discarded by the router). */
function withTimeout(promise, ms, label) {
  if (!ms || ms <= 0) return promise;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new InferenceTimeoutError(`${label} did not answer within ${ms}ms.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * @param {object} transports
 * @param {(prompt: string, opts: object) => Promise<string>} [transports.onDevice]
 *        On-device generation (Gemini Nano via the Firebase AI Logic
 *        on-device transport / Chrome Prompt API). May be null.
 * @param {(prompt: string, opts: object) => Promise<string>} [transports.cloud]
 *        Cloud generation through Firebase AI Logic. May be null.
 * @param {(opts: object) => (string|Promise<string>)} [transports.previewDraft]
 *        Local template draft used ONLY when the cloud is not yet wired
 *        (no Firebase project configured). Results are always labelled
 *        servedBy 'cloud-preview' so the UI can badge them honestly.
 * @param {number} [transports.cloudTimeoutMs] bounded wait for a cloud
 *        call before it is treated as failed (default 30000).
 * @param {number} [transports.onDeviceTimeoutMs] bounded wait for an
 *        on-device call before it is treated as failed (default 20000).
 */
export function createRouter(transports = {}) {
  const {
    onDevice = null,
    cloud = null,
    previewDraft = null,
    cloudTimeoutMs = 30000,
    onDeviceTimeoutMs = 20000,
  } = transports;

  async function runCloud(prompt, opts) {
    if (cloud) {
      try {
        const text = await withTimeout(Promise.resolve().then(() => cloud(prompt, opts)), cloudTimeoutMs, 'Cloud inference');
        return { text, servedBy: 'cloud' };
      } catch (err) {
        // Cloud path exists but could not serve (project not yet wired,
        // offline, model error). A labelled preview draft is the honest
        // degradation; without one, surface the failure.
        if (previewDraft) {
          const text = await previewDraft(opts);
          return { text, servedBy: 'cloud-preview' };
        }
        throw err;
      }
    }
    if (previewDraft) {
      const text = await previewDraft(opts);
      return { text, servedBy: 'cloud-preview' };
    }
    throw new InferenceUnavailableError(
      'Cloud inference is not available (Firebase AI Logic is not connected yet).'
    );
  }

  /**
   * @param {object} req
   * @param {string} req.feature  feature id (for tracing)
   * @param {string} req.mode     one of MODES
   * @param {string} [req.prompt] model prompt (not used by preview drafts)
   * @param {() => (string|Promise<string>)} [req.localFallback]
   *        deterministic on-device fallback (rules engine / pack text)
   * @returns {Promise<{text: string, servedBy: 'on-device'|'cloud'|'cloud-preview'|'local-rules', mode: string, feature: string}>}
   */
  async function generate({ feature, mode, prompt = '', localFallback = null }) {
    const opts = { feature, mode, prompt };
    if (mode === MODES.ON_DEVICE_ONLY) {
      if (onDevice) {
        try {
          const text = await withTimeout(Promise.resolve().then(() => onDevice(prompt, opts)), onDeviceTimeoutMs, 'On-device inference');
          return { text, servedBy: 'on-device', mode, feature };
        } catch (_) {
          /* fall through to the deterministic on-device fallback */
        }
      }
      if (localFallback) {
        const text = await localFallback();
        return { text, servedBy: 'local-rules', mode, feature };
      }
      throw new InferenceUnavailableError(
        `Feature "${feature}" is on-device-only and no on-device path is available.`
      );
    }
    if (mode === MODES.PREFER_ON_DEVICE) {
      if (onDevice) {
        try {
          const text = await withTimeout(Promise.resolve().then(() => onDevice(prompt, opts)), onDeviceTimeoutMs, 'On-device inference');
          return { text, servedBy: 'on-device', mode, feature };
        } catch (_) {
          /* fall through to cloud */
        }
      }
      try {
        const r = await runCloud(prompt, opts);
        return { ...r, mode, feature };
      } catch (err) {
        if (localFallback) {
          const text = await localFallback();
          return { text, servedBy: 'local-rules', mode, feature };
        }
        throw err;
      }
    }
    if (mode === MODES.CLOUD_ONLY) {
      const r = await runCloud(prompt, opts);
      return { ...r, mode, feature };
    }
    throw new Error(`Unknown inference mode: ${mode}`);
  }

  return { generate, MODES };
}
