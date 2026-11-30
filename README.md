# Lafiya — Offline Visit Companion

**Lafiya** (Hausa for "health / wellbeing") is an installable web app for
**Community Health Extension Workers (CHEWs)** in rural Nigeria — frontline
workers who make household visits village to village, where mobile signal
is weak, intermittent, or absent for most of the working day.

A CHEW's day is paper: handwritten ledger notes, danger signs spotted (or
missed) from memory, referral letters carried by hand, and a weekly report
compiled by counting pages. Lafiya turns the phone in her pocket into the
record — and it is shaped, end to end, by the fact that the phone has no
signal where the patients are, and patient details should never be sprayed
across a cloud from a village compound anyway.

> Lafiya is **decision support for a trained worker, never diagnosis**.
> Every red flag's action is referral, and the app says so throughout.

## The hero interaction

The worker speaks one sentence —

> *"Amina, two years, fever since yesterday, not eating, breathing fast"*

— and, offline, in seconds, the phone hands back a structured visit note
with a red danger-sign flag: fast breathing in an under-five with fever =
refer today. Danger cues are flagged **live, while she is still speaking**,
and every red flag must be acknowledged before the visit can be saved.

## How Firebase AI Logic is used — the architecture

Lafiya's working day *is* the hybrid split. Every AI call in the app goes
through one gateway (`js/ai/firebase-ai.js`) into **Firebase AI Logic**,
with a declared inference mode per feature, enforced in code by the router
(`js/ai/router.js`): in `on-device-only` mode the cloud transport is never
invoked — not as a fallback, not ever.

| # | Feature | Mode | Where it runs | Why (one sentence) | Status |
|---|---|---|---|---|---|
| 1 | Visit-note structuring — spoken/typed words → structured record | **On-device only** | Gemini Nano, called through Firebase AI Logic's on-device hybrid mode, proposes the structure as JSON; a deterministic on-device checker verifies it field by field | The note contains identifiable patient details, so it never leaves the phone — and it must work with zero signal | Built; the Nano leg runs through the SDK and activates where Chrome provides the model, checker alone otherwise |
| 2 | Danger-sign check — protocol flags with the action ("refer today") | **On-device only** | Deterministic IMCI-style protocol rules + a live cue scan during dictation | A safety check that waits for a network is not a safety check | Built |
| 3 | "Explain it simply" — care instructions in plain words for the mother | **Prefer-on-device, cloud fallback** | Nano first; cloud Gemini via Firebase AI Logic when the local model is unavailable; deterministic simplifier as final fallback | It is needed in the home (offline) and at the centre (online) — this feature visibly demonstrates hybrid fallback | Built; cloud fallback wired and attempted — as of 30 Nov 2026 the project's key is refused by the Gemini API at the permission layer (HTTP 403, console-side), so the deterministic simplifier is the working fallback until that is fixed |
| 4 | Guideline Q&A — ask the CHEW protocol a question | **On-device**, against a knowledge pack prepared in the **cloud** | Pack bundled on the phone; Nano phrases the answer from the pack extract | The knowledge is prepared where the bandwidth is, and used where there is none | Built (pack v1 bundled; regenerating the pack from official documents via the cloud model is the production pipeline) |
| 5 | Referral letter — one tap turns a visit into a formal letter | **Cloud only** | Cloud Gemini via Firebase AI Logic | Long-form, formal generation needing full context — and it only ever happens in range, at the centre | Built; with the project configured it calls the cloud model — as of 30 Nov 2026 those calls are refused project-side (HTTP 403), so it currently produces the clearly badged local preview draft |
| 6 | Weekly caseload summary — the supervisor's report | **Cloud only** | Cloud Gemini via Firebase AI Logic | Aggregating a week of visits is long-context heavy work; no reason for it to run on a handset | Built; same cloud state as row 5 — preview draft until the console-side refusal is fixed |
| 7 | Sync & storage | — | Local-first store on the handset; **Firestore** is the sync target; **App Check** initialised with the project | Notes captured offline appear at the centre without re-typing | Local store built; with the project configured, sync writes visits to Firestore (a visit is marked synced only after Firestore confirms its write) and App Check initialises from the config's site key |

The structuring design is deliberate: **the model proposes, the checker
disposes — and shows its work.** The verifier unions the symptoms (a
parser-detected symptom can never be dropped by the model), filters
invented symptom ids, prefers deterministic extraction for name/age, and
lists every correction on screen. If there is no local model, the checker
structures the note alone — the record is never held hostage by a model.

## Run it locally

No build step. Serve the folder statically and open it in Chrome:

```bash
python3 -m http.server 8760
# → http://localhost:8760
```

Installable as a PWA (manifest + service worker cache the full shell, so
it opens offline after the first load). Voice input uses the browser's
speech recognition where available; typing always works.

## Tests

The pipeline logic (parser, danger-sign rules, verifier, live scan,
router mode enforcement, bounded waits, Centre drafts) is covered by
Node tests that run the hero interaction end to end (16 tests):

```bash
node test/run-tests.mjs
```

## Connect the Firebase project

1. Copy `firebase-config.example.js` to `firebase-config.js` and fill in
   the web config from the Firebase console (project settings → your web
   app). Enable **Firebase AI Logic** and **App Check** on the project.
2. `firebase-config.js` is git-ignored and must never be committed — the
   same goes for App Check debug tokens and any `.env` file. There are no
   keys or tokens anywhere in this repository.
3. With a config present, the gateway initialises the Firebase AI Logic
   SDK automatically: cloud features call the real cloud model, on-device
   features run in the SDK's on-device-only hybrid mode, sync writes
   visits to Firestore, and the UI badges switch from "preview draft" to
   "Cloud · Firebase AI Logic". For App Check, register the web app in
   the console (Fraud Defense / reCAPTCHA Enterprise) and put its site key in the config as
   `appCheckSiteKey`; for local testing only, a registered debug token
   may be added as `appCheckDebugToken` — it is a secret and must never
   be committed. No feature code changes.
4. **Verified state of this entry's project (lafiya-f05fb), 30 Nov 2026:**
   the config is in place, App Check is registered and its token
   exchange verifies, and the model is the API's current
   `gemini-3.8-flash`. Live generation has been attempted repeatedly
   (SDK and REST): on 29 Nov the backend stalled (503 / no answer); on
   30 Nov it refused the project's key at the permission layer
   (HTTP 403 ACCESS_DENIED on generativelanguage.googleapis.com,
   including a plain model-list call). That is a console-side enablement
   state — check that the Generative Language API is enabled for the
   project and that Firebase AI Logic shows the Gemini Developer API
   backend connected. Until it flips, every cloud feature degrades to
   its clearly badged preview draft, and every model call is bounded
   (30s cloud / 20s on-device) so nothing ever hangs.

## Versions

Two complete versions of this experience were built and scored against
the contest rubric before this one was chosen: this build ("Field") won
on the strength of its model-first, checker-verified structuring and its
live flagging during dictation. This repository contains the chosen
build.

## Licence

Apache License 2.0 — see `LICENSE`.
