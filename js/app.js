// Lafiya — Field variant UI wiring.
// Differences from the Clinic variant that matter:
//  - the Board is a triage board (counts first, sickest first);
//  - New Visit is a guided 3-step flow;
//  - danger cues are flagged LIVE while the note is dictated (liveScan),
//    before any structuring happens;
//  - red flags must be acknowledged (checkbox per flag) before saving.
import { structureVisit, liveScan, explainSimply, answerGuideline, draftReferralLetter, draftWeeklySummary } from './pipeline.js';
import { listVisits, addVisit, unsyncedVisits, markSynced } from './store.js';
import { worstLevel } from './core/danger-signs.js';
import { getAIStatus } from './ai/firebase-ai.js';
import { syncVisitsToFirestore } from './ai/firestore-sync.js';

const $ = (id) => document.getElementById(id);
// The build number shown in the page footer ("Lafiya · build N"), so any
// screenshot proves which build a phone is actually running. Bump together
// with the service-worker cache name in sw.js.
const APP_BUILD = 9;
const SAMPLE = 'Amina, two years, fever since yesterday, not eating, breathing fast';
const DANGER_CUES = new Set(['convulsions', 'unconscious', 'chest_indrawing', 'fast_breathing', 'not_eating', 'vomiting_everything', 'blood_in_stool', 'bleeding', 'baby_not_moving']);

const BADGES = {
  'on-device': ['ON-DEVICE · GEMINI NANO', 'badge-device'],
  'local-rules': ['ON-DEVICE · CHECKER', 'badge-device'],
  'cloud': ['CLOUD · FIREBASE AI LOGIC', 'badge-cloud'],
  'cloud-preview': ['CLOUD · PREVIEW DRAFT', 'badge-preview'],
};
function setBadge(el, servedBy) {
  const [text, cls] = BADGES[servedBy] || ['ON-DEVICE', 'badge-device'];
  el.textContent = text;
  el.className = `badge ${cls}`;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Run an AI action with the button visibly busy and un-tappable, so a
 *  slow answer (the cloud leg can take seconds, and is bounded at 30s by
 *  the router) never looks like a dead screen or invites a second tap. */
async function withBusy(btn, busyLabel, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = busyLabel;
  try { return await fn(); }
  finally { btn.disabled = false; btn.textContent = label; }
}

// ---------- navigation ----------
function goto(name) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
  document.querySelectorAll('.seg').forEach((t) => t.classList.toggle('active', t.dataset.goto === name));
  if (name === 'board') renderBoard();
  if (name === 'centre') renderCentre();
}
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => goto(b.dataset.goto)));

// ---------- status ----------
function renderNet() {
  $('offline-banner').hidden = navigator.onLine;
}
window.addEventListener('online', renderNet);
window.addEventListener('offline', renderNet);

async function renderStatus() {
  const st = await getAIStatus();
  const parts = [];
  parts.push(navigator.onLine ? 'Online' : 'Offline');
  if (st.onDevice.state === 'available') parts.push('Gemini Nano ready on this phone');
  else if (st.onDevice.supported) parts.push(`On-device model ${st.onDevice.state} — checker active`);
  else parts.push('On-device checker active (no local model in this browser)');
  parts.push(st.cloudConfigured ? 'Cloud connected' : 'Cloud not connected yet — Centre drafts are previews');
  if (st.cloudConfigured) parts.push(st.appCheck === 'initialised' ? 'App Check on' : 'App Check OFF — check the project config');
  $('status-line').textContent = parts.join(' · ');
}

// ---------- triage board ----------
function renderBoard() {
  const visits = listVisits();
  let red = 0, amber = 0, clear = 0;
  for (const v of visits) {
    const lvl = worstLevel(v.flags);
    if (lvl === 'red') red++; else if (lvl === 'amber') amber++; else clear++;
  }
  $('count-red').textContent = red;
  $('count-amber').textContent = amber;
  $('count-clear').textContent = clear;
  $('visit-empty').hidden = visits.length > 0;
  const order = { red: 0, amber: 1, null: 2 };
  const sorted = [...visits].sort((a, b) => (order[worstLevel(a.flags)] ?? 2) - (order[worstLevel(b.flags)] ?? 2) || b.createdAt - a.createdAt);
  $('visit-list').innerHTML = sorted.map((v) => {
    const lvl = worstLevel(v.flags);
    const label = lvl === 'red' ? '🔴 REFER TODAY' : lvl === 'amber' ? '🟠 REVIEW' : '⚪ ROUTINE';
    return `<article class="visit-card ${lvl ? `sev-${lvl}` : ''}">
      <h3>${escapeHtml(v.structured.patientName || 'Patient')}${v.structured.ageText ? ` · ${escapeHtml(v.structured.ageText)}` : ''}</h3>
      <p class="sev-label">${label}</p>
      <p>${escapeHtml(v.summary)}</p>
      <p>${new Date(v.createdAt).toLocaleString()} · ${v.synced ? 'SYNCED' : 'ON PHONE'}</p>
    </article>`;
  }).join('');
}

// ---------- new visit: steps + live scan ----------
let currentResult = null;

function setStep(n) {
  for (const i of [1, 2, 3]) {
    $(`step-${i}`).hidden = i !== n;
    const dot = $(`step-dot-${i}`);
    dot.classList.toggle('active', i === n);
    dot.classList.toggle('done', i < n);
  }
}

function renderLive() {
  const text = $('note-input').value;
  const panel = $('live-panel');
  const danger = $('live-danger');
  if (!text.trim()) { panel.hidden = true; danger.hidden = true; return; }
  const scan = liveScan(text);
  const chips = [];
  // Symptom chips from the partial parse + danger cue chips.
  const parsed = scan.symptomIds;
  for (const id of parsed) chips.push({ id, danger: DANGER_CUES.has(id) });
  for (const id of scan.cueIds) if (!parsed.includes(id)) chips.push({ id, danger: true });
  panel.hidden = chips.length === 0;
  $('live-chips').innerHTML = chips.map((c) => `<span class="chip ${c.danger ? 'danger' : ''}">${escapeHtml(c.id.replace(/_/g, ' '))}</span>`).join('');
  const reds = scan.flags.filter((f) => f.level === 'red');
  if (reds.length) {
    danger.hidden = false;
    danger.textContent = `⚠ DANGER SIGN ALREADY: ${reds.map((f) => f.title.toUpperCase()).join(' · ')} — finish the note, then check.`;
  } else {
    danger.hidden = true;
  }
}
$('note-input').addEventListener('input', renderLive);
$('sample-btn').addEventListener('click', () => { $('note-input').value = SAMPLE; renderLive(); });

$('mic-btn').addEventListener('click', () => {
  const err = $('mic-error');
  err.hidden = true;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { err.textContent = 'Voice input is not supported in this browser — typing works the same.'; err.hidden = false; return; }
  const rec = new SR();
  rec.lang = 'en-NG';
  rec.interimResults = true;
  rec.onresult = (e) => {
    const text = [...e.results].map((r) => r[0].transcript).join(' ');
    $('note-input').value = text;
    renderLive();
  };
  rec.onerror = () => { err.textContent = 'Microphone did not work — check permission, or type the note.'; err.hidden = false; };
  rec.start();
});

$('structure-btn').addEventListener('click', async () => {
  const text = $('note-input').value.trim();
  const err = $('mic-error');
  if (!text) { err.textContent = 'Say or type the visit note first.'; err.hidden = false; return; }
  err.hidden = true;
  const btn = $('structure-btn');
  btn.disabled = true; btn.textContent = 'CHECKING ON THIS PHONE…';
  try {
    currentResult = await structureVisit(text);
    renderCheck(currentResult);
    setStep(2);
  } finally {
    btn.disabled = false; btn.textContent = 'CHECK THIS VISIT →';
  }
});

function renderCheck(r) {
  $('result-summary').textContent = r.summary;
  setBadge($('summary-badge'), r.summaryServedBy);
  const s = r.structured;
  const rows = [
    ['Patient', s.patientName || '—'],
    ['Age', s.ageText || '—'],
    ...(s.pregnant ? [['Pregnancy', 'Pregnant']] : []),
    ['Symptoms', s.symptoms.length ? s.symptoms.map((x) => x.label).join(', ') : '—'],
    ['Duration', s.durationText || '—'],
    ['Already done', s.actionsTaken.length ? s.actionsTaken.join(', ') : '—'],
  ];
  $('result-fields').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v)}</dd>`).join('');

  const corr = $('corrections-panel');
  if (r.corrections && r.corrections.length) {
    corr.hidden = false;
    $('corrections-list').innerHTML = r.corrections.map((c) => `<li>${escapeHtml(c)}</li>`).join('');
  } else corr.hidden = true;

  const panel = $('flags-panel');
  const reds = r.flags.filter((f) => f.level === 'red');
  if (!r.flags.length) {
    panel.innerHTML = '<div class="flags-clear">✓ No danger signs found. Keep observing and check again at every visit.</div>';
  } else {
    panel.innerHTML = r.flags.map((f, i) => `
      <div class="flag flag-${f.level}">
        <h4>${f.level === 'red' ? '🔴' : '🟠'} ${escapeHtml(f.title)}</h4>
        <p><strong>Action:</strong> ${escapeHtml(f.action)}</p>
        <p>${escapeHtml(f.evidence)}</p>
        ${f.level === 'red' ? `<label><input type="checkbox" class="ack" data-i="${i}"> I have seen this action and will do it.</label>` : ''}
      </div>`).join('');
  }
  $('ack-hint').hidden = reds.length === 0;
  updateSaveGate();
  panel.querySelectorAll('.ack').forEach((box) => box.addEventListener('change', updateSaveGate));
}

function updateSaveGate() {
  const boxes = [...document.querySelectorAll('.ack')];
  $('save-btn').disabled = boxes.some((b) => !b.checked);
}

$('back-btn').addEventListener('click', () => setStep(1));

$('save-btn').addEventListener('click', () => {
  if (!currentResult) return;
  addVisit({ structured: currentResult.structured, flags: currentResult.flags, summary: currentResult.summary });
  setStep(3);
});

// ---------- guideline ----------
$('qa-btn').addEventListener('click', async () => {
  const q = $('qa-input').value.trim();
  if (!q) return;
  await withBusy($('qa-btn'), 'ASKING…', async () => {
    try {
      const r = await answerGuideline(q);
      $('qa-result').hidden = false;
      $('qa-badge').hidden = false;
      $('qa-text').textContent = r.text;
      setBadge($('qa-badge'), r.servedBy);
      $('qa-sources').textContent = r.sources.length ? `From the on-device pack: ${r.sources.join(' · ')}` : '';
    } catch (_) {
      $('qa-result').hidden = false;
      $('qa-badge').hidden = true;
      $('qa-text').textContent = 'The guideline could not answer just now. The pack lives on this phone — try the question again.';
      $('qa-sources').textContent = '';
    }
  });
});

$('explain-btn').addEventListener('click', async () => {
  const t = $('explain-input').value.trim();
  if (!t) return;
  await withBusy($('explain-btn'), 'WORKING…', async () => {
    try {
      const r = await explainSimply(t);
      $('explain-result').hidden = false;
      $('explain-badge').hidden = false;
      $('explain-text').textContent = r.text;
      setBadge($('explain-badge'), r.servedBy);
    } catch (_) {
      $('explain-result').hidden = false;
      $('explain-badge').hidden = true;
      $('explain-text').textContent = 'This could not be simplified just now. Read the instruction above to the mother as it stands, and try again later.';
    }
  });
});

// ---------- centre ----------
function renderCentre() {
  const visits = listVisits();
  const pending = unsyncedVisits();
  $('sync-status').textContent = visits.length
    ? `${pending.length} of ${visits.length} visit(s) waiting to sync. Records live on this phone until they sync.`
    : 'No visits recorded yet.';
  $('referral-select').innerHTML = visits.map((v) => `<option value="${v.id}">${escapeHtml(v.structured.patientName || 'Patient')} — ${new Date(v.createdAt).toLocaleDateString()}</option>`).join('');
}

$('sync-btn').addEventListener('click', async () => {
  const pending = unsyncedVisits();
  if (!pending.length) { $('sync-status').textContent = 'Everything is already synced.'; return; }
  const btn = $('sync-btn');
  btn.disabled = true;
  $('sync-status').textContent = 'Syncing…';
  try {
    const r = await syncVisitsToFirestore(pending);
    if (r === null) {
      // Firebase not configured yet: the labelled preview behaviour.
      markSynced(pending.map((v) => v.id));
      $('sync-status').textContent = `Synced ${pending.length} visit(s) (preview — Firestore connects with the Firebase project).`;
    } else {
      // Mark synced ONLY what Firestore confirmed; failures stay on the
      // phone, still flagged unsynced, and retry on the next sync.
      if (r.syncedIds.length) markSynced(r.syncedIds);
      $('sync-status').textContent = r.failures.length
        ? `Synced ${r.syncedIds.length} of ${pending.length} visit(s) to Firestore. ${r.failures.length} could not be sent — they stay on this phone and will retry.`
        : `Synced ${r.syncedIds.length} visit(s) to Firestore.`;
    }
  } catch (_) {
    $('sync-status').textContent = 'Sync failed — your visits are safe on this phone and will retry.';
  } finally {
    btn.disabled = false;
    renderCentre();
  }
});

$('referral-btn').addEventListener('click', async () => {
  const visit = listVisits().find((v) => v.id === $('referral-select').value);
  if (!visit) return;
  await withBusy($('referral-btn'), 'DRAFTING…', async () => {
    try {
      const r = await draftReferralLetter(visit);
      $('referral-result').hidden = false;
      $('referral-badge').hidden = false;
      $('referral-text').textContent = r.text;
      setBadge($('referral-badge'), r.servedBy);
    } catch (_) {
      $('referral-result').hidden = false;
      $('referral-badge').hidden = true;
      $('referral-text').textContent = 'The letter could not be drafted just now. The visit itself is safe on this phone — try again when the signal is stronger.';
    }
  });
});

$('weekly-btn').addEventListener('click', async () => {
  const visits = listVisits();
  if (!visits.length) return;
  await withBusy($('weekly-btn'), 'DRAFTING…', async () => {
    try {
      const r = await draftWeeklySummary(visits);
      $('weekly-result').hidden = false;
      $('weekly-badge').hidden = false;
      $('weekly-text').textContent = r.text;
      setBadge($('weekly-badge'), r.servedBy);
    } catch (_) {
      $('weekly-result').hidden = false;
      $('weekly-badge').hidden = true;
      $('weekly-text').textContent = 'The summary could not be drafted just now. Every visit is safe on this phone — try again when the signal is stronger.';
    }
  });
});

// ---------- boot ----------
$('build-line').textContent = `Lafiya · build ${APP_BUILD}`;
renderNet();
renderStatus();
renderBoard();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Visual only: collapse the hero bar as the page scrolls.
addEventListener('scroll', () => {
  document.querySelector('.topbar').classList.toggle('compact', scrollY > 40);
}, { passive: true });
