# Repository audit (2026-11-28)

State of the code **before** the Quovexi Phase 1–2 changes. Based on reading the code; the live Firebase project and its data were not inspected.

## 1. Architecture

| Part | What it is | Status |
|---|---|---|
| `src/` | React 18 + TypeScript SPA, Vite, React Router, Tailwind, Radix | **The live app** |
| `api/` | Serverless functions (Vercel style) using Firebase Admin | Live only on Vercel |
| `apps/backend`, `apps/frontend` | NestJS + Prisma and Next.js rewrite | Not used by the build |
| `backend/`, `scraping_engine/`, `services/` | Python scraping / course generation (Supabase, Postgres) | Separate; not part of the web app |
| `app/routes/` | Two Clerk sign-in pages | Dead |
| Root `*.mjs`, `*.cjs`, `rename.js` | One-off Postgres/Supabase maintenance scripts | Obsolete after the Firebase move |

Deployment is described three ways: GitHub Pages workflow (no `api/`, so AI and email cannot work), `vercel.json`, and `netlify.toml` (its CSP allows Supabase only, which would block Firebase). **Pick one host.** There is no git repository in the working folder.

## 2. Features

Courses (catalogue, detail, player, progress), module quizzes, grand test, final MCQ and coding assessments, assignments, certificates, coding practice / daily / contests / roadmaps / leaderboard / achievements, modular learning (MLS), Dart module, AI mentor, AI roadmap, community forum, direct messages, search, profiles, onboarding, pricing.

## 3. Firestore collections

See [firestore-schema.md](firestore-schema.md).

## 4. Authentication

Firebase Auth: email/password (with email verification) and Google. The profile and role live in `profiles/{uid}`. `RouteGuard` redirects by role. "Remember me" signs out on a new browser session.

## 5. Assessments

`quizzes` + `quiz_questions` (answer index stored beside the question), `grand_test_questions`, `coding_questions`. Scoring happens in the browser. `QuizPage` and `GrandTestPage` use one document per user and quiz, so **a retake overwrites the earlier attempt**. No timer rules, availability windows, negative marking, batch assignment, per-question analytics or topic mastery.

## 6. Admin

Routed: dashboard, courses, draft review, students, certificates, reports, community, submissions, roadmaps, coding problems, MLS. A single platform-wide admin role; no college or faculty features.

Written but **not routed**: `AdminOrganizationsPage`, `AdminAISettingsPage`, `AdminCompilerPage`, `AdminGrandTestPage`, `AdminNotificationsPage`, `AdminRewardsPage`.

## 7. Coding

Monaco editor; code runs on the public Piston API (`emkc.org`) from the browser. Test cases and verdicts are client-side, so verdicts can be forged. `CodingPracticePage` is not routed. `vercel.json` proxies `/api/piston` to a bare IP over plain HTTP.

## 8. Routes

Defined in `src/routes.tsx`.

## 9–11. Changes, new files, migrations

Done in Phases 1–2: see [architecture.md](architecture.md#changes-in-phases-12) and its migration steps.

## 12. Security risks

| Risk | Severity | Status |
|---|---|---|
| Any user could set their own `role` to admin | Critical | Fixed in rules |
| A catch-all rule let every signed-in user read every collection | Critical | Fixed |
| All profiles (email, phone, address) readable without sign-in | Critical | Fixed |
| Postgres password hardcoded in 9 scripts | Critical | Removed from code. **Rotate it**; also check `problem-scraping-engine-main.zip`, other copies and GitHub history |
| Any signed-in user could write attempts, submissions, certificates, payment orders of others | High | Fixed (ownership) |
| Any signed-in user could overwrite course files in Storage | High | Fixed |
| Cron endpoint open when `CRON_SECRET` unset | High | Fixed |
| Scores, verdicts and certificates computed in the browser | High | **Open** (Phase 6) |
| Quiz answers sent to the browser | High | **Open** (Phase 6) |
| Direct messages readable by any signed-in user | High | **Open** (needs participant id migration) |
| Community posts and certificates visible across colleges | Medium | **Open** |
| Unsigned Cloudinary upload preset; uploaded files (incl. submissions) are public URLs | Medium | **Open** |
| Piston proxied over plain HTTP | Medium | **Open** |

## 13. Broken or incomplete (not fixed)

- `PricingPage` calls Cloud Functions that are not in this repository.
- Dart run/practice calls `/api/dart/execute`, which does not exist.
- `AdminCoursesPage` AI generation falls back to `https://api.example.com`.
- `AdminCodingProblemsPage` calls `http://localhost:8000` and can import bundled `MOCK_PROBLEMS`.
- `api/cron-scrape.ts` writes placeholder "auto-generated" draft courses daily; it does not scrape.
- Email verification by code is not implemented (link only).
- `.env.production` still holds Supabase values; no Firebase env file is committed.
- `README.md` and the older reports describe the Supabase setup.
- `tsconfig.check.json` is not strict and `api/` is not type-checked.

## 14. Recommended order

1. Deploy Phases 1–2 (steps in architecture.md) and rotate the database password.
2. Phase 4 (done in code, not deployed): college creation, member provisioning, CSV student import.
3. Phase 5 (done in code, not deployed): question bank and CSV question import.
4. Phase 6 (done in code, not deployed): server-graded assessment engine in `api/`. Legacy course quizzes still need migrating to it.
5. Phase 7 (done in code, not deployed): student analytics and mastery. Phase 8 (done in code, not deployed): college and faculty dashboards.
6. Phase 9 (done in code, not deployed): server-judged coding. Phases 10–13: exams, career, company, recommendations.
7. Phases 14–15: hardening and performance (several pages read whole collections).
