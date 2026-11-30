// Lafiya — on-device visit-note structuring engine (deterministic).
//
// This module is pure logic: no DOM, no network, no model calls. It turns a
// spoken or typed visit note ("Amina, two years, fever since yesterday, not
// eating, breathing fast") into a structured visit record. It is the
// guaranteed-offline structuring path: it runs identically in a village
// compound with zero signal, which is exactly where Lafiya is used.
//
// Pure and importable from Node for testing.

const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
};

function wordToNumber(token) {
  if (token == null) return null;
  const t = String(token).toLowerCase().trim();
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  return Object.prototype.hasOwnProperty.call(NUMBER_WORDS, t) ? NUMBER_WORDS[t] : null;
}

// Symptom / finding cues. Each cue: stable id, display label, regex patterns.
export const SYMPTOM_CUES = [
  { id: 'fever', label: 'Fever', patterns: [/\bfever\b/, /\bhot body\b/, /\bhigh temperature\b/, /\btemperature\b/] },
  { id: 'cough', label: 'Cough', patterns: [/\bcough/] },
  { id: 'fast_breathing', label: 'Fast breathing', patterns: [/breathing (fast|quickly|rapidly)/, /\bfast breathing\b/, /\bbreathless\b/, /\bpanting\b/, /\bshort of breath\b/] },
  { id: 'chest_indrawing', label: 'Chest indrawing', patterns: [/chest (pulling|drawing|sucking) in/, /\bindrawing\b/, /\bribs showing\b/] },
  { id: 'not_eating', label: 'Not eating / not drinking', patterns: [/not eating/, /won'?t eat/, /refus\w+ (food|to eat|feeds?)/, /not drinking/, /won'?t drink/, /not breastfeeding/, /can'?t (eat|drink|breastfeed)/, /unable to (eat|drink)/, /no appetite/] },
  { id: 'vomiting', label: 'Vomiting', patterns: [/\bvomit/] },
  { id: 'vomiting_everything', label: 'Vomits everything', patterns: [/vomit\w* everything/, /vomit\w* all/, /can'?t keep (anything|food|fluids?) down/] },
  { id: 'diarrhoea', label: 'Diarrhoea', patterns: [/diarrh/, /\bwatery stool/, /\bfrequent stool/, /\bloose stool/] },
  { id: 'blood_in_stool', label: 'Blood in stool', patterns: [/blood\w* in (the )?stool/, /\bbloody stool/, /\bblood in (her|his|the) poo/] },
  { id: 'convulsions', label: 'Convulsions / fits', patterns: [/convuls/, /\bfits?\b/, /\bjerking\b/, /\bseizure/] },
  { id: 'lethargic', label: 'Lethargic / very sleepy', patterns: [/letharg/, /very sleepy/, /won'?t wake/, /hard to wake/, /\bfloppy\b/, /not responding/, /\bdrowsy\b/] },
  { id: 'unconscious', label: 'Unconscious', patterns: [/unconscious/, /\bpassed out\b/, /\bcoma\b/] },
  { id: 'sunken_eyes', label: 'Sunken eyes', patterns: [/sunken eyes/] },
  { id: 'rash', label: 'Rash', patterns: [/\brash\b/] },
  { id: 'stiff_neck', label: 'Stiff neck', patterns: [/stiff neck/] },
  { id: 'headache', label: 'Severe headache', patterns: [/(severe|bad|worst) headache/, /\bheadache\b/] },
  { id: 'blurred_vision', label: 'Blurred vision', patterns: [/blurred vision/, /can'?t see (well|clearly)/, /\bvision (is )?(blurred|bad)/] },
  { id: 'bleeding', label: 'Bleeding', patterns: [/\bbleeding\b/, /\blosing blood\b/] },
  { id: 'baby_not_moving', label: 'Baby not moving (pregnancy)', patterns: [/baby (is )?not moving/, /baby stopped moving/, /no (fetal|baby) movement/, /reduced (fetal|baby) movement/] },
  { id: 'swollen_feet', label: 'Swollen feet / face', patterns: [/swollen (feet|face|hands|ankles)/, /\boedema\b/, /\bedema\b/] },
  { id: 'wasting', label: 'Visible wasting', patterns: [/\bwasting\b/, /very thin/, /\bmalnourished\b/, /\bunderweight\b/] },
  { id: 'ear_pain', label: 'Ear pain / discharge', patterns: [/ear (pain|ache|discharge)/, /pus from (the )?ear/] },
  { id: 'abdominal_pain', label: 'Abdominal pain', patterns: [/(stomach|abdominal|belly) (pain|ache)/, /\btummy pain\b/] },
  { id: 'malaria_positive', label: 'Malaria test positive', patterns: [/malaria test (is )?positive/, /\brdt (is )?positive/, /\bmp (is )?positive/] },
];

const ACTION_CUES = [
  { label: 'Paracetamol given', patterns: [/paracetamol/] },
  { label: 'ORS started', patterns: [/\bors\b/, /oral rehydration/] },
  { label: 'Zinc started', patterns: [/\bzinc\b/] },
  { label: 'Antibiotic started', patterns: [/amoxicillin/, /antibiotic/, /cotrimoxazole/, /septrin/] },
  { label: 'Antimalarial started', patterns: [/antimalarial/, /\bact\b/, /artemether/, /coartem/] },
  { label: 'Malaria test done', patterns: [/malaria test/, /\brdt\b/] },
  { label: 'Referred', patterns: [/refer/] },
];

function findCues(text, cueTable) {
  const found = [];
  for (const cue of cueTable) {
    if (cue.patterns.some((p) => p.test(text))) {
      found.push({ id: cue.id || cue.label, label: cue.label });
    }
  }
  return found;
}

function extractName(text) {
  // "Amina, two years, ..." — leading capitalised name followed by a comma.
  let m = text.match(/^\s*([A-Z][a-zA-Z'-]+)\s*,/);
  if (m) return m[1];
  // "name is Amina"
  m = text.match(/name is\s+([A-Z][a-zA-Z'-]+)/i);
  if (m) return m[1];
  // "baby girl/boy called X"
  m = text.match(/called\s+([A-Z][a-zA-Z'-]+)/i);
  if (m) return m[1];
  return null;
}

function extractAge(lower) {
  // "two years", "9 months old", "3 weeks", "5 days old"
  const m = lower.match(/(\d+|[a-z]+)\s*(years?|yrs?|months?|weeks?|days?)\s*(old)?/);
  if (!m) return { ageText: null, ageMonths: null };
  const n = wordToNumber(m[1]);
  if (n == null) return { ageText: null, ageMonths: null };
  const unit = m[2];
  let months = null;
  if (unit.startsWith('year') || unit.startsWith('yr')) months = n * 12;
  else if (unit.startsWith('month')) months = n;
  else if (unit.startsWith('week')) months = Math.round((n / 4.345) * 10) / 10;
  else if (unit.startsWith('day')) months = Math.round((n / 30.44) * 100) / 100;
  return { ageText: `${n} ${unit.replace(/s$/, '')}${n === 1 ? '' : 's'}`, ageMonths: months };
}

function extractDuration(lower) {
  let m = lower.match(/since yesterday/);
  if (m) return { durationText: 'since yesterday', durationDays: 1 };
  m = lower.match(/since (monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
  if (m) return { durationText: `since ${m[1]}`, durationDays: null };
  m = lower.match(/for\s+(\d+|[a-z]+)\s*(days?|weeks?)/);
  if (m) {
    const n = wordToNumber(m[1]);
    if (n != null) {
      const days = m[2].startsWith('week') ? n * 7 : n;
      return { durationText: `for ${n} ${m[2]}`, durationDays: days };
    }
  }
  m = lower.match(/(\d+|[a-z]+)\s+days?\s+ago/);
  if (m) {
    const n = wordToNumber(m[1]);
    if (n != null) return { durationText: `started ${n} day${n === 1 ? '' : 's'} ago`, durationDays: n };
  }
  if (/this morning/.test(lower)) return { durationText: 'since this morning', durationDays: 0 };
  if (/last night/.test(lower)) return { durationText: 'since last night', durationDays: 1 };
  if (/today/.test(lower)) return { durationText: 'today', durationDays: 0 };
  return { durationText: null, durationDays: null };
}

/**
 * Structure a free-text visit note.
 * @param {string} rawText
 * @returns {object} structured visit record (no flags — see danger-signs.js)
 */
export function parseVisitNote(rawText) {
  const raw = String(rawText || '').trim();
  const lower = ` ${raw.toLowerCase()} `;
  const pregnant = /\bpregnan/.test(lower) || /\bantenatal\b/.test(lower) || /\bexpecting a baby\b/.test(lower);
  const symptoms = findCues(lower, SYMPTOM_CUES);
  const actionsTaken = findCues(lower, ACTION_CUES).map((a) => a.label);
  const { ageText, ageMonths } = extractAge(lower);
  const { durationText, durationDays } = extractDuration(lower);
  return {
    raw,
    patientName: extractName(raw),
    ageText,
    ageMonths,
    pregnant,
    symptoms,
    symptomIds: symptoms.map((s) => s.id),
    durationText,
    durationDays,
    actionsTaken,
  };
}

/** One-line plain summary of a structured note (deterministic, no model). */
export function summariseNote(structured) {
  const who = structured.patientName || 'Patient';
  const age = structured.ageText ? `, ${structured.ageText}` : '';
  const preg = structured.pregnant ? ', pregnant' : '';
  const sx = structured.symptoms.length
    ? structured.symptoms.map((s) => s.label.toLowerCase()).join(', ')
    : 'no symptoms recorded';
  const dur = structured.durationText ? ` (${structured.durationText})` : '';
  return `${who}${age}${preg}: ${sx}${dur}.`;
}
