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
 */
export function createRouter(transports = {}) {
  const { onDevice = null, cloud = null, previewDraft = null } = transports;

  async function runCloud(prompt, opts) {
    if (cloud) {
      try {
        const text = await cloud(prompt, opts);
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
          const text = await onDevice(prompt, opts);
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
          const text = await onDevice(prompt, opts);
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
