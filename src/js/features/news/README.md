# News Feed Feature (Build This Here)

This folder is wired into `src/js/main.js` and waiting for you to build the news feed.

## Where it renders

`src/index.html` already includes:

```html
<section id="news-feed" class="news-feed" aria-label="Sports news" hidden></section>
```

It stays hidden until you set `container.hidden = false;` in `index.js`.

## What you receive

`initNews({ container, getState, subscribe })` is called once on page load:

- `container` — the `<section id="news-feed">` DOM element
- `getState()` — returns the current app state:
  - `state.sport` — `"nfl" | "nba" | "mlb" | "nhl" | "wnba"`
  - `state.team` — selected team abbreviation (e.g. `"SF"`), or `""` for all teams
  - `state.place` — selected city/ZIP object, or `null`
  - `state.market` — selected TV market object, or `null`
- `subscribe(fn)` — calls `fn(state)` whenever the user switches sports, picks a team, changes location, or reloads the slate

## Suggested starter steps

1. Open `index.js` and uncomment the example `renderNews` stub.
2. Fetch headlines for the active sport. Free, zero-backend options:
   - **Direct from the browser (real-time):** ESPN's public news endpoint follows the same pattern as `src/js/services/espn.js`:
     `https://site.web.api.espn.com/apis/site/v2/sports/{sport.path}/news`
     (Import `sportById` from `../../config/sports.js` to get `sport.path`.)
   - **Pre-fetched in GitHub Actions:** Add a small Python script under `scripts/` that writes `public/news/{league}.json`, and fetch `/news/${state.sport}.json` here.
3. Cache responses in `localStorage` (copy the small `readCache` / `writeCache` pattern from `src/js/services/espn.js`).
4. Add styles in `src/css/components.css` using the existing CSS variables (`var(--paper)`, `var(--line)`, `var(--ink)`, `var(--muted)`, `var(--accent)`) so both light and dark mode work automatically.
5. Keep team logos out of the UI (stick to text headlines/links or reuse only non-trademarked assets).
6. Run `npm run dev` to test, then `npm run build` when you are ready to update the root GitHub Pages files and commit.
