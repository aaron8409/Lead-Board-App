# Lead Board

A dealership lead-tracking board with a follow-up cadence, quick-response templates,
and screenshot-to-lead import powered by Claude.

## Deploy to Netlify

**Option A — Netlify CLI (fastest)**

```bash
npm install
npm install -g netlify-cli   # if you don't already have it
netlify deploy --prod
```

Follow the prompts (log in, create a new site, publish directory `dist`).
Netlify builds and deploys in one step.

**Option B — Connect a GitHub repo**

1. Push this folder to a new GitHub repo
2. In Netlify: **Add new site → Import an existing project → GitHub** → pick the repo
3. Build command: `npm run build` — Publish directory: `dist` (already set in `netlify.toml`)
4. Deploy

## Turn on screenshot import

Screenshot import calls Claude through a Netlify Function (`netlify/functions/extract-lead.js`)
so your API key never reaches the browser. To activate it:

1. Get an API key at [platform.claude.com](https://platform.claude.com) (new accounts get $5 free credit)
2. In Netlify: **Site configuration → Environment variables → Add a variable**
   - Key: `ANTHROPIC_API_KEY`
   - Value: your key
3. Redeploy the site (Netlify picks up new env vars on the next build/deploy)

Cost is roughly $0.005–$0.01 per screenshot — a fraction of a cent.

If you'd rather not set this up yet, open `src/App.jsx` and set
`SCREENSHOT_IMPORT_ENABLED = false` near the top — the rest of the board works fine without it.

## Add to your iPhone home screen

1. Open your live Netlify URL in **Safari**
2. Tap the Share icon → **Add to Home Screen**

## Local development

```bash
npm install
npm run dev
```

Note: screenshot import needs Netlify's local dev server to run functions —
use `netlify dev` instead of `npm run dev` if you want to test that part locally.

## Data storage

Leads are stored in the browser's `localStorage` — per device, per browser. Clearing
Safari's site data (or switching phones) will lose the board. For syncing across
devices, swap the `window.storage` shim in `src/main.jsx` for a real backend.
