// Lafiya — on-device visit-note structuring engine (deterministic).
//
// This module is pure logic: no DOM, no network, no model calls. It turns a
// spoken or typed visit note ("Amina, two years, fever since yesterday, not
// eating, breathing fast") into a structured visit record. It is the
// guaranteed-offline structuring path: it runs identically in a village
// compound with zero signal, which is exactly where Lafiya is used.
//
// REBUILD NOTE (30 Nov 2026): the first version of this parser was fitted to
// the demo script — it read the FIRST "N years" it met as the age (so a
// duration like "for two weeks" became the age of a 5-year-old), and its
// symptom vocabulary covered only the demo illnesses (so a genital rash was
// recorded as nothing and the app printed the all-clear). This version is
// built differently:
//   - extraction is ORDER-INDEPENDENT and span-based: duration phrases are
//     found and masked out before age is read, so the two can never be
//     confused, wherever they appear in the note;
//   - the symptom lexicon is grouped by body system and uses the plain
//     words a CHEW actually says, with the body location recorded;
//   - anything health-like that cannot be mapped is reported back as
//     `unmapped` — the caller must never treat an unmapped note as an
//     all-clear (see the fail-safe rule in danger-signs.js).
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

// ---------------------------------------------------------------------------
// Symptom lexicon, grouped by body system. Each cue: stable id, display
// label, regex patterns in the plain words a CHEW would say. `located: true`
// means a body location found near the match is recorded with the symptom.
// ---------------------------------------------------------------------------
export const SYMPTOM_CUES = [
  // --- General / IMCI danger-sign set (original cues, kept stable) ---
  { id: 'fever', label: 'Fever', patterns: [/\bfever\b/, /\bhot body\b/, /\bhigh temperature\b/, /\btemperature\b/] },
  { id: 'cough', label: 'Cough', patterns: [/\bcough/] },
  { id: 'fast_breathing', label: 'Fast breathing', patterns: [/breathing (fast|quickly|rapidly)/, /\bfast breathing\b/, /\bbreathless\b/, /\bpanting\b/, /\bshort of breath\b/, /\bdifficulty breathing\b/, /\btrouble breathing\b/] },
  { id: 'chest_indrawing', label: 'Chest indrawing', patterns: [/chest (pulling|drawing|sucking) in/, /\bindrawing\b/, /\bribs showing\b/] },
  { id: 'not_eating', label: 'Not eating / not drinking', patterns: [/not eating/, /won'?t eat/, /refus\w+ (food|to eat|feeds?)/, /not drinking/, /won'?t drink/, /not breastfeeding/, /can'?t (eat|drink|breastfeed)/, /unable to (eat|drink)/, /no appetite/, /lost (her |his )?appetite/] },
  { id: 'vomiting', label: 'Vomiting', patterns: [/\bvomit/] },
  { id: 'vomiting_everything', label: 'Vomits everything', patterns: [/vomit\w* everything/, /vomit\w* all/, /can'?t keep (anything|food|fluids?) down/] },
  { id: 'diarrhoea', label: 'Diarrhoea', patterns: [/diarrh/, /\bwatery stool/, /\bfrequent stool/, /\bloose stool/, /\brunny stool/] },
  { id: 'blood_in_stool', label: 'Blood in stool', patterns: [/blood\w* in (the )?stool/, /\bbloody stool/, /\bblood in (her|his|the) poo/] },
  { id: 'convulsions', label: 'Convulsions / fits', patterns: [/convuls/, /\bfits?\b/, /\bjerking\b/, /\bseizure/] },
  { id: 'lethargic', label: 'Lethargic / very sleepy', patterns: [/letharg/, /very sleepy/, /won'?t wake/, /hard to wake/, /\bfloppy\b/, /not responding/, /\bdrowsy\b/, /\bweak and sleepy\b/] },
  { id: 'unconscious', label: 'Unconscious', patterns: [/unconscious/, /\bpassed out\b/, /\bcoma\b/, /\bfainted\b/] },
  { id: 'sunken_eyes', label: 'Sunken eyes', patterns: [/sunken eyes/] },
  { id: 'stiff_neck', label: 'Stiff neck', patterns: [/stiff neck/, /neck (is )?stiff/] },
  { id: 'headache', label: 'Severe headache', patterns: [/(severe|bad|worst) headache/, /\bheadache\b/, /\bhead (pain|ache)/] },
  { id: 'blurred_vision', label: 'Blurred vision', patterns: [/blurred vision/, /can'?t see (well|clearly)/, /\bvision (is )?(blurred|bad)/] },
  { id: 'bleeding', label: 'Bleeding', patterns: [/\bbleeding\b/, /\blosing blood\b/, /\bblood (coming|flowing|oozing)/], located: true },
  { id: 'baby_not_moving', label: 'Baby not moving (pregnancy)', patterns: [/baby (is )?not moving/, /baby stopped moving/, /no (fetal|baby) movement/, /reduced (fetal|baby) movement/] },
  { id: 'swollen_feet', label: 'Swollen feet / face', patterns: [/swollen (feet|face|hands|ankles)/, /\boedema\b/, /\bedema\b/] },
  { id: 'wasting', label: 'Visible wasting', patterns: [/\bwasting\b/, /very thin/, /\bmalnourished\b/, /\bunderweight\b/, /\bweight loss\b/] },
  { id: 'ear_pain', label: 'Ear pain / discharge', patterns: [/ear (pain|ache|discharge)/, /pus from (the )?ear/, /\bearache\b/] },
  { id: 'lactation', label: 'Milk discharge (lactation)', patterns: [/\blactat\w*/, /\bgalactorrh/, /milk (discharge|leaking|leaks|coming|flowing)/, /(milk|discharge) from (the |her )?breasts?/, /breasts? (are |is )?(leaking|dripping)/, /\bnipple discharge\b/] },
  { id: 'abdominal_pain', label: 'Abdominal pain', patterns: [/(stomach|abdominal|belly|tummy) (pain|ache)/, /\btummy pain\b/] },
  { id: 'malaria_positive', label: 'Malaria test positive', patterns: [/malaria test (is )?positive/, /\brdt (is )?positive/, /\bmp (is )?positive/, /\bpositive malaria\b/] },
  { id: 'generally_unwell', label: 'Generally unwell', patterns: [/\bfeeling (sick|ill|unwell|bad)\b/, /\bis (sick|ill|unwell)\b/, /\bbeen (sick|ill|unwell)\b/, /\bsick\b/, /\bunwell\b/] },

  // --- Skin ---
  { id: 'rash', label: 'Rash', patterns: [/\brash\b/, /\brashes\b/], located: true },
  { id: 'bumps', label: 'Bumps / lumps', patterns: [/\bbumps?\b/, /\blumps?\b/, /\bspots?\b/, /\bpimples?\b/, /\bboils?\b/], located: true },
  { id: 'sores', label: 'Sores / ulcers', patterns: [/\bsores?\b(?! throat)/, /\bulcers?\b/], located: true },
  { id: 'itching', label: 'Itching', patterns: [/\bitch\w*/, /\bscratching\b/], located: true },
  { id: 'swelling', label: 'Swelling', patterns: [/\bswelling\b/, /\bswollen\b/], located: true },
  { id: 'wound', label: 'Wound / injury', patterns: [/\bwounds?\b/, /\bcuts?\b/, /\binjur\w*/, /\bburns?\b/, /\bscrape\b/], located: true },

  // --- Genital / urinary ---
  { id: 'genital_issue', label: 'Genital rash / sores', patterns: [
    /(rash|bumps?|sores?|spots?|itching|swelling|redness|lumps?|ulcers?)[^,;.]{0,24}(penis|vagina|genitals?|private parts?|groin|scrotum|vulva)/,
    /(penis|vagina|genitals?|private parts?|groin|scrotum|vulva)[^,;.]{0,24}(rash|bumps?|sores?|spots?|itching|swelling|red|pain|ulcers?)/,
    /\bgenital (rash|sores?|ulcers?|warts?)\b/,
  ] },
  { id: 'genital_discharge', label: 'Genital discharge', patterns: [/(vaginal|penile|urethral) discharge/, /discharge from (the )?(penis|vagina|private parts?)/, /\bwhite discharge\b/] },
  { id: 'dysuria', label: 'Pain passing urine', patterns: [/pain(ful)? (passing|when passing) urine/, /pain (when|while) (urinating|peeing)/, /burning (when|while) (urinating|passing urine|peeing)/, /difficult(y)? (passing urine|urinating)/, /can'?t (pass urine|urinate|pee)/, /\bdysuria\b/] },
  { id: 'blood_in_urine', label: 'Blood in urine', patterns: [/blood\w* in (the )?urine/, /\bbloody urine\b/, /red urine/, /dark urine/] },

  // --- Blood in discharge ---
  // Blood in what comes out of the body is a first-class finding, never an
  // unknown word. Where it comes from decides how urgent it is, so nasal
  // mucus, phlegm from the chest and nose bleeding are separate cues.
  { id: 'blood_in_mucus', label: 'Blood-stained mucus', patterns: [/blood[\s-]?stained mucus/, /\bbloody mucus\b/, /blood\w* in (the |her |his )?mucus/, /mucus (mixed )?with blood/], located: true },
  { id: 'coughing_blood', label: 'Coughing up blood', patterns: [/cough\w* (up )?blood/, /bringing up blood/, /spitting (up )?blood/, /blood[\s-]?stained (phlegm|sputum|spit)/, /\bbloody (phlegm|sputum|spit)\b/, /blood\w* in (the |her |his )?(phlegm|sputum)/] },
  { id: 'nosebleed', label: 'Nose bleeding', patterns: [/\bnose ?bleed\w*/, /bleeding (from|in) (the |her |his )?nose/, /blood (coming |flowing )?from (the |her |his )?nose/, /nose (is |keeps )?bleeding/] },

  // --- Menstruation ---
  // "Period" means menstruation, and its STATE matters: ongoing is normal
  // and must never read as a problem by itself; missed, stopped and very
  // heavy are findings with their own rules in danger-signs.js.
  { id: 'period_ongoing', label: 'Period ongoing (menstruation)', patterns: [/period (is )?(currently )?ongoing/, /\bon (her |the )?period\b/, /\bmenstruating\b/, /seeing (her )?period/, /\bmenses\b/] },
  { id: 'missed_period', label: 'Missed period', patterns: [/missed (her |a )?period/, /missed (her )?menses/, /period (is )?(late|overdue|missing)/, /\blate period\b/, /no period (for|since|in)\b/, /period (has )?(stopped|stop)\b/, /hasn'?t seen (her )?period/, /not seen (her )?period/, /skipped (her )?period/, /\bamenorrho?ea\b/] },
  { id: 'heavy_period', label: 'Heavy period bleeding', patterns: [/heavy period/, /period (is )?(very )?heavy/, /heavy menstrual/, /soaking (through )?(many |several |her )?pads?/, /changing pads? (every|hourly)/, /\bflooding\b/, /clots? (in|with|during) (the |her )?period/, /period (with|has) clots?/, /\bmenorrhagia\b/] },
  { id: 'period_pain', label: 'Painful period', patterns: [/painful period/, /period pain/, /period cramps?/, /menstrual (pain|cramps?)/, /cramps? (during|with|from) (her )?period/] },

  // --- Pain anywhere (location recorded) ---
  { id: 'pain', label: 'Pain', patterns: [/\bpain\b/, /\bpainful\b/, /\bache\b/, /\bhurting\b/, /\bhurt\b/], located: true },

  // --- Throat / chest / senses ---
  { id: 'sore_throat', label: 'Sore throat', patterns: [/sore throat/, /throat (pain|hurts)/] },
  { id: 'cold', label: 'Cold / catarrh', patterns: [/runny nose/, /\bcatarrh\b/, /\bsneezing\b/, /blocked nose/] },
  { id: 'dizziness', label: 'Dizziness', patterns: [/\bdizz\w*/, /\bfeeling faint\b/, /\blight[ -]?headed\b/] },
  { id: 'weakness', label: 'Weakness', patterns: [/\bweakness\b/, /feeling weak/, /too weak/, /body (is )?weak/] },
  { id: 'yellow_eyes', label: 'Yellow eyes', patterns: [/yellow eyes/, /eyes? (are |look )?yellow/, /\bjaundice\b/] },

  // --- Bites ---
  { id: 'snake_bite', label: 'Snake bite', patterns: [/snake ?bite/, /bitten by a snake/] },
  { id: 'dog_bite', label: 'Dog / animal bite', patterns: [/dog ?bite/, /bitten by a dog/, /animal bite/, /bitten by an animal/] },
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

// --- Negation -------------------------------------------------------------
// A cue only counts when it is actually asserted. Dictated notes are full of
// negated findings ("not pregnant", "no fever", "denies vomiting") and
// treating those as present is a safety bug. A match counts as negated when
// a negator appears in the same clause (text since the last comma / sentence
// break / "but") within the three words before the match.
//
// Careful exception: phrases that ARE symptoms in their own right start with
// the negator itself — "not eating", "not drinking", "won't wake", "can't
// keep anything down". Those patterns match starting AT the negator, so the
// words before the match hold no negator and they still count. That is the
// distinction between "not pregnant" (negates a status) and "not eating"
// (the symptom phrase itself).
const NEGATORS = new Set([
  'not', 'no', 'never', 'none', 'nor', 'denies', 'denied', 'deny', 'without',
  'isnt', 'arent', 'wasnt', 'werent', 'doesnt', 'dont',
]);

function isNegatedAt(text, index, extraNegators) {
  const before = text.slice(0, index);
  let boundary = -1;
  // A negator's scope ends at punctuation, at "but", and at subordinating
  // conjunctions: in "not pregnant as period is currently ongoing" the
  // "not" binds to "pregnant" only — it must not also negate the period.
  for (const b of [',', ';', '.', '!', '?', ' but ', ' as ', ' because ']) {
    boundary = Math.max(boundary, before.lastIndexOf(b));
  }
  const words = before.slice(boundary + 1).trim().split(/\s+/).filter(Boolean).slice(-3);
  return words.some(
    (w) => NEGATORS.has(w) || /n't$/.test(w) || (extraNegators && extraNegators.includes(w)),
  );
}

/** First match of a pattern that is not negated, or null. */
function firstPositiveMatch(text, pattern, extraNegators) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!isNegatedAt(text, m.index, extraNegators)) return m;
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return null;
}

/** Any match of a pattern at all (positive or negated) — used to decide
 *  whether a clause was understood. */
function anyMatch(text, pattern) {
  return new RegExp(pattern.source, pattern.flags).test(text);
}

// --- Locations --------------------------------------------------------------
// Body locations a CHEW might name. When a located symptom's clause names
// one, it is recorded with the symptom ("Rash (genitals)").
const LOCATIONS = [
  [/\b(penis|vagina|genitals?|private parts?|groin|scrotum|vulva)\b/, 'genitals'],
  [/\bbreasts?\b/, 'breast'],
  [/\b(left|right)\s+(knee|elbow|shoulder|ankle|wrist|finger|toe|heel|leg|arm|hand|foot|eye|ear)\b/, (m) => `${m[1]} ${m[2]}`],
  [/\bknee\b/, 'knee'],
  [/\belbow\b/, 'elbow'],
  [/\bshoulder\b/, 'shoulder'],
  [/\bankle\b/, 'ankle'],
  [/\bwrist\b/, 'wrist'],
  [/\bfinger\b/, 'finger'],
  [/\btoe\b/, 'toe'],
  [/\bchest\b/, 'chest'],
  [/\bback\b/, 'back'],
  [/\bneck\b/, 'neck'],
  [/\bthroat\b/, 'throat'],
  [/\bnose\b/, 'nose'],
  [/\bhead\b/, 'head'],
  [/\b(stomach|belly|abdomen|tummy)\b/, 'stomach'],
  [/\bear\b/, 'ear'],
  [/\beye\b/, 'eye'],
  [/\bleg\b/, 'leg'],
  [/\barm\b/, 'arm'],
  [/\bhand\b/, 'hand'],
  [/\b(foot|feet)\b/, 'foot'],
  [/\ball over\b/, 'all over the body'],
];

function clauseAround(text, index, length) {
  const start = Math.max(
    text.lastIndexOf(',', index),
    text.lastIndexOf(';', index),
    text.lastIndexOf('.', index),
  ) + 1;
  let end = text.length;
  for (const b of [',', ';', '.']) {
    const i = text.indexOf(b, index + length);
    if (i !== -1) end = Math.min(end, i);
  }
  return text.slice(start, end);
}

// The whole sentence around a match (commas do not break it). A location is
// often stated in an earlier clause of the same sentence than the symptom
// itself: "runny nose for two months now, with blood stained mucus" — the
// mucus is nasal because the sentence says so.
function sentenceAround(text, index, length) {
  const start = Math.max(
    text.lastIndexOf(';', index),
    text.lastIndexOf('.', index),
  ) + 1;
  let end = text.length;
  for (const b of [';', '.']) {
    const i = text.indexOf(b, index + length);
    if (i !== -1) end = Math.min(end, i);
  }
  return text.slice(start, end);
}

function detectLocation(clause, cueId) {
  if (cueId === 'genital_issue' || cueId === 'genital_discharge') return 'genitals';
  for (const [re, label] of LOCATIONS) {
    const m = clause.match(re);
    if (m) return typeof label === 'function' ? label(m) : label;
  }
  return null;
}

/** Every non-negated match of a pattern (bounded) — a generic cue whose
 *  first mention sits inside a more specific phrase may still have an
 *  independent mention elsewhere in the note. */
function allPositiveMatches(text, pattern, cap = 8) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null && out.length < cap) {
    if (!isNegatedAt(text, m.index)) out.push(m);
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

function findSymptoms(lower) {
  const found = [];
  const rawMatches = [];
  // Generic cues whose mentions can hide inside a specific phrase: every
  // mention is kept so the dedupe below can tell "only ever mentioned as
  // part of the specific phrase" from "also mentioned independently".
  const GENERIC = { pain: 'specificPain', swelling: 'swollen_feet' };
  const allMatches = {};
  for (const cue of SYMPTOM_CUES) {
    for (const pattern of cue.patterns) {
      const m = firstPositiveMatch(lower, pattern);
      if (m) {
        const clause = clauseAround(lower, m.index, m[0].length);
        const location = cue.located || cue.id === 'genital_issue' || cue.id === 'genital_discharge'
          ? detectLocation(clause, cue.id) || detectLocation(sentenceAround(lower, m.index, m[0].length), cue.id)
          : null;
        found.push({
          id: cue.id,
          label: location ? `${cue.label} (${location})` : cue.label,
          location: location || undefined,
        });
        rawMatches.push({ id: cue.id, clause });
        if (GENERIC[cue.id]) {
          allMatches[cue.id] = allPositiveMatches(lower, pattern)
            .map((mm) => ({ clause: clauseAround(lower, mm.index, mm[0].length), match: mm }));
        }
        break;
      }
    }
  }
  // Dedupe: a specific pain/swelling cue in the same clause already says
  // what the generic one would — drop the generic duplicate ONLY when
  // every mention of the generic cue sits inside a specific phrase. An
  // independent mention ("ear pain. Pain in the leg") keeps the generic
  // cue, located from its own clause.
  const specificPain = new Set(['abdominal_pain', 'ear_pain', 'headache', 'sore_throat', 'dysuria', 'period_pain']);
  const drop = new Set();
  const genericClash = (id, clashClauses) => {
    const mentions = allMatches[id];
    if (!mentions || !mentions.length) return false;
    return mentions.every((mn) => clashClauses.has(mn.clause));
  };
  const painClash = new Set(rawMatches.filter((o) => specificPain.has(o.id)).map((o) => o.clause));
  if (found.some((s) => s.id === 'pain') && genericClash('pain', painClash)) drop.add('pain');
  const feetClash = new Set(rawMatches.filter((o) => o.id === 'swollen_feet').map((o) => o.clause));
  if (found.some((s) => s.id === 'swelling') && genericClash('swelling', feetClash)) drop.add('swelling');
  // If pain survives but its first mention was inside a specific phrase,
  // re-locate it from the first independent mention.
  if (!drop.has('pain') && allMatches.pain) {
    const entry = found.find((s) => s.id === 'pain');
    const independent = allMatches.pain.find((mn) => !painClash.has(mn.clause));
    if (entry && independent) {
      const firstClause = allMatches.pain[0].clause;
      if (painClash.has(firstClause)) {
        const loc = detectLocation(independent.clause, 'pain') || detectLocation(sentenceAround(lower, independent.match.index, independent.match[0].length), 'pain');
        entry.label = loc ? `Pain (${loc})` : 'Pain';
        entry.location = loc || undefined;
      }
    }
  }
  return found.filter((s) => !drop.has(s.id));
}

function findCues(text, cueTable) {
  const found = [];
  for (const cue of cueTable) {
    if (cue.patterns.some((p) => firstPositiveMatch(text, p))) {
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
  // "Mr Ade", "Mrs Bello", "Dr Sade" — a title plus a capitalised name,
  // wherever it sits in the note (dictated notes often end with it:
  // "... vomiting since last week, Mr Ade, 75 years old").
  m = text.match(/\b(?:Mr|Mrs|Miss|Ms|Dr|Alhaji|Alhaja|Chief|Pastor)\.?\s+([A-Z][a-zA-Z'-]+)/);
  if (m) return m[1];
  return null;
}

// --- Duration ---------------------------------------------------------------
// Duration is extracted FIRST and its span masked out, so age extraction
// can never mistake "for two weeks" for an age. This is the fix for the
// live-test failure: "red bumps ... for two weeks, 5 years old" recorded
// the child's age as "2 weeks".
const UNIT_DAYS = { hour: 1 / 24, hours: 1 / 24, day: 1, days: 1, week: 7, weeks: 7, month: 30, months: 30 };

function extractDuration(lower) {
  const done = (durationText, durationDays, m) => ({
    durationText, durationDays, span: m ? [m.index, m.index + m[0].length] : null,
  });
  let m = lower.match(/\bsince yesterday\b/);
  if (m) return done('since yesterday', 1, m);
  m = lower.match(/\bsince last (week|month)\b/);
  if (m) return done(`since last ${m[1]}`, m[1] === 'week' ? 7 : 30, m);
  m = lower.match(/\bsince (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (m) return done(`since ${m[1]}`, null, m);
  m = lower.match(/\bsince (last night|this morning)\b/);
  if (m) return done(`since ${m[1]}`, m[1] === 'last night' ? 1 : 0, m);
  m = lower.match(/\bstarted (yesterday|last night|this morning)\b/);
  if (m) return done(`started ${m[1]}`, m[1] === 'this morning' ? 0 : 1, m);
  m = lower.match(/\bstarted last (week|month)\b/);
  if (m) return done(`started last ${m[1]}`, m[1] === 'week' ? 7 : 30, m);
  m = lower.match(/\bfor (?:the past |about |almost |over )?(\d+|[a-z]+)\s*(hours?|days?|weeks?|months?)\b/);
  if (m) {
    const n = wordToNumber(m[1]);
    if (n != null) return done(`for ${n} ${m[2]}`, n * UNIT_DAYS[m[2]], m);
  }
  m = lower.match(/\b(\d+|[a-z]+)\s*(hours?|days?|weeks?|months?)\s+(now|already)\b/);
  if (m) {
    const n = wordToNumber(m[1]);
    if (n != null) return done(`for ${n} ${m[2]}`, n * UNIT_DAYS[m[2]], m);
  }
  m = lower.match(/\b(\d+|[a-z]+)\s+(hours?|days?)\s+ago\b/);
  if (m) {
    const n = wordToNumber(m[1]);
    if (n != null) return done(`started ${n} ${m[2]} ago`, n * UNIT_DAYS[m[2]], m);
  }
  m = lower.match(/\b(last night|this morning|today)\b/);
  if (m) return done(m[1] === 'today' ? 'today' : `since ${m[1]}`, m[1] === 'last night' ? 1 : 0, m);
  return { durationText: null, durationDays: null, span: null };
}

function maskSpan(text, span) {
  if (!span) return text;
  return text.slice(0, span[0]) + ' '.repeat(span[1] - span[0]) + text.slice(span[1]);
}

// --- Age --------------------------------------------------------------------
// Read from the duration-masked text. Explicit markers ("5 years old",
// "aged 5") win over a bare "5 years"; a bare amount only counts in years
// or months (a bare "two weeks" is far more likely a duration).
function ageFromMatch(n, unit) {
  if (n == null || unit == null) return null;
  let months = null;
  if (unit.startsWith('year') || unit.startsWith('yr')) months = n * 12;
  else if (unit.startsWith('month')) months = n;
  else if (unit.startsWith('week')) months = Math.round((n / 4.345) * 10) / 10;
  else if (unit.startsWith('day')) months = Math.round((n / 30.44) * 100) / 100;
  if (months == null) return null;
  const singular = unit.replace(/s$/, '');
  return { ageText: `${n} ${singular}${n === 1 ? '' : 's'}`, ageMonths: months };
}

function extractAge(maskedLower) {
  let m = maskedLower.match(/(\d+|[a-z]+)\s*(years?|yrs?|months?|weeks?|days?)[\s-]?old\b/);
  if (m) { const a = ageFromMatch(wordToNumber(m[1]), m[2]); if (a) return a; }
  m = maskedLower.match(/\baged?\s+(\d+|[a-z]+)(?:\s*(years?|yrs?|months?))?\b/);
  if (m) { const a = ageFromMatch(wordToNumber(m[1]), m[2] || 'years'); if (a) return a; }
  m = maskedLower.match(/(\d+|[a-z]+)[\s-](year|month|week|day)[\s-]old\b/);
  if (m) { const a = ageFromMatch(wordToNumber(m[1]), m[2]); if (a) return a; }
  m = maskedLower.match(/\bnewborn\b/);
  if (m) return { ageText: 'newborn', ageMonths: 0 };
  m = maskedLower.match(/(\d+|[a-z]+)\s+(years?|yrs?|months?)\b/);
  if (m) { const a = ageFromMatch(wordToNumber(m[1]), m[2]); if (a) return a; }
  return { ageText: null, ageMonths: null };
}

// --- Unmapped content (the fail-safe) ---------------------------------------
// After everything understood is accounted for, any remaining clause that
// still carries health-like content (a body part, or words we simply do
// not know) is reported as unmapped. The rules engine turns that into an
// amber "not understood" flag, so the app can never print the all-clear
// over a symptom it failed to recognise.
const FILLER = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'has',
  'have', 'had', 'been', 'being', 'be', 'on', 'in', 'at', 'to', 'of', 'it',
  'its', 'she', 'he', 'her', 'his', 'they', 'them', 'their', 'we', 'you',
  'i', 'my', 'your', 'our', 'me', 'him', 'us', 'this', 'that', 'with',
  'from', 'as', 'by', 'for', 'since', 'ago', 'now', 'today', 'yesterday',
  'started', 'began',
  'last', 'night', 'morning', 'evening', 'day', 'days', 'week', 'weeks',
  'month', 'months', 'year', 'years', 'yrs', 'old', 'aged', 'hour', 'hours',
  'currently', 'ongoing',
  'still', 'slightly', 'very', 'really', 'just', 'also', 'again', 'well',
  'came', 'come', 'comes', 'says', 'said', 'keeps', 'keep', 'saying',
  'visit', 'visited', 'patient', 'child', 'baby', 'boy', 'girl', 'man',
  'woman', 'mother', 'father', 'she', 'he', 'when', 'while', 'all',
  'over', 'about', 'past', 'back', 'home', 'there', 'here', 'then',
  'than', 'too', 'much', 'many', 'some', 'any', 'per', 'currently',
]);
// Ordinary wellness / status words. A clause that says only this ("drinking
// well", "sleeping fine", "playing again") is understood — it records a
// patient doing fine, not an unmapped symptom. Kept deliberately small and
// clearly benign: the fail-safe must err towards flagging, never clearing.
const BENIGN = new Set([
  'drinking', 'eating', 'sleeping', 'playing', 'walking', 'sitting',
  'talking', 'smiling', 'active', 'fine', 'normal', 'good', 'better',
  'improving', 'stable', 'strong', 'awake', 'alert',
]);
// Body words: their presence in an otherwise-unmapped clause means the
// note was describing a body problem we failed to map.
const BODY_WORDS = new Set([
  'knee', 'elbow', 'shoulder', 'ankle', 'wrist', 'finger', 'toe', 'heel',
  'joint', 'bone', 'muscle', 'tongue', 'teeth', 'tooth', 'gum', 'gums',
  'nose', 'neck', 'back', 'waist', 'hip', 'hips', 'rib', 'ribs', 'skin',
  'scalp', 'chin', 'cheek', 'forehead', 'thigh', 'calf', 'buttock',
  'buttocks', 'navel', 'armpit', 'jaw', 'lip', 'lips', 'eyelid',
]);

function clauseUnderstood(clause, ctx) {
  if (!clause.trim()) return true;
  // Name, age and duration clauses.
  const lc = clause.toLowerCase();
  if (ctx.name && lc.includes(ctx.name.toLowerCase())) return true;
  if (/\b(pregnan|antenatal|breastfeed|menstru|period)\w*/.test(lc)) return true;
  // Any cue — asserted OR negated — means the clause was understood.
  // (Compared lowercased: a cue at the start of a dictated sentence is
  // capitalised — "Runny nose ..." — and is still understood.)
  for (const cue of SYMPTOM_CUES) {
    if (cue.patterns.some((p) => anyMatch(lc, p))) return true;
  }
  for (const cue of ACTION_CUES) {
    if (cue.patterns.some((p) => anyMatch(lc, p))) return true;
  }
  // Nothing left but filler / numbers / time words / benign status words.
  // (Hyphens become spaces: "15-year-old" is the words 15, year, old.)
  const words = clause.toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/).filter(Boolean);
  return words.every((w) => FILLER.has(w) || BENIGN.has(w) || wordToNumber(w) != null);
}

function findUnmapped(raw, ctx) {
  const unmapped = [];
  for (const part of raw.split(/[,;.]+/)) {
    const clause = part.trim();
    if (!clause || clauseUnderstood(clause, ctx)) continue;
    const words = clause.toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/).filter(Boolean);
    const content = words.filter((w) => !FILLER.has(w) && !BENIGN.has(w) && wordToNumber(w) == null);
    const hasBodyWord = content.some((w) => BODY_WORDS.has(w));
    // Even ONE unknown content word is enough: a lone word like "cancer"
    // or a dictation error like "committing" is health content we failed
    // to map, and the note must never be all-cleared over it.
    if (hasBodyWord || content.length >= 1) {
      // Show the clause back, trimmed of leading filler ("her left ...").
      const shown = words.filter((w, i) => i > 0 || !FILLER.has(w)).join(' ');
      unmapped.push(shown || clause.toLowerCase());
    }
  }
  return unmapped;
}

/**
 * Structure a free-text visit note.
 * @param {string} rawText
 * @returns {object} structured visit record (no flags — see danger-signs.js)
 */
export function parseVisitNote(rawText) {
  const raw = String(rawText || '').trim();
  const lower = ` ${raw.toLowerCase()} `;
  const pregnant = [/\bpregnan\w*/, /\bantenatal\b/, /\bexpecting a baby\b/]
    .some((p) => firstPositiveMatch(lower, p));
  const breastfeeding = Boolean(firstPositiveMatch(lower, /\bbreastfeed\w*/, ['stopped']));
  const symptoms = findSymptoms(lower);
  const actionsTaken = findCues(lower, ACTION_CUES).map((a) => a.label);
  const duration = extractDuration(lower);
  const { ageText, ageMonths } = extractAge(maskSpan(lower, duration.span));
  const patientName = extractName(raw);
  const unmapped = findUnmapped(raw, { name: patientName });
  return {
    raw,
    patientName,
    ageText,
    ageMonths,
    pregnant,
    breastfeeding,
    symptoms,
    symptomIds: symptoms.map((s) => s.id),
    durationText: duration.durationText,
    durationDays: duration.durationDays,
    actionsTaken,
    unmapped,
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
