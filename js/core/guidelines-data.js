// Lafiya — on-device guideline knowledge pack.
//
// A compact pack of protocol reminders for Community Health Extension
// Workers, in the shape of the contest architecture: the pack is the kind
// of condensed knowledge the CLOUD phase prepares (from official guideline
// documents) and the OFFLINE phase carries on the phone. This bundled v1 is
// hand-condensed from public IMCI-style guidance; the shipped product would
// regenerate it from the official documents through Firebase AI Logic.
//
// Content is decision support for a trained worker — protocol reminders,
// never a substitute for training or for referral judgement.

export const GUIDELINE_PACK = [
  {
    id: 'danger-signs',
    title: 'General danger signs — check every sick child',
    keywords: ['danger', 'signs', 'emergency', 'refer', 'serious', 'check'],
    body: 'For every sick child, check the four general danger signs: (1) unable to drink or breastfeed, (2) vomits everything, (3) convulsions, (4) lethargic or unconscious. Any one of them means the child needs urgent referral. Also refer urgently for chest indrawing, and for any fever in a baby under 2 months.',
  },
  {
    id: 'fast-breathing',
    title: 'Fast breathing and pneumonia',
    keywords: ['breathing', 'fast', 'pneumonia', 'cough', 'chest', 'breaths', 'rate'],
    body: 'Count breaths for one full minute while the child is calm. Fast breathing: 60 or more per minute under 2 months; 50 or more from 2 to 12 months; 40 or more from 12 months to 5 years. Fast breathing suggests pneumonia — refer the same day. Chest indrawing is more severe: refer urgently.',
  },
  {
    id: 'fever-malaria',
    title: 'Fever — test for malaria',
    keywords: ['fever', 'malaria', 'test', 'rdt', 'temperature', 'hot'],
    body: 'In a malaria area, test every fever with an RDT before treating. Treat confirmed malaria with the full ACT course and explain that all doses must be finished even when the fever stops. Fever for 3 or more days, fever with stiff neck, or fever with a rash needs same-day centre review. Paracetamol may be given for comfort: dose by weight, not by age alone.',
  },
  {
    id: 'diarrhoea-ors',
    title: 'Diarrhoea — ORS and zinc',
    keywords: ['diarrhoea', 'diarrhea', 'ors', 'zinc', 'stool', 'dehydration', 'rehydration'],
    body: 'Start ORS immediately: small sips often, after every loose stool give roughly 50–100 ml for a child under 2 years and 100–200 ml over 2 years. Give zinc daily for 10–14 days (10 mg under 6 months, 20 mg above). Blood in the stool, sunken eyes, skin pinch going back slowly, or a child who cannot drink means refer today.',
  },
  {
    id: 'ors-prep',
    title: 'Preparing ORS correctly',
    keywords: ['prepare', 'ors', 'mix', 'sachet', 'water', 'solution'],
    body: 'Mix one full sachet in exactly 1 litre of clean drinking water. Do not add sugar or salt. Taste should be no saltier than tears. Use within 24 hours, then discard and make fresh. If no sachet is available, refer to the centre rather than guessing a home mix for a dehydrated child.',
  },
  {
    id: 'paracetamol-dose',
    title: 'Paracetamol dosing by weight',
    keywords: ['paracetamol', 'dose', 'dosage', 'mg', 'weight', 'pain'],
    body: 'Paracetamol: 10–15 mg per kg per dose, up to 4 times in 24 hours. Examples: a 5 kg baby gets about 60 mg (2.5 ml of 120 mg/5 ml syrup); a 10 kg child about 120 mg (5 ml); a 15 kg child about 180–240 mg. When unsure of the weight, weigh the child — do not guess for babies under 3 months; refer instead.',
  },
  {
    id: 'pregnancy-danger',
    title: 'Danger signs in pregnancy',
    keywords: ['pregnant', 'pregnancy', 'antenatal', 'bleeding', 'headache', 'vision', 'swelling', 'baby moving'],
    body: 'Refer urgently, the same day, for: any vaginal bleeding; severe headache with blurred vision or swollen face/hands (possible pre-eclampsia); convulsions; severe abdominal pain; fever; or a baby that has stopped moving. Do not perform an internal examination on a bleeding pregnant woman; keep her resting and arrange transport.',
  },
  {
    id: 'newborn',
    title: 'Newborn — the first month',
    keywords: ['newborn', 'baby', 'cord', 'breastfeeding', 'young infant', 'month'],
    body: 'Refer urgently any baby under 2 months with fever, fast breathing (60 or more per minute), poor feeding, convulsions, or yellow skin spreading to the body. Keep the cord clean and dry — nothing on it. Breastfeed exclusively, day and night, and keep the baby warm against the mother’s chest.',
  },
  {
    id: 'immunisation',
    title: 'Immunisation schedule (Nigeria, summary)',
    keywords: ['immunisation', 'immunization', 'vaccine', 'vaccination', 'schedule', 'pentavalent', 'measles', 'bcg'],
    body: 'Summary of the routine schedule: at birth — BCG, OPV0, Hepatitis B. At 6, 10 and 14 weeks — Pentavalent, OPV, PCV and Rotavirus doses. At 9 months — Measles and Yellow Fever. Always check the child’s card at every visit, whatever the visit is for, and send missed children to the next session — never turn a child away for being late.',
  },
  {
    id: 'malnutrition',
    title: 'Malnutrition — MUAC and referral',
    keywords: ['malnutrition', 'muac', 'wasting', 'thin', 'swollen', 'oedema', 'nutrition'],
    body: 'Measure MUAC on every under-five you are worried about. Red (under 115 mm) means severe acute malnutrition: refer to the centre, same day if appetite is poor or there is swelling of both feet. Yellow (115–124 mm) means moderate: enrol for supplementary feeding and review weekly. Swelling of both feet is a danger sign at any MUAC.',
  },
  {
    id: 'breastfeeding',
    title: 'Breastfeeding guidance',
    keywords: ['breastfeeding', 'breast', 'milk', 'feeding', 'weaning', 'food'],
    body: 'Exclusive breastfeeding for the first 6 months — no water, no formula, no pap. From 6 months, add soft family foods while continuing breastfeeding to 2 years and beyond. During any illness, breastfeed more often, not less; a sick child who stops feeding is showing a danger sign.',
  },
];

/** Keyword-score search over the pack. Returns entries best-first. */
export function searchGuidelines(query, limit = 3) {
  const words = String(query || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (!words.length) return [];
  const scored = GUIDELINE_PACK.map((entry) => {
    let score = 0;
    const hay = `${entry.title.toLowerCase()} ${entry.body.toLowerCase()}`;
    for (const w of words) {
      if (entry.keywords.some((k) => k.includes(w) || w.includes(k))) score += 3;
      if (hay.includes(w)) score += 1;
    }
    return { entry, score };
  }).filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.entry);
}
