# Quovexi architecture

Items marked **Planned** are designs, not code.

## Stack

React SPA → Firebase Auth + Firestore (direct, guarded by security rules). `api/` functions use Firebase Admin for AI and email. File uploads go to Cloudinary.

## Roles

| Role | Stored `profiles.role` (legacy aliases) | Access today |
|---|---|---|
| SUPER_ADMIN | `super_admin` (`admin`) | Everything, `/admin` pages |
| COLLEGE_ADMIN | `college_admin` (`org_admin`) | Own college: dashboard, faculty, students, questions, assessments |
| FACULTY | `faculty` (`instructor`) | `/college/dashboard` for assigned classes only |
| STUDENT | `student` (`user`) | Own records, shared catalogue |

Defined in `src/lib/roles.ts` and mirrored in `firestore.rules`. To add a role, change both and the tests.

Roles come from the profile document, which users cannot edit for protected fields. Custom claims are not used, so a role change takes effect without re-issuing tokens, at the cost of a rule lookup.

**First super admin:** Firebase console → Firestore → `profiles/{your uid}` → set `role` to `super_admin`.

## Tenant model

- A college is `organizations/{orgId}`.
- A member has `profiles/{uid}.organization_id`. Public learners have none. Only a super admin can set it.
- College-owned data lives under `organizations/{orgId}/...` and also carries `organizationId`. The path makes isolation checkable on every request.
- College staff listing members must query `where('organization_id', '==', orgId)`.
- College members have no `public_profiles` entry, so outsiders cannot list them. In community pages their name shows as unknown.

Faculty cannot read student profiles directly; `api/analytics` limits them to their assigned classes. They can still read the college question bank (not the keys).

**Not yet isolated:** forum, followers, messages, conversations, certificates, contest standings and `leaderboard_view` are platform-wide.

## Authentication

Email/password with verification, Google, Firebase password reset. Self sign-up always creates a college-less student. Passwords are never stored in Firestore.

`is_suspended` blocks writes through the rules. It does not disable the Firebase Auth account.

## College and student management (Phase 4)

- `/admin/organizations` (super admin): create or approve colleges, appoint college admins, open a college's students.
- `/college/students`: CSV import with preview and confirmation, add one student, roll-number search, paging, suspend/reactivate, resend invite.
- CSV columns: `name,email,rollNumber,branch,year,section`; at most 2000 rows and 1 MB.
- `api/college-members.ts` does all account changes (`preview`, `create`, `set-status`, `assign-admin`). Logic is in `api/_shared/college-service.ts`; validation in `api/_shared/student-import.ts` is shared with the browser. The server derives permissions from the caller's profile and writes the audit log.
- Roll numbers are unique per college, reserved in `organizations/{orgId}/roll_numbers/{roll}` (server only).
- Invited accounts have no password. They are marked email-verified because the only way in is Firebase's password-setup email sent to that address.
- An existing account is never added as a student. A super admin may promote a verified one to college admin.

**Requirements:** a host that runs `api/` functions (for example Vercel; **not** GitHub Pages) with `FIREBASE_SERVICE_ACCOUNT` set, and the app's domain in Firebase Auth authorized domains. Plain `npm run dev` does not serve `api/`; use `vercel dev`. Firebase limits how many password emails can be sent per day, so check your plan's quota before a large import.

**Not built:** faculty invitations, editing or permanently deleting a student, moving an existing account into a college, departments/classes screens, CSV export, rate limiting on this endpoint.

## Question bank (Phase 5)

- `/admin/questions` (super admin, global bank) and `/college/questions` (college admin, own bank).
- Exams or tracks are data (`exams`), added in the UI by a super admin. Each holds its subjects and topics.
- CSV columns: `question,optionA,optionB,optionC,optionD,answer,subject,topic,difficulty,explanation`. Optional: `type,subtopic,course,marks,negativeMarks,source,year,tags`. At most 2000 rows and 2 MB. The exam is chosen on screen.
- `type` is MCQ (default), MSQ (`answer` like `A|C`), NUMERICAL (a number) or TRUE_FALSE. CODING cannot be imported by CSV.
- Unknown subjects or topics are errors. A super admin can tick "Add subjects and topics that are new"; college imports must match the existing list.
- Duplicate = same type, wording and options (case, spacing and option order ignored), within the same bank. The question id is that hash. The same wording in two exams counts as a duplicate.
- Answers and explanations are stored apart in `question_keys`, which students and faculty cannot read.
- Imports and deletions are logged (global: `audit_logs`; college: `organizations/{orgId}/audit_logs`).
- Import runs in the browser under the security rules, so it works on any host. It commits 200 questions at a time; an interrupted import is safe to repeat. The rules check type, difficulty, text and ownership for college imports, not the subject and topic list.

**Not built:** adding or editing a single question by form, editing the subject list by hand, text search, CSV export, a faculty view. Existing course quizzes (`quiz_questions`) are unchanged and not part of the bank.

## College and faculty dashboards (Phase 8)

- `/college/dashboard`: totals, active students, average score and mastery, coding solved, weak topics, top students, drill-down Branch → Year → Section → Student, student table with CSV export. Filters: branch, year, section, subject, topic, date range.
- `/college/faculty` (college admin): invite faculty, assign classes (branch, optional year and section), suspend. A faculty member with no class sees nobody.
- `api/analytics.ts` computes on each request from `student_stats`; with a date range it rebuilds from `question_responses` and `attempts`.
- Active = submitted an assessment in the last 30 days (or inside the chosen range). Average score = mean of each student's recent average; not shown when filtering by subject or topic. Weak topic = under 60% accuracy with at least 5 answers.
- Coding figures count server-judged accepted problems, all-time.

**Cost and limits:** each load reads every student and statistics record in the college, so reads grow with college size. Caps: 5000 students, 30,000 responses per date range (the page warns). Stored aggregates are needed before large colleges use it (Phase 15).

**Not built:** a department level (student records have only a branch), course filter (assessments are not linked to courses), faculty-owned assignments or assessments, faculty view of individual answers.

## Security principles

- Deny by default; every collection has its own rule. Never add a broad catch-all read.
- Owners cannot change ownership fields.
- Known gaps are commented in `firestore.rules` and listed in [audit.md](audit.md).

## Assessment flow

Two systems exist side by side.

**Assessment engine (Phase 6)**: `/assessments` for students, `/admin/assessments` and `/college/assessments` for admins. Everything goes through `api/assessments.ts`; clients have no direct access to its data. Needs a host that runs `api/`.

- Admins choose exam, subject, topics, difficulty, count, duration, marks, negative marking, attempt limit, window, audience (branch, year, section; or colleges for platform assessments), randomization and whether answers are shown afterwards.
- A college assessment draws on its own bank and the global bank. Randomized: each attempt draws from up to 500 matching questions. Otherwise everyone gets the same set.
- An attempt copies its questions and keys, so later edits to the bank do not change it. Answers are autosaved; reloading resumes.
- The server sets the deadline and grades once. Answers arriving more than 30 seconds late are ignored. Expired attempts are graded the next time the student or an admin looks at them (there is no scheduled job).
- Scoring: MSQ needs the exact set; NUMERICAL allows a tiny rounding tolerance (no answer ranges); negative marks apply to wrong answers; percentage never goes below zero.
- Every attempt is kept, with one `question_responses` record per question. Time per question is reported by the browser and is for analytics only.
- Limits: 200 questions per paper and about 700 KB of question text.

**Not built:** picking individual questions by hand, editing a published assessment, faculty access, coding questions, answer ranges, proctoring, CSV export of results. A determined student can still look things up in another tab. Showing answers after submission with more than one attempt lets students see them before retaking.

**Legacy course quizzes, grand test, final and coding assessments are unchanged**: they are still scored in the browser (and quiz retakes overwrite), so their scores and certificates remain untrustworthy.

## Assignments

`/admin/assignments` (platform admin), `/college/assignments` (college admin, own college's scores only) and `/assigned-work` (learners), through `api/assignments.ts`.

- An assignment bundles published platform quizzes (assessments) and programming problems that have at least 7 test cases. It goes to every learner or to chosen colleges, with an optional due date (shown, not enforced).
- Each item is worth 100. A quiz counts the learner's best submitted percentage; a problem counts their best share of test cases passed. Only server-graded records count.
- Admin scores view: rank, learner, college, each item, total; filter by college or "No college"; CSV export.
- Learners see their scores on the page and on their profile, and a leaderboard limited to their own college (names only). Ties share a rank.
- Scores are computed on each request by reading attempts and submissions; move to stored totals before very large cohorts.
- This is separate from the older course assignments at `/assignments` (written answers graded by hand).

## Analytics

**Student analytics (Phase 7)**: `/progress` and a "Topic mastery" card on the dashboard. Logic is in `api/_shared/mastery.ts`.

- The server updates `student_stats/{uid}` in the same transaction that grades an attempt, so each attempt counts once and reads stay cheap.
- Only assessment-engine attempts count. Legacy quizzes and unanswered questions do not.
- Mastery = average of (a) lifetime accuracy weighted EASY 1, MEDIUM 1.25, HARD 1.5 and (b) accuracy over the latest 20 answers.
- Bands: 90+ Mastered, 75-89 Strong, 60-74 Developing, 40-59 Weak, below 40 Critical. A topic with fewer than 5 answers is "Not enough data". Overall mastery weighs rated topics by answers.
- Topics are identified by subject and topic name, across exams.
- Course progress on `/progress` comes from records the browser writes, so it is not verified. Coding problems solved counts server-judged submissions.
- The streak on `/progress` counts days with a submitted assessment. The header streak is the older `profiles.streak_days` field, which this code does not update.
- The dashboard's weekly activity chart is older **hard-coded sample data** and should be replaced or removed.

**Planned:** recommendations (Phase 13). Platform admin pages still count documents in the browser.

## Coding

**Judged practice (Phase 9)**: `/coding/problems/:id`, through `api/coding.ts`.

- C, C++, Java, Python and JavaScript. Programs read standard input and write standard output.
- Runs execute in a sandbox service chosen on the server: `PISTON_URL` (your own Piston) or `JUDGE0_URL` (a Judge0 CE instance). Production currently uses the free public `https://ce.judge0.com`: student code is sent to that third party, it has no uptime guarantee and may rate-limit, so move to your own instance before heavy use.
- Super admins create problems at `/admin/coding/problems`. Visible tests become the examples; all tests are stored in `coding_problem_tests`, which learners cannot read.
- Run: one execution with the student's input, not recorded. Submit: up to 20 tests, recorded in `coding_submissions` by the server. A failed hidden test reveals only its number.
- Output comparison ignores line endings and trailing white space. One request per user every 3 seconds.
- Runtime is shown only if your Piston version reports it. Memory use is not measured, and memory limits are not enforced by this code.
- Only server-judged submissions count as solved in progress and college analytics. The practice list still marks older browser-written records as solved.
- Hosting: tests run one after another inside one request, so check your host's function time limit.

**Still browser-run and unverified:** course coding assessments (which feed certificates), the Dart pages (their API does not exist) and the unrouted `CodingPracticePage`. They call the public `emkc.org` Piston, which may restrict access.

**Existing problem data:** `public/data/problems.json` is machine-generated filler, and the admin "scraper" button imports it. Those problems have no test cases, so they can be run but not submitted.

## Changes in Phases 1–2

- New: `src/lib/roles.ts`, `src/lib/publicProfile.ts`, `firebase.json`, `vitest.rules.config.ts`, `tests/rules/`, `src/__tests__/roles.test.ts`, `scripts/backfill-public-profiles.mjs`, these docs.
- Rewritten: `firestore.rules`; tightened `storage.rules`.
- Cross-user reads moved from `profiles` to `public_profiles`.
- Public profile pages show only the public fields (no college, location or phone).

## Tests

```
npm run lint
npm test
npm run test:rules   # rules and member service; needs Java and the Firebase CLI
npm run build
```

On Windows the Firestore emulator can stay running after `test:rules`. If the next run says "port taken", end the leftover `java.exe` on port 8080.

## Deployment

Target: Vercel for the website and `api/`; Firebase for sign-in, database and rules. Follow [deploy-vercel.md](deploy-vercel.md). The app has not been deployed yet; only a minimal rules fix has been published to the live project.

`functions/` and the hosting section of `firebase.json` are an unused alternative that needs the Blaze plan.

Before the rules go live, back up the published rules and run `node scripts/backfill-public-profiles.mjs` (then with `--apply`); it needs `GOOGLE_APPLICATION_CREDENTIALS`. When a user is moved into a college, delete their `public_profiles` entry (it is also removed at their next sign-in).
