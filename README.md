# Griffin

A training hub for people who run and lift. Load your watch history and Griffin builds:

- **Calendar** with planned vs. completed sessions merged, plus a completion %
- **Fitness / fatigue / form** from heart-rate load across every sport, with a trend builder
- **Races & build blocks**: VDOT over time, race breakdowns, the 16 weeks into each goal race
- **Annual recap** for running and lifting
- **Activity log** with every run classified lap by lap (easy, M, T, I, R) against your race fitness on the day
- **Lifting**: session planner with straight sets and supersets, a 765-exercise library with muscle maps, shorthand entry ("3x5 power pullups then superset 3x8 weighted pullups, 3x8 kb press"), set-by-set logging, a muscle view (weekly sets per muscle, top compounds, reps per set, rep ranges), plus progression per lift and a session log
- **Week planner** (tactical) and **Coach** (strategic) chats that run on your own AI key

## How people use it

1. Open the site and click **Load my data**.
2. Drop in a watch export: a COROS bulk export `.zip`, a Garmin export, or any `.fit` files.
3. Add a recent race or two under **Settings > Races**. Races calibrate paces and run types.
4. Optional: set resting / max HR, coach notes, a lifting log CSV, and an AI provider key.

**Everything stays in the user's browser.** FIT files are parsed in a Web Worker on their device and stored in IndexedDB. The plan, races and settings sit in localStorage. Nothing is uploaded, there is no account, and the site owner never sees anyone's data. The AI key is stored locally and sent only to the provider the user picks (Anthropic, OpenAI, Google Gemini, or OpenRouter). Users can download a backup (plan, races, profile, lifting log) under **Settings > Backup**.

Trade-off: data is per browser / device. To move devices, restore a backup and re-import the export.

## Hosting

It's a static site with no build step needed to deploy (the import worker is committed pre-bundled).

**GitHub Pages:** repo Settings > Pages > Source: *Deploy from a branch*, Branch `main`, folder `/ (root)`. Live at `https://<user>.github.io/Griffin/` in a minute or two. For a custom domain, add it in the same Pages screen and point a CNAME record at `<user>.github.io`.

Vercel, Netlify or Cloudflare Pages also work: import the repo, no build command, output directory `/`.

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
- `js/calendar.js`, `trends.js`, `recap.js`, `races.js`, `log.js`, `lift.js`, `liftplan.js`, `coach.js` the views
- `js/exlib.js` exercise library, generated from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (public domain, Unlicense) by `build/build_exlib.py`; stretching dropped, a few kettlebell / ring variations added

## Not in this version

- **Live COROS sync and pushing workouts to the watch.** This needs a small server (to hold the OAuth client secret) and a COROS developer app. COROS offers self-service OAuth for apps building on its MCP, and a Partner API by application. The push code exists in `js/coach.js` behind `GriffinConfig.coros`.
- **Garmin / other brands live sync**, likely via an aggregator such as Terra (paid). Garmin exports already work through FIT import.
- **Cloud sync across devices** (e.g. Supabase auth + storage).

## Notes

- The load model's shape constants were fitted against one runner's COROS short / long-term load. Per-user resting and max HR are applied; results will track other platforms approximately, not exactly.
- Run classification needs at least one race. Until then it uses the fallback VDOT in Settings > Profile.
