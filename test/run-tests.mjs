// Lafiya (Field variant) — end-to-end logic tests. Run: node test/run-tests.mjs
// Covers the shared engines, this variant's model-first/parser-verified
// merge, the live scan used during dictation, and the Centre drafts.
import assert from 'node:assert';
import { parseVisitNote, summariseNote } from '../js/core/parse-note.js';
import { evaluateDangerSigns } from '../js/core/danger-signs.js';
import { createRouter, MODES, InferenceUnavailableError } from '../js/ai/router.js';
import { structureVisit, liveScan, mergeModelStructure, explainSimply, draftReferralLetter } from '../js/pipeline.js';
import { runFuzzBattery } from './fuzz-battery.mjs';

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };
const okAsync = async (name, fn) => { await fn(); passed++; console.log(`  ✓ ${name}`); };

const HERO = 'Amina, two years, fever since yesterday, not eating, breathing fast';

console.log('Shared engines — hero note');
ok('parser + rules raise the two red flags', () => {
  const flags = evaluateDangerSigns(parseVisitNote(HERO));
  const ids = flags.filter((f) => f.level === 'red').map((f) => f.id);
  assert.ok(ids.includes('fast_breathing_u5') && ids.includes('not_eating'));
});

console.log('Verifier — mergeModelStructure');
ok('a symptom the model dropped is restored (union, parser cannot lose)', () => {
  const parsed = parseVisitNote(HERO);
  const merged = mergeModelStructure({ patientName: 'Amina', ageMonths: 24, symptoms: ['fever', 'fast_breathing'] }, parsed);
  assert.ok(merged.structured.symptomIds.includes('not_eating'));
  assert.ok(merged.corrections.some((c) => c.includes('restored')));
});
ok('invented model symptom ids are filtered out', () => {
  const parsed = parseVisitNote(HERO);
  const merged = mergeModelStructure({ symptoms: ['fever', 'telepathy'] }, parsed);
  assert.ok(!merged.structured.symptomIds.includes('telepathy'));
});
ok('age disagreement: the checker wins and logs it', () => {
  const parsed = parseVisitNote(HERO);
  const merged = mergeModelStructure({ ageMonths: 30, symptoms: ['fever', 'not_eating', 'fast_breathing'] }, parsed);
  assert.equal(merged.structured.ageMonths, 24);
  assert.ok(merged.corrections.some((c) => c.includes('Age disagreement')));
});
ok('model fills a name the checker missed', () => {
  const parsed = parseVisitNote('two years old, fever since yesterday');
  assert.equal(parsed.patientName, null);
  const merged = mergeModelStructure({ patientName: 'Amina', symptoms: ['fever'] }, parsed);
  assert.equal(merged.structured.patientName, 'Amina');
});
ok('unusable model output falls back to the parse', () => {
  const parsed = parseVisitNote(HERO);
  const merged = mergeModelStructure(null, parsed);
  assert.equal(merged.structured.patientName, 'Amina');
  assert.ok(merged.corrections.length >= 1);
});

console.log('Live scan — flagging during dictation');
ok('partial note already surfaces the fast-breathing cue', () => {
  const scan = liveScan('Amina, two years, breathing fast');
  assert.ok(scan.cueIds.includes('fast_breathing'));
});
ok('full hero text raises live red flags before structuring', () => {
  const scan = liveScan(HERO);
  assert.ok(scan.flags.some((f) => f.level === 'red' && f.id === 'fast_breathing_u5'));
  assert.ok(scan.flags.some((f) => f.level === 'red' && f.id === 'not_eating'));
});
ok('empty text scans clean', () => {
  const scan = liveScan('');
  assert.equal(scan.flags.length, 0);
  assert.equal(scan.cueIds.length, 0);
});

console.log('Pipeline — hero end to end (no local model in Node)');
await okAsync('structureVisit degrades to the checker and says so', async () => {
  const r = await structureVisit(HERO);
  assert.equal(r.summaryServedBy, 'local-rules');
  assert.ok(r.corrections.some((c) => c.includes('unavailable')));
  assert.ok(r.flags.length >= 2);
  assert.ok(r.summary.includes('Amina'));
});
await okAsync('explainSimply stays on-device', async () => {
  const r = await explainSimply('Administer paracetamol twice daily.');
  assert.equal(r.servedBy, 'local-rules');
  assert.ok(r.text.toLowerCase().includes('morning and night'));
});
await okAsync('referral draft is a labelled cloud preview', async () => {
  const { structured, flags, summary } = await structureVisit(HERO);
  const r = await draftReferralLetter({ createdAt: Date.now(), structured, flags, summary });
  assert.equal(r.servedBy, 'cloud-preview');
  assert.ok(r.text.includes('Amina'));
});

console.log('Router — mode enforcement');
await okAsync('on-device-only never calls cloud', async () => {
  let cloudCalls = 0;
  const router = createRouter({
    onDevice: async () => { throw new Error('nano missing'); },
    cloud: async () => { cloudCalls++; return 'x'; },
  });
  await assert.rejects(router.generate({ feature: 'x', mode: MODES.ON_DEVICE_ONLY, prompt: 'p' }), InferenceUnavailableError);
  assert.equal(cloudCalls, 0);
});

console.log('Router — bounded waits (a hang degrades exactly like a failure)');
const hang = () => new Promise(() => {});
await okAsync('a hanging cloud call falls back to the labelled preview draft', async () => {
  const router = createRouter({ cloud: hang, previewDraft: () => 'draft', cloudTimeoutMs: 25 });
  const r = await router.generate({ feature: 'x', mode: MODES.CLOUD_ONLY, prompt: 'p' });
  assert.equal(r.servedBy, 'cloud-preview');
  assert.equal(r.text, 'draft');
});
await okAsync('a hanging on-device call in prefer mode falls back to the cloud', async () => {
  const router = createRouter({ onDevice: hang, cloud: async () => 'cloud text', onDeviceTimeoutMs: 25 });
  const r = await router.generate({ feature: 'x', mode: MODES.PREFER_ON_DEVICE, prompt: 'p' });
  assert.equal(r.servedBy, 'cloud');
  assert.equal(r.text, 'cloud text');
});
await okAsync('a hanging on-device-only call falls back to the deterministic engine', async () => {
  const router = createRouter({ onDevice: hang, onDeviceTimeoutMs: 25 });
  const r = await router.generate({ feature: 'x', mode: MODES.ON_DEVICE_ONLY, prompt: 'p', localFallback: () => 'rules text' });
  assert.equal(r.servedBy, 'local-rules');
  assert.equal(r.text, 'rules text');
});

console.log('Parser — negation and lactation (Joseph\'s live-test sentence, 30 Nov)');
const JOSEPH_NOTE = 'Emm, 22 years, lactation slightly, not pregnant as period is currently ongoing, no pain in breasts';
ok('"not pregnant" parses as NOT pregnant', () => {
  assert.equal(parseVisitNote(JOSEPH_NOTE).pregnant, false);
});
ok('summary of that note does not call her pregnant', () => {
  const s = summariseNote(parseVisitNote(JOSEPH_NOTE));
  assert.ok(!s.includes(', pregnant') && !s.includes('pregnant:'));
});
ok('lactation is captured as a recorded symptom', () => {
  assert.ok(parseVisitNote(JOSEPH_NOTE).symptomIds.includes('lactation'));
});
ok('lactation outside pregnancy/breastfeeding raises the amber review flag, no pregnancy flags', () => {
  const flags = evaluateDangerSigns(parseVisitNote(JOSEPH_NOTE));
  const f = flags.find((x) => x.id === 'lactation_review');
  assert.ok(f && f.level === 'amber');
  assert.ok(!flags.some((x) => x.id.startsWith('preg_')));
});
ok('"no fever" records no fever and raises no flags', () => {
  const s = parseVisitNote('Bello, three years, no fever, drinking well');
  assert.ok(!s.symptomIds.includes('fever'));
  assert.equal(evaluateDangerSigns(s).length, 0);
});
ok('"denies vomiting" and "no diarrhoea" record neither', () => {
  const s = parseVisitNote('Sade, five years, denies vomiting, no diarrhoea');
  assert.ok(!s.symptomIds.includes('vomiting'));
  assert.ok(!s.symptomIds.includes('diarrhoea'));
});
ok('"no stomach pain" records no abdominal pain', () => {
  const s = parseVisitNote('Funke, 30 years, no stomach pain');
  assert.ok(!s.symptomIds.includes('abdominal_pain'));
});
ok('"not eating" still raises the red not-eating flag', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Amina, two years, not eating'));
  assert.ok(flags.some((f) => f.id === 'not_eating' && f.level === 'red'));
});
ok('a real pregnancy still parses pregnant and bleeding still flags red', () => {
  const s = parseVisitNote('Funke, 25 years, pregnant, bleeding');
  assert.equal(s.pregnant, true);
  assert.ok(evaluateDangerSigns(s).some((f) => f.id === 'preg_bleeding' && f.level === 'red'));
});
ok('recorded abdominal pain raises an amber review flag', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Funke, 30 years, stomach pain since yesterday'));
  assert.ok(flags.some((f) => f.id === 'abdominal_pain' && f.level === 'amber'));
});
ok('a positive malaria test raises an amber flag', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Bello, four years, fever, malaria test positive'));
  assert.ok(flags.some((f) => f.id === 'malaria_positive' && f.level === 'amber'));
});

console.log('Parser rebuild — acceptance (Joseph\'s live tests, 30 Nov 2026)');
const AYO = 'Ayo, red bumps all over penis for two weeks, 5 years old';
ok('Ayo: age is 5 years — the 2 weeks are the duration, not the age', () => {
  const s = parseVisitNote(AYO);
  assert.equal(s.ageMonths, 60);
  assert.equal(s.ageText, '5 years');
  assert.equal(s.durationDays, 14);
  assert.equal(s.durationText, 'for 2 weeks');
});
ok('Ayo: genital rash is recorded, with its location', () => {
  const s = parseVisitNote(AYO);
  assert.ok(s.symptomIds.includes('genital_issue'));
  assert.ok(s.symptomIds.includes('bumps'));
  assert.equal(s.symptoms.find((x) => x.id === 'genital_issue').location, 'genitals');
});
ok('Ayo: amber genital review is raised — no all-clear over a genital rash', () => {
  const flags = evaluateDangerSigns(parseVisitNote(AYO));
  assert.ok(flags.length > 0);
  assert.ok(flags.some((f) => f.id === 'genital_review' && f.level === 'amber'));
});
ok('Emm sentence: unchanged correct result after the rebuild', () => {
  const s = parseVisitNote(JOSEPH_NOTE);
  assert.equal(s.pregnant, false);
  assert.ok(s.symptomIds.includes('lactation'));
  assert.deepEqual(s.unmapped, []);
  assert.ok(evaluateDangerSigns(s).some((f) => f.id === 'lactation_review' && f.level === 'amber'));
});
ok('order-shuffled Ayo gives the same parse', () => {
  const a = parseVisitNote(AYO);
  const b = parseVisitNote('Ayo, 5 years old, for two weeks, red bumps all over penis');
  assert.equal(b.ageMonths, a.ageMonths);
  assert.equal(b.durationDays, a.durationDays);
  assert.deepEqual([...b.symptomIds].sort(), [...a.symptomIds].sort());
  assert.deepEqual(
    evaluateDangerSigns(b).map((f) => f.id).sort(),
    evaluateDangerSigns(a).map((f) => f.id).sort(),
  );
});
ok('order-shuffled Emm gives the same parse', () => {
  const b = parseVisitNote('Emm, not pregnant, lactation slightly, 22 years, no pain in breasts, period currently ongoing');
  assert.equal(b.pregnant, false);
  assert.equal(b.ageMonths, 264);
  assert.ok(b.symptomIds.includes('lactation'));
  assert.deepEqual(b.unmapped, []);
});
ok('unknown symptom (knee clicks): not-understood amber, never the all-clear', () => {
  const s = parseVisitNote('her left knee clicks when she walks');
  assert.ok(s.unmapped.length >= 1);
  assert.ok(s.unmapped.join(' ').includes('knee'));
  const flags = evaluateDangerSigns(s);
  assert.ok(flags.some((f) => f.id === 'not_understood' && f.level === 'amber'));
});
ok('age/duration trap: "for 3 days, 4 years old"', () => {
  const s = parseVisitNote('Bello, for 3 days, 4 years old, fever');
  assert.equal(s.durationDays, 3);
  assert.equal(s.ageMonths, 48);
});
ok('age/duration trap: "2 months old, sick since yesterday"', () => {
  const s = parseVisitNote('2 months old, sick since yesterday');
  assert.equal(s.ageMonths, 2);
  assert.equal(s.durationDays, 1);
  assert.equal(s.durationText, 'since yesterday');
});

console.log('Parser — Mr Ade sentence (Joseph\'s live test, 30 Nov 2026)');
const ADE = 'Cancer for five years now, vomiting since last week, Mr Ade, 75 years old';
ok('Mr Ade: age is 75 years — the five years are the cancer history, not the age', () => {
  const s = parseVisitNote(ADE);
  assert.equal(s.ageMonths, 900);
  assert.equal(s.ageText, '75 years');
});
ok('Mr Ade: vomiting recorded, "since last week" is the duration', () => {
  const s = parseVisitNote(ADE);
  assert.ok(s.symptomIds.includes('vomiting'));
  assert.equal(s.durationText, 'since last week');
  assert.equal(s.durationDays, 7);
});
ok('Mr Ade: name extracted from the title + name at the end of the note', () => {
  assert.equal(parseVisitNote(ADE).patientName, 'Ade');
});
ok('Mr Ade: "cancer" surfaces as unmapped — the not-understood amber fires, no all-clear', () => {
  const s = parseVisitNote(ADE);
  assert.ok(s.unmapped.join(' ').includes('cancer'));
  const flags = evaluateDangerSigns(s);
  assert.ok(flags.length > 0);
  assert.ok(flags.some((f) => f.id === 'not_understood' && f.level === 'amber'));
});
ok('dictation error "committing": lands in unmapped, amber fires, never an all-clear', () => {
  const s = parseVisitNote('Cancer for five years now, committing since last week, Mr Ade, 75 years old');
  assert.ok(!s.symptomIds.includes('vomiting'));
  assert.ok(s.unmapped.join(' ').includes('committing'));
  const flags = evaluateDangerSigns(s);
  assert.ok(flags.length > 0);
  assert.ok(flags.some((f) => f.id === 'not_understood' && f.level === 'amber'));
});

console.log('Parser — blood in discharge (Bisi live test, 30 Nov 2026)');
const BISI = 'Runny nose for two months now, with blood stained mucus. Name is Bisi, 21 years old, coughs started yday and are really painful';
ok('Bisi: name, age and duration are read as before', () => {
  const s = parseVisitNote(BISI);
  assert.equal(s.patientName, 'Bisi');
  assert.equal(s.ageMonths, 252);
  assert.equal(s.ageText, '21 years');
  assert.equal(s.durationText, 'for 2 months');
  assert.equal(s.durationDays, 60);
});
ok('Bisi: blood-stained mucus is a recorded symptom with its location — not an unknown word', () => {
  const s = parseVisitNote(BISI);
  assert.ok(s.symptomIds.includes('blood_in_mucus'));
  const sx = s.symptoms.find((x) => x.id === 'blood_in_mucus');
  assert.equal(sx.location, 'nose');
  assert.equal(sx.label, 'Blood-stained mucus (nose)');
  assert.ok(!s.unmapped.join(' ').includes('blood'));
  assert.deepEqual(s.unmapped, []);
});
ok('Bisi: cough and pain are still recorded', () => {
  const s = parseVisitNote(BISI);
  assert.ok(s.symptomIds.includes('cough'));
  assert.ok(s.symptomIds.includes('pain'));
  assert.ok(s.symptomIds.includes('cold'));
});
ok('Bisi: the nasal-blood amber fires — and no not-understood flag, no red', () => {
  const flags = evaluateDangerSigns(parseVisitNote(BISI));
  assert.ok(flags.some((f) => f.id === 'nasal_blood' && f.level === 'amber'));
  assert.ok(!flags.some((f) => f.id === 'not_understood'));
  assert.ok(!flags.some((f) => f.level === 'red'));
});
ok('coughing blood raises the RED refer-today flag', () => {
  const s = parseVisitNote('Bello, six years, coughing blood since yesterday');
  assert.ok(s.symptomIds.includes('coughing_blood'));
  const flags = evaluateDangerSigns(s);
  assert.ok(flags.some((f) => f.id === 'coughing_blood' && f.level === 'red'));
});
ok('nose bleeding lasting over a week raises the nasal-blood amber', () => {
  const s = parseVisitNote('Funke, 30 years, nose bleeding for two weeks');
  assert.ok(s.symptomIds.includes('nosebleed'));
  const flags = evaluateDangerSigns(s);
  assert.ok(flags.some((f) => f.id === 'nasal_blood' && f.level === 'amber'));
});
ok('bleeding from a stated place with no other rule raises the review amber', () => {
  const s = parseVisitNote('Sade, 40 years, bleeding from the hand since yesterday');
  const sx = s.symptoms.find((x) => x.id === 'bleeding');
  assert.ok(sx && sx.location === 'hand');
  const flags = evaluateDangerSigns(s);
  assert.ok(flags.some((f) => f.id === 'bleeding_review' && f.level === 'amber'));
});

console.log('Parser — menstruation (Joseph\'s direction, 30 Nov 2026)');
ok('"period is currently ongoing" records menstruation ongoing — and no period flag', () => {
  const s = parseVisitNote(JOSEPH_NOTE);
  assert.ok(s.symptomIds.includes('period_ongoing'));
  const flags = evaluateDangerSigns(s);
  assert.ok(!flags.some((f) => f.id === 'missed_period' || f.id === 'heavy_period'));
});
ok('a period that is simply ongoing, on its own, raises no flag at all', () => {
  const s = parseVisitNote('Bisi, 21 years, on her period');
  assert.ok(s.symptomIds.includes('period_ongoing'));
  assert.equal(evaluateDangerSigns(s).length, 0);
});
ok('missed period, not pregnant: the pregnancy-test amber fires', () => {
  const s = parseVisitNote('Funke, 28 years, missed her period, no fever');
  assert.equal(s.pregnant, false);
  assert.ok(s.symptomIds.includes('missed_period'));
  const f = evaluateDangerSigns(s).find((x) => x.id === 'missed_period');
  assert.ok(f && f.level === 'amber');
  assert.equal(f.action, 'Review at the centre: do a pregnancy test and ask when her last period was.');
});
ok('missed period while recorded pregnant raises no missed-period flag', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Funke, 28 years, pregnant, missed her period'));
  assert.ok(!flags.some((f) => f.id === 'missed_period'));
});
ok('a stopped period at 62 raises no missed-period flag (not childbearing age)', () => {
  const s = parseVisitNote('Mrs Bello, 62 years, period stopped');
  assert.ok(s.symptomIds.includes('missed_period'));
  assert.ok(!evaluateDangerSigns(s).some((f) => f.id === 'missed_period'));
});
ok('heavy period without clots or weakness is an amber review', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Sade, 35 years, heavy period since yesterday'));
  const f = flags.find((x) => x.id === 'heavy_period');
  assert.ok(f && f.level === 'amber');
});
ok('heavy period with clots is RED', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Sade, 35 years, heavy period with clots'));
  assert.ok(flags.some((f) => f.id === 'heavy_period' && f.level === 'red'));
});
ok('heavy period with dizziness is RED', () => {
  const flags = evaluateDangerSigns(parseVisitNote('Sade, 35 years, heavy period, feeling dizzy'));
  assert.ok(flags.some((f) => f.id === 'heavy_period' && f.level === 'red'));
});
ok('painful period is recorded', () => {
  assert.ok(parseVisitNote('Kemi, 19 years, period pain since yesterday').symptomIds.includes('period_pain'));
});

console.log('Parser — typos, local terms, shorthand (Joseph\'s direction, 30 Nov 2026)');
ok('typo "vomting" is recorded as vomiting', () => {
  const s = parseVisitNote('Bello, six years, vomting since yesterday');
  assert.ok(s.symptomIds.includes('vomiting'));
  assert.deepEqual(s.unmapped, []);
});
ok('typos "fevr" and "diarhoea" are recorded as fever and diarrhoea', () => {
  const s = parseVisitNote('Sade, five years, fevr and diarhoea');
  assert.ok(s.symptomIds.includes('fever'));
  assert.ok(s.symptomIds.includes('diarrhoea'));
  assert.deepEqual(s.unmapped, []);
});
ok('typos "sweling" and "hedache" are recorded as swelling and headache', () => {
  const s = parseVisitNote('Funke, 30 years, sweling on the ankle, hedache');
  assert.ok(s.symptomIds.includes('swelling'));
  assert.ok(s.symptomIds.includes('headache'));
});
ok('a negated typo is a denial, not a symptom and not an unknown word', () => {
  const s = parseVisitNote('Bello, three years, no vomting, drinking well');
  assert.ok(!s.symptomIds.includes('vomiting'));
  assert.deepEqual(s.unmapped, []);
  assert.equal(evaluateDangerSigns(s).length, 0);
});
ok('fuzzy matching refuses to guess: "severe" alone never becomes fever', () => {
  const s = parseVisitNote('Bello, five years, severe');
  assert.ok(!s.symptomIds.includes('fever'));
});
ok('fuzzy matching refuses blood: "blod in the urine" is shown back, not guessed', () => {
  const s = parseVisitNote('Bello, five years, blod in the urine');
  assert.ok(!s.symptomIds.includes('blood_in_urine'));
  assert.ok(s.unmapped.join(' ').includes('blod'));
  assert.ok(evaluateDangerSigns(s).some((f) => f.id === 'not_understood' && f.level === 'amber'));
});
ok('a name is not a symptom: "came with Blessing" records no bleeding', () => {
  const s = parseVisitNote('Bello, three years, came with Blessing, no fever');
  assert.ok(!s.symptomIds.includes('bleeding'));
  assert.deepEqual(s.unmapped, []);
});
ok('"yday" is yesterday: "vomiting started yday" gives a one-day duration', () => {
  const s = parseVisitNote('Bello, six years, vomiting started yday');
  assert.equal(s.durationText, 'started yesterday');
  assert.equal(s.durationDays, 1);
  assert.deepEqual(s.unmapped, []);
});
ok('"2day" is today', () => {
  const s = parseVisitNote('Bello, six years, vomiting started 2day');
  assert.equal(s.durationText, 'today');
  assert.equal(s.durationDays, 0);
  assert.deepEqual(s.unmapped, []);
});
ok('"apollo" is conjunctivitis — its own mapping, nothing else', () => {
  const s = parseVisitNote('Kemi, 18 years, apollo');
  assert.deepEqual(s.symptomIds, ['conjunctivitis']);
  assert.deepEqual(s.unmapped, []);
});
ok('"iba" is fever', () => {
  const s = parseVisitNote('Sade, 30 years, iba since yesterday');
  assert.ok(s.symptomIds.includes('fever'));
  assert.deepEqual(s.unmapped, []);
});
ok('"jedijedi" and "piles" are haemorrhoids', () => {
  assert.ok(parseVisitNote('Musa, 45 years, jedijedi').symptomIds.includes('haemorrhoids'));
  assert.ok(parseVisitNote('Tunde, 50 years, piles').symptomIds.includes('haemorrhoids'));
});
ok('"running stomach" is diarrhoea', () => {
  const s = parseVisitNote('Ayo, 7 years, running stomach since yesterday');
  assert.ok(s.symptomIds.includes('diarrhoea'));
});
ok('"whitlow on the finger" is swelling on the finger; bare "whitlow" is swelling', () => {
  const s = parseVisitNote('Funke, 25 years, whitlow on the finger');
  const sx = s.symptoms.find((x) => x.id === 'swelling');
  assert.ok(sx && sx.location === 'finger');
  const bare = parseVisitNote('Funke, 25 years, whitlow');
  const bx = bare.symptoms.find((x) => x.id === 'swelling');
  assert.ok(bx && !bx.location);
});
ok('stated then negated later: "had fever, no fever now" records no fever and no flags', () => {
  const s = parseVisitNote('Amina, two years, had fever, no fever now, drinking well');
  assert.ok(!s.symptomIds.includes('fever'));
  assert.equal(evaluateDangerSigns(s).length, 0);
});
ok('pregnancy corrected later: "pregnant, not pregnant" records not pregnant', () => {
  assert.equal(parseVisitNote('Funke, 25 years, she is pregnant, not pregnant').pregnant, false);
});
ok('"6 months pregnant" is not an age: with a stated age the age wins', () => {
  const s = parseVisitNote('Funke, 25 years, 6 months pregnant');
  assert.equal(s.pregnant, true);
  assert.equal(s.ageMonths, 300);
});
ok('"6 months pregnant" alone leaves the age unstated', () => {
  const s = parseVisitNote('Funke, 6 months pregnant');
  assert.equal(s.pregnant, true);
  assert.equal(s.ageMonths, null);
});
ok('"pregnant for 3 months" is a duration/state, not an age', () => {
  const s = parseVisitNote('Funke, 25 years, pregnant for 3 months');
  assert.equal(s.ageMonths, 300);
  assert.equal(s.durationDays, 90);
});
ok('number traps never become the age or the duration', () => {
  const s = parseVisitNote('Bello, 4 years, weighs 12 kg, fever, mother of 3, para 3, used 6 pads, paid 2000 naira');
  assert.equal(s.ageMonths, 48);
  assert.equal(s.durationDays, null);
  assert.ok(s.symptomIds.includes('fever'));
});

console.log('Combinatorial fuzz battery — seeded slice (full sweep: node test/fuzz-battery.mjs --count 200000)');
ok('300 generated notes (seed 12345) violate no invariant', () => {
  const r = runFuzzBattery({ seed: 12345, count: 300 });
  assert.equal(r.failureCount, 0, JSON.stringify(r.failures.slice(0, 3), null, 1));
});

console.log(`\nAll ${passed} tests passed.`);
