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
  { id: 'fever', label: 'Fever', patterns: [/\bfever\b/, /\bhot body\b/, /\bhigh temperature\b/, /\btemperature\b/, /\biba\b/] },
  { id: 'cough', label: 'Cough', patterns: [/\bcough/] },
  { id: 'fast_breathing', label: 'Fast breathing', patterns: [/breathing (fast|quickly|rapidly)/, /\bfast breathing\b/, /\bbreathless\b/, /\bpanting\b/, /\bshort of breath\b/, /\bdifficulty breathing\b/, /\btrouble breathing\b/] },
  { id: 'chest_indrawing', label: 'Chest indrawing', patterns: [/chest (pulling|drawing|sucking) in/, /\bindrawing\b/, /\bribs showing\b/] },
  { id: 'not_eating', label: 'Not eating / not drinking', patterns: [/not eating/, /won'?t eat/, /refus\w+ (food|to eat|feeds?)/, /not drinking/, /won'?t drink/, /not breastfeeding/, /can'?t (eat|drink|breastfeed)/, /unable to (eat|drink)/, /no appetite/, /lost (her |his )?appetite/] },
  { id: 'vomiting', label: 'Vomiting', patterns: [/\bvomit/] },
  { id: 'vomiting_everything', label: 'Vomits everything', patterns: [/vomit\w* everything/, /vomit\w* all/, /can'?t keep (anything|food|fluids?) down/] },
  { id: 'diarrhoea', label: 'Diarrhoea', patterns: [/diarrh/, /\bwatery stool/, /\bfrequent stool/, /\bloose stool/, /\brunny stool/, /\brunning stomach\b/] },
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
  { id: 'ear_pain', label: 'Ear pain / discharge', patterns: [/\bear (pain|ache|discharge)/, /pus from (the )?ear/, /\bearache\b/] },
  { id: 'lactation', label: 'Milk discharge (lactation)', patterns: [/\blactat\w*/, /\bgalactorrh/, /milk (discharge|leaking|leaks|coming|flowing)/, /(milk|discharge) from (the |her )?breasts?/, /breasts? (are |is )?(leaking|dripping)/, /\bnipple discharge\b/] },
  { id: 'abdominal_pain', label: 'Abdominal pain', patterns: [/(stomach|abdominal|belly|tummy) (pain|ache)/, /\btummy pain\b/] },
  { id: 'malaria_positive', label: 'Malaria test positive', patterns: [/malaria test (is )?positive/, /\brdt (is )?positive/, /\bmp (is )?positive/, /\bpositive malaria\b/] },
  { id: 'generally_unwell', label: 'Generally unwell', patterns: [/\bfeeling (sick|ill|unwell|bad)\b/, /\bis (sick|ill|unwell)\b/, /\bbeen (sick|ill|unwell)\b/, /\bsick\b/, /\bunwell\b/] },

  // --- Skin ---
  { id: 'rash', label: 'Rash', patterns: [/\brash\b/, /\brashes\b/], located: true },
  { id: 'bumps', label: 'Bumps / lumps', patterns: [/\bbumps?\b/, /\blumps?\b/, /\bspots?\b/, /\bpimples?\b/, /\bboils?\b/], located: true },
  { id: 'sores', label: 'Sores / ulcers', patterns: [/\bsores?\b(?! thro)/, /\bulcers?\b/], located: true },
  { id: 'itching', label: 'Itching', patterns: [/\bitch\w*/, /\bscratching\b/], located: true },
  { id: 'swelling', label: 'Swelling', patterns: [/\bswelling\b/, /\bswollen\b/, /\bwhitlow\b/], located: true },
  { id: 'wound', label: 'Wound / injury', patterns: [/\bwounds?\b/, /\bcuts?\b/, /\binjur\w*/, /\bburns?\b/, /\bscrape\b/], located: true },

  // --- Genital / urinary ---
  { id: 'genital_issue', label: 'Genital rash / sores', patterns: [
    // The bridge between the finding and the body word may not cross
    // a digit: "discharge from the penis weighs 12 kg, iitching on
    // the back" must not read the back's itching as a genital finding
    // just because a body word stood within 24 characters before it.
    // Both ends of the bridge must be whole words (\b): a trigger
    // matched as the substring of a longer token ("rash" inside the
    // typo'd "rrash") is not this phrase's trigger, and its span
    // must not swallow the token's own fuzzy reading.
    /\b(rash|bumps?|sores?|spots?|itching|swelling|redness|lumps?|ulcers?)[^,;.0-9]{0,24}(penis|vagina|genitals?|private parts?|groin|scrotum|vulva)\b/,
    /\b(penis|vagina|genitals?|private parts?|groin|scrotum|vulva)\b[^,;.0-9]{0,24}\b(rash|bumps?|sores?|spots?|itching|swelling|red|pain|ulcers?)/,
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
  { id: 'sore_throat', label: 'Sore throat', patterns: [/\bsore throat/, /\bthroat (pain|hurts)/] },
  { id: 'cold', label: 'Cold / catarrh', patterns: [/runny nose/, /\bcatarrh\b/, /\bsneezing\b/, /blocked nose/] },
  { id: 'dizziness', label: 'Dizziness', patterns: [/\bdizz\w*/, /\bfeeling faint\b/, /\blight[ -]?headed\b/] },
  { id: 'weakness', label: 'Weakness', patterns: [/\bweakness\b/, /feeling weak/, /too weak/, /body (is )?weak/] },
  { id: 'yellow_eyes', label: 'Yellow eyes', patterns: [/yellow eyes/, /eyes? (are |look )?yellow/, /\bjaundice\b/] },

  // --- Local terms (Nigerian usage, understood on their own terms) ---
  // These are real words patients and CHEWs use — not typos of English
  // words — so they carry their own exact mappings and are never left for
  // the fuzzy matcher to guess at. "Apollo" is the everyday name for
  // conjunctivitis; "jedijedi" / "pile" is haemorrhoids; "iba" (Yoruba)
  // is fever (see the fever cue); "running stomach" is diarrhoea (see the
  // diarrhoea cue); "whitlow" is a finger infection (see swelling).
  { id: 'conjunctivitis', label: 'Conjunctivitis (red eye)', patterns: [/\bapollo\b/, /\bconjunctivitis\b/, /\bred eyes?\b/, /eyes? (are |look )?red\b/, /\beye infection\b/, /pus from (the )?eyes?\b/] },
  { id: 'haemorrhoids', label: 'Haemorrhoids (piles)', patterns: [/\bjedijedi\b/, /\bhaemorrhoids?\b/, /\bhemorrhoids?\b/, /\bpiles?\b/] },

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

/** True when the negator at `start` in `segment` sits INSIDE a cue
 *  phrase that begins before it — "baby not moving", where the "not"
 *  belongs to the finding itself and negates nothing after it. */
function negatorInsideCue(segment, start) {
  for (const c of SYMPTOM_CUES) {
    for (const p of c.patterns) {
      const re = new RegExp(p.source, p.flags.includes('g') ? p.flags : `${p.flags}g`);
      let mm;
      while ((mm = re.exec(segment)) !== null) {
        if (mm.index <= start && start < mm.index + mm[0].length) return true;
        if (mm[0].length === 0) re.lastIndex += 1;
      }
    }
  }
  return false;
}

function isNegatedAt(text, index, extraNegators) {
  const before = text.slice(0, index);
  let boundary = -1;
  // A negator's scope ends at punctuation, at "but", and at subordinating
  // conjunctions: in "not pregnant as period is currently ongoing" the
  // "not" binds to "pregnant" only — it must not also negate the period.
  for (const b of [',', ';', '.', '!', '?', ' but ', ' as ', ' because ']) {
    boundary = Math.max(boundary, before.lastIndexOf(b));
  }
  const segment = before.slice(boundary + 1).toLowerCase();
  const toks = [];
  const re = /[a-z']+/g;
  let tm;
  while ((tm = re.exec(segment)) !== null) toks.push({ w: tm[0], start: tm.index });
  // Only the last three words can carry a negator for this match. A
  // negator counts unless it is ABSORBED by a finding that starts at
  // or after it and before this match: in run-on dictation with no
  // commas ("denies fever chest pulling in", "no cough sores on the
  // foot", "not eating coughing up blood") the denial belongs to the
  // first finding — sometimes the negator is part of that finding's
  // own phrase ("not eating") — never to the next one.
  for (const t of toks.slice(-3)) {
    const isNeg = NEGATORS.has(t.w) || /n't$/.test(t.w) || (extraNegators && extraNegators.includes(t.w));
    if (!isNeg) continue;
    const fromNegator = segment.slice(t.start);
    const absorbed = SYMPTOM_CUES.some((c) => c.patterns.some((p) => anyMatch(fromNegator, p)))
      || negatorInsideCue(segment, t.start)
      || /\bpregnan\w*/.test(fromNegator) || /\bantenatal\b/.test(fromNegator);
    if (!absorbed) return true;
  }
  return false;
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

/** Every match of a pattern (bounded), each tagged with whether it is
 *  negated. Used where the LAST mention decides: a finding stated and
 *  then explicitly negated later in the note ("had fever, no fever
 *  now") is governed by the later negation. */
function allMatchesFlagged(text, pattern, cap = 6) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null && out.length < cap) {
    out.push({ index: m.index, length: m[0].length, negated: isNegatedAt(text, m.index), match: m });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

// --- Fuzzy matching ---------------------------------------------------------
// A dictated or typed note carries typos: "vomting", "fevr", "diarhoea".
// An exact-match parser files those as unknown words, and a CHEW's real
// symptom is lost. So a word that matches NO cue exactly is compared
// (edit distance) against the lexicon's key symptom words. The gate is
// strict, because a wrong guess is worse than an honest "not understood":
//   - words shorter than 4 letters are never guessed;
//   - distance at most 1 for words of 4–6 letters, at most 2 for 7+;
//   - the hit must be UNAMBIGUOUS — one cue clearly closest. If two
//     different symptoms are within the same small distance, the word is
//     left unmapped and shown back, never guessed;
//   - filler, benign-status, negator and number words are never guessed,
//     and neither is a word that exactly matches another cue (that is
//     not a typo) or an action cue;
//   - a bare "blood" is deliberately NOT a key word: blood in stool,
//     urine, mucus or from the chest are different findings, and a typo
//     like "blod" must not be guessed into any of them.
const FUZZY_KEYS = [
  ['fever', 'fever'], ['cough', 'cough'], ['coughing', 'cough'],
  ['vomit', 'vomiting'], ['vomiting', 'vomiting'],
  ['diarrhoea', 'diarrhoea'], ['diarrhea', 'diarrhoea'],
  ['convulsions', 'convulsions'], ['seizure', 'convulsions'],
  ['headache', 'headache'], ['rash', 'rash'], ['itching', 'itching'],
  ['swelling', 'swelling'], ['swollen', 'swelling'], ['bleeding', 'bleeding'],
  ['unconscious', 'unconscious'], ['lethargic', 'lethargic'],
  ['drowsy', 'lethargic'], ['dizzy', 'dizziness'], ['dizziness', 'dizziness'],
  ['weakness', 'weakness'], ['weak', 'weakness'], ['wasting', 'wasting'],
  ['catarrh', 'cold'], ['sneezing', 'cold'],
  ['breathless', 'fast_breathing'], ['panting', 'fast_breathing'],
  ['jaundice', 'yellow_eyes'], ['yellow', 'yellow_eyes'],
  ['throat', 'sore_throat'],
];

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * The cue a single word belongs to, exactly or as an unambiguous typo —
 * or null when the word is not a typo candidate at all (too short,
 * filler/benign/negator/number, an exact cue or action word) or the
 * guess would be ambiguous. Exported so the fuzz battery can validate
 * that a mutation it plants is one the parser may honestly recover.
 */
// Words that are names before they are anything else: "Blessing" is a
// common Nigerian name and sits within typo distance of "bleeding" —
// it must never be read as a symptom.
const NEVER_FUZZY = new Set(['blessing']);

/** The fuzzy hit for a word: the canonical lexicon key it is a typo
 *  of, and that key's cue — or null (see fuzzyCueForWord). */
function fuzzyHitForWord(word) {
  const w = String(word || '').toLowerCase();
  if (w.length < 4) return null;
  if (NEVER_FUZZY.has(w)) return null;
  if (FILLER.has(w) || BENIGN.has(w) || NEGATORS.has(w) || wordToNumber(w) != null) return null;
  for (const cue of SYMPTOM_CUES) if (cue.patterns.some((p) => anyMatch(w, p))) return null;
  for (const cue of ACTION_CUES) if (cue.patterns.some((p) => anyMatch(w, p))) return null;
  const exact = FUZZY_KEYS.find(([k]) => k === w);
  if (exact) return { key: exact[0], cueId: exact[1] };
  const maxD = w.length <= 6 ? 1 : 2;
  let best = Infinity;
  let bestKey = null;
  let bestCues = new Set();
  for (const [k, cueId] of FUZZY_KEYS) {
    if (Math.abs(k.length - w.length) > maxD) continue;
    const d = editDistance(w, k);
    if (d < best) { best = d; bestKey = k; bestCues = new Set([cueId]); } else if (d === best) bestCues.add(cueId);
  }
  return best <= maxD && bestCues.size === 1 ? { key: bestKey, cueId: [...bestCues][0] } : null;
}

export function fuzzyCueForWord(word) {
  const hit = fuzzyHitForWord(word);
  return hit ? hit.cueId : null;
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

function detectLocation(clause, cueId, relIdx = null) {
  if (cueId === 'genital_issue' || cueId === 'genital_discharge') return 'genitals';
  const hits = [];
  for (const [re, label] of LOCATIONS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    let m;
    while ((m = g.exec(clause)) !== null) {
      hits.push({ i: m.index, label: typeof label === 'function' ? label(m) : label });
      if (m[0].length === 0) g.lastIndex += 1;
      if (hits.length > 40) break;
    }
  }
  if (!hits.length) return null;
  if (relIdx == null) return hits[0].label;
  // Prefer the location stated WITH the finding — the one that follows
  // it ("bleeding from the arm", "sores on the foot") — over a body
  // word that merely appears earlier in the same breath ("runny nose
  // bleeding from the arm" is arm bleeding, not nose bleeding).
  const after = hits.filter((h) => h.i >= relIdx).sort((a, b) => a.i - b.i);
  if (after.length) return after[0].label;
  const before = hits.filter((h) => h.i < relIdx).sort((a, b) => b.i - a.i);
  return before.length ? before[0].label : null;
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

/** The endpoint spans (finding word and body word) of a genital
 *  bridge match, as absolute [start, end] pairs. The bridge words
 *  between the endpoints are connectors, not phrase members. */
function bridgeEndpointSpans(mm) {
  const out = [];
  for (const g of [/(rash|bumps?|sores?|spots?|itching|swelling|redness|lumps?|ulcers?|red|pain)/, /(penis|vagina|genitals?|private parts?|groin|scrotum|vulva)/]) {
    const gm = g.exec(mm.match[0]);
    if (gm) out.push([mm.index + gm.index, mm.index + gm.index + gm[0].length]);
  }
  return out;
}

/** True when a genital bridge match is a phantom: its span crosses
 *  a negator ("discharge from the penis no stomach pain" links the
 *  penis to a DENIED pain in another finding — the bridge is inert
 *  connective tissue, and a negator inside it means the two ends
 *  belong to different statements), or its "sore" endpoint is the
 *  first word of a sore throat ("penis sore throat" holds no genital
 *  finding, only a body word dictated before a throat one). */
const BRIDGE_EXTRA = new Set([
  'both', 'side', 'sides', 'between', 'around', 'near', 'inside',
  'outside', 'under', 'above', 'below', 'across', 'along', 'left',
  'right', 'top', 'bottom', 'middle', 'centre', 'center', 'surface',
  'area',
]);

/** A word the parser accounts for somewhere — the same known-word
 *  sets the unmapped fail-safe uses, plus cue words and recoverable
 *  typos of them. (Referenced at call time; the sets are module
 *  constants defined below.) */
function bridgeWordKnown(w) {
  return FILLER.has(w) || BENIGN.has(w) || NEGATORS.has(w) || MEASURE_WORDS.has(w)
    || NARRATIVE_WORDS.has(w) || PLAIN_BODY_WORDS.has(w) || BODY_WORDS.has(w)
    || TITLES.has(w) || STATE_WORDS.has(w) || BRIDGE_EXTRA.has(w)
    || wordToNumber(w) != null || fuzzyCueForWord(w) != null
    || SYMPTOM_CUES.some((c) => c.patterns.some((p) => anyMatch(w, p)));
}

function bridgeRejected(lower, mm) {
  if (/\b(no|not|never|none|nor|without|denies|denied|deny)\b|n't\b/.test(mm.match[0])) return true;
  const firstW = (mm.match[0].match(/^[a-z]+/) || [])[0];
  const secondW = (mm.match[0].match(/^[a-z]+\s+([a-z]+)/) || [])[1];
  const lastW = (mm.match[0].match(/([a-z]+)$/) || [])[0];
  const afterW = (lower.slice(mm.index + mm.length).match(/^\s+([a-z']+)/) || [])[1];
  if ((firstW === 'sore' || firstW === 'sores') && secondW && fuzzyCueForWord(secondW) === 'sore_throat') return true;
  if ((lastW === 'sore' || lastW === 'sores') && afterW && fuzzyCueForWord(afterW) === 'sore_throat') return true;
  // A bridge may cross only words the parser accounts for —
  // connectives, known body/state/filler words, other findings'
  // words, recoverable typos. An unknown content word inside the
  // bridge ("genitals coffin bumps") means the two ends are not
  // one phrase: the bridge was dictated as separate content, and
  // the phantom span must not excuse that word from the fail-safe.
  const endpoints = bridgeEndpointSpans(mm);
  const wre = /[a-z']+/g;
  let wm;
  while ((wm = wre.exec(mm.match[0])) !== null) {
    const a = mm.index + wm.index;
    const b = a + wm[0].length;
    if (endpoints.some(([sa, sb]) => a >= sa && b <= sb)) continue;
    if (wm[0].length >= 3 && !bridgeWordKnown(wm[0])) return true;
  }
  return false;
}

/** Bridge matches with phantom rejection. A rejected match does
 *  not consume its span: the scan resumes just after its start, so
 *  a genuine phrase that begins inside the phantom's span ("sore
 *  throat sores on the genitals" — the phantom starts at the throat
 *  phrase and swallows the real one) is still found. */
function collectBridgeMatches(lower, pattern, cap = 6) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const out = [];
  let m;
  while ((m = re.exec(lower)) !== null && out.length < cap) {
    const entry = { index: m.index, length: m[0].length, negated: isNegatedAt(lower, m.index), match: m };
    if (bridgeRejected(lower, entry)) {
      re.lastIndex = m.index + 1;
      continue;
    }
    out.push(entry);
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

/** True when a specific match is seam-only: every DISCRIMINATING
 *  word (every word of the match not covered by the generic parent's
 *  own spans — the shared head token) is claimed by another cue's
 *  span. "Period pain" seamed out of "heavy period" + "pain in the
 *  leg" has its "period" claimed by the heavy-period phrase; a
 *  genuine "period pain" owns its "period" outright. */
function seamOnlyMatch(lower, mm, claimsSpans, genericSpans) {
  const words = [];
  const wre = /[a-z']+/g;
  let wm;
  const slice = lower.slice(mm.index, mm.index + mm.length);
  while ((wm = wre.exec(slice)) !== null) words.push([mm.index + wm.index, mm.index + wm.index + wm[0].length]);
  const own = words.filter(([wa, wb]) => !genericSpans.some(([a, b]) => a <= wa && wb <= b));
  return own.length > 0 && own.every(([wa, wb]) => claimsSpans.some(([a, b]) => a <= wa && wb <= b));
}

function findSymptoms(lower, skipWords = new Set(), capsSkip = null) {
  const found = [];
  const exactSpans = [];
  // Collect every cue's mentions first: generic cues (pain, swelling)
  // must discount mentions that sit inside a more specific phrase
  // ("pain" inside "stomach pain" is the abdominal finding, not a
  // second, generic one — and "no stomach pain" must not suppress an
  // independent "pain in the leg" elsewhere in the note).
  const matchesByCue = new Map();
  const droppedByCue = new Map();
  for (const cue of SYMPTOM_CUES) {
    const ms = [];
    for (const pattern of cue.patterns) {
      const isBridge = cue.id === 'genital_issue' && pattern.source.includes('{0,24}');
      const flagged = isBridge ? collectBridgeMatches(lower, pattern) : allMatchesFlagged(lower, pattern);
      for (const mm of flagged) {
        ms.push(mm);
        if (isBridge) {
          // Long-range bridge match: only its endpoint words (the
          // finding and the body part) are phrase members. The words
          // the bridge crosses are connectors, not members — a
          // typo'd token lying in the bridge ("genitals tiching on
          // the back rash all over") keeps its own fuzzy reading
          // instead of being swallowed by the span.
          for (const s of bridgeEndpointSpans(mm)) exactSpans.push(s);
        } else {
          exactSpans.push([mm.index, mm.index + mm.length]);
        }
      }
    }
    // Overlapping mentions of the SAME cue are one finding: "sore
    // throat pain in the chest" makes the throat cue match twice
    // ("sore throat" and "throat pain") — the second span is the
    // first phrase's tail, and letting it stand would let it swallow
    // the chest pain that follows as if the pain belonged to the
    // throat phrase. Keep the earliest (longest at a tie) mention.
    ms.sort((a, b) => a.index - b.index || b.length - a.length);
    const deduped = [];
    const dropped = [];
    for (const mm of ms) {
      if (deduped.some((k) => mm.index < k.index + k.length && mm.index + mm.length > k.index)) {
        dropped.push(mm);
        continue;
      }
      deduped.push(mm);
    }
    matchesByCue.set(cue.id, deduped);
    droppedByCue.set(cue.id, dropped);
  }
  // Spans that claim words for seam purposes: every cue's kept
  // matches, plus the readings the dedupe dropped — a dropped
  // reading still read those words as its cue ("period heavy", the
  // seam reading of the heavy-period phrase, claims the first
  // "period" even though the kept reading is the later one).
  const claimsSpans = (excludeIds) => {
    const out = [];
    for (const [id, list] of matchesByCue) {
      if (excludeIds.has(id)) continue;
      for (const mm of list.concat(droppedByCue.get(id) || [])) {
        if (id === 'genital_issue') out.push(...bridgeEndpointSpans(mm));
        else out.push([mm.index, mm.index + mm.length]);
      }
    }
    return out;
  };
  const SPECIFIC = {
    pain: ['abdominal_pain', 'ear_pain', 'headache', 'sore_throat', 'dysuria', 'period_pain'],
    swelling: ['swollen_feet'],
  };
  const spansOf = (ids) => ids.flatMap((id) => (matchesByCue.get(id) || []).map((mm) => [mm.index, mm.index + mm.length]));
  for (const cue of SYMPTOM_CUES) {
    let ms = matchesByCue.get(cue.id);
    // Seam artefacts, match level: a SPECIFIC match whose every
    // DISCRIMINATING word (every word except the generic head it
    // shares with its parent — "pain" in "stomach pain") is claimed
    // by another finding's span is two phrases colliding: "running
    // stomach" + "pain in the chest" seams into a "stomach pain"
    // nobody stated, its "stomach" belonging to the diarrhoea
    // phrase. Such a match yields whenever a sibling mention of the
    // same cue has words of its own — above all it must never let a
    // cue record over an explicit denial of that very finding
    // elsewhere in the note. As the cue's only mention it stands:
    // the words must mean something, and an extra reading is safer
    // than a lost one. Other cues claim with their spans — a genital
    // bridge match claims only its endpoint words, as everywhere.
    const parentId = Object.keys(SPECIFIC).find((g) => SPECIFIC[g].includes(cue.id));
    if (parentId && ms.length > 1) {
      const others = claimsSpans(new Set([cue.id, parentId]));
      const parentSpans = (matchesByCue.get(parentId) || []).map((mm) => [mm.index, mm.index + mm.length]);
      const seamOnly = (mm) => seamOnlyMatch(lower, mm, others, parentSpans);
      if (ms.some((mm) => !seamOnly(mm))) {
        ms = ms.filter((mm) => !seamOnly(mm));
      }
    }
    if (SPECIFIC[cue.id]) {
      // A seam-only specific match does not get to discount the
      // generic finding: "heavy period pain in the leg" seams a
      // "period pain" out of the heavy-period phrase's tail and the
      // leg pain's head — its pain token belongs to the leg phrase,
      // not to it. A genuine specific phrase owns its discriminating
      // word and discounts as before.
      const otherSpans = claimsSpans(new Set([cue.id, ...SPECIFIC[cue.id]]));
      const genericSpans = (matchesByCue.get(cue.id) || []).map((mm) => [mm.index, mm.index + mm.length]);
      const spec = [];
      for (const id of SPECIFIC[cue.id]) {
        for (const mm of matchesByCue.get(id) || []) {
          if (seamOnlyMatch(lower, mm, otherSpans, genericSpans)) continue;
          spec.push([mm.index, mm.index + mm.length]);
        }
      }
      ms = ms.filter((mm) => !spec.some(([a, b]) => mm.index < b && mm.index + mm.length > a));
    }
    if (cue.id === 'sores') {
      // "Sore throa" is a sore throat with a typo in it, not skin
      // sores: when the word right after a "sore" match is a throat
      // word (exact or a recoverable typo of one), the phrase is the
      // throat finding and the sores reading is discounted.
      ms = ms.filter((mm) => {
        const w = (lower.slice(mm.index + mm.length, mm.index + mm.length + 12).match(/^\s+([a-z']+)/) || [])[1];
        return !(w && fuzzyCueForWord(w) === 'sore_throat');
      });
    }
    if (!ms.length) continue;
    // A finding stated and then explicitly negated LATER in the note
    // ("had fever, no fever now") is governed by the later negation:
    // the cue counts only when its last mention is a positive one.
    const lastMatch = ms.reduce((a, b) => (b.index > a.index ? b : a));
    if (lastMatch.negated) continue;
    const firstPos = ms.filter((mm) => !mm.negated).sort((a, b) => a.index - b.index)[0];
    if (!firstPos) continue;
    const m = firstPos.match;
    const clause = clauseAround(lower, m.index, m[0].length);
    const clauseStart = Math.max(
      lower.lastIndexOf(',', m.index), lower.lastIndexOf(';', m.index), lower.lastIndexOf('.', m.index),
    ) + 1;
    const sentence = sentenceAround(lower, m.index, m[0].length);
    const sentenceStart = Math.max(lower.lastIndexOf(';', m.index), lower.lastIndexOf('.', m.index)) + 1;
    const location = cue.located || cue.id === 'genital_issue' || cue.id === 'genital_discharge'
      ? detectLocation(clause, cue.id, m.index - clauseStart)
        || detectLocation(sentence, cue.id, m.index - sentenceStart)
      : null;
    found.push({
      id: cue.id,
      label: location ? `${cue.label} (${location})` : cue.label,
      location: location || undefined,
    });
  }
  // One bleeding token cannot be two events: in run-on dictation
  // "runny nose bleeding from the arm" makes "nose bleeding" appear as
  // an adjacency artefact, while the bleeding itself carries an
  // explicit non-nose source. When the nosebleed match shares its
  // bleeding token with a located bleeding match, the located event is
  // the real one and the nosebleed reading is dropped.
  const nbEntry = found.findIndex((s) => s.id === 'nosebleed');
  if (nbEntry !== -1) {
    const bMs = (matchesByCue.get('bleeding') || []).filter((mm) => !mm.negated);
    const nMs = (matchesByCue.get('nosebleed') || []).filter((mm) => !mm.negated);
    // The suppression applies only when bleeding has NO match of its
    // own outside the nosebleed span: a separately stated bleeding
    // ("nose bleeding ... bleeding from the leg") is a second, real
    // event and both readings stand.
    const contained = bMs.filter((b) => nMs.some((n) => b.index >= n.index && b.index + b.length <= n.index + n.length));
    if (bMs.length && contained.length === bMs.length) {
      // The reading is dropped only when EVERY nosebleed mention is
      // explained by a located non-nose bleeding: a note can state a
      // leg bleeding AND a genuine nosebleed ("blocked nose bleeding
      // from the leg ... nose bleeding"), and the unexplained
      // mention is a real second event.
      const explained = (n) => contained
        .filter((b) => b.index >= n.index && b.index + b.length <= n.index + n.length)
        .some((bm) => {
          const clause = clauseAround(lower, bm.index, bm.length);
          const clauseStart = Math.max(
            lower.lastIndexOf(',', bm.index), lower.lastIndexOf(';', bm.index), lower.lastIndexOf('.', bm.index),
          ) + 1;
          // The source must be stated WITH this bleeding token —
          // "bleeding from the arm" — not merely be a body word
          // later in the note ("nose bleeding ... pain in the
          // chest" keeps its nosebleed).
          const afterText = clause.slice(bm.index - clauseStart + bm.length);
          const fromM = afterText.match(/^\s*from\s+(?:the\s+)?/);
          const loc = fromM ? detectLocation(afterText.slice(fromM[0].length), 'bleeding', 0) : null;
          return loc && loc !== 'nose';
        });
      if (nMs.length && nMs.every(explained)) found.splice(nbEntry, 1);
    }
  }
  // --- Fuzzy pass: unambiguous typos of symptom words -------------------
  // A word inside an exact match span ("passing" in "pain passing
  // urine") is part of a phrase already understood — never a typo
  // candidate. The patient's own name is never a candidate either.
  const fuzzyWords = new Set();
  // Only a word FULLY inside an exact span is part of that phrase. A
  // typo'd token that merely overlaps a span's edge ("iitching",
  // whose tail a genital-issue span happens to cover) is not inside
  // the phrase — it still gets its own fuzzy reading.
  const inSpan = (i, len) => exactSpans.some(([a, b]) => i >= a && i + len <= b);
  const tokenRe = /[a-z']+/g;
  let tok;
  while ((tok = tokenRe.exec(lower)) !== null) {
    const word = tok[0];
    if (skipWords.has(word) || fuzzyWords.has(word)) continue;
    if (capsSkip && capsSkip.has(tok.index)) continue;
    if (inSpan(tok.index, word.length)) continue;
    const hit = fuzzyHitForWord(word);
    if (!hit) continue;
    const cueId = hit.cueId;
    // Understood either way: as the symptom itself, or as its negation
    // ("no vomting" is a understood denial, not an unknown word).
    fuzzyWords.add(word);
    // A typo'd word may complete a two-word phrase ("sore throa"):
    // when the word before it plus the canonical key form the cue's
    // phrase, that first word is understood with it — otherwise the
    // clause reads as unmapped over a finding we did recover. The
    // pattern must NEED the first word: a pattern that already
    // matches the key alone (/\bfever\b/) excuses nothing before it,
    // or any stray word in front of a typo would vanish with it.
    const prevWord = (lower.slice(0, tok.index).trimEnd().match(/([a-z']+)$/) || [])[1];
    if (prevWord) {
      const cueForPhrase = SYMPTOM_CUES.find((c) => c.id === cueId);
      if (cueForPhrase && cueForPhrase.patterns.some((p) => anyMatch(`${prevWord} ${hit.key}`, p) && !anyMatch(hit.key, p))) {
        fuzzyWords.add(prevWord);
      }
    }
    if (found.some((s) => s.id === cueId)) continue;
    if (isNegatedAt(lower, tok.index)) continue;
    const cue = SYMPTOM_CUES.find((c) => c.id === cueId);
    found.push({ id: cue.id, label: cue.label });
  }
  return { symptoms: found, fuzzyWords };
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
  // Names are returned in one tidy case ("Amina"), however the note was
  // shouted or typed — an ALL-CAPS dictation still names "Amina".
  const tidy = (n) => n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
  // A leading capitalised word is a name only when it is not already a
  // word of the note's own vocabulary: a dictation that opens with a
  // shouted finding ("BREASTFEEDING, ...", "CATARRH, ...", "SMILING,
  // ...") has not named anyone yet.
  const notAName = (w) => {
    const lw = w.toLowerCase();
    // A hyphenated candidate built from number/filler words is an age
    // or a description, never a name ("Ten-year-old", "Seven-year-old").
    if (lw.includes('-') && lw.split('-').some((part) => FILLER.has(part) || wordToNumber(part) != null)) return true;
    return FILLER.has(lw) || BENIGN.has(lw) || MEASURE_WORDS.has(lw) || NARRATIVE_WORDS.has(lw)
      || STATE_WORDS.has(lw) || TITLES.has(lw)
      || SYMPTOM_CUES.some((c) => c.patterns.some((p) => anyMatch(lw, p)))
      || ACTION_CUES.some((c) => c.patterns.some((p) => anyMatch(lw, p)))
      // A typo'd finding is not a name either: "DIZINESS," at the head
      // of a note is dizziness misspelt, not a person.
      || fuzzyCueForWord(lw) != null;
  };
  // "Amina, two years, ..." — leading capitalised name followed by a
  // comma or a full stop. A SHOUTED leading word (no lowercase letters)
  // is weak evidence — dictation capitalises findings too — so when the
  // note also carries an explicit "name is X" / "called X", that wins.
  let m = text.match(/^\s*([A-Z][a-zA-Z'-]+)\s*[,.]/);
  if (m && !notAName(m[1])) {
    const shouted = !/[a-z]/.test(m[1]);
    // An explicit naming anywhere in the note — "name is X", "called
    // X", or a title plus name ("Dr Obi") — outranks a shouted opener.
    const explicitName = /\b(name is|called)\s+[A-Z]/i.test(text)
      || /\b(?:Mr|Mrs|Miss|Ms|Dr|Alhaji|Alhaja|Chief|Pastor)\.?\s+[A-Z]/i.test(text);
    if (!shouted || !explicitName) return tidy(m[1]);
  }
  // "name is Amina"
  m = text.match(/name is\s+([A-Z][a-zA-Z'-]+)/i);
  if (m) return tidy(m[1]);
  // "baby girl/boy called X"
  m = text.match(/called\s+([A-Z][a-zA-Z'-]+)/i);
  if (m) return tidy(m[1]);
  // "Mr Ade", "Mrs Bello", "Dr Sade" — a title plus a capitalised name,
  // wherever it sits in the note (dictated notes often end with it:
  // "... vomiting since last week, Mr Ade, 75 years old").
  m = text.match(/\b(?:Mr|Mrs|Miss|Ms|Dr|Alhaji|Alhaja|Chief|Pastor)\.?\s+([A-Z][a-zA-Z'-]+)/);
  if (m) return tidy(m[1]);
  // The same titles shouted in ALL CAPS ("MR ADE, 75 YEARS OLD").
  m = text.match(/\b(?:MR|MRS|MISS|MS|DR|ALHAJI|ALHAJA|CHIEF|PASTOR)\.?\s+([A-Z][a-zA-Z'-]+)/);
  if (m) return tidy(m[1]);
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
  // Texting shorthand for time words: "yday" is yesterday, "2day" is
  // today. They are recognised as a fallback only — a fuller duration
  // phrase elsewhere in the note ("runny nose for two months ... coughs
  // started yday") keeps the primary duration it already had.
  m = lower.match(/\b(since|started) yday\b/);
  if (m) return done(`${m[1]} yesterday`, 1, m);
  m = lower.match(/\b2day\b/);
  if (m) return done('today', 0, m);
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
  'have', 'had', 'having', 'been', 'being', 'be', 'on', 'in', 'at', 'to', 'of', 'it',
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
  'feeling', 'severe', 'bad', 'worst', 'mild',
  'yday', '2day', 'tmrw', 'tomorrow',
]);
// Measurement / administration words. A CHEW's note carries weights,
// doses and counts ("weighs 12 kg", "500mg paracetamol", "para 3",
// "used 6 pads", "paid 2000 naira") — that content is understood as
// record-keeping, never as an unmapped symptom, and its numbers must
// never leak into the age or the duration.
const MEASURE_WORDS = new Set([
  'kg', 'mg', 'ml', 'g', 'gram', 'grams', 'tablet', 'tablets', 'capsule',
  'capsules', 'dose', 'doses', 'weighs', 'weighing', 'weight', 'para',
  'gravida', 'pad', 'pads', 'naira', 'paid', 'used', 'children', 'twice',
  'daily',
]);
// Narrative words: how the patient arrived and where they live
// ("brought the baby", "came with her mother", "was sent by the
// school", "lives in the village"). Understood as story, not symptoms.
const NARRATIVE_WORDS = new Set([
  'brought', 'sent', 'school', 'lives', 'living', 'village',
  'accompanied', 'escorted', 'stays', 'staying', 'name', 'called',
]);
// Patient-state words: a clause built from these alone ("she is
// pregnant", "on her period", "breastfeeding") is understood even
// though no symptom cue matched it.
const STATE_WORDS = new Set([
  'pregnant', 'pregnancy', 'antenatal', 'breastfeeding', 'breastfeed',
  'menstruating', 'menstruation', 'menses', 'period',
]);
// Titles that precede a name ("Alhaja Risi") — understood words.
const TITLES = new Set(['mr', 'mrs', 'miss', 'ms', 'dr', 'alhaji', 'alhaja', 'chief', 'pastor']);
// Plain body words. On their own, next to understood content, they carry
// no finding ("yellow eyes" with a typo in "yellow" is still about the
// eyes) — an unknown CONTENT word beside them is what flags a clause.
const PLAIN_BODY_WORDS = new Set([
  'eye', 'eyes', 'ear', 'ears', 'head', 'chest', 'back', 'leg', 'legs',
  'arm', 'arms', 'hand', 'hands', 'foot', 'feet', 'nose', 'neck',
  'throat', 'stomach', 'belly', 'tummy', 'skin', 'finger', 'fingers',
  'toe', 'toes', 'knee', 'knees', 'breast', 'breasts', 'mouth', 'hair',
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
  const lc = clause.toLowerCase();
  // A clause is understood when EVERY word in it is accounted for: a
  // known word (filler, benign, negator, measure, narrative, body,
  // state, title), a number word, a recovered typo, the patient's own
  // name, a capitalised person/place mid-clause, or a word inside a
  // matched cue/action phrase. One unexplained content word — a
  // dictation wrong-word like "coffin" buried in a long clause — keeps
  // the whole clause on the not-understood list. (The old check excused
  // a clause when ANY cue matched anywhere in it, which hid exactly
  // those words.)
  const toks = [];
  const re = /[a-z']+/g;
  let tm;
  while ((tm = re.exec(lc)) !== null) toks.push({ w: tm[0], i: tm.index });
  // Capitalisation signals a person or place only in mixed-case text.
  // In a shouted (mostly uppercase) clause EVERY word is capitalised,
  // so the signal carries nothing and must stand down — otherwise a
  // wrong word like "COFFIN" hides behind it.
  const alpha = clause.replace(/[^a-zA-Z]/g, '');
  const mostlyCaps = alpha.length > 0 && (alpha.replace(/[^A-Z]/g, '').length / alpha.length) >= 0.7;
  const wordKnown = (t, idx) => FILLER.has(t.w) || BENIGN.has(t.w) || NEGATORS.has(t.w)
    || MEASURE_WORDS.has(t.w) || NARRATIVE_WORDS.has(t.w) || PLAIN_BODY_WORDS.has(t.w)
    || BODY_WORDS.has(t.w) || TITLES.has(t.w) || STATE_WORDS.has(t.w)
    || wordToNumber(t.w) != null
    || (ctx.fuzzyWords && ctx.fuzzyWords.has(t.w))
    || (ctx.name && ctx.name.toLowerCase() === t.w)
    // Proper-noun shape only: "Blessing", not a shouted "COFFIN" — an
    // ALL-CAPS word is dictation emphasis, not a person or a place,
    // and must not hide behind the capitalisation excuse.
    || (!mostlyCaps && idx > 0 && /^[A-Z][a-z']+$/.test(clause.slice(t.i, t.i + t.w.length)));
  const unknown = toks.filter((t, idx) => !wordKnown(t, idx));
  if (!unknown.length) return true;
  // Expensive path, only for clauses with an unexplained word: is the
  // word inside a matched finding phrase?
  const spans = [];
  for (const c of [...SYMPTOM_CUES, ...ACTION_CUES]) {
    for (const p of c.patterns) {
      // Genital bridge matches go through the phantom rejection: a
      // rejected bridge's span ("genitals coffin bumps") must not
      // excuse the unknown word it happens to cross.
      const flagged = c.id === 'genital_issue' && p.source.includes('{0,24}')
        ? collectBridgeMatches(lc, p, 4)
        : allMatchesFlagged(lc, p, 4);
      for (const mm of flagged) spans.push([mm.index, mm.index + mm.length]);
    }
  }
  return unknown.every((t) => spans.some(([a, b]) => t.i < b && t.i + t.w.length > a));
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
  const raw = String(rawText || '').trim().replace(/\s+/g, ' ');
  const lower = ` ${raw.toLowerCase()} `;
  // Pregnancy, like any finding, is governed by its LAST mention: a
  // note that says "pregnant" and then corrects itself with an explicit
  // "not pregnant" records not pregnant.
  const pregnant = (() => {
    let any = false;
    let last = null;
    for (const p of [/\bpregnan\w*/, /\bantenatal\b/, /\bexpecting a baby\b/]) {
      for (const mm of allMatchesFlagged(lower, p)) {
        any = true;
        if (!last || mm.index > last.index) last = mm;
      }
    }
    return any && !(last && last.negated);
  })();
  const breastfeeding = Boolean(firstPositiveMatch(lower, /\bbreastfeed\w*/, ['stopped']));
  const patientName = extractName(raw);
  const nameWords = new Set(
    patientName ? patientName.toLowerCase().split(/[\s'-]+/).filter(Boolean) : [],
  );
  // A word capitalised mid-sentence in the raw note is a person or a
  // place ("came with Blessing"), not a typo — the fuzzy pass leaves
  // those alone. In an ALL-CAPS note everything is shouted, so the
  // guard stands down and spelling decides.
  let capsSkip = null;
  const lettersOnly = raw.replace(/[^a-zA-Z]/g, '');
  const upperCount = (raw.match(/[A-Z]/g) || []).length;
  if (lettersOnly.length && upperCount / lettersOnly.length < 0.7) {
    capsSkip = new Set();
    const capRe = /[A-Za-z']+/g;
    let tm;
    while ((tm = capRe.exec(raw)) !== null) {
      const before = raw.slice(0, tm.index).trimEnd();
      const sentenceStart = before === '' || before.endsWith('.');
      // Proper-noun shape only: "Blessing", not a shouted "HEDACHE".
      if (!sentenceStart && /^[A-Z][a-z']*$/.test(tm[0])) capsSkip.add(tm.index + 1);
    }
  }
  const { symptoms, fuzzyWords } = findSymptoms(lower, nameWords, capsSkip);
  const actionsTaken = findCues(lower, ACTION_CUES).map((a) => a.label);
  const duration = extractDuration(lower);
  // Age is read from text with the duration span AND any obstetric
  // span masked out: "6 months pregnant" and "pregnant 6 months" state
  // how long the pregnancy has run — they are never the patient's age.
  let ageTextIn = maskSpan(lower, duration.span);
  for (const re of [/\b(?:\d+|[a-z]+)\s*(?:months?|weeks?)\s+pregnan\w*/g, /\bpregnan\w*\s+(?:of\s+)?(?:\d+|[a-z]+)\s*(?:months?|weeks?)\b(?!\s+old)/g]) {
    let mm;
    while ((mm = re.exec(lower)) !== null) {
      // A negated pregnancy mention ("not pregnant three months old")
      // is no obstetric span — the months there are the child's age.
      const pregIdx = mm.index + mm[0].indexOf('pregnan');
      if (isNegatedAt(lower, pregIdx)) continue;
      ageTextIn = maskSpan(ageTextIn, [mm.index, mm.index + mm[0].length]);
    }
  }
  const { ageText, ageMonths } = extractAge(ageTextIn);
  const unmapped = findUnmapped(raw, { name: patientName, fuzzyWords });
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
