import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://specialpancakes.com";
const BRAND = "Special Pancakes";
const PUBLIC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../public");
const MARKETS_DIR = resolve(PUBLIC_DIR, "markets");
const SPORTS = [
  { id: "nfl", label: "NFL" },
  { id: "nba", label: "NBA" },
  { id: "mlb", label: "MLB" },
  { id: "nhl", label: "NHL" },
  { id: "wnba", label: "WNBA" },
];
const NETWORKS = ["FOX", "CBS", "NBC", "ABC"];
const TODAY = new Date().toISOString().slice(0, 10);

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function slugPart(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function miles(lat1, lon1, lat2, lon2) {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function loadPlaces() {
  const raw = readFileSync(resolve(PUBLIC_DIR, "places.txt"), "utf8");
  return raw
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [city, state, zip, lat, lon] = line.split("\t");
      return { city, state, zip, lat: Number(lat), lon: Number(lon) };
    });
}

function findRepresentativeZip(market, places) {
  const nameLower = String(market.name || "").toLowerCase();
  const state = String(market.state || "");
  let best = null;
  let bestDist = Infinity;

  for (const p of places) {
    const d = miles(market.lat, market.lon, p.lat, p.lon);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
    if (p.state === state && p.city.toLowerCase() === nameLower && d < 15) {
      return p.zip;
    }
  }
  return best?.zip || "";
}

function loadMarketListings(leagueId, marketId) {
  const path = resolve(PUBLIC_DIR, "listings", leagueId, "markets", `${marketId}.json`);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

const SHARED_CSS = `
:root,[data-theme="light"]{color-scheme:light;--bg:#f8fafc;--ink:#0f172a;--muted:#475569;--faint:#64748b;--paper:#ffffff;--line:#e2e8f0;--accent:#b45309;--accent-ink:#fff7ed;--local:#166534;--local-ink:#f0fdf4;--local-bg:#ecfdf5;--local-border:#86efac}
[data-theme="dark"]{color-scheme:dark;--bg:#0b0f19;--ink:#f8fafc;--muted:#cbd5e1;--faint:#94a3b8;--paper:#1e293b;--line:#334155;--accent:#f59e0b;--accent-ink:#1c1405;--local:#86efac;--local-ink:#052e16;--local-bg:#102a20;--local-border:#15803d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.5}
a{color:inherit}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:12px 20px;background:var(--paper);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none}
.brand img{width:46px;height:56px;object-fit:contain}
.brand strong{display:block;font-family:"Iowan Old Style",Palatino,Georgia,serif;font-size:24px;letter-spacing:-.04em;color:var(--accent);line-height:1}
.brand span{font-size:12px;color:var(--muted)}
.nav{display:flex;gap:8px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;min-height:36px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:var(--paper);text-decoration:none;font-size:14px}
.pill.primary{background:var(--accent);color:var(--accent-ink);border-color:var(--accent);font-weight:600}
main{max-width:960px;margin:0 auto;padding:28px 20px 56px}
h1{margin:0 0 8px;font-size:32px;letter-spacing:-.035em;line-height:1.1}
h2{margin:28px 0 10px;font-size:20px;letter-spacing:-.02em}
.lead{margin:0 0 18px;color:var(--muted);max-width:46rem}
.cta-row{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 24px}
.stations{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}
.station{padding:12px 14px;background:var(--paper);border:1px solid var(--line);border-radius:14px}
.station b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--faint)}
.station strong{display:block;font-size:18px}
.games{display:grid;gap:8px}
.game{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;background:var(--local-bg);border:1px solid var(--local-border);border-left:4px solid var(--local);border-radius:14px}
.badge{display:inline-flex;align-items:center;padding:2px 10px;border-radius:999px;background:var(--local);color:var(--local-ink);font-size:12px;font-weight:700}
.muted{color:var(--muted);font-size:14px}
.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;list-style:none;padding:0;margin:0}
.list a{display:block;padding:8px 12px;background:var(--paper);border:1px solid var(--line);border-radius:10px;text-decoration:none}
.list a:hover{border-color:var(--accent)}
footer{max-width:960px;margin:0 auto;padding:0 20px 40px;color:var(--faint);font-size:13px}
`.trim();

const THEME_INIT = `<script>try{var t=localStorage.getItem("theme");if(t==="dark")document.documentElement.dataset.theme="dark"}catch(e){}</script>`;

function shell({ title, description, canonical, schema, body, updated }) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${esc(canonical)}" />
  <meta property="og:site_name" content="${BRAND}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:image" content="${SITE}/logo.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${SITE}/logo.png" />
  <link rel="icon" href="/favicon.ico" />
  ${THEME_INIT}
  <style>${SHARED_CSS}</style>
  <script type="application/ld+json">${JSON.stringify(schema)}</script>
</head>
<body>
  <header>
    <a class="brand" href="/">
      <img src="/logo.png" alt="" />
      <div><strong>Special Pancakes</strong><span>The Sports Fans Home Base</span></div>
    </a>
    <nav class="nav" aria-label="League">
      <a class="pill" href="/">Home</a>
      <a class="pill" href="/?sport=nfl">NFL</a>
      <a class="pill" href="/?sport=nba">NBA</a>
      <a class="pill" href="/?sport=mlb">MLB</a>
      <a class="pill" href="/?sport=nhl">NHL</a>
      <a class="pill" href="/?sport=wnba">WNBA</a>
      <a class="pill" href="/markets/">All Markets</a>
    </nav>
  </header>
  <main>${body}</main>
  <footer>
    <p>Local station call signs come from RabbitEars. Live scores and times come from ESPN.${updated ? ` Updated ${esc(updated)}.` : ""} <a href="/">Search any U.S. ZIP code</a>.</p>
  </footer>
</body>
</html>
`;
}

function renderMarketPage(market, slug, zip, nearby) {
  const label = `${market.name}, ${market.state}`;
  const canonical = `${SITE}/markets/${slug}/`;
  const stations = NETWORKS.map((net) => {
    const found = (market.stations || []).find((s) => s.network === net);
    return found ? { network: net, callsign: found.callsign, channel: found.channel } : null;
  }).filter(Boolean);

  const stationSummary = stations.map((s) => `${s.callsign} ${s.channel} (${s.network})`).join(", ");
  const title = `What Channel is the Game On in ${label}? Local TV Guide | ${BRAND}`;
  const description = `Check which NFL, NBA, MLB, NHL, and WNBA games are airing on local TV in ${label}${
    stationSummary ? ` (${stationSummary})` : ""
  }, plus national and streaming channels.`;

  const liveHref = (sportId) => (zip ? `/?sport=${sportId}&zip=${encodeURIComponent(zip)}` : `/?sport=${sportId}`);

  let updated = "";
  const leagueSections = [];
  for (const sport of SPORTS) {
    const data = loadMarketListings(sport.id, market.id);
    if (!data || !data.games) continue;
    if (data.fetchedAt && data.fetchedAt > updated) updated = data.fetchedAt;
    const rows = [];
    for (const [key, list] of Object.entries(data.games)) {
      if (!Array.isArray(list) || !list.length) continue;
      const [callsign, net] = key.split("|");
      const st = stations.find((s) => s.network === net && s.callsign === callsign);
      const badge = st ? `${st.callsign} ${st.channel} · ${net}` : `${callsign} · ${net}`;
      const siteUrl = data.sites?.[key] || "";
      for (const item of list) {
        if (!item?.episode) continue;
        rows.push({ episode: item.episode, start: item.start || "", badge, siteUrl });
      }
    }
    if (!rows.length) continue;
    const heading =
      sport.id === "nfl" && data.week
        ? `NFL Week ${data.week} local games in ${label}`
        : `Local ${sport.label} games in ${label}`;
    const itemsHtml = rows
      .map(
        (r) =>
          `<div class="game"><div><strong>${esc(r.episode)}</strong>${
            r.start ? `<div class="muted">${esc(r.start.slice(0, 16).replace("T", " "))}</div>` : ""
          }</div>${
            r.siteUrl
              ? `<a class="badge" href="${esc(r.siteUrl)}" target="_blank" rel="noreferrer">${esc(r.badge)}</a>`
              : `<span class="badge">${esc(r.badge)}</span>`
          }</div>`,
      )
      .join("");
    leagueSections.push(`<h2>${esc(heading)}</h2><div class="games">${itemsHtml}</div>`);
  }

  const gamesBlock = leagueSections.length
    ? leagueSections.join("")
    : `<h2>Local broadcast schedule</h2><p class="muted">No over-the-air regional games are cached for ${esc(label)} yet. Open the live schedule below to see today’s NFL, NBA, MLB, NHL, and WNBA games and streaming networks.</p>`;

  const stationsHtml = stations.length
    ? stations
        .map(
          (s) =>
            `<div class="station"><b>${esc(s.network)}</b><strong>${esc(s.callsign)}</strong><span class="muted">Channel ${esc(s.channel)}</span></div>`,
        )
        .join("")
    : `<p class="muted">No major FOX, CBS, NBC, or ABC affiliates on file for this market.</p>`;

  const nearbyHtml = nearby
    .map((m) => `<li><a href="/markets/${esc(m.slug)}/">${esc(m.name)}, ${esc(m.state)}</a></li>`)
    .join("");

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: title,
        url: canonical,
        description,
        isPartOf: { "@id": `${SITE}/#website` },
        about: { "@type": "Place", name: label },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "TV Markets", item: `${SITE}/markets/` },
          { "@type": "ListItem", position: 3, name: label, item: canonical },
        ],
      },
      ...stations.map((s) => ({
        "@type": "BroadcastService",
        name: `${s.callsign} (${s.network} ${s.channel})`,
        broadcastAffiliateOf: { "@type": "Organization", name: s.network },
        areaServed: label,
      })),
    ],
  };

  const body = `
    <p class="muted"><a href="/">Home</a> › <a href="/markets/">TV Markets</a> › ${esc(label)}</p>
    <h1>What Channel is the Game On in ${esc(label)}?</h1>
    <p class="lead">Local over-the-air sports stations and live TV &amp; streaming schedules for the ${esc(label)} TV market${zip ? ` (e.g. ZIP ${esc(zip)})` : ""}. No fluff, no ads.</p>
    <div class="cta-row">
      <a class="pill primary" href="${esc(liveHref("nfl"))}">Open live ${esc(market.name)} NFL schedule →</a>
      <a class="pill" href="${esc(liveHref("nba"))}">NBA</a>
      <a class="pill" href="${esc(liveHref("mlb"))}">MLB</a>
      <a class="pill" href="${esc(liveHref("nhl"))}">NHL</a>
      <a class="pill" href="${esc(liveHref("wnba"))}">WNBA</a>
    </div>
    <h2>Local broadcast stations in ${esc(label)}</h2>
    <div class="stations">${stationsHtml}</div>
    ${gamesBlock}
    <h2>Nearby TV markets</h2>
    <ul class="list">${nearbyHtml}</ul>
  `;

  return {
    html: shell({ title, description, canonical, schema, body, updated }),
    lastmod: updated || TODAY,
  };
}

function renderDirectoryPage(entries, statesMap) {
  const canonical = `${SITE}/markets/`;
  const title = `All ${entries.length} U.S. Local TV Markets | ${BRAND}`;
  const description = `Browse local FOX, CBS, NBC, and ABC sports TV stations and live game schedules across all ${entries.length} U.S. TV markets on Special Pancakes.`;

  const byState = new Map();
  for (const entry of entries) {
    const code = entry.state || "US";
    const list = byState.get(code) || [];
    list.push(entry);
    byState.set(code, list);
  }

  const stateCodes = [...byState.keys()].sort((a, b) => {
    const na = statesMap[a]?.name || a;
    const nb = statesMap[b]?.name || b;
    return na.localeCompare(nb);
  });

  const sections = stateCodes
    .map((code) => {
      const stateName = statesMap[code]?.name || code;
      const items = byState
        .get(code)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => `<li><a href="/markets/${esc(m.slug)}/">${esc(m.name)}, ${esc(m.state)}</a></li>`)
        .join("");
      return `<h2>${esc(stateName)}</h2><ul class="list">${items}</ul>`;
    })
    .join("");

  const schema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: title,
    url: canonical,
    description,
    isPartOf: { "@id": `${SITE}/#website` },
  };

  const body = `
    <p class="muted"><a href="/">Home</a> › TV Markets</p>
    <h1>All ${entries.length} U.S. TV Markets</h1>
    <p class="lead">Pick your local TV market to see which FOX, CBS, NBC, and ABC stations carry NFL, NBA, MLB, NHL, and WNBA games near you, or <a href="/">search any ZIP code</a>.</p>
    ${sections}
  `;

  return shell({ title, description, canonical, schema, body, updated: TODAY });
}

const markets = JSON.parse(readFileSync(resolve(PUBLIC_DIR, "data", "markets.json"), "utf8"));
const statesMap = JSON.parse(readFileSync(resolve(PUBLIC_DIR, "data", "states.json"), "utf8"));
const places = loadPlaces();

const usedSlugs = new Set();
const entries = markets.map((market) => {
  let slug = `${slugPart(market.name)}-${slugPart(market.state)}`;
  if (usedSlugs.has(slug)) slug = `${slug}-${market.id}`;
  usedSlugs.add(slug);
  return { ...market, slug };
});

rmSync(MARKETS_DIR, { recursive: true, force: true });
mkdirSync(MARKETS_DIR, { recursive: true });

const urlEntries = [
  { loc: `${SITE}/`, lastmod: TODAY, priority: "1.0" },
  ...SPORTS.map((s) => ({ loc: `${SITE}/?sport=${s.id}`, lastmod: TODAY, priority: "0.8" })),
  { loc: `${SITE}/markets/`, lastmod: TODAY, priority: "0.7" },
];

for (const entry of entries) {
  const zip = findRepresentativeZip(entry, places);
  const nearby = entries
    .filter((other) => other.id !== entry.id)
    .map((other) => ({ other, d: miles(entry.lat, entry.lon, other.lat, other.lon) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
    .map((item) => item.other);

  const { html, lastmod } = renderMarketPage(entry, entry.slug, zip, nearby);
  const outDir = resolve(MARKETS_DIR, entry.slug);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "index.html"), html);
  urlEntries.push({ loc: `${SITE}/markets/${entry.slug}/`, lastmod, priority: "0.6" });
}

writeFileSync(resolve(MARKETS_DIR, "index.html"), renderDirectoryPage(entries, statesMap));

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...urlEntries.map(
    (u) =>
      `  <url><loc>${esc(u.loc)}</loc><lastmod>${esc(u.lastmod)}</lastmod><priority>${esc(u.priority)}</priority></url>`,
  ),
  "</urlset>",
  "",
].join("\n");

writeFileSync(resolve(PUBLIC_DIR, "sitemap.xml"), sitemap);
writeFileSync(
  resolve(PUBLIC_DIR, "robots.txt"),
  `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`,
);
console.log(`Wrote sitemap.xml with ${urlEntries.length} urls and ${entries.length} static market pages.`);
