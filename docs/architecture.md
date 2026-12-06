# BrightMinds architecture (Phase 1)

```
React (Vite, antd, Zustand, TanStack Query, i18next) ──Axios + Firebase ID token──▶ Express API ──Admin SDK──▶ Firestore
        │ Firebase client SDK = Auth only                       │ authenticate → authorize(permission) → ownership → Zod
        └ no Firestore/Storage client access (rules = deny all) └ audit log, rate limit, helmet, CORS allow-list
```

## Request pipeline (every protected route)
`verifyIdToken(checkRevoked)` → load `users/{uid}` (role + status are **server truth**) → `requirePermission()` → Zod `validate()` (strips forged keys) → service performs **row-level ownership** check (`security/ownership.ts`; non-owners get **404**) → repository.

## Roles → permissions
Defined once in `backend/src/security/permissions.ts`. Public sign-up can only create `PARENT`. Elevated roles are created by seeding / future admin module — never from a request body.

## Firestore (implemented so far)
All collection names below get the `FIRESTORE_COLLECTION_PREFIX` (default `bm_`, e.g. `bm_users`) via `collectionOf()` in `backend/src/config/firebase.ts`, so the app can share a Firebase project with other apps. Never call `db.collection()` directly.

| Collection | Key fields | Notes |
|---|---|---|
| `users/{uid}` | role, status, displayName, locale, studentId? | uid = Firebase uid |
| `students/{id}` | parentId, firstName, lastName, age, status, points, teacherIds[] | `points` only via server increment |
| `trainingSessions/{id}` | studentId, createdBy, config, **examples[].answer**, answers{}, status, expiresAtMs | never readable by clients; answers are server-only |
| `exerciseResults/{sessionId}` | studentId, accuracy, points, suspicious, completedAt | doc id = session id → idempotent |
| `auditLogs/{id}` | actorId, action, target | append-only from backend |
| `groups/{id}` | name, teacherId, schedule, studentIds[] | changing members/teacher recomputes `students.teacherIds` |
| `groupSessions/{id}` | groupId, createdBy, config, examples[].answer, students[], answers{index:{studentId:value}} | teacher-paced, 3 h TTL; results → `exerciseResults/{session}_{student}` |
| `attendance/{groupId}_{date}` | groupId, groupName, date, records{studentId:status}, studentIds[] | one sheet per group per day |
| `assignments/{id}` | groupId, title, dueDate, config, completedStudentIds[] | completion set in the same transaction as the result |
| `lessonReports/{id}` | groupId, studentId, teacherId, date, rating, topics, note | teacher → parent |

## API (implemented)
`GET /api/v1/health` · `POST /auth/register-parent` · `GET /auth/me` · `GET|POST /students` · `GET|PATCH /students/:id` ·
`POST /training/sessions` (optional `assignmentId` → server uses the assignment's config) · `POST /training/sessions/:id/answers` · `GET /training/results?studentId=` ·
`GET|POST /teachers` · `PATCH /teachers/:id/status` (admin) · `GET|POST /groups` · `GET|PATCH|DELETE /groups/:id` · `PUT /groups/:id/students` ·
`POST /training/group-sessions` · `POST /training/group-sessions/:id/answers` · `GET|PUT /attendance` · `GET /attendance/student/:id` ·
`GET /assignments?groupId=|studentId=` · `POST /assignments` · `DELETE /assignments/:id` · `GET /reports?groupId=|studentId=` · `POST /reports` · `GET /progress/:studentId`

Access: teachers act only on groups where `teacherId` = them (`assertGroupAccess`, 404 otherwise); student-scoped reads reuse `assertStudentAccess`. Day/month buckets use `SCHOOL_TIMEZONE` (default Asia/Baku).

Envelope: `{success,data,message}` / `{success:false,error:{code,message,details[]}}`; 401/403/404/409/410/422/429/500 used as specified.

## Flash Anzan integrity
Server generates the series and keeps answers; the client receives only numbers to display. A session is single-use per example (409 on resubmit), expires (410), points are computed server-side, and finishing faster than 0.8× the display time earns 0 points and is flagged `suspicious`. *Honest limit:* the displayed numbers inherently let a script compute the sum — this deters casual cheating, not a determined one; tournaments will add shared start times.

## Known simplifications
Law classification is exact for 1-digit numbers and units-column-only for multi-digit. Multiply/divide integers only.
