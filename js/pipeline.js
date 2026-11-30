// Lafiya (Field variant) — feature pipeline.
//
// STRUCTURING APPROACH (this variant): model-first, parser-verified.
// The on-device model is asked to structure the note as JSON; the
// deterministic parser then VERIFIES the model's output field by field:
//   - symptoms are a UNION — a parser-detected symptom can never be
//     dropped by the model (safety-critical), and model symptom ids are
//     accepted only if they are real cue ids;
//   - name, age and duration prefer the parser's deterministic extraction
//     whenever it found one; the model only fills gaps;
//   - every correction the verifier makes is recorded and shown to the
//     worker ("the checker caught…"), so the verification is visible.
// With no local model present, the parser alone structures the note and
// the verification step trivially passes. Flags are computed on the
// verified record, and this variant ALSO exposes liveScan() so the UI can
// flag danger cues while the note is still being dictated.

import { parseVisitNote, summariseNote, SYMPTOM_CUES } from './core/parse-note.js';
import { evaluateDangerSigns, scanDangerCues } from './core/danger-signs.js';
import { searchGuidelines } from './core/guidelines-data.js';
import { createLafiyaAI, MODES } from './ai/firebase-ai.js';

const KNOWN_SYMPTOM_IDS = new Set(SYMPTOM_CUES.map((c) => c.id));
const CUE_LABEL = new Map(SYMPTOM_CUES.map((c) => [c.id, c.label]));

/**
 * Verify and merge a model-produced structure against the deterministic
 * parse. Pure function — unit-tested in Node with synthetic model output.
 * @returns {{structured: object, corrections: string[]}}
 */
export function mergeModelStructure(model, parsed) {
  const corrections = [];
  const structured = { ...parsed };

  if (!model || typeof model !== 'object') {
    return { structured, corrections: ['Model output unusable — deterministic parse used.'] };
  }

  // Symptoms: union, parser can never lose one; model ids must be real.
  const modelIds = Array.isArray(model.symptoms) ? model.symptoms.filter((id) => KNOWN_SYMPTOM_IDS.has(id)) : [];
  const union = new Set([...parsed.symptomIds, ...modelIds]);
  for (const id of parsed.symptomIds) {
    if (!modelIds.includes(id)) corrections.push(`Checker restored a symptom the model missed: ${CUE_LABEL.get(id)}.`);
  }
  for (const id of modelIds) {
    if (!parsed.symptomIds.includes(id)) corrections.push(`Model added a symptom the checker could not confirm from the words: ${CUE_LABEL.get(id)} — kept, verify with the patient.`);
  }
  structured.symptomIds = [...union];
  const parsedById = new Map(parsed.symptoms.map((s) => [s.id, s]));
  structured.symptoms = structured.symptomIds.map((id) => parsedById.get(id) || { id, label: CUE_LABEL.get(id) || id });

  // Name / age / duration: parser wins when it found a value.
  if (!structured.patientName && typeof model.patientName === 'string' && model.patientName.trim()) {
    structured.patientName = model.patientName.trim();
    corrections.push('Name filled in by the model (checker found none).');
  } else if (model.patientName && structured.patientName && model.patientName !== structured.patientName) {
    corrections.push(`Name disagreement: checker read "${structured.patientName}", model read "${model.patientName}" — checker's reading kept.`);
  }
  if (structured.ageMonths == null && typeof model.ageMonths === 'number' && model.ageMonths > 0) {
    structured.ageMonths = model.ageMonths;
    structured.ageText = model.ageMonths >= 12 ? `${Math.round(model.ageMonths / 12)} years` : `${model.ageMonths} months`;
    corrections.push('Age filled in by the model (checker found none).');
  } else if (typeof model.ageMonths === 'number' && structured.ageMonths != null && Math.abs(model.ageMonths - structured.ageMonths) > 1) {
    corrections.push(`Age disagreement: checker read ${structured.ageMonths} months, model read ${model.ageMonths} — checker's reading kept.`);
  }
  return { structured, corrections };
}

function extractJson(text) {
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch (_) { return null; }
}

// ---------- Feature 1 + 2: model-first structuring, verified ----------

export async function structureVisit(rawText) {
  const ai = createLafiyaAI();
  const parsed = parseVisitNote(rawText);
  let structured = parsed;
  let corrections = [];
  let servedBy = 'local-rules';

  const cueList = SYMPTOM_CUES.map((c) => c.id).join(', ');
  try {
    const result = await ai.generate({
      feature: 'visit-structure',
      mode: MODES.ON_DEVICE_ONLY,
      prompt:
        'Structure this health visit note as strict JSON with keys: patientName (string or null), ' +
        `ageMonths (number or null), symptoms (array using only these ids: ${cueList}). Output JSON only.\n\nNote: ${rawText}`,
      // No localFallback: if the model cannot run we handle it below with
      // the parser alone — the fallback IS the parser, applied explicitly.
    });
    const model = extractJson(result.text);
    const merged = mergeModelStructure(model, parsed);
    structured = merged.structured;
    corrections = merged.corrections;
    // Badge honestly: if the model's output was unusable, the
    // deterministic parse did the work — that is 'local-rules', not Nano.
    servedBy = model ? result.servedBy : 'local-rules';
  } catch (_) {
    corrections = ['On-device model unavailable — deterministic checker structured this note alone.'];
  }

  const flags = evaluateDangerSigns(structured);
  const summary = summariseNote(structured);
  return { structured, flags, summary, summaryServedBy: servedBy, corrections };
}

/**
 * Live scan while dictating: danger cue ids in the partial text plus the
 * flags the partial note would already raise. Powers the Field UI's live
 * warning banner.
 */
export function liveScan(text) {
  const cueIds = scanDangerCues(text);
  const partial = parseVisitNote(text);
  const flags = evaluateDangerSigns(partial);
  return { cueIds, flags, symptomIds: partial.symptomIds };
}

// ---------- Feature 3: explain it simply (prefer-on-device) ----------

const JARGON = [
  [/\badminister\b/gi, 'give'],
  [/\bcommence\b/gi, 'start'],
  [/\bdiscontinue\b/gi, 'stop'],
  [/\bconsume\b/gi, 'take'],
  [/\borally\b/gi, 'by mouth'],
  [/\badequate\b/gi, 'enough'],
  [/\bapproximately\b/gi, 'about'],
  [/\bimmediately\b/gi, 'now'],
  [/\bensure\b/gi, 'make sure'],
  [/\bdosage\b/gi, 'amount'],
  [/\bdose\b/gi, 'amount'],
  [/\btwice daily\b/gi, 'morning and night'],
  [/\bonce daily\b/gi, 'once every day'],
  [/\bcomplete the full course\b/gi, 'finish all of it, even when she feels better'],
  [/\bcomplete the course\b/gi, 'finish all of it, even when she feels better'],
];

export function simplifyLocally(text) {
  let out = ` ${String(text || '')} `;
  for (const [re, sub] of JARGON) out = out.replace(re, sub);
  return out.trim().replace(/\s+/g, ' ');
}

export async function explainSimply(instruction) {
  const ai = createLafiyaAI();
  return ai.generate({
    feature: 'explain-simply',
    mode: MODES.PREFER_ON_DEVICE,
    prompt:
      'Rewrite this health instruction in very plain, short words a mother with little schooling can follow. ' +
      'Keep the amounts and timing exact. Two or three short sentences at most:\n' + instruction,
    localFallback: () => simplifyLocally(instruction),
  });
}

// ---------- Feature 4: guideline Q&A over the on-device pack ----------

export async function answerGuideline(question) {
  const ai = createLafiyaAI();
  const hits = searchGuidelines(question, 2);
  if (!hits.length) {
    return {
      text: 'Nothing in the guideline pack matches that yet. Try protocol words — "fast breathing", "ORS", "danger signs".',
      servedBy: 'local-rules',
      sources: [],
    };
  }
  const packText = hits.map((h) => `${h.title}: ${h.body}`).join('\n\n');
  const result = await ai.generate({
    feature: 'guideline-qa',
    mode: MODES.ON_DEVICE_ONLY,
    prompt:
      'Answer the health worker\'s question using ONLY the protocol extract below. Be brief and exact. ' +
      'If the extract does not answer it, say so.\n\nQuestion: ' + question + '\n\nProtocol extract:\n' + packText,
    localFallback: () => packText,
  });
  return { ...result, sources: hits.map((h) => h.title) };
}

// ---------- Features 5 + 6: Centre cloud work ----------

function referralPreviewDraft(visit) {
  const s = visit.structured;
  const name = s.patientName || 'The patient';
  const age = s.ageText ? `, aged ${s.ageText}` : '';
  const symptoms = s.symptoms.length ? s.symptoms.map((x) => x.label.toLowerCase()).join(', ') : '—';
  const flags = visit.flags.length
    ? visit.flags.map((f) => `${f.level === 'red' ? 'RED' : 'AMBER'}: ${f.title} — ${f.action}`).join('\n')
    : 'No danger signs flagged.';
  return [
    'REFERRAL LETTER (draft)',
    '',
    'Dear Medical Officer,',
    '',
    `I am referring ${name}${age}, seen on a household visit on ${new Date(visit.createdAt).toLocaleDateString()}.`,
    `Presenting features: ${symptoms}${s.durationText ? ` (${s.durationText})` : ''}.`,
    '',
    'Danger-sign check:',
    flags,
    '',
    'Action already taken: ' + (s.actionsTaken.length ? s.actionsTaken.join(', ') : 'none recorded') + '.',
    '',
    'Please assess and manage. Thank you.',
    '— Community Health Extension Worker (Lafiya visit record)',
  ].join('\n');
}

function weeklyPreviewDraft(visits) {
  const total = visits.length;
  const reds = visits.filter((v) => v.flags.some((f) => f.level === 'red')).length;
  const ambers = visits.filter((v) => !v.flags.some((f) => f.level === 'red') && v.flags.some((f) => f.level === 'amber')).length;
  const lines = visits.map((v) => {
    const s = v.structured;
    const lvl = v.flags.some((f) => f.level === 'red') ? 'RED' : v.flags.some((f) => f.level === 'amber') ? 'AMBER' : '—';
    return `• ${s.patientName || 'Patient'}${s.ageText ? ` (${s.ageText})` : ''} — ${s.symptoms.map((x) => x.label.toLowerCase()).join(', ') || 'no symptoms'} [${lvl}]`;
  });
  return ['WEEKLY CASELOAD SUMMARY (draft)', '', `Visits recorded: ${total}. Red flags: ${reds}. Amber flags: ${ambers}.`, '', ...lines].join('\n');
}

export async function draftReferralLetter(visit) {
  const ai = createLafiyaAI({ previewDraft: () => referralPreviewDraft(visit) });
  const s = visit.structured;
  return ai.generate({
    feature: 'referral-letter',
    mode: MODES.CLOUD_ONLY,
    prompt:
      'Write a formal, concise referral letter from a Community Health Extension Worker to the Medical Officer at a primary health centre, ' +
      'from this structured visit record. Include presenting features, danger-sign findings and actions already taken.\n' +
      JSON.stringify({ patient: s.patientName, age: s.ageText, pregnant: s.pregnant, symptoms: s.symptoms.map((x) => x.label), duration: s.durationText, actionsTaken: s.actionsTaken, flags: visit.flags.map((f) => `${f.level}: ${f.title} — ${f.action}`) }),
  });
}

export async function draftWeeklySummary(visits) {
  const ai = createLafiyaAI({ previewDraft: () => weeklyPreviewDraft(visits) });
  return ai.generate({
    feature: 'weekly-summary',
    mode: MODES.CLOUD_ONLY,
    prompt:
      'Compile a weekly caseload summary for a supervisor from these visit records: totals, red-flag and amber counts, and one line per visit.\n' +
      JSON.stringify(visits.map((v) => ({ patient: v.structured.patientName, age: v.structured.ageText, symptoms: v.structured.symptoms.map((x) => x.label), flags: v.flags.map((f) => f.level) }))),
  });
}
