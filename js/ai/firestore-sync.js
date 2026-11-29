// Lafiya — Firestore sync for the local-first visit store.
//
// Visits are written to the handset first (store.js, localStorage) and
// never wait for a network. When the Firebase project is configured, this
// module writes the unsynced visits to the `visits` collection in
// Firestore, one document per visit, keyed by the visit's own id so a
// re-sync overwrites rather than duplicates.
//
// Persistence rule (non-negotiable): a visit is reported as synced ONLY
// after Firestore confirms its write. Failures are returned to the
// caller with their ids, so the UI can leave those visits marked
// unsynced on the phone — a failed sync never persists a "synced" state
// it did not earn.
//
// Returns null when Firebase is not configured yet; the caller then
// keeps the clearly labelled preview behaviour.

import { getFirebase } from './firebase-ai.js';

/**
 * @param {object[]} visits unsynced visit records from the store
 * @returns {Promise<null | {syncedIds: string[], failures: {id: string, error: string}[]}>}
 */
export async function syncVisitsToFirestore(visits) {
  const fb = await getFirebase();
  if (!fb) return null;
  const fsMod = await import(/* @vite-ignore */ `${fb.sdkBase}/firebase-firestore.js`);
  const db = fsMod.getFirestore(fb.app);
  const syncedIds = [];
  const failures = [];
  for (const visit of visits) {
    try {
      await fsMod.setDoc(
        fsMod.doc(db, 'visits', visit.id),
        { ...visit, syncedAt: fsMod.serverTimestamp() },
        { merge: true }
      );
      syncedIds.push(visit.id);
    } catch (err) {
      failures.push({ id: visit.id, error: String((err && err.message) || err) });
    }
  }
  return { syncedIds, failures };
}
