# Special Pancakes

**The Sports Fans Home Base** — answers one question: *what channel is the game on in your city?*

Live site: [https://specialpancakes.com/](https://specialpancakes.com/)

- **Zero backend, zero cost:** Vite + Vanilla JS + HTML/CSS hosted on GitHub Pages, with a Python 3 (stdlib-only) scraper running in GitHub Actions.
- **Live ESPN schedules:** Scores, kickoff times, status, and national networks are fetched directly in the browser from ESPN (`site.web.api.espn.com`) for **NFL, NBA, MLB, NHL, and WNBA**.
- **Instant local station lookups:** GitHub Actions scrapes local FOX/CBS/NBC/ABC affiliates on staggered schedules (NFL weekly, MLB daily, NBA/NHL/WNBA every other day) and writes tiny `~2 KB` per-market JSON files under `public/listings/{league}/markets/{marketId}.json`.
- **No ads, no accounts, no trademarked team logos.**

## Quick start

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/`.

## Where to work

| Task | Path |
| --- | --- |
| App entry point | `src/js/main.js` |
| Game cards & team filter | `src/js/features/games/renderGames.js` |
| Build your News Feed here | `src/js/features/news/` |
| ESPN live fetch & cache | `src/js/services/espn.js` |
| City/ZIP & market lookup | `src/js/services/location.js` |
| Per-market listings fetch | `src/js/services/listings.js` |
| Local vs national classification | `src/js/services/classify.js` |
| Styling & theme tokens | `src/css/` |
| League config | `src/js/config/sports.js` |
| Team lists, states, markets | `public/data/` |
| Local station scraper | `scripts/listings/build.py` |
| Scheduled automation | `.github/workflows/listings-*.yml` (via `_publish.yml`) |

See [`DEVELOPMENT.md`](DEVELOPMENT.md) for the full architecture, per-market JSON schema, manual scraping commands, and the News Feed starter guide.
