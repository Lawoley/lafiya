// Lafiya — danger-sign rules engine (deterministic protocol rules).
//
// IMCI-style danger-sign logic for a trained Community Health Extension
// Worker. This is DECISION SUPPORT for a trained worker, never diagnosis:
// the flags restate the protocol checks a CHEW is trained to make, and the
// action on every red flag is referral. The rules are deterministic code —
// a safety check that waits for a network or a model is not a safety check,
// so this engine runs on-device, offline, every time.
//
// Pure and importable from Node for testing.

function has(structured, id) {
  return structured.symptomIds.includes(id);
}

/** Fast-breathing threshold (breaths/min) by age band, IMCI-style. */
export function fastBreathingThreshold(ageMonths) {
  if (ageMonths == null) return null;
  if (ageMonths < 2) return 60;
  if (ageMonths < 12) return 50;
  if (ageMonths < 60) return 40;
  return null; // adult thresholds handled by worker judgement
}

/**
 * Evaluate danger-sign flags for a structured note.
 * @returns {Array<{level:'red'|'amber', id:string, title:string, action:string, evidence:string}>}
 */
export function evaluateDangerSigns(structured) {
  const flags = [];
  const age = structured.ageMonths;
  const under5 = age != null && age < 60;

  const red = (id, title, action, evidence) => flags.push({ level: 'red', id, title, action, evidence });
  const amber = (id, title, action, evidence) => flags.push({ level: 'amber', id, title, action, evidence });

  // --- General danger signs (any age) ---
  if (has(structured, 'convulsions')) {
    red('convulsions', 'Convulsions', 'Refer urgently today. Keep the patient safe and on their side during a fit.', 'Convulsions recorded in the note.');
  }
  if (has(structured, 'unconscious') || has(structured, 'lethargic')) {
    red('lethargic', 'Lethargic or unconscious', 'Refer urgently today. Do not give food or drink.', 'Patient is lethargic, very sleepy, or unconscious.');
  }
  if (has(structured, 'vomiting_everything')) {
    red('vomiting_everything', 'Vomits everything', 'Refer today. The patient cannot keep fluids down.', 'Vomiting everything was recorded.');
  } else if (has(structured, 'not_eating')) {
    red('not_eating', 'Unable to eat or drink', 'Refer today. Inability to eat or drink is a general danger sign.', 'Not eating / not drinking was recorded.');
  }
  if (has(structured, 'sunken_eyes') && has(structured, 'diarrhoea')) {
    red('dehydration', 'Signs of dehydration', 'Start ORS now and refer today.', 'Sunken eyes with diarrhoea suggests dehydration.');
  }

  // --- Breathing ---
  if (has(structured, 'chest_indrawing')) {
    red('chest_indrawing', 'Chest indrawing', 'Refer urgently today. Chest indrawing is a severe sign.', 'Chest indrawing was recorded.');
  } else if (has(structured, 'fast_breathing')) {
    if (under5) {
      const t = fastBreathingThreshold(age);
      red('fast_breathing_u5', 'Fast breathing in a young child', `Refer today. Fast breathing (threshold ${t}/min at this age) with illness suggests pneumonia.`, 'Fast breathing recorded in a child under five.');
    } else {
      amber('fast_breathing', 'Fast breathing', 'Assess at the centre today; count the breathing rate for one full minute.', 'Fast breathing was recorded.');
    }
  }

  // --- Fever ---
  if (has(structured, 'fever')) {
    if (age != null && age < 2) {
      red('fever_infant', 'Fever in a baby under 2 months', 'Refer urgently today. Any fever at this age is serious.', 'Fever recorded in an infant under two months.');
    }
    if (has(structured, 'stiff_neck') || (has(structured, 'rash') && has(structured, 'headache'))) {
      red('fever_neck', 'Fever with stiff neck / rash', 'Refer urgently today. Consider meningitis.', 'Fever with stiff neck or rash and headache.');
    }
    if (structured.durationDays != null && structured.durationDays >= 3 && !flags.some((f) => f.level === 'red')) {
      amber('fever_long', 'Fever for 3 or more days', 'Test for malaria and review at the centre today.', 'Fever has lasted three days or more.');
    }
  }

  // --- Diarrhoea ---
  if (has(structured, 'blood_in_stool')) {
    red('blood_in_stool', 'Blood in stool', 'Refer today. Start ORS.', 'Blood in the stool was recorded.');
  } else if (has(structured, 'diarrhoea') && structured.durationDays != null && structured.durationDays >= 14) {
    amber('diarrhoea_long', 'Persistent diarrhoea (14+ days)', 'Review at the centre; continue ORS and zinc.', 'Diarrhoea has lasted fourteen days or more.');
  }

  // --- Pregnancy ---
  if (structured.pregnant) {
    if (has(structured, 'bleeding')) {
      red('preg_bleeding', 'Bleeding in pregnancy', 'Refer urgently today. Do not examine internally; keep her resting.', 'Bleeding recorded in pregnancy.');
    }
    if (has(structured, 'headache') && (has(structured, 'blurred_vision') || has(structured, 'swollen_feet'))) {
      red('preg_preeclampsia', 'Possible pre-eclampsia', 'Refer urgently today. Severe headache with blurred vision or swelling in pregnancy is an emergency.', 'Headache with blurred vision or swelling in pregnancy.');
    }
    if (has(structured, 'baby_not_moving')) {
      red('preg_no_movement', 'Baby not moving', 'Refer today for assessment of the baby.', 'Reduced or absent baby movement recorded.');
    }
    if (has(structured, 'convulsions')) {
      red('preg_convulsions', 'Convulsions in pregnancy', 'Refer urgently — emergency. Protect her from injury during the fit.', 'Convulsions recorded in pregnancy.');
    }
  }

  // --- Nutrition ---
  if (has(structured, 'wasting') || has(structured, 'swollen_feet')) {
    if (!structured.pregnant) {
      amber('malnutrition', 'Possible severe malnutrition', 'Measure MUAC and refer to the centre this week; same day if appetite is poor.', 'Visible wasting or swollen feet recorded.');
    }
  }

  // --- Ear ---
  // Fires on its own merits: ear discharge in a febrile infant is an
  // independent review item (mastoid risk), not noise to be suppressed
  // because another flag already stands.
  if (has(structured, 'ear_pain')) {
    amber('ear', 'Ear pain or discharge', 'Review at the centre; check for mastoid swelling behind the ear.', 'Ear pain or discharge recorded.');
  }

  // --- Abdominal pain (parsed as a cue; needs its own review rule) ---
  if (has(structured, 'abdominal_pain')) {
    if (structured.pregnant) {
      red('preg_abdominal_pain', 'Abdominal pain in pregnancy', 'Refer today. Abdominal pain in pregnancy needs same-day assessment at the centre.', 'Abdominal pain recorded in pregnancy.');
    } else {
      amber('abdominal_pain', 'Abdominal pain', 'Review at the centre today. Ask when it started, and check for vomiting, fever and a hard or swollen belly.', 'Abdominal pain was recorded.');
    }
  }

  // --- Malaria test positive (parsed as a cue; needs its own rule) ---
  if (has(structured, 'malaria_positive')) {
    amber('malaria_positive', 'Malaria test positive', 'Start the full antimalarial course today as the protocol directs, and review if she is not improving in two days.', 'A positive malaria test was recorded.');
  }

  // --- Milk discharge outside pregnancy / breastfeeding ---
  // Lactation in a woman who is neither pregnant nor breastfeeding is not a
  // danger sign, but it is never a "record and forget" finding either: it
  // needs a centre review. This is a flag to review, never a diagnosis.
  if (has(structured, 'lactation') && !structured.pregnant && !structured.breastfeeding) {
    amber('lactation_review', 'Milk discharge when not pregnant or breastfeeding', 'Review at the centre: do a pregnancy test, ask about medicines she is taking, and when it started.', 'Milk discharge (lactation) was recorded, and the note does not record pregnancy or breastfeeding.');
  }

  // --- Menstruation ---
  // A period that is simply ongoing is normal — there is deliberately no
  // rule for period_ongoing. A missed period in a woman of childbearing
  // age who is not recorded pregnant needs a pregnancy test; very heavy
  // period bleeding can cause dangerous blood loss.
  if (has(structured, 'missed_period') && !structured.pregnant && !(age != null && age >= 600)) {
    amber('missed_period', 'Missed period', 'Review at the centre: do a pregnancy test and ask when her last period was.', 'A missed, late or stopped period was recorded, and the note does not record pregnancy.');
  }
  if (has(structured, 'heavy_period')) {
    const flooding = /clot|flood|soaking/.test(String(structured.raw || '').toLowerCase());
    if (flooding || has(structured, 'dizziness') || has(structured, 'weakness')) {
      red('heavy_period', 'Very heavy period bleeding', 'Refer today. Very heavy period bleeding can cause dangerous blood loss; check for weakness or dizziness.', 'Heavy period bleeding with clots, flooding, dizziness or weakness was recorded.');
    } else {
      amber('heavy_period', 'Heavy period bleeding', 'Review at the centre today: ask how many pads she soaks through, and check for weakness or dizziness.', 'Heavy period bleeding was recorded.');
    }
  }

  // --- Genital / urinary (added in the parser rebuild, 30 Nov 2026) ---
  // A rash, bumps or sores on the genitals — above all in a child, or
  // lasting over a week — must be examined, never filed as nothing.
  if (has(structured, 'genital_issue')) {
    amber('genital_review', 'Genital rash / sores', 'Review at the centre: examine properly; ask about itching, pain, fever and new soaps or medicines.', 'A rash, bumps or sores on the genitals were recorded.');
  }
  if (has(structured, 'genital_discharge')) {
    amber('genital_discharge', 'Genital discharge', 'Review at the centre today; ask about pain, itching and fever, and treat as the protocol directs.', 'Genital discharge was recorded.');
  }
  if (has(structured, 'dysuria')) {
    amber('dysuria', 'Pain passing urine', 'Review at the centre today; test the urine if a test is available.', 'Pain or difficulty passing urine was recorded.');
  }
  if (has(structured, 'blood_in_urine')) {
    red('blood_in_urine', 'Blood in urine', 'Refer today. Blood in the urine needs same-day assessment.', 'Blood in the urine was recorded.');
  }

  // --- Blood in discharge ---
  // Where blood is coming from decides the urgency: from the chest it is
  // a same-day referral; from the nose it needs a centre review. These are
  // flags to review, never diagnoses.
  if (has(structured, 'coughing_blood')) {
    red('coughing_blood', 'Coughing up blood', 'Refer today. Coughing blood needs same-day assessment at the centre.', 'Coughing blood or blood-stained phlegm was recorded.');
  }
  const noseBleedLong = structured.durationDays == null || structured.durationDays >= 7;
  if (has(structured, 'blood_in_mucus') || (has(structured, 'nosebleed') && noseBleedLong)) {
    amber('nasal_blood', 'Blood in the mucus / nose bleeding', 'Review at the centre: ask how long, check inside the nose, ask about injury, medicines and other bleeding.', 'Blood-stained mucus or nose bleeding was recorded.');
  }
  // Bleeding from a stated place that no rule above covers (pregnancy
  // bleeding has its own red rule and is excluded here).
  const bleedingSx = structured.symptoms.find((s) => s.id === 'bleeding');
  if (bleedingSx && bleedingSx.location && !structured.pregnant
    && !flags.some((f) => ['coughing_blood', 'nasal_blood', 'blood_in_stool', 'blood_in_urine', 'preg_bleeding'].includes(f.id))) {
    amber('bleeding_review', 'Bleeding', 'Review at the centre today: find where the bleeding is from, check how much blood has been lost, and whether it has stopped.', `Bleeding (${bleedingSx.location}) was recorded.`);
  }

  // --- Skin that persists ---
  // Fires on its own merits, like the ear rule: a red flag elsewhere
  // gets the patient referred, but the sores still need their own
  // cleaning/dressing advice on the record — suppressing the amber
  // because a red stands loses that.
  if (has(structured, 'sores') || has(structured, 'wound')) {
    amber('skin_sores', 'Sores / wound', 'Review at the centre: clean and dress it, and check for spreading redness, pain or fever.', 'Sores or a wound were recorded.');
  } else if (has(structured, 'rash') && structured.durationDays != null && structured.durationDays >= 7) {
    amber('rash_long', 'Rash lasting a week or more', 'Review at the centre: ask about itching, pain, fever and new soaps or medicines.', 'A rash lasting seven days or more was recorded.');
  }

  // --- Bites ---
  if (has(structured, 'snake_bite')) {
    red('snake_bite', 'Snake bite', 'Refer urgently now. Keep the patient still and do not cut or suck the wound.', 'A snake bite was recorded.');
  } else if (has(structured, 'dog_bite')) {
    amber('dog_bite', 'Dog / animal bite', 'Wash the wound well with soap and water now, and review at the centre today for rabies vaccination.', 'A dog or animal bite was recorded.');
  }

  // --- FAIL-SAFE: unmapped content -------------------------------------
  // The parser lists anything health-like it could not map. That must
  // raise a review flag — the app may never print the green all-clear
  // over words it did not understand. Silence fails safe, never reassures.
  if (Array.isArray(structured.unmapped) && structured.unmapped.length) {
    amber(
      'not_understood',
      'Part of this note was not understood',
      'Review at the centre: ask the patient again about this part and examine — do not rely on the check for words the app could not read.',
      `Not understood: "${structured.unmapped.join('"; "')}"`,
    );
  }

  // Sort: reds first, stable order otherwise.
  return flags.sort((a, b) => (a.level === b.level ? 0 : a.level === 'red' ? -1 : 1));
}

/** Highest severity in a flag list: 'red' | 'amber' | null */
export function worstLevel(flags) {
  if (flags.some((f) => f.level === 'red')) return 'red';
  if (flags.some((f) => f.level === 'amber')) return 'amber';
  return null;
}

/**
 * Incremental cue scan for live flagging (used by the Field variant while a
 * note is being dictated): returns the danger-relevant cue ids present in a
 * partial text, so the UI can warn before structuring is even run.
 */
export function scanDangerCues(text) {
  const lower = ` ${String(text || '').toLowerCase()} `;
  const ids = [];
  const checks = [
    ['convulsions', /convuls|fits?\b|jerking|seizure/],
    ['unconscious', /unconscious|passed out|won'?t wake|not responding|very sleepy|lethargic|floppy/],
    ['chest_indrawing', /chest (pulling|drawing|sucking) in|indrawing|ribs showing/],
    ['fast_breathing', /breathing (fast|quickly|rapidly)|fast breathing|breathless|panting/],
    ['not_eating', /not eating|won'?t eat|refus\w+ (food|to eat)|not drinking|can'?t (eat|drink|breastfeed)/],
    ['vomiting_everything', /vomit\w* everything|vomit\w* all/],
    ['blood_in_stool', /blood\w* in (the )?stool|bloody stool/],
    ['bleeding', /bleeding|losing blood/],
    ['baby_not_moving', /baby (is )?not moving|baby stopped moving|no (fetal|baby) movement/],
  ];
  for (const [id, re] of checks) if (re.test(lower)) ids.push(id);
  return ids;
}
