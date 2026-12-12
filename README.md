# BrightMinds

A school platform for mental arithmetic: Flash Anzan training, group lessons, homework, tournaments, and admin, teacher and parent panels.

Two independent projects, each with its own `package.json` and `node_modules`:
- `backend/`: Express + Firebase Admin. It also holds the shared contracts (`backend/shared`), the Firebase config and rules, and the docs.
- `frontend/`: React + Ant Design + TanStack Query + Zustand. It reads the shared contracts straight from `../backend/shared`.

---

## Quick start

Requirements: Node.js 20+ and a Firebase project with Authentication (email/password and Google), Firestore and Storage enabled.

```bash
# terminal 1: API on :4000
cd backend
npm install
cp .env.example .env          # fill in the project ID and the service-account JSON
npm run seed:demo             # creates the demo accounts below (safe to run again)
npm run dev

# terminal 2: web app on http://localhost:5173
cd frontend
npm install
cp .env.example .env          # fill in the web API key, auth domain and project ID
npm run dev
```

The web app sends `/api` requests to the API through the Vite dev server, so nothing else needs configuring locally.

## Demo accounts

Created by `npm run seed:demo` in `backend/`. Every account uses the password `Demo2026!` (set `DEMO_PASSWORD` to change it).

| Role | Email | What it shows |
|---|---|---|
| Super admin | `superadmin@brightminds.test` | Everything an admin sees, plus the only account that can make a teacher an admin or take admin rights away (Teachers page) |
| Admin | `admin@brightminds.test` | Whole school: dashboard, 3 courses, 3 groups, 2 teachers, 8 students, payments, announcements |
| Teacher | `teacher@brightminds.test` | Groups *Mental-1* and *Mental-2*: schedule, attendance, homework, reports, tournaments |
| Parent | `parent@brightminds.test` | Two children, *Aylin* and *Kamran*: progress charts, lessons, homework, reports with photos, bills |
| Student | `student@brightminds.test` | Aylin's own account: lessons, homework, tournament with 1 attempt left, results |

The script builds a small demo school so every screen has content:
- **Courses and groups:** 3 courses (with fees) and 3 groups.
- **Lessons:** online and in-class, from 3 weeks ago to 3 weeks ahead (one cancelled), with attendance for every past lesson.
- **Training:** about 6 weeks of scored history per student.
- **Homework:** 4 assignments, partly completed.
- **Tournaments:** 3 (running, upcoming, finished) with standings.
- **Reports:** teacher reports, one with a photo.
- **Materials:** 5, including a poster and two PDFs it generates and uploads to Storage under `brightminds/demo/`.
- **Payments:** 3 months of bills.
- **Notifications** for each login.

Only the five logins can sign in. The other teacher and parents exist only as data. Running the script again rebuilds the demo from scratch, so nothing is duplicated, and real data is never touched (every demo record carries `demo: true`). The `.test` addresses can never receive mail, so password reset does not work for them.

To delete every demo account and demo record:

```bash
cd backend && npm run seed:demo -- --remove
```

> **Before going live:** remove the demo accounts. Their password is in this README.

## Roles and pages

| Area | Admin | Teacher | Parent | Student |
|---|:-:|:-:|:-:|:-:|
| Dashboard (`/app/overview`), school-wide or own groups | ✔ | ✔ | | |
| Children / my results (`/app/dashboard`) | | | ✔ | ✔ |
| Courses: level, ages, length, monthly fee | manage | | | |
| Groups and members | manage | own | | |
| Teachers (create or invite) | manage | | | |
| Students | all | own groups | own children | self |
| Schedule: lessons with a Zoom/Meet link or room, weekly repeat, cancel | manage | own groups | view + Join | view + Join |
| Attendance | mark | mark | history | history |
| Homework with fixed training settings | create | create | start | start |
| Tournaments: date window, groups, attempt limit, leaderboard | create | own groups | play | play |
| Materials: video, PDF, image, link, interactive (link or upload) | manage | own groups | view | view |
| Lesson reports with photos/videos | write | write | read | read |
| Results: every session scored automatically | all | own students | children | self |
| Payments: monthly bills, marked paid by the admin | manage | | view | |
| Notifications (🔔) + announcements | send to anyone | send to own group | receive | receive |
| Flash Anzan training (individual; group for staff) | ✔ | ✔ | ✔ | ✔ |

Navigation per role is in `frontend/src/layouts/AppLayout.tsx` (`menuFor`). That menu is UX only: the API checks permissions on every request (`backend/src/security/permissions.ts`) and checks access row by row: which group, which child (`security/ownership.ts`, `security/scope.ts`).

### How accounts are created
- **Self-registration** at `/register` (Google or email/password). The person first answers "who are you?" (`signupAs`; `/register?as=teacher` preselects it):
  - `parent` → PARENT; `student` → STUDENT (asks the age); `trainee` (a teacher who wants to *learn*, i.e. teacher training) → STUDENT with a student record of `kind: "trainee"`; `teacher` (teaches lessons at the school) → TEACHER.
  - The choice is only a wish. The account starts as a **pending** placeholder with no real role; the role is set when an admin approves it, and the admin can change the choice in the row first. Students and trainees get a student record of their own (`parentId` = `userId` = their uid), so groups, attendance and training work as for any child.
  - The person sees a "waiting for approval" screen. The API refuses every call except `GET /auth/me`.
  - Admins get a notification and a banner on the overview page.
  - Under **Access requests** (`/app/access`) an admin approves or rejects the account.
  - On approval the person gets a "your account is active, you can sign in" email in their language, linking to `APP_URL/login`.
  - If the email cannot be sent, the account is still activated, and the admin is told to inform the person.
  - Rejected accounts see a "request rejected" screen and can still be approved later.
- **Teachers** are created by an admin (Teachers page): either with a password, or as an invite that becomes a teacher account the first time that email signs in with Google.
- **Students**: a parent adds a child and can give the child a login email. When that email signs in (Google or verified email), it becomes the child's own student account.
- **Admins**: run the seed script, or create a user in Firebase Authentication and add a `bm_users/{uid}` document: `{ role: "ADMIN", status: "active", displayName, email, locale: "az" }`.

### Password
- "Forgot password?" on the login page sends a Firebase reset email. Edit its text in Firebase console → Authentication → Templates.
- Signed-in email/password users change their password with the 🔑 button in the header.

## Notes for running it

- **Shared Firebase project.** All Firestore collections are prefixed `bm_` and all uploads go under `brightminds/` in the bucket, so BrightMinds data stays separate from other apps (`FIRESTORE_COLLECTION_PREFIX`, `STORAGE_PREFIX`).
- **No composite indexes needed.** Queries use a single filter and sort in memory, so nothing has to be deployed to Firestore indexes.
- **Uploads** (report photos/videos, material files) go through the API (`POST /api/v1/uploads`), max 50 MB, images/MP4/WEBM/MOV/PDF only, and are read back through short-lived signed links. Admins and teachers can upload.
- **Payments** are tracked by hand. There is no card gateway: "Generate month" creates one bill per student from their courses' monthly fees, and the admin marks bills paid (cash/card/transfer).
- **Contracts** (Contracts page; the 📄 button on a payment row opens it for that student).
  - **Admin sends.** The admin picks the student and course, then sets the price, duration, programmes and format. The course's *Contract template* decides which contract is used: `parent` (parent–child) or `student` (adult student).
  - **Family fills in and signs.** The family downloads the school's own PDF (`backend/assets/contracts/`). The admin's terms are printed onto it and cannot be edited. Names, ID card, address and phone are fillable fields. The family signs, uploads the PDF or photos of the pages, and sends it.
  - **Or signs on the site (default).** The family types the blanks and draws a signature with a finger or the mouse (`POST /contracts/:id/sign`). The server writes the values onto the PDF and flattens it. It adds the signature image and a stamp (name, Baku time, email), then stores `muqavile-BM-XXXXXX-imzali.pdf` as the only file and sends the contract. Name, time, IP and user agent are kept in `signedOnline`. This is a simple electronic signature, not ASAN İmza.
  - **Panel locked.** Until they send it, the family's panel shows only the contract.
  - **Admin reviews.** The admin approves the contract or sends it back with a reason, which locks the panel again.
  - **If the school changes a template,** replace the PDF and re-measure the coordinates in `src/modules/contracts/contract-pdf.ts`.
  - **Font.** Azerbaijani letters use the bundled DejaVu Serif font (`assets/fonts`, free licence). Each generated PDF is about 1.7 MB because the whole font is embedded, so the letters a family types also display.
- **Notifications** are in-app only (the one email the app sends itself is the account-approval email). The bell refreshes every minute. System notifications are stored as an event code, so each person reads them in their own language.
- **Languages:** Azerbaijani, English, Russian, Turkish (`frontend/src/i18n/locales`).
- **Emulators:** set `VITE_USE_EMULATORS=true`, uncomment the emulator hosts in `backend/.env`, and run `npm run emulators` in `backend/` (needs `npm i -g firebase-tools`; `firebase.json`, `.firebaserc` and the rules files live in `backend/`). In that mode, password reset links appear in the emulator log instead of being emailed.

## Project layout

```
backend/src/
  modules/<area>/                routes + service per area: auth, students, groups, teachers, training,
                                 attendance, assignments, reports, progress, courses, lessons,
                                 tournaments, materials, payments, notifications, dashboard, uploads
  security/                      permissions, row-level ownership, visible-group scope, audit log
  config/                        env, Firebase Admin, Storage helpers
  scripts/seed-demo.ts           demo accounts and data
  tests/                         vitest
backend/shared/src/index.ts      all request schemas and response types (used by both apps)
backend/docs/                    architecture and feature reference
backend/firebase.json, *.rules   Firebase emulator config and security rules
frontend/src/
  modules/auth                   login, register, password reset / change
  modules/school                 dashboard, courses, groups, schedule, attendance, homework,
                                 reports, results, tournaments, materials, payments, notifications
  modules/training               Flash Anzan trainer (individual, group, homework, tournament runs)
  layouts/AppLayout.tsx          sidebar menu per role, header, notification bell
```

## Checks

Run these in `backend/` and in `frontend/`:

```bash
npm run typecheck
npm run test
```

Current state: typecheck passes. Three tests were already failing before the school-panel work and are not fixed yet:
- `backend/src/tests/training.engine.test.ts`: expects `classifyStep(7, 5)` to be `direct`, but 7 + 5 crosses ten, so the code's answer `ten` looks right and the test looks wrong.
- `frontend/src/modules/training/engines/flashTimer.test.ts`: two timer tests (one timeout, one frame-count mismatch).

## Not built yet

Center / center-manager scoping · Soroban, memory, speed reading and IQ modules · email/SMS/push notifications · online card payments · certificates and badges · public website and mini-test · phone/SMS sign-in · CI and end-to-end tests. See `backend/docs/reference-feature-inventory.md` for gaps against the reference trainer.
