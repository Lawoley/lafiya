# Lafiya: Offline Visit Companion

Lafiya is an installable web app for Community Health Extension Workers (CHEWs) in rural Nigeria. It helps a worker record household visits, spot protocol danger signs and prepare referral paperwork in places where mobile signal may be weak or absent for much of the working day.

The name comes from the Hausa word for health and wellbeing.

## Project status

Lafiya was built for a hackathon in November 2026 and was not submitted. It is kept here as a portfolio project.

The offline core works: visit notes can be structured and checked on the device, red flags must be acknowledged before a visit is saved, and records stay on the phone until sync is possible. Referral letters and weekly summaries are local preview drafts. Cloud AI generation was wired through Firebase AI Logic but was never observed working live in this project, so it is not presented as a working feature.

Lafiya is decision support for a trained health worker. It does not diagnose, and every red flag points the worker towards referral.

## The problem

A CHEW may visit several households in a day with paper notes, protocol knowledge carried in memory and referral letters written by hand. At the health centre, the same information may then need to be copied again for records and weekly reporting.

That creates three practical risks:

- a danger sign can be missed or recorded without its required action;
- a visit record can be incomplete by the time the worker returns to the centre;
- referral and summary paperwork takes time away from care.

Lafiya explores a phone first workflow that keeps the essential work available offline.

## What works

- **Visit capture:** A worker can type a short visit note or use speech recognition where the browser supports it.
- **Structured notes:** A deterministic parser extracts the patient name, age, symptoms and other visit fields from the note.
- **Live danger sign cues:** The app scans the note while it is being written or dictated and surfaces cues before the full check is run.
- **Red flag checker:** Protocol rules identify red flags and show the action to take. Each red flag must be acknowledged before the visit can be saved.
- **Visible corrections:** If optional model output is available, the checker verifies it against the parsed note. Symptoms found by the parser cannot be dropped silently, invented symptom identifiers are filtered out, and disagreements are shown on screen.
- **Offline visit board:** Saved visits are grouped as refer today, review or routine, so urgent cases remain visible.
- **On-device records:** Visits are saved in browser local storage on the handset and marked as waiting to sync.
- **Sync later design:** A Firestore adapter is included for use with a separately supplied Firebase configuration. It marks a visit as synced only after Firestore confirms the write. The public portfolio demo is intentionally unconfigured, so its sync action is labelled as a preview.
- **Guideline help:** A bundled protocol pack supports offline questions, and a plain language tool rewrites care instructions in simpler words using the local fallback.
- **Referral drafts:** A saved visit can be turned into a formal referral letter draft. The result is clearly labelled as a preview draft, not as live cloud generation.
- **Weekly summary drafts:** Visit records can be collected into a preview draft for a supervisor report.
- **Paper friendly output:** A print stylesheet hides navigation and controls so a referral draft can be printed cleanly.
- **Installable app shell:** The manifest and service worker cache the application shell after the first load, allowing the app to open offline.

## Example workflow

A worker enters:

> Amina, two years, fever since yesterday, not eating, breathing fast

Lafiya structures the note, identifies fast breathing in an under five child and not eating as red flags, and shows the referral actions. The worker must acknowledge both flags before saving. The visit is then stored on the phone and appears on the board as a case to refer today.

## Technology

- HTML, CSS and vanilla JavaScript ES modules
- No front end build step
- Browser local storage for the local first visit store
- Service Worker and Web App Manifest for the installable offline shell
- Web Speech API where available, with typing always available as the fallback
- Deterministic note parser and protocol rules for the safety critical checker
- Firebase JavaScript SDK integration points for AI Logic, Cloud Firestore and App Check
- Node.js tests for the parser, checker, verifier, live scan, router and timeout behaviour

Firebase configuration is not included in the public repository. The file `firebase-config.js` is ignored by Git and must be supplied locally by anyone deploying their own copy.

## Architecture in brief

The safety critical path is deliberately local and deterministic:

1. `js/core/parse-note.js` turns free text into a structured visit.
2. `js/core/danger-signs.js` applies the protocol rules.
3. `js/pipeline.js` combines the parsed note, checker result and any optional model output, while keeping the checker in control of confirmed symptoms and fields.
4. `js/store.js` saves the visit on the device and tracks whether it still needs to sync.
5. `js/ai/firestore-sync.js` contains the optional Firestore write path.
6. `js/ai/router.js` enforces feature modes and bounded waiting times, so a slow or unavailable service degrades to a labelled local result instead of blocking the worker.

This separation matters. A network or model failure must never prevent a visit from being checked and saved.

## Run it locally

Clone the repository, then serve this folder as static files:

```bash
python3 -m http.server 8760
```

Open `http://localhost:8760` in Chrome or another modern browser.

There is no build step. Speech recognition depends on the browser and device. The main visit, checker, board and guideline workflows can also be used by typing.

## Optional Firebase setup

To connect a deployment to your own Firebase project:

1. Copy `firebase-config.example.js` to `firebase-config.js`.
2. Add the web configuration for your own Firebase app.
3. Enable the services you intend to use in that project.
4. Register the web app for App Check and add the public site key if App Check is required.
5. Keep `firebase-config.js`, debug tokens and service account material out of Git.

The original development project used Firebase project `lafiya-f05fb`, with Firestore and App Check wiring in the code. Its credentials are not part of this portfolio repository, and the public demo should not be treated as a live connected health system.

## Tests

Run the test suite with:

```bash
node test/run-tests.mjs
```

Current evidence from 30 November 2026: **all 16 tests passed**.

The tests cover:

- the example visit and its two red flags;
- restoration of symptoms dropped from optional model output;
- filtering of invented symptom identifiers;
- checker priority when model and parser disagree;
- live scanning during note entry;
- fallback to the deterministic checker when no local model is available;
- referral drafts labelled as previews;
- enforcement that an on-device only feature does not call the cloud;
- bounded waits for cloud and on-device calls.

## Limitations

- Cloud AI generation is not a verified live feature in this project.
- The public demo has no Firebase configuration, so Firestore sync is inactive there.
- Browser local storage is suitable for this prototype, not for a production health record system.
- The bundled guideline pack is a prototype knowledge pack, not a substitute for current official clinical guidance.
- The app would require clinical review, field testing, privacy review and a production data design before use with real patients.

## Why this project matters to me

Lafiya was an attempt to design for the conditions first, rather than adding offline support at the end. The most important design choice is restraint: the record and the danger sign check do not depend on a network, a model or a successful cloud request. Technology is used where it can help, but the worker is never left waiting for it.

## Licence

Apache License 2.0. See `LICENSE`.
