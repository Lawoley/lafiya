# Lafiya: the offline visit companion for community health workers

Lafiya is an installable web app that helps Community Health Extension Workers (CHEWs) in rural Nigeria record household visits, catch danger signs early and prepare referral paperwork, all on a phone with little or no network. The name comes from the Hausa word for health and wellbeing.

**Live demo:** https://lawoley.github.io/lafiya/

## The problem

A CHEW may visit several households in a day carrying paper notes, protocol knowledge held in memory and referral letters written by hand. Back at the health centre, the same information is copied again for records and weekly reporting. In that routine, a danger sign can be missed, a visit record can end up incomplete, and paperwork takes time away from care. Lafiya puts the whole visit on the phone the worker already carries, and makes it work where the network does not.

## What it does

- **Structured visit notes.** Type or dictate a short note and Lafiya pulls out the patient name, age, symptoms and other key fields.
- **Live danger-sign cues.** While the note is being written, Lafiya scans it and surfaces warning cues straight away, before the visit is even saved.
- **A red-flag checker that holds the line.** Protocol rules check every visit. Each red flag shows the action to take and must be acknowledged before the visit can be saved.
- **An offline visit board.** Saved visits are grouped as refer today, review or routine, so the urgent cases stay visible at a glance.
- **Records that stay put.** Visits save on the device first, so nothing is lost without signal, and sync onward when a connection is available.
- **Referral letters and weekly summaries.** A saved visit becomes a referral letter draft in one tap, and the week's visits collect into a summary draft, ready for the worker to review.
- **Print-ready referral sheets.** A print stylesheet strips away the app chrome and produces a clean referral sheet for paper records.
- **Guideline help in plain language.** A bundled protocol pack answers questions offline, and care instructions can be rewritten in simpler words for the patient.
- **Works like an app.** Installable to the home screen, and it opens and runs offline after the first load.

## A visit, start to finish

A worker enters:

> Amina, two years, fever since yesterday, not eating, breathing fast

Lafiya structures the note, flags fast breathing in an under-five child and not eating as red flags, and shows the referral actions. The worker acknowledges both flags, saves, and the visit appears on the board as a case to refer today.

## How it works

Lafiya is offline first by design. The note parser and the red-flag checker run on the device in plain JavaScript, so the safety-critical path never waits for a network or a server. Records live on the device and sync to Firestore when a connection is available. Where cloud assistance is in reach, it prepares referral letters and weekly summaries as draft previews for the worker to review and approve. When it is not, the on-device tools carry the visit on their own. Lafiya supports a trained worker's judgement; every red flag points towards referral.

## Built with

- Vanilla JavaScript (ES modules), HTML and CSS, with no build step
- An installable app shell: Web App Manifest and Service Worker
- On-device storage for visit records, with a Firestore sync adapter
- Firebase AI Logic and App Check wiring for the drafting assists
- A Node.js test suite covering the parser, checker, pipeline and sync behaviour

## Running it locally

Serve the folder as static files:

```bash
python3 -m http.server 8760
```

Then open `http://localhost:8760` in Chrome or another modern browser. Typing always works; speech recognition is used where the browser supports it.

To connect your own Firebase project, copy `firebase-config.example.js` to `firebase-config.js` and add your web app configuration. The config file is ignored by Git and is never committed.

## Tests

```bash
node test/run-tests.mjs
```

The suite covers the note parser, danger-sign checker, visit pipeline and sync behaviour.

## Status

A working prototype built for a hackathon in November 2026, not submitted. Referral letters and weekly summaries are drafts for the health worker to review.

## Licence

Apache License 2.0. See `LICENSE`.
