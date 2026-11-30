# Deploying to a staging project

Staging first. Do not run these against `quovexi` until the checklist at the end passes.

In the commands, `quovexi-staging` stands for your staging project ID. If Firebase gave you a different ID, use that.

## 1. In the Firebase console (you)

1. Create a project, for example `quovexi-staging`.
2. Upgrade it to the **Blaze** plan (needed for Cloud Functions and outbound requests). Set a budget alert.
3. Authentication → Sign-in method: enable **Email/Password**, and Google if you want it.
4. Firestore Database → Create database. Choose location **nam5**, matching the live project and the function region (us-central1). It cannot be changed later.
5. Storage → Get started.
6. Project settings → Your apps → add a **Web app**.

## 2. Local configuration

Print the web app's settings:

```powershell
firebase apps:sdkconfig web --project quovexi-staging
```

Create `.env.staging` in the project root (ignored by git) from `.env.example`, filling the `VITE_FIREBASE_*` values from that output.

Create `functions/.env.quovexi-staging` (also ignored). Include only the lines you have values for:

```
PISTON_URL=https://your-piston-host
GEMINI_API_KEY=
RESEND_API_KEY=
```

Without `PISTON_URL`, Run and Submit report that code execution is not configured. Everything else works. These values are stored as plain environment variables on the function; move the keys to Secret Manager before going live.

## 3. Build and deploy

```powershell
npm install --legacy-peer-deps
```

```powershell
npm --prefix functions install
```

```powershell
npx vite build --mode staging
```

```powershell
firebase deploy --only "firestore,storage,functions,hosting" --project quovexi-staging
```

- Accept the prompt that lets Storage rules read Firestore.
- Indexes take a few minutes to build; queries fail with "requires an index" until they finish.
- Always build with `--mode staging` just before deploying, so the site points at the staging project.

The site is then at `https://quovexi-staging.web.app`.

## 4. First admin

Sign up on the staging site and verify the email. In the console: Firestore → `profiles` → your document → set `role` to `super_admin`. Sign out and in.

## 5. Checklist

- [ ] Sign up, verify, onboarding, password reset, Google sign-in
- [ ] Create a college, appoint a college admin, **receive the invite email**
- [ ] College admin: CSV import, invited student sets a password and signs in
- [ ] Invite faculty, assign a class, faculty sees only that class
- [ ] Add an exam, import questions, publish an assessment
- [ ] Student takes it; result, Progress page and college dashboard update
- [ ] Existing features: enrol in a course, take a quiz, submit an assignment, post in community, send a message
- [ ] Coding Run and Submit (needs Piston)
- [ ] Browser console and `firebase functions:log --project quovexi-staging` show no permission or index errors

## Before going live

- **GitHub Pages:** `.github/workflows/deploy.yml` publishes to `quovexi.me` on every push to `main`. Pushing this code would put the new screens live **without** the API or rules. Disable that workflow before pushing to `main`.
- Back up the live Firestore data and the currently published rules.
- Rotate the old database password.
- Run `scripts/backfill-public-profiles.mjs` (dry run, then `--apply`), see [architecture.md](architecture.md).
- `firebase deploy` may offer to delete indexes that exist in the live project but not in `firestore.indexes.json`. Answer **No**.
- Moving `quovexi.me` to Firebase Hosting means changing its DNS records.

## Notes

- `api/cron-scrape` is not deployed: it writes placeholder courses.
- `vercel.json` and `netlify.toml` are not used by this setup.
- The pricing page's payment functions are not in this repository, so payments will not work.
