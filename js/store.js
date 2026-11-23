// Lafiya — local-first visit store.
//
// Visits are written to the handset first (localStorage) and never wait for
// a network. Each record carries a `synced` flag: the Centre screen's sync
// queue is exactly the set of unsynced visits. In the shipped build the
// sync target is Firestore (local-first cache, syncs in range); until the
// Firebase project is wired, markSynced() is exercised in preview mode and
// labelled as such in the UI.

const KEY = 'lafiya.visits.v1';

function readAll() {
  try {
    const raw = globalThis.localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}

function writeAll(list) {
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(list));
  } catch (_) {
    /* storage full/blocked — the in-memory copy still serves the session */
  }
}

let memory = readAll();

export function listVisits() {
  return [...memory].sort((a, b) => b.createdAt - a.createdAt);
}

export function addVisit(visit) {
  const record = {
    id: `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    synced: false,
    ...visit,
  };
  memory.push(record);
  writeAll(memory);
  return record;
}

export function getVisit(id) {
  return memory.find((v) => v.id === id) || null;
}

export function unsyncedVisits() {
  return memory.filter((v) => !v.synced);
}

export function markSynced(ids) {
  const set = new Set(ids);
  memory = memory.map((v) => (set.has(v.id) ? { ...v, synced: true } : v));
  writeAll(memory);
}

export function clearAllVisits() {
  memory = [];
  writeAll(memory);
}
