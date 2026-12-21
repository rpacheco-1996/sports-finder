# Special Pancakes — Developer Guide

Special Pancakes is a static, $0-hosted sports utility site built with **Vite**, **Vanilla JavaScript** (ES modules), **HTML/CSS**, and a **Python 3** (stdlib-only) scraper. There is no React, no backend server, and no database.

- **Live scores, kickoff times, status, and national networks** are fetched **directly in the browser** from ESPN (`site.web.api.espn.com`), so they are always up to date and never stored in git.
- **Local OTA station listings** (FOX, CBS, NBC, ABC) are scraped politely on a schedule by **GitHub Actions** and saved as tiny **per-market JSON files** (`~2 KB` each) under `public/listings/{league}/markets/{marketId}.json`.
- **GitHub Pages** serves the repository root of `main` (`https://specialpancakes.com/`).

## Repository layout

```text
.github/workflows/
  _publish.yml                # Shared reusable scrape + build + commit workflow
  build-and-deploy.yml        # Manual site-only rebuild
  listings-{nfl,mlb,nba,nhl,wnba}.yml  # Separate per-sport cron + manual dispatch workflows
src/                          # EDIT HERE (Vite root)
  index.html                  # App shell + hidden #news-feed mount point
  css/
    style.css                 # Imports variables.css + components.css
    variables.css             # Light and dark theme tokens
    components.css            # Layout and UI styles
  js/
    main.js                   # Entry point (boot + wire events)
    config/
      sports.js               # League definitions (NFL, NBA, MLB, NHL, WNBA)
    state/
      store.js                # Central state + subscriber hook
    services/                 # Data fetching and pure logic (no DOM)
      espn.js                 # Live ESPN scoreboard fetch + localStorage cache
      location.js             # states.json, places.txt, markets.json, team lists
      listings.js             # Per-market JSON fetch + localStorage cache
      classify.js             # Local vs national vs elsewhere matching
    features/                 # Self-contained UI features
      games/
        renderGames.js        # Game cards, badges, toolbar, team filter
      news/
        index.js              # Stub for your future news feed (called by main.js)
        README.md             # Guide for building the news feed
    router.js                 # Query-string routing (zip, sport, team, week, day, game)
    seoEngine.js              # Dynamic titles, OG tags, SportsEvent JSON-LD
    theme.js                  # Light/dark toggle (defaults to light)
    analytics.js              # GA4 wrapper (off until MEASUREMENT_ID is set)
public/                       # Static data, brand assets, and scraper output
  data/
    markets.json              # RabbitEars 225 TV markets
    states.json               # State names and IANA time zones
    sports/*.json             # Team lists for NFL, NBA, MLB, NHL, WNBA
  listings/{league}/
    index.json                # Available markets + fetchedAt metadata
    markets/{marketId}.json   # ~2 KB per-market station schedule + website URLs
  places.txt                  # GeoNames US city/ZIP rows
  logo.png                    # Only image in the app (no trademarked team logos)
  favicon.ico
  CNAME                       # specialpancakes.com
scripts/
  listings/
    build.py                  # CLI: --league, --week, --market, --zip
    common.py                 # Polite scraper (station TitanTV first, TV Passport fallback)
  generateSitemap.js          # Writes public/sitemap.xml and public/robots.txt
  publish.mjs                 # Copies dist/ onto the repository root
dist/                         # Intermediate Vite build (gitignored)
index.html, assets/,          # Generated GitHub Pages payload (do NOT hand-edit)
listings/, data/, ...
```

## Local development

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/`. Vite serves `src/index.html` and `public/` directly (it ignores the root `index.html`).

On `localhost`, a collapsible **Dev tools** panel appears in the bottom-right corner (`src/js/dev/devPanel.js`). It is automatically stripped out of `npm run build` and lets you:
- Inspect the active sport, market ID, whether the per-market listings JSON loaded, and `localStorage` cache count
- Jump to quick test presets (Meridian NFL, Bills filter, Spirit Lake fallback, NBA/NHL today, WNBA off-season)
- Click **Scrape** to run `scripts/listings/build.py` for the active ZIP directly from the browser (via a dev-only Vite middleware at `/__dev/scrape`)
- Clear browser caches or preview the `#news-feed` mount point

### Commands

- `npm run dev` — start the Vite dev server on port `5173`
- `npm run build` — run `generateSitemap.js`, build `src/` + `public/` into `dist/`, and copy `dist/` onto the repository root via `scripts/publish.mjs`
- `npm run build:sitemap` — regenerate only `public/sitemap.xml` and `public/robots.txt`
- `npm run preview` — preview `dist/` locally
- `npm test` — run offline JS (`node --test`) and Python (`unittest`) unit tests (no network, zero extra dependencies)

### Refreshing local listings locally

```bash
# Single market by ZIP (fast, ~10-15 seconds)
python3 scripts/listings/build.py --league nfl --zip 83642

# Single market by RabbitEars ID
python3 scripts/listings/build.py --league nfl --market 102 --week 16

# Full league run (all 225 markets; slow because it scrapes politely)
python3 scripts/listings/build.py --league nfl
```

Supported `--league` values: `nfl`, `mlb`, `nba`, `nhl`, `wnba`.

- **NFL** scrapes the active regular-season week (auto-advancing to `week + 1` once all games have kicked off, up to week 18).
- **MLB** scrapes a 2-day window (today + tomorrow).
- **NBA, NHL, WNBA** scrape a 3-day window.
- If a league is off-season or has no national FOX/CBS/NBC/ABC games in the window, the script exits `0` without touching existing files. Regional brands such as `NBC Sports Phil` or `NBCSN` do not count as national NBC.
- If ESPN *did* list OTA dates in a full run and `0` station listings were found, the script exits `1` without overwriting existing files.
- Disk cache lives in `scripts/cache/listings/` (gitignored), with a 30-day TTL for station website/guide metadata and a 2-day TTL for league-namespaced day pages (`tvp-{league}-{stationId}-{date}.json`, `titan-{league}-{siteId}-{channelIndex}-{date}.json`). Empty day-page responses are not cached.

Run `npm run build` afterward so `scripts/publish.mjs` copies the updated `public/listings/` to the root `listings/` folder.

## Per-market listings schema

`public/listings/{league}/index.json`:

```json
{
  "league": "nfl",
  "season": 2026,
  "week": 16,
  "fetchedAt": "2026-12-18",
  "dates": ["2026-12-20"],
  "markets": {
    "102": "2026-12-18"
  }
}
```

`public/listings/{league}/markets/{marketId}.json`:

```json
{
  "league": "nfl",
  "marketId": 102,
  "name": "Boise",
  "state": "ID",
  "season": 2026,
  "week": 16,
  "fetchedAt": "2026-12-18",
  "dates": ["2026-12-20"],
  "games": {
    "KNIN|FOX": [
      { "start": "2026-12-20 13:00:00", "show": "NFL Football", "episode": "Team A at Team B" }
    ]
  },
  "sites": {
    "KNIN|FOX": "https://www.kivitv.com/entertainment/tv-listings"
  }
}
```

Note: `markets.json` lists **OTA affiliates** (FOX, CBS, NBC, ABC), not regional sports networks (RSNs). For NBA/MLB/NHL/WNBA games airing on RSNs or cable, the site displays the live network name straight from ESPN.

## Scheduled GitHub Actions

Each sport has its own workflow under `.github/workflows/` (all calling the shared `_publish.yml` reusable workflow) on a staggered cron (all UTC):

| Workflow | Schedule | Cron |
| --- | --- | --- |
| `Listings - NFL` (`listings-nfl.yml`) | Tue 08:00, Thu 08:00, Sat 12:00 | `0 8 * * 2`, `0 8 * * 4`, `0 12 * * 6` |
| `Listings - MLB` (`listings-mlb.yml`) | Daily (09:00) | `0 9 * * *` |
| `Listings - NBA` (`listings-nba.yml`) | Every other day (10:00) | `0 10 */2 * *` |
| `Listings - NHL` (`listings-nhl.yml`) | Every other day (11:00) | `0 11 */2 * *` |
| `Listings - WNBA` (`listings-wnba.yml`) | Every other day (12:00) | `0 12 */2 * *` |

`concurrency: group: site-deploy, cancel-in-progress: false` is shared across all callers so overlapping runs queue instead of colliding on pushes to `main`.

Each sport workflow supports **Actions → Listings - \<SPORT\> → Run workflow** with an optional `zip` input (and `week` on NFL). Use **Actions → Build and deploy → Run workflow** to rebuild the site without scraping.

> The repository cannot verify the GitHub Pages source setting. Confirm in GitHub that Pages is configured to serve `main` from `/`.

## Browser caching (`localStorage`)

- **ESPN scoreboards** (`src/js/services/espn.js`): key `sp.espn.v1|{sport}|week:{n}` or `...|day:{YYYY-MM-DD}`. TTL is 1 hour while games are live/upcoming, 24 hours once finished/past. Clicking **Refresh schedule** bypasses the cache.
- **Per-market listings** (`src/js/services/listings.js`): key `sp.listings.v1|{sport}|{period}|{marketId}`. Automatically invalidated when `index.json` reports a newer `fetchedAt`.
- **Theme** (`src/js/theme.js`): key `theme` (`"light"` or `"dark"`). Defaults to `"light"`.

## Adding the News Feed

A dedicated plug-in folder is ready at `src/js/features/news/`. Read `src/js/features/news/README.md` for step-by-step instructions.

## Developer rules

- Edit `src/` and `public/`; never hand-edit generated root files (`index.html`, `assets/`, `listings/`, etc.).
- Do **not** add trademarked ESPN/team logos; keep teams text-only.
- Do **not** scrape station sites or TV Passport from the browser.
- Keep `vite.config.js` at `base: "/"` so `https://specialpancakes.com/` loads assets from `/assets/`.
- Run `npm run build` before committing changes that should appear on the live site.
