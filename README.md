# Griffin

A training hub for people who run and lift. Load your watch history and Griffin builds:

- **Calendar** with planned vs. completed sessions merged, plus a completion %
- **Fitness / fatigue / form** from heart-rate load across every sport, with a trend builder
- **Races & build blocks**: VDOT over time, race breakdowns, the 16 weeks into each goal race
- **Annual summary** for running and lifting
- **Activity log** with every run classified lap by lap (easy, M, T, I, R) against your race fitness on the day
- **Lifting**: session planner with straight sets and supersets, a 765-exercise library with muscle maps, shorthand entry ("3x5 power pullups then superset 3x8 weighted pullups, 3x8 kb press"), set-by-set logging, a muscle view (weekly sets per muscle, top compounds, reps per set, rep ranges), plus progression per lift and a session log. Imports past workouts from Hevy, Strong, FitNotes, JEFIT and StrongLifts exports, any CSV with date, exercise, weight and reps columns, or notes in the Lift > Log format (Settings > Import and export), with a review of every exercise match before saving
- **Nutrition**: food log (search of openCalory's 130,000-food library on the device, see data/FOODS-LICENSE.md; barcode lookup with an Open Food Facts fallback; quick add, AI estimate from a description), weigh-ins, trend weight, an adaptive expenditure estimate, weight goals (rate in % of body weight, lb a week or kcal a day) with weekly check-ins, per-day calorie and macro targets (each day's macros and the week's shares add to 100%), a stored history of daily targets, and progress-to-goal charts. Imports MacroFactor (.xlsx) and Cronometer (.csv) history
- **Avatar buddy** (beta, off by default; turn on with `features: { avatar: true }` in `js/config.js`) (Menu > Avatar): build a cartoon that looks like you (skin, build, hair, facial hair, glasses, headwear, outfit, extras). It sits in the corner and acts out a gag that fits the day: naps on rest days, lifting bits on lift days, running bits on run days. Tap it for a trick, × hides it for the day, and a setting turns it off
- **Season planner** (Premium; `features.season`): a year toward one goal race in blocks that build, hold, sharpen and reset, each with its weeks (Q1 / Q2 / long) and one green-light benchmark. Griffin overlays your data: race and run-classifier VDOT on the planned curve (with a marathon-equivalent line that closes a planned gap), planned vs actual weekly and cumulative miles, green lights graded from your laps and races, ready-before-taper checks, and paces that move only when a race says so and you approve. Plans are imported as a JSON file or drafted by AI with your own key, and stored in your account (`data/users/{uid}/season`) Calendar > **From Season** adds a week or a month of the plan as planned workouts: you pick the day for each week's Q1, Q2 and long run, the rest of the week's miles fill the other days as easy runs, and re-adding a week replaces only what Season added (`src: 'season'`).
- **Coach** chat: built-in answers, plans and logging that run on the device, plus open questions ("what should I optimize before my race?") answered by a free **on-device AI** model (Qwen3.5 2B, Settings > Coach and AI; downloads once from the [griffin-models](https://github.com/hootlie-hoo/griffin-models) copy, no key, data stays in the browser). On computers it runs on the processor through [wllama](https://github.com/ngxson/wllama) (llama.cpp, 4.1.0 at `js/vendor/wllama/`, MIT) in the hidden page `local-model.html`; on phones, or when picked, on the graphics card through [WebLLM](https://github.com/mlc-ai/web-llm). Open questions can also be answered by your own AI key. WebLLM 0.2.89 is vendored at `js/vendor/web-llm.js` (Apache-2.0, `js/vendor/WEB-LLM-LICENSE`)
- **Week planner** (tactical) chat that runs on your own AI key

## How people use it

1. Open the site. The first visit asks for a watch (connect COROS, or drop in a COROS or Garmin export or any `.fit` files), then a recent race, then which days to run. Each step can be skipped.
2. More files later: **Settings > Import and export**.
3. Add more races under **Settings > Races**. Races calibrate paces and run types.
4. Optional: set resting / max HR, coach notes, a lifting log CSV, and an AI provider key.

**Privacy.** FIT files are parsed in a Web Worker on the user's device. Signed in with Google, data lives in that person's own Firestore space, locked to them by `firestore.rules`, and syncs across phone and computer (see Accounts). Without Firebase config (a self-hosted copy), everything stays in the browser (IndexedDB plus localStorage). The site owner never sees anyone's data. The AI key stays on the device and is sent only to the provider the user picks (Anthropic, OpenAI, Google Gemini, or OpenRouter). Users can download a backup under **Settings > Backup**; AI keys and watch sign-ins are never included.

## On your phone

Open the site in Safari, tap Share, then **Add to Home Screen**. It opens full screen like an app, straight to **Lift > Log**.

**Lift > Log** is a running list. Type one exercise per line and your reps after it, the way you would in Notes:

```
weighted pullups 35x6 35x5 35x4
kb press 53: 8 8 7
ring dips +12 7 6 6
pullups 8+2k 7 6
```

- `35x6` with a load of 15 or more reads as load x reps; `3x8` reads as sets x reps.
- `+12` or `@25` sets the load for the sets after it; `8+2k` logs 8 strict reps and notes 2 kipped.
- A blank line starts a new block; lines grouped together are a superset.
- If today has a planned session, its exercises are filled in for you; just type the reps.
- A date line (`11/28`, `Nov 28`) starts a new day, so you can paste old notes and log weeks at once.
- Every line shows what it matched and your last result. Tap a line to change the exercise.

**Planning starts on the Calendar.** Tap a day (or its +) to plan a run, race, lift or other session. For a run, edit the steps in place or tap **Build from scratch** to open the run builder: components you tap or drag in, the session shape, and favorites next to a starter library. For a lift, pick a template or recent session, or tap **Build from scratch** for the lift builder. **Log a lift**, Plan week, Copy week, Delete planned week and Paces are in the Calendar's … menu. On a wide screen the page opens on today's workout and your recovery, with the week or month as cards below; on a phone, swipe the day selector to go back or forward and tap a day for its detail.

## Accounts (Google sign-in, per-user storage)

With Firebase configured, people sign in with their Google account and their data lives in their own Firestore space (`data/users/{uid}/...`), synced across phone and computer. `firestore.rules` locks each space to its owner. Without Firebase config Griffin runs local-only.

**Sign-in and terms are required.** On the public site nobody can use Griffin without signing in and ticking agreement to the Terms (`terms.html`), Privacy Policy (`privacy.html`) and Consumer Health Data Policy (`health-data.html`). The acceptance is stored at `data/users/{uid}/prefs_consent` with the version from `GriffinConfig.legal.version`; nothing is loaded or synced until it matches. Changing that version asks everyone to agree again. "This device only" is offered on localhost only, for development.

On first sign-in, anything already on that device (plan, lift logs, templates, favorites, settings, imported watch data) is copied to the account. AI keys stay on the device and are never uploaded.

Setup (once, free Spark plan, about 10 minutes):
1. console.firebase.google.com > Add project (Analytics not needed).
2. Build > Authentication > Get started > Sign-in method > Google > Enable.
3. Authentication > Settings > Authorized domains > add every address the site is served from: the custom domain, `www.` if used, and the `<project>.pages.dev` address.
4. Build > Firestore Database > Create database (production mode), then Rules > paste `firestore.rules` > Publish.
5. Project settings > Your apps > Web (`</>`) > register > copy the `firebaseConfig` object into `js/config.js` as `firebase: { ... }`. These values are public by design; access is controlled by the rules.

Watch datasets are stored as chunked JSON documents (under Firestore's 1 MiB document limit).

## Backups

Griffin asks for a backup every 7 days (one tap). Drive uploads go to a "Griffin Backups" folder.
- Default: the share sheet opens; on iPhone choose Save to Files, then Google Drive.
- Signed in with Google: one tap saves a dated backup file to Drive (Google asks once for the `drive.file` permission).
- Not signed in, one-tap Drive upload: create a Google OAuth client ID (Settings > Backup has the steps), add the site address as an authorized JavaScript origin, and paste the ID in Settings (or set `googleClientId` in `js/config.js` for everyone). Scope is `drive.file`, so Griffin only sees files it created.

## Avatar packs (paywall plumbing)

`js/avatar.js` holds the catalog. Every item names a pack; `base` is free and the others (`podium`, `retro`, `beast`, `sidekick`) are flagged `premium` with an empty `price`. Locked items can be tried on in the builder but are never saved or shown on the companion. No payment is wired up yet. To connect one:

- `GriffinAvatar.setPaywall(async (packId, pack) => boolean)`: runs checkout and resolves `true` once the purchase is confirmed. Griffin then calls `GriffinAvatar.grant(packId)`.
- `GriffinAvatar.setEntitlementProvider(() => ['retro', ...])`: the source of owned packs. By default this is `avatarPacks` in the user's settings, which the user can write themselves, so a real paywall should read packs from a document only the server can write (for example `data/users/{uid}/entitlements`, set by a payment webhook and read-only in `firestore.rules`).
- `GriffinConfig.avatar = { unlockAll: true }` in `js/config.js` unlocks everything for testing.

## Premium entitlements

Premium features check `entitlements/{uid}` (`{ season: true }` or `{ premium: true }`). `firestore.rules` lets each person read their own entitlement and nobody write it from the app, so it is set from the Firebase console (Firestore > Data > start collection `entitlements`, document id = the user's UID) or later by a payment webhook with the Admin SDK. Without it the Season tab stays hidden; `GriffinConfig.premium.showLocked` shows a locked tab instead, and `GriffinConfig.premium.unlockAll` unlocks everything for testing. Publish the updated `firestore.rules` after pulling this change.

## Hosting

It's a static site with no build step needed to deploy (the import worker is committed pre-bundled).

**Cloudflare Pages (current host):** Workers & Pages > Create > Pages > Connect to Git > pick this repo (private repos work; give the Cloudflare GitHub app access to this repo only). Framework preset *None*, build command empty, build output directory `/`. Every push to `main` deploys; other branches get preview URLs. Add the custom domain under the project's Custom domains tab.

After adding a new address, also add it to: Firebase > Authentication > Authorized domains; Google Cloud > APIs & Services > Credentials > the Firebase browser API key's website restrictions (`https://your-domain/*`); and any Google OAuth client's Authorized JavaScript origins. COROS needs nothing: Griffin registers a COROS client for each new address on first connect.

**GitHub Pages:** repo Settings > Pages > Source: *Deploy from a branch*, Branch `main`, folder `/ (root)`. Needs a public repo on the free GitHub plan.

## Development

```
cd build
npm install
npm run build        # rebundles js/import-worker.js from build/src
node test-pipeline.mjs path/to/export.zip path/to/races.csv   # sanity-check the classifier in Node
```

- `build/src/pipeline.js` FIT parsing (official Garmin FIT SDK), lap classification, daily points, blocks
- `js/store.js` IndexedDB + localStorage storage
- `js/dash.js` data layer the views read from
- `js/ai.js` bring-your-own-key AI with tool calling (Anthropic native, OpenAI-compatible for the rest)
- `js/setup.js` onboarding and settings
- `js/core.js` shared helpers (element builder, dates, tooltips, notices)
- `js/calendar.js`, `trends.js`, `recap.js`, `races.js`, `log.js`, `lift.js`, `liftplan.js`, `liftflow.js` (set-by-set logging), `wellness.js`, `coach.js` + `brain.js` (Coach) the views
- `js/coros.js`, `js/backup.js` integrations and backups
- `js/exlib.js` exercise library, generated from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (public domain, Unlicense) by `build/build_exlib.py`; stretching dropped, a few kettlebell / ring variations added

## COROS

Settings > Connections > Connect COROS signs each person into their own COROS account (OAuth 2.0 with PKCE against COROS's self-service MCP, no server, no approval). Signed in with Google, the COROS sign-in is kept in the user's own Firestore space (`prefs_coros`), so connecting once works on every device they use; in local development mode it stays on that device. Planned runs from today to 90 days out go to the COROS calendar automatically when they're created or changed, and again when the app is opened or put away. "Refresh from COROS" pulls new activities. Strength goes on the watch only by scheduling a strength workout already in the COROS library. COROS doesn't let apps delete, so removing a run from the watch calendar happens in the COROS app. Code: `js/coros.js`.

## Not in this version

- **Garmin live sync.** Garmin's Personal API blocks browser calls, so it needs a small relay, not built yet (the old key-saving stub was removed before launch). Garmin exports already work through FIT import.

## Notes

- The load model's shape constants were fitted against one runner's COROS short / long-term load. Per-user resting and max HR are applied; results will track other platforms approximately, not exactly.
- Run classification needs at least one race. Until then it uses the fallback VDOT in Settings > Profile.

## Wellness

The Wellness tab (Run and Lift menus) trends nightly sleep, sleep HRV and resting heart rate pulled from COROS through the same browser connection. The first pull takes a year of history (sleep HRV comes 7 days per call, so about a minute); after that it pulls new days automatically every 6 hours while Griffin is open, or on "Update from COROS". "Pull another year" goes further back. Data is stored as the `wellness` dataset and included in backups.

## Tests

`tests/` opens Griffin in a real browser with invented data and runs the main journeys: every tab, sign-in (including when it is blocked), planning, lift logging, COROS refresh and backup restore. Google and COROS are replaced by local stand-ins. GitHub runs them on every pull request.

```
cd tests && npm install && npx playwright install chromium && npm test
```

If `js/import-worker.js` changes, update its tag in `js/store.js` (the last test prints the new one).

## Offline use
`sw.js` keeps Griffin's own files on the device. The page always comes from the network first, so a new version wins; without a connection the kept copy opens. Bump the `?v=` tags and `griffin-build` in `index.html` with every change to a script or style, as before. When the Firebase SDK version changes in `js/cloud.js`, change it in `sw.js` too.

Signed in, the copy on the device shows before the account answers (`GriffinCloud.device()` in `js/cloud.js`, `early` in `js/dash.js`). Offline, small changes such as a logged lift wait in Firestore's own queue and are sent when the connection is back. Whole datasets (run history) are only changed online.
