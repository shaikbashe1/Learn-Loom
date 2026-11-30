# Deploying on Vercel

Vercel serves the website and the `api/` functions. Firebase keeps sign-in, the database and the rules, on the free plan.

## What is uploaded

`.vercelignore` is an allow-list: only the app source, `api/` and build config are sent. Keep it that way; other folders hold old scripts and archives.

## 1. Preview deployment

```powershell
vercel link --project quovexi
```

Add the six public web settings (values from `firebase apps:sdkconfig web --project quovexi`) for the **Preview** environment: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.

```powershell
vercel deploy
```

## 2. Server credentials (done by the owner)

Without these every `api/` call fails with "session has expired".

1. Firebase console → Project settings → Service accounts → **Generate new private key**.
2. Vercel → project → Settings → Environment Variables → add `FIREBASE_SERVICE_ACCOUNT`, paste the whole JSON as the value, mark it sensitive.
3. Delete the downloaded file. Never commit it or share it.
4. Redeploy.

Optional: `PISTON_URL` (coding), `GEMINI_API_KEY` (AI features), `RESEND_API_KEY` (email).

## 3. Firebase settings

Authentication → Settings → Authorized domains: add the Vercel domain, for Google sign-in and email links.

## 4. Rules and indexes

A preview talks to the **live** database. Until `firestore.rules` is published, the current rules let any signed-in user read new server collections, including **question answers, attempts and hidden coding tests**. Do not add real exam content before then.

Indexes only add and are safe at any time:

```powershell
firebase deploy --only firestore:indexes --project quovexi
```

Answer **No** if asked to delete indexes. Publishing the full rules breaks parts of the old site at quovexi.me, so do it at the moment you switch over:

```powershell
firebase deploy --only firestore:rules --project quovexi
```

## 5. Going live

1. Run the checklist in [deploy-staging.md](deploy-staging.md) on the preview.
2. Disable `.github/workflows/deploy.yml` (GitHub Pages).
3. `vercel deploy --prod`, publish the rules, then point the `quovexi.me` DNS to Vercel.

## Limits to check

- Vercel's free (Hobby) plan is for non-commercial use.
- Each function call is limited to 60 seconds here; large coding submissions and dashboards must finish within it.
