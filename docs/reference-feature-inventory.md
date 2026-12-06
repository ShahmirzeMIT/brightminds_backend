# Reference Feature Inventory — t.mentalnaya-arifmetika.club

**Audit method:** fetched the public page's rendered text/HTML on 2026-11-29. **Limits of this audit (explicit):**
login (SMS code), group mode, "Games", personal cabinet and pricing (`/payment`) are behind authentication or were not fetched → **Inaccessible / Pending**.
A text fetch cannot observe CSS/JS animations, audio output or mobile layout → every animation/audio row needs a **manual browser audit** before parity can be claimed.

Statuses: Discovered · Implemented · Tested · Pending · Inaccessible · Not applicable.
"Tested" = verified by something I actually ran (see `README.md › Verification`). "Implemented" = code written, not yet run in a browser.

| # | Reference feature (as seen) | BrightMinds implementation | Status |
|---|---|---|---|
| 1 | Method: **Individual** (answer asked after each example) | `training` module, `useFlashSession` | Implemented (engine Tested) |
| 2 | Method: **Group** (teacher/tournament; needs login) | Planned: group rooms + tournaments | Inaccessible · Pending |
| 3 | Pause between numbers | `intervalMs` 150–5000, drift-corrected `flashTimer` | Tested (max drift 1.4 ms/20 frames) |
| 4 | Number of examples | `examples` 1–50 | Implemented |
| 5 | Operations: ± / × / ÷ | `training.engine.ts` | Tested (8 000 generated series, 0 violations) |
| 6 | Laws "friends/brothers" on **5** | `lawsFive`: `any` / `[]` / pick rules (+1 (-4+5)…) | Implemented (Tested) — per-rule selection, every column of multi-digit numbers checked |
| 7 | Laws on **10** | `lawsTen`: `any` / `[]` / pick rules (+1 (-9+10)…), combined «Товарищи» detected | Implemented (Tested) — per-rule selection |
| 8 | "Movement drills" (lower part ≤5, ≤6, ≤7, ≤8) | — | Discovered · Pending |
| 9 | "Show on abacus" (new) | Soroban module | Discovered · Pending |
| 10 | Numbers per example | `count` 2–20 (reference allows 1–3 in UI for some modes) | Implemented |
| 11 | Digit count of numbers | `digits` 1–3 | Implemented |
| 12 | Multiplier/divisor digits + decimal places (separate per operand) | single `digits`; **no decimals yet** | Discovered · Pending |
| 13 | Pause before start / answer time / result display | `startPauseMs`, `answerPauseSec`, `resultPauseMs` | Implemented |
| 14 | Voice numbers | `useSpeech` (Web Speech API, cancel-before-speak) | Implemented |
| 15 | Voice hints (intermediate results) | — | Discovered · Pending |
| 16 | Voice speed | `voiceRate` | Implemented |
| 17 | Language / speaker selection | fixed per UI locale | Discovered · Pending |
| 18 | Random position / colour / font | `FlashDisplay` | Implemented |
| 19 | "Answer immediately" (spoken answer, answer shown after pause) | — | Discovered · Pending |
| 20 | Hide result after each example | `hideResult`, **enforced server-side** (answer withheld) | Implemented |
| 21 | Two screens (two examples at once) | — | Discovered · Pending |
| 22 | Font size | `fontSize` | Implemented |
| 23 | Statistics tab | results history table (real data only) | Implemented — charts Pending |
| 24 | Game: intro to soroban/abacus | Soroban simulator | Discovered · Pending |
| 25 | Login/registration via SMS code + offer & personal-data consent checkboxes | email/password + consent checkboxes; **phone/SMS Pending** | Partially Implemented |
| 26 | Add student (with **birth date**) | `students` module (uses age 5–15) | Implemented — birth date Pending |
| 27 | Feedback form (name, phone, email, files, message, consent) | — | Discovered · Pending |
| 28 | Payment & tariffs page, offer, privacy, consent, refunds pages | — | Discovered (links) · Pending (not fetched) |
| 29 | Animations (number in/out, countdown, feedback, abacus beads, modals) | number fade (60 ms), reduced-motion respected | **Not auditable via fetch** · mostly Pending |
| 30 | Mobile layout, audio output | responsive antd grid; speech untested | Pending manual audit |
