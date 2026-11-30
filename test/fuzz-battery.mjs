// Lafiya — combinatorial coverage battery for the parser + rules engines.
//
// Joseph's direction (30 Nov 2026): stop finding gaps one live test at a
// time — "think of all possible combinations", then "run quintillion
// possibilities of all these and more I haven't even thought about".
// This generator composes visit notes from independent dimensions and
// asserts INVARIANTS rather than hand-written expectations:
//
//   dimensions: names and their positions · age values and phrasings ·
//   pregnancy/breastfeeding/menstruation states · 0–4 symptoms from the
//   full lexicon (with same-system pairs boosted) · locations ·
//   durations in every form the parser claims to support · negations ·
//   TYPO MUTATIONS of planted symptom words (validated unambiguous) ·
//   LOCAL TERMS planted as themselves (apollo, jedijedi, iba, running
//   stomach, whitlow) · DICTATION WRONG WORDS (committing, coffin, fiva
//   — must land in unmapped, never be guessed) · stated-then-negated
//   conflicts (the later negation governs, for symptoms and pregnancy)
// · age stated twice · NUMBER TRAPS (temperature, weight, dosage,
//   children counts, pad counts, money — never the age or duration) ·
//   OBSTETRIC TRAPS ("6 months pregnant" is never an age) · NARRATIVE
//   FILLER (arrival story — never a symptom, never suppresses a flag) ·
//   NOISE (clause order shuffled, comma / full-stop / run-on
//   separators, double spaces, Capitalised and ALL-CAPS clauses).
//
//   invariants: (1) extracted age is the planted age — never a duration
//   or a trap number; (2) the planted duration is recovered, none
//   invented; (3) every planted, non-negated cue is recorded (a typo'd
//   cue still counts — the fuzzy pass must recover it), every negated
//   cue is absent; (4) planted red/amber findings produce their flags;
//   (5) no note leaves content unmapped unless the case planted traps,
//   filler or a wrong word (allowUnmapped) — and a wrong word MUST land
//   in unmapped with the not-understood amber, its cue absent; (6) the
//   planted name is recovered wherever it sits.
//
// Run the full sweep on demand:  node test/fuzz-battery.mjs --count 200000
// The standard suite (run-tests.mjs) runs a small seeded slice of this.
import { parseVisitNote, fuzzyCueForWord } from '../js/core/parse-note.js';
import { evaluateDangerSigns } from '../js/core/danger-signs.js';

// --- Seeded RNG (mulberry32) — reproducible batteries -----------------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const chance = (rng, p) => rng() < p;

// --- Dimensions --------------------------------------------------------------
const NAMES = [
  { name: 'Amina', sex: 'F' }, { name: 'Bisi', sex: 'F' }, { name: 'Funke', sex: 'F' },
  { name: 'Sade', sex: 'F' }, { name: 'Kemi', sex: 'F' }, { name: 'Ngozi', sex: 'F' },
  { name: 'Yetunde', sex: 'F' }, { name: 'Aisha', sex: 'F' }, { name: 'Blessing', sex: 'F' },
  { name: 'Bello', sex: 'F', title: 'Mrs' }, { name: 'Sade', sex: 'F', title: 'Dr' },
  { name: 'Risi', sex: 'F', title: 'Alhaja' },
  { name: 'Ayo', sex: 'M' }, { name: 'Chidi', sex: 'M' }, { name: 'Ibrahim', sex: 'M' },
  { name: 'Musa', sex: 'M' }, { name: 'Tunde', sex: 'M' }, { name: 'Segun', sex: 'M' },
  { name: 'Emeka', sex: 'M' }, { name: 'Yusuf', sex: 'M' },
  { name: 'Ade', sex: 'M', title: 'Mr' }, { name: 'Obi', sex: 'M', title: 'Dr' },
  { name: 'Musa', sex: 'M', title: 'Alhaji' }, { name: 'Emeka', sex: 'M', title: 'Chief' },
];
const AGE_MONTHS = [1, 2, 3, 6, 9, 12, 18, 24, 36, 48, 60, 84, 120, 180, 216, 252, 300, 360, 420, 480, 540, 660, 780, 900];
const NUMBER_WORDS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve', 13: 'thirteen', 14: 'fourteen', 15: 'fifteen', 16: 'sixteen', 17: 'seventeen', 18: 'eighteen', 19: 'nineteen', 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty', 60: 'sixty' };
const num = (rng, n) => (NUMBER_WORDS[n] && chance(rng, 0.4) ? NUMBER_WORDS[n] : String(n));

function renderAge(rng, months) {
  if (months % 12 === 0) {
    const y = months / 12;
    const unit = y === 1 ? 'year' : 'years';
    return pick(rng, [
      `${num(rng, y)} ${unit} old`,
      `aged ${num(rng, y)}`,
      `${num(rng, y)}-year-old`,
      `${num(rng, y)} ${unit}`,
    ]);
  }
  const unit = months === 1 ? 'month' : 'months';
  return pick(rng, [`${num(rng, months)} ${unit} old`, `aged ${num(rng, months)} months`]);
}

// Symptom items. `cue` is the primary cue the phrase must produce;
// `cross` lists other cues the phrase legitimately produces (used only to
// keep negation assertions honest). `expect(ctx)` returns the flag the
// rules must raise, with its engine phase ('pre' = before the ear rule,
// 'post' = after it) — or null when no flag is owed.
const F = 'F'; const M = 'M';
const ITEMS = [
  { topic: 'fever', cue: 'fever', phrases: ['fever', 'hot body', 'iba'], neg: ['no fever', 'denies fever'] },
  { topic: 'cough', cue: 'cough', phrases: ['cough', 'coughing'], neg: ['no cough'] },
  { topic: 'fast_breathing', cue: 'fast_breathing', phrases: ['breathing fast', 'fast breathing'],
    expect: (c) => (c.ageMonths != null && c.ageMonths < 60 ? { id: 'fast_breathing_u5', level: 'red', phase: 'pre' } : { id: 'fast_breathing', level: 'amber', phase: 'pre' }) },
  { topic: 'chest_indrawing', cue: 'chest_indrawing', phrases: ['chest pulling in'], expect: () => ({ id: 'chest_indrawing', level: 'red', phase: 'pre' }) },
  { topic: 'not_eating', cue: 'not_eating', phrases: ['not eating', 'not drinking', 'refusing food'], expect: () => ({ id: 'not_eating', level: 'red', phase: 'pre' }) },
  { topic: 'vomiting', cue: 'vomiting', phrases: ['vomiting'], neg: ['denies vomiting', 'no vomiting'] },
  { topic: 'vomiting_everything', cue: 'vomiting_everything', phrases: ['vomiting everything'], cross: ['vomiting'], expect: () => ({ id: 'vomiting_everything', level: 'red', phase: 'pre' }) },
  { topic: 'diarrhoea', cue: 'diarrhoea', phrases: ['diarrhoea', 'watery stool', 'running stomach'], neg: ['no diarrhoea'],
    expect: (c) => (c.durationDays != null && c.durationDays >= 14 ? { id: 'diarrhoea_long', level: 'amber', phase: 'pre' } : null) },
  { topic: 'blood_in_stool', cue: 'blood_in_stool', phrases: ['blood in the stool'], expect: () => ({ id: 'blood_in_stool', level: 'red', phase: 'pre' }) },
  { topic: 'convulsions', cue: 'convulsions', phrases: ['convulsions', 'having fits'], expect: () => ({ id: 'convulsions', level: 'red', phase: 'pre' }) },
  { topic: 'lethargic', cue: 'lethargic', phrases: ['very sleepy', 'lethargic'], expect: () => ({ id: 'lethargic', level: 'red', phase: 'pre' }) },
  { topic: 'unconscious', cue: 'unconscious', phrases: ['unconscious', 'passed out'], expect: () => ({ id: 'lethargic', level: 'red', phase: 'pre' }) },
  { topic: 'sunken_eyes', cue: 'sunken_eyes', phrases: ['sunken eyes'] },
  { topic: 'stiff_neck', cue: 'stiff_neck', phrases: ['stiff neck'] },
  { topic: 'headache', cue: 'headache', phrases: ['severe headache', 'headache'], neg: ['no headache'] },
  { topic: 'blurred_vision', cue: 'blurred_vision', phrases: ['blurred vision'] },
  { topic: 'bleeding', cue: 'bleeding', phrases: ['bleeding from the arm', 'bleeding from the leg'],
    expect: (c) => (c.pregnant ? { id: 'preg_bleeding', level: 'red', phase: 'pre' } : { id: 'bleeding_review', level: 'amber', phase: 'post' }) },
  { topic: 'baby_not_moving', cue: 'baby_not_moving', phrases: ['baby not moving'], needs: (c) => c.pregnant, expect: () => ({ id: 'preg_no_movement', level: 'red', phase: 'pre' }) },
  { topic: 'swollen_feet', cue: 'swollen_feet', phrases: ['swollen feet'], cross: ['swelling'],
    expect: (c) => (!c.pregnant ? { id: 'malnutrition', level: 'amber', phase: 'pre' } : null) },
  { topic: 'wasting', cue: 'wasting', phrases: ['weight loss', 'very thin'],
    expect: (c) => (!c.pregnant ? { id: 'malnutrition', level: 'amber', phase: 'pre' } : null) },
  { topic: 'ear_pain', cue: 'ear_pain', phrases: [{ text: 'ear pain', cross: ['pain'] }, { text: 'ear discharge', cross: [] }] },
  { topic: 'lactation', cue: 'lactation', phrases: ['milk leaking from the breasts', 'lactation'], sex: F,
    needs: (c) => c.ageMonths >= 216, expect: (c) => (!c.pregnant && !c.breastfeeding ? { id: 'lactation_review', level: 'amber', phase: 'post' } : null) },
  { topic: 'abdominal_pain', cue: 'abdominal_pain', phrases: ['stomach pain', 'belly pain'], neg: ['no stomach pain'],
    expect: (c) => (c.pregnant ? { id: 'preg_abdominal_pain', level: 'red', phase: 'post' } : { id: 'abdominal_pain', level: 'amber', phase: 'post' }) },
  { topic: 'malaria_positive', cue: 'malaria_positive', phrases: ['malaria test positive'], expect: () => ({ id: 'malaria_positive', level: 'amber', phase: 'post' }) },
  { topic: 'generally_unwell', cue: 'generally_unwell', phrases: ['feeling sick'] },
  { topic: 'rash', cue: 'rash', phrases: ['rash on the arm', 'rash all over'],
    expect: (c) => (c.durationDays != null && c.durationDays >= 7 && !c.topics.has('sores') && !c.topics.has('wound') && !c.topics.has('genital_issue') ? { id: 'rash_long', level: 'amber', phase: 'post' } : null) },
  { topic: 'bumps', cue: 'bumps', phrases: ['bumps on the leg'] },
  { topic: 'sores', cue: 'sores', phrases: ['sores on the foot'] },
  { topic: 'itching', cue: 'itching', phrases: ['itching on the back'] },
  { topic: 'swelling', cue: 'swelling', phrases: ['swelling on the ankle', 'whitlow'] },
  { topic: 'wound', cue: 'wound', phrases: ['cut on the hand', 'wound on the leg'] },
  { topic: 'genital_issue', cue: 'genital_issue',
    phrasesF: [{ text: 'rash on the genitals', cross: ['rash'] }, { text: 'sores on the genitals', cross: ['sores'] }, { text: 'itching on the private parts', cross: ['itching'] }],
    phrasesM: [{ text: 'rash on the penis', cross: ['rash'] }, { text: 'bumps on the penis', cross: ['bumps'] }, { text: 'sores on his penis', cross: ['sores'] }],
    expect: () => ({ id: 'genital_review', level: 'amber', phase: 'post' }) },
  { topic: 'genital_discharge', cue: 'genital_discharge', phrasesF: ['vaginal discharge'], phrasesM: ['discharge from the penis'],
    expect: () => ({ id: 'genital_discharge', level: 'amber', phase: 'post' }) },
  { topic: 'dysuria', cue: 'dysuria',
    phrases: [{ text: 'pain passing urine', cross: ['pain'] }, { text: 'pain when urinating', cross: ['pain'] }, { text: 'burning when passing urine', cross: [] }],
    expect: () => ({ id: 'dysuria', level: 'amber', phase: 'post' }) },
  { topic: 'blood_in_urine', cue: 'blood_in_urine', phrases: ['blood in the urine'], expect: () => ({ id: 'blood_in_urine', level: 'red', phase: 'post' }) },
  { topic: 'blood_in_mucus', cue: 'blood_in_mucus', phrases: ['blood stained mucus', 'bloody mucus'], expect: () => ({ id: 'nasal_blood', level: 'amber', phase: 'post' }) },
  { topic: 'coughing_blood', cue: 'coughing_blood', phrases: ['coughing blood', 'coughing up blood'], cross: ['cough'], expect: () => ({ id: 'coughing_blood', level: 'red', phase: 'post' }) },
  { topic: 'nosebleed', cue: 'nosebleed', phrases: ['nose bleeding'],
    expect: (c) => (c.pregnant ? { id: 'preg_bleeding', level: 'red', phase: 'pre' }
      : c.durationDays == null || c.durationDays >= 7 ? { id: 'nasal_blood', level: 'amber', phase: 'post' }
        : { id: 'bleeding_review', level: 'amber', phase: 'post' }) },
  { topic: 'missed_period', cue: 'missed_period', phrases: ['missed her period', 'her period is late', 'period has stopped'], sex: F,
    needs: (c) => c.ageMonths >= 144 && c.ageMonths <= 588,
    expect: (c) => (!c.pregnant && c.ageMonths < 600 ? { id: 'missed_period', level: 'amber', phase: 'post' } : null) },
  { topic: 'heavy_period', cue: 'heavy_period', phrases: ['heavy period', 'her period is very heavy'], sex: F,
    needs: (c) => c.ageMonths >= 144 && c.ageMonths <= 588 && !c.pregnant,
    expect: (c) => ({ id: 'heavy_period', level: (c.topics.has('dizziness') || c.topics.has('weakness')) ? 'red' : 'amber', phase: 'post' }) },
  { topic: 'heavy_period_severe', cue: 'heavy_period', phrases: ['heavy period with clots', 'soaking pads', 'flooding'], sex: F,
    needs: (c) => c.ageMonths >= 144 && c.ageMonths <= 588 && !c.pregnant, expect: () => ({ id: 'heavy_period', level: 'red', phase: 'post' }) },
  { topic: 'period_pain', cue: 'period_pain', phrases: ['period pain', 'painful period'], cross: ['pain'], sex: F,
    needs: (c) => c.ageMonths >= 144 && c.ageMonths <= 588 },
  { topic: 'sore_throat', cue: 'sore_throat', phrases: ['sore throat'] },
  { topic: 'cold', cue: 'cold', phrases: ['runny nose', 'catarrh', 'blocked nose'] },
  { topic: 'dizziness', cue: 'dizziness', phrases: ['feeling dizzy', 'dizziness'] },
  { topic: 'weakness', cue: 'weakness', phrases: ['feeling weak', 'too weak'] },
  { topic: 'yellow_eyes', cue: 'yellow_eyes', phrases: ['yellow eyes'] },
  { topic: 'snake_bite', cue: 'snake_bite', phrases: ['snake bite', 'bitten by a snake'], expect: () => ({ id: 'snake_bite', level: 'red', phase: 'post' }) },
  { topic: 'dog_bite', cue: 'dog_bite', phrases: ['dog bite', 'bitten by a dog'], expect: () => ({ id: 'dog_bite', level: 'amber', phase: 'post' }) },
  { topic: 'pain', cue: 'pain', phrases: ['pain in the leg', 'pain in the chest'] },
  // Local terms, planted as themselves — real words with their own
  // mappings, never typos.
  { topic: 'conjunctivitis', cue: 'conjunctivitis', phrases: ['apollo', 'red eye'] },
  { topic: 'haemorrhoids', cue: 'haemorrhoids', phrases: ['jedijedi', 'piles', 'pile'] },
];
const BENIGN = ['drinking well', 'sleeping well', 'playing well', 'eating well', 'smiling'];

// Same-system pairs, planted together more often than chance would —
// two findings from one system must both survive extraction.
const PAIRS = [
  ['rash', 'sores'], ['cough', 'fast_breathing'], ['fever', 'headache'],
  ['vomiting', 'diarrhoea'], ['itching', 'rash'], ['swelling', 'pain'],
  ['cough', 'cold'], ['fever', 'cough'],
];

// Number traps: numbers that are NOT the age and NOT the duration.
// Fever traps are skipped whenever the fever cue is planted or negated.
const NUMBER_TRAPS = [
  { text: 'temperature 39', feverTrap: true }, { text: 'temp 38.5', feverTrap: true },
  { text: 'weighs 12 kg' }, { text: 'weight 65kg' }, { text: '500mg paracetamol' },
  { text: 'two tablets' }, { text: 'mother of 3' }, { text: 'para 3' },
  { text: 'gravida 2' }, { text: 'has 4 children' }, { text: 'used 6 pads' },
  { text: 'paid 2000 naira' },
];
// Obstetric traps: how long the pregnancy has run — never an age.
const OBSTETRIC_TRAPS = ['6 months pregnant', '3 months pregnant', 'pregnant 6 months', 'pregnant three months'];
// Narrative filler: the arrival story. Never a symptom; it may count as
// understood or land in unmapped, but it must never suppress a real flag
// or corrupt the name, age or duration.
const FILLER_CLAUSES = [
  'brought the baby', 'came with her mother', 'came with her father',
  'was sent by the school', 'lives in the village', 'brought by her mother',
];
// Dictation wrong words: same-sound substitutions a speech engine
// produces. They are NOT typos of the lexicon — the fuzzy pass must
// refuse them, the word must land in unmapped and the amber must fire.
const WRONG_WORDS = [
  { cue: 'vomiting', from: ['vomiting'], word: 'committing' },
  { cue: 'cough', from: ['cough', 'coughing'], word: 'coffin' },
  { cue: 'fever', from: ['fever'], word: 'fiva' },
];
// Topics whose later explicit negation can govern the whole note.
const LATE_NEG_TOPICS = ['fever', 'vomiting', 'diarrhoea', 'headache', 'cough', 'abdominal_pain'];
// The token a typo mutation may strike, per cue. Only unambiguous
// mutations are planted: the generator validates each candidate with
// the parser's own fuzzyCueForWord before using it.
const MUTATE_TOKENS = {
  fever: ['fever'], cough: ['cough', 'coughing'], vomiting: ['vomiting'],
  diarrhoea: ['diarrhoea'], headache: ['headache'], rash: ['rash'],
  itching: ['itching'], swelling: ['swelling'], convulsions: ['convulsions'],
  unconscious: ['unconscious'], lethargic: ['lethargic'],
  dizziness: ['dizzy', 'dizziness'], weakness: ['weak'], cold: ['catarrh'],
  yellow_eyes: ['yellow'], sore_throat: ['throat'],
};

function mutateWord(rng, word, cue) {
  for (let tries = 0; tries < 10; tries++) {
    const op = pick(rng, ['del', 'dup', 'swap', 'sub']);
    const i = Math.floor(rng() * word.length);
    let cand = null;
    if (op === 'del' && word.length > 3) cand = word.slice(0, i) + word.slice(i + 1);
    else if (op === 'dup') cand = word.slice(0, i) + word[i] + word.slice(i);
    else if (op === 'swap' && i < word.length - 1) cand = word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2);
    else if (op === 'sub') {
      const r = 'abcdefghijklmnopqrstuvwxyz'[Math.floor(rng() * 26)];
      if (r !== word[i]) cand = word.slice(0, i) + r + word.slice(i + 1);
    }
    if (cand && cand !== word && fuzzyCueForWord(cand) === cue) return cand;
  }
  return null;
}

// Combination flags the generator can predict from co-planted cues.
const COMBOS = [
  { when: (c) => c.cues.has('fever') && c.ageMonths != null && c.ageMonths < 2, flag: { id: 'fever_infant', level: 'red', phase: 'pre' } },
  { when: (c) => c.cues.has('fever') && (c.cues.has('stiff_neck') || (c.cues.has('rash') && c.cues.has('headache'))), flag: { id: 'fever_neck', level: 'red', phase: 'pre' } },
  { when: (c) => c.cues.has('sunken_eyes') && c.cues.has('diarrhoea'), flag: { id: 'dehydration', level: 'red', phase: 'pre' } },
  { when: (c) => c.pregnant && c.cues.has('headache') && (c.cues.has('blurred_vision') || c.cues.has('swollen_feet')), flag: { id: 'preg_preeclampsia', level: 'red', phase: 'pre' } },
];

const DURATIONS = [
  () => null,
  (rng) => { const n = 1 + Math.floor(rng() * 10); const u = pick(rng, ['hours', 'days', 'weeks', 'months']); return { days: n * { hours: 1 / 24, days: 1, weeks: 7, months: 30 }[u], phrase: `for ${num(rng, n)} ${u}`, attach: true, standalone: true }; },
  (rng) => { const n = 1 + Math.floor(rng() * 6); const u = pick(rng, ['days', 'weeks', 'months']); return { days: n * { days: 1, weeks: 7, months: 30 }[u], phrase: `${num(rng, n)} ${u} now`, attach: true, standalone: false }; },
  () => ({ days: 1, phrase: 'since yesterday', attach: true, standalone: true }),
  () => ({ days: 7, phrase: 'since last week', attach: true, standalone: true }),
  () => ({ days: 30, phrase: 'since last month', attach: true, standalone: true }),
  () => ({ days: 0, phrase: 'since this morning', attach: true, standalone: true }),
  () => ({ days: 1, phrase: 'since last night', attach: true, standalone: true }),
  () => ({ days: 1, phrase: 'started yesterday', attach: true, standalone: false }),
  () => ({ days: 7, phrase: 'started last week', attach: true, standalone: false }),
  (rng) => { const n = 1 + Math.floor(rng() * 6); const u = pick(rng, ['days', 'hours']); return { days: n * { days: 1, hours: 1 / 24 }[u], phrase: `${num(rng, n)} ${u} ago`, attach: true, standalone: false }; },
];

// Phrases normalise to { text, cross } — cross lists the OTHER cues this
// exact phrase produces (phrase-specific: "sores on his penis" yields
// sores, not rash; "ear discharge" yields no generic pain).
function phrasesFor(item, sex) {
  const raw = (sex === F && item.phrasesF) || (sex === M && item.phrasesM) || item.phrases || [];
  return raw.map((p) => (typeof p === 'string' ? { text: p, cross: item.cross || [] } : p));
}

export function generateCase(rng) {
  const person = pick(rng, NAMES);
  const sex = person.sex;
  const ageMonths = pick(rng, AGE_MONTHS);
  // The person's true age decides eligibility; only a STATED age can drive
  // the parser's age-dependent rules, so expectations use the stated age.
  const ageStated = chance(rng, 0.95);
  const ctx = { sex, ageMonths, pregnant: false, breastfeeding: false, topics: new Set(), cues: new Set(), durationDays: null };

  // State (one of none / pregnant / not pregnant / breastfeeding / period).
  // A pregnancy stated and then explicitly negated later is governed by
  // the later negation: ctx.pregnant stays false and the negation is
  // pinned as the note's last clause.
  let stateClause = null;
  let pinnedLast = null;
  const stateRoll = rng();
  if (sex === F && ageMonths >= 180 && ageMonths <= 588 && stateRoll < 0.22) {
    stateClause = pick(rng, ['pregnant', 'she is pregnant']);
    if (chance(rng, 0.25)) {
      pinnedLast = 'not pregnant';
    } else {
      ctx.pregnant = true;
    }
  } else if (sex === F && stateRoll < 0.34) {
    stateClause = 'not pregnant';
  } else if (sex === F && ageMonths >= 216 && ageMonths <= 540 && stateRoll < 0.46) {
    ctx.breastfeeding = true; stateClause = pick(rng, ['breastfeeding', 'she is breastfeeding']);
  } else if (sex === F && ageMonths >= 144 && ageMonths <= 588 && stateRoll < 0.58) {
    stateClause = pick(rng, ['on her period', 'period is currently ongoing', 'currently menstruating']);
    ctx.cues.add('period_ongoing'); ctx.topics.add('period_ongoing');
  }

  // Symptoms: 0–4 distinct topics, eligibility-filtered, with a
  // same-system pair planted together more often than chance.
  const want = pick(rng, [0, 1, 1, 1, 2, 2, 2, 3, 3, 4]);
  const planted = [];
  const used = new Set();
  const tryPlant = (item) => {
    if (used.has(item.topic) || (item.sex && item.sex !== sex)) return false;
    if (item.needs && !item.needs(ctx)) return false;
    // heavy period and its severe form share a cue — one or the other.
    if (item.cue === 'heavy_period' && planted.some((p) => p.item.cue === 'heavy_period')) return false;
    used.add(item.topic);
    const chosen = pick(rng, phrasesFor(item, sex));
    const entry = { item, phrase: chosen.text, cross: chosen.cross || [], exclude: false, mutated: false };
    planted.push(entry);
    ctx.topics.add(item.topic); ctx.cues.add(item.cue);
    for (const x of entry.cross) ctx.cues.add(x);
    return true;
  };
  for (let tries = 0; tries < 24 && planted.length < want; tries++) {
    const item = pick(rng, ITEMS);
    if (!tryPlant(item)) continue;
    if (planted.length < want && chance(rng, 0.3)) {
      const pair = PAIRS.find(([a, b]) => a === item.topic || b === item.topic);
      if (pair) {
        const partner = ITEMS.find((i) => i.topic === (pair[0] === item.topic ? pair[1] : pair[0]));
        if (partner) tryPlant(partner);
      }
    }
  }

  // One negation from a negatable topic not already used, whose cue no
  // planted phrase produces.
  const negated = [];
  if (chance(rng, 0.28)) {
    const candidates = ITEMS.filter((i) => i.neg && !used.has(i.topic) && (!i.sex || i.sex === sex)
      && !planted.some((p) => p.item.cue === i.cue || (p.cross || []).includes(i.cue)));
    if (candidates.length) {
      const item = pick(rng, candidates);
      negated.push({ item, phrase: pick(rng, item.neg) });
      used.add(item.topic);
    }
  }

  // --- Adjustments: wrong words, later negations, typo mutations -------
  // Each touches at most one planted entry, never the same entry twice,
  // and updates the ground truth (ctx) BEFORE flags are predicted.
  let wrongWord = null;
  if (chance(rng, 0.12)) {
    // The wrong word must be the ONLY source of its cue in the note:
    // if another planted item produces the same cue (directly or via
    // cross, e.g. "coughing up blood" beside a "coffin" plant), the cue
    // is legitimately recorded and the absence assertion would be the
    // generator's own bug.
    const cands = planted.filter((p) => !p.exclude
      && WRONG_WORDS.some((w) => w.cue === p.item.cue && w.from.includes(p.phrase))
      && !planted.some((o) => o !== p && (o.item.cue === p.item.cue || (o.cross || []).includes(p.item.cue))));
    if (cands.length) {
      const entry = pick(rng, cands);
      const w = WRONG_WORDS.find((x) => x.cue === entry.item.cue && x.from.includes(entry.phrase));
      entry.phrase = w.word;
      entry.exclude = true;
      wrongWord = { word: w.word, cue: w.cue };
      ctx.topics.delete(entry.item.topic); ctx.cues.delete(entry.item.cue);
    }
  }
  if (!pinnedLast && chance(rng, 0.12)) {
    const cands = planted.filter((p) => !p.exclude && !p.mutated
      && LATE_NEG_TOPICS.includes(p.item.topic) && p.item.neg
      && !planted.some((o) => o !== p && (o.item.cue === p.item.cue || (o.cross || []).includes(p.item.cue))));
    if (cands.length) {
      const entry = pick(rng, cands);
      entry.exclude = true;
      entry.lateNeg = true;
      pinnedLast = pick(rng, entry.item.neg);
      ctx.topics.delete(entry.item.topic); ctx.cues.delete(entry.item.cue);
      negated.push({ item: entry.item, phrase: null }); // absence asserted via negatedCues
    }
  }
  if (chance(rng, 0.35)) {
    const cands = planted.filter((p) => !p.exclude
      && (MUTATE_TOKENS[p.item.cue] || []).some((t) => new RegExp(`\\b${t}\\b`).test(p.phrase)));
    if (cands.length) {
      const entry = pick(rng, cands);
      const token = (MUTATE_TOKENS[entry.item.cue] || []).find((t) => new RegExp(`\\b${t}\\b`).test(entry.phrase));
      const mutated = token && mutateWord(rng, token, entry.item.cue);
      if (mutated) {
        entry.phrase = entry.phrase.replace(new RegExp(`\\b${token}\\b`), mutated);
        entry.mutated = true;
      }
    }
  }

  const benign = chance(rng, 0.3) ? pick(rng, BENIGN) : null;

  // Duration: planted at most once.
  let duration = null;
  if (chance(rng, 0.62)) {
    for (let tries = 0; tries < 6 && !duration; tries++) {
      const d = pick(rng, DURATIONS)(rng);
      if (!d) break;
      if (!d.attach && !d.standalone) continue;
      if (planted.length === 0 && !benign && !d.standalone) continue;
      duration = d;
    }
  }
  ctx.durationDays = duration ? duration.days : null;

  // Expected flags: per-item, combos, then the engine's suppression rules.
  const expected = [];
  const ctxFull = { ...ctx, durationDays: ctx.durationDays, ageMonths: ageStated ? ageMonths : null };
  for (const entry of planted) {
    if (entry.exclude) continue;
    if (entry.item.expect) { const e = entry.item.expect(ctxFull); if (e) expected.push(e); }
  }
  for (const combo of COMBOS) if (combo.when(ctxFull)) expected.push(combo.flag);
  // Fever 3+ days with no red already standing (the engine checks this
  // inside the fever section, before the ear rule — so it suppresses ear).
  const FEVER_SECTION_REDS = ['convulsions', 'lethargic', 'vomiting_everything', 'not_eating', 'dehydration', 'chest_indrawing', 'fast_breathing_u5', 'fever_infant', 'fever_neck'];
  if (ctx.topics.has('fever') && ctx.durationDays != null && ctx.durationDays >= 3
    && !expected.some((e) => e.level === 'red' && FEVER_SECTION_REDS.includes(e.id))) {
    expected.push({ id: 'fever_long', level: 'amber', phase: 'pre' });
  }
  const dropExp = (id) => { for (let i = expected.length - 1; i >= 0; i--) if (expected[i].id === id) expected.splice(i, 1); };
  if (ctx.topics.has('vomiting_everything')) dropExp('not_eating');
  if (ctx.topics.has('blood_in_stool')) dropExp('diarrhoea_long');
  if (ctx.topics.has('chest_indrawing')) dropExp('fast_breathing_u5'), dropExp('fast_breathing');
  if (ctx.topics.has('snake_bite')) dropExp('dog_bite');
  // The generic bleeding rule stands down when a specific blood flag fired
  // (chest or mucus always; nosebleed only when its own amber fires).
  if (ctx.topics.has('coughing_blood') || ctx.topics.has('blood_in_mucus')
    || ctx.topics.has('blood_in_stool') || ctx.topics.has('blood_in_urine')
    || (ctx.topics.has('nosebleed') && (ctx.durationDays == null || ctx.durationDays >= 7))) {
    dropExp('bleeding_review');
  }
  // Ear rule fires on its own merits whenever ear pain/discharge is
  // present (aligned with the engine, 30 Nov build 8 fix round).
  if (ctx.topics.has('ear_pain')) {
    expected.push({ id: 'ear', level: 'amber', phase: 'post' });
  }
  // Skin rule fires on its own merits whenever sores/wound are
  // present (aligned with the engine, 30 Nov build 8 fix round).
  if (ctx.topics.has('sores') || ctx.topics.has('wound')) {
    expected.push({ id: 'skin_sores', level: 'amber', phase: 'post' });
  }
  // A dictation wrong word always owes the not-understood amber.
  if (wrongWord) expected.push({ id: 'not_understood', level: 'amber', phase: 'post' });
  const expectedFlags = [...new Map(expected.map((e) => [e.id, e])).values()];

  // Extra clauses: number traps, obstetric traps, narrative filler.
  // Traps and filler relax the unmapped invariant for this case only —
  // their own invariants (age/duration integrity, no flag suppression)
  // are still asserted in full.
  const extraClauses = [];
  let allowUnmapped = false;
  if (chance(rng, 0.3)) {
    const feverBlocked = ctx.topics.has('fever') || negated.some((n) => n.item.topic === 'fever')
      || planted.some((p) => p.exclude && p.item.topic === 'fever');
    const traps = NUMBER_TRAPS.filter((t) => !t.feverTrap || !feverBlocked);
    extraClauses.push(pick(rng, traps).text);
    allowUnmapped = true;
  }
  if (ctx.pregnant && chance(rng, 0.3)) {
    extraClauses.push(pick(rng, OBSTETRIC_TRAPS));
  }
  if (chance(rng, 0.3)) {
    extraClauses.push(pick(rng, FILLER_CLAUSES));
    if (chance(rng, 0.3)) extraClauses.push(pick(rng, FILLER_CLAUSES));
    allowUnmapped = true;
  }

  // Compose the note.
  const style = pick(rng, ['comma', 'comma', 'comma', 'period', 'runon']);
  const clauses = [];
  let name = null; let nameClause = null; let pinnedFirst = null;
  if (chance(rng, 0.88)) {
    name = person.name;
    const forms = person.title ? ['title', 'name-is', 'leading'] : ['leading', 'name-is', 'called'];
    let form = pick(rng, forms);
    // A run-on note has no comma or full stop after a leading name, and
    // the parser's leading-name form needs one — use a cued form there.
    if (style === 'runon' && form === 'leading') form = 'name-is';
    if (form === 'leading') pinnedFirst = person.name;
    else if (form === 'title') nameClause = `${person.title} ${person.name}`;
    else if (form === 'called') nameClause = `called ${person.name}`;
    else nameClause = `name is ${person.name}`;
  }
  const ageClause = ageStated ? renderAge(rng, ageMonths) : null;
  const symptomClauses = planted.map((p) => p.phrase);
  if (duration && symptomClauses.length) {
    const i = Math.floor(rng() * symptomClauses.length);
    symptomClauses[i] = `${symptomClauses[i]} ${duration.phrase}`;
  } else if (duration && benign) {
    // attached to the benign clause below
  } else if (duration && duration.standalone) {
    clauses.push(duration.phrase);
  }
  if (nameClause) clauses.push(nameClause);
  if (ageClause) clauses.push(ageClause);
  if (ageClause && chance(rng, 0.15)) clauses.push(ageClause); // stated twice, identically
  if (stateClause) clauses.push(stateClause);
  clauses.push(...symptomClauses);
  clauses.push(...extraClauses);
  if (benign) clauses.push(duration && symptomClauses.length === 0 ? `${benign} ${duration.phrase}` : benign);
  for (const n of negated) if (n.phrase) clauses.push(n.phrase);
  // Shuffle (Fisher–Yates), pinned leading name stays first.
  for (let i = clauses.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [clauses[i], clauses[j]] = [clauses[j], clauses[i]];
  }
  if (pinnedFirst && clauses.length === 0) {
    // A note that would be only a bare name is no dictation case at all —
    // the name forms all need following structure. Drop it.
    pinnedFirst = null; name = null;
  }
  if (pinnedFirst) clauses.unshift(pinnedFirst);
  // Noise: one clause shouted in capitals.
  if (clauses.length > 1 && chance(rng, 0.12)) {
    const i = Math.floor(rng() * clauses.length);
    clauses[i] = clauses[i].toUpperCase();
  }
  let note;
  if (style === 'period') {
    note = clauses.map((c, i) => (i === 0 ? c : c.charAt(0).toUpperCase() + c.slice(1))).join('. ');
  } else if (style === 'runon') {
    note = clauses.join(' ');
  } else {
    note = clauses.join(chance(rng, 0.2) ? ',  ' : ', ');
    // Occasionally split into two sentences; the clause after a full
    // stop is capitalised, as dictation would render it.
    const minSplit = pinnedFirst ? 2 : 1;
    if (clauses.length > minSplit + 1 && chance(rng, 0.2)) {
      const at = minSplit + Math.floor(rng() * (clauses.length - minSplit));
      const head = clauses.slice(0, at).join(', ');
      const tail = clauses.slice(at);
      tail[0] = tail[0].charAt(0).toUpperCase() + tail[0].slice(1);
      note = `${head}. ${tail.join(', ')}`;
    }
  }
  // A later negation must stay later — it is pinned after everything.
  if (pinnedLast) note += `, ${pinnedLast}`;
  // Noise: the whole note shouted.
  if (chance(rng, 0.05)) note = note.toUpperCase();

  // A wrong word that lands, fully shouted, in the first clause of a
  // note with NO planted name sits in the leading-name slot: "COFFIN,
  // HAS 4 CHILDREN, ..." A reader cannot tell that from a shouted
  // name — the two configurations are genuinely indistinguishable —
  // so the assertion for this one configuration is that the word is
  // RECORDED (as the name the parser took it for), never that it
  // vanishes. Every other wrong-word placement keeps the full
  // unmapped + amber assertions.
  let wrongWordAsName = false;
  if (wrongWord && !name) {
    const firstClause = note.split(/[,;.]/)[0].trim();
    if (firstClause === wrongWord.word.toUpperCase()) wrongWordAsName = true;
  }

  return {
    note,
    planted: {
      name,
      ageMonths: ageClause ? ageMonths : null,
      pregnant: ctx.pregnant,
      breastfeeding: ctx.breastfeeding,
      durationDays: duration ? duration.days : null,
      cues: [...planted.filter((p) => !p.exclude).map((p) => p.item.cue), ...(ctx.topics.has('period_ongoing') ? ['period_ongoing'] : [])],
      negatedCues: [...negated.map((n) => n.item.cue), ...planted.filter((p) => p.lateNeg).map((p) => p.item.cue)],
      expectedFlags: wrongWordAsName
        ? expectedFlags.filter((e) => e.id !== 'not_understood')
        : expectedFlags,
      allowUnmapped,
      wrongWord,
      wrongWordAsName,
    },
  };
}

export function checkCase(testCase) {
  const failures = [];
  const fail = (cls, detail) => failures.push({ class: cls, note: testCase.note, detail });
  const s = parseVisitNote(testCase.note);
  const flags = evaluateDangerSigns(s);
  const p = testCase.planted;

  if (p.ageMonths == null) {
    if (s.ageMonths != null) fail('age-unexpected', `no age planted, parser read ${s.ageMonths} months`);
  } else if (s.ageMonths !== p.ageMonths) {
    fail('age', `planted ${p.ageMonths} months, parser read ${s.ageMonths}`);
  }
  if (p.durationDays == null) {
    if (s.durationDays != null) fail('duration-unexpected', `no duration planted, parser read ${s.durationDays} days`);
  } else if (s.durationDays == null || Math.abs(s.durationDays - p.durationDays) > 1e-9) {
    fail('duration', `planted ${p.durationDays} days, parser read ${s.durationDays}`);
  }
  if (s.pregnant !== p.pregnant) fail('state', `pregnant planted ${p.pregnant}, parser read ${s.pregnant}`);
  if (s.breastfeeding !== p.breastfeeding) fail('state', `breastfeeding planted ${p.breastfeeding}, parser read ${s.breastfeeding}`);
  for (const cue of p.cues) {
    if (!s.symptomIds.includes(cue)) fail('cue-missed', `planted cue ${cue} not recorded (got: ${s.symptomIds.join(',') || 'none'})`);
  }
  for (const cue of p.negatedCues) {
    if (s.symptomIds.includes(cue)) fail('cue-negated-present', `negated cue ${cue} was recorded`);
  }
  if (p.name != null && s.patientName !== p.name) fail('name', `planted name ${p.name}, parser read ${s.patientName}`);
  if (p.wrongWord) {
    if (s.symptomIds.includes(p.wrongWord.cue)) {
      fail('wrong-word-guessed', `dictation wrong word "${p.wrongWord.word}" was guessed into ${p.wrongWord.cue}`);
    }
    if (p.wrongWordAsName) {
      // Leading-name slot of a nameless, shouted note: the word must
      // at least be recorded — as the name the parser took it for.
      if ((s.patientName || '').toLowerCase() !== p.wrongWord.word) {
        fail('wrong-word-dropped', `wrong word "${p.wrongWord.word}" in the leading-name slot was not recorded at all (name read: ${s.patientName})`);
      }
    } else if (!s.unmapped.join(' ').includes(p.wrongWord.word)) {
      fail('wrong-word-dropped', `wrong word "${p.wrongWord.word}" did not land in unmapped (${JSON.stringify(s.unmapped)})`);
    }
    if (!p.wrongWordAsName && !flags.some((f) => f.id === 'not_understood' && f.level === 'amber')) {
      fail('wrong-word-no-amber', `wrong word "${p.wrongWord.word}" raised no not-understood amber`);
    }
  } else if (!p.allowUnmapped && s.unmapped.length) {
    fail('unmapped', `unmapped content: ${JSON.stringify(s.unmapped)}`);
  }
  for (const e of p.expectedFlags) {
    if (!flags.some((f) => f.id === e.id && f.level === e.level)) {
      fail('flag-missing', `expected ${e.level}:${e.id}, got ${flags.map((f) => `${f.level}:${f.id}`).join(', ') || 'no flags'}`);
    }
  }
  if (p.expectedFlags.length && flags.length === 0) fail('false-all-clear', 'expected flags, parser+rules produced none');
  return failures;
}

export function runFuzzBattery({ seed = 1, count = 1000 } = {}) {
  const rng = mulberry32(seed);
  const failures = [];
  const byClass = {};
  for (let i = 0; i < count; i++) {
    const testCase = generateCase(rng);
    for (const f of checkCase(testCase)) {
      byClass[f.class] = (byClass[f.class] || 0) + 1;
      if (failures.length < 500) failures.push(f);
    }
  }
  return { total: count, failureCount: Object.values(byClass).reduce((a, b) => a + b, 0), byClass, failures };
}

// CLI: node test/fuzz-battery.mjs --count 200000 --seed 42
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
  const count = opt('--count', 10000);
  const seed = opt('--seed', 42);
  const started = Date.now();
  const r = runFuzzBattery({ seed, count });
  const ms = Date.now() - started;
  console.log(`Fuzz battery: ${count} cases, seed ${seed}, ${ms} ms (${(ms / count).toFixed(3)} ms/case)`);
  console.log(`Invariant failures: ${r.failureCount}`);
  for (const [cls, n] of Object.entries(r.byClass).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${cls}: ${n}`);
    for (const ex of r.failures.filter((f) => f.class === cls).slice(0, 3)) {
      console.log(`    e.g. "${ex.note}" — ${ex.detail}`);
    }
  }
  process.exit(r.failureCount ? 1 : 0);
}
