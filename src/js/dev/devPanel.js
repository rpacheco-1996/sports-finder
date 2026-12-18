/**
 * Localhost-only Dev Panel.
 * Loaded strictly inside `if (import.meta.env.DEV)` so Vite completely excludes
 * it from production builds (`npm run build` / GitHub Pages).
 */

export function initDevPanel({ getState, subscribe, onClearCache, onReload }) {
  const host = document.createElement("aside");
  host.id = "sp-dev-panel";
  host.style.cssText = [
    "position:fixed",
    "right:16px",
    "bottom:16px",
    "z-index:999",
    "font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif",
    "font-size:12px",
    "max-width:340px",
  ].join(";");

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.textContent = "Dev tools";
  toggle.style.cssText = [
    "display:block",
    "margin-left:auto",
    "padding:6px 12px",
    "border-radius:999px",
    "border:1px solid var(--accent)",
    "background:var(--paper)",
    "color:var(--ink)",
    "font-weight:700",
    "cursor:pointer",
    "box-shadow:0 4px 14px rgb(0 0 0 / 15%)",
  ].join(";");

  const body = document.createElement("div");
  body.hidden = false;
  body.style.cssText = [
    "margin-top:8px",
    "padding:12px",
    "border-radius:14px",
    "border:1px solid var(--line)",
    "background:var(--paper)",
    "color:var(--ink)",
    "box-shadow:0 8px 24px rgb(0 0 0 / 18%)",
    "display:grid",
    "gap:10px",
  ].join(";");

  const statusEl = document.createElement("div");
  statusEl.style.cssText = "line-height:1.45;color:var(--muted);";

  const presetsWrap = document.createElement("div");
  presetsWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
  const presets = [
    { label: "NFL · Meridian (83642)", href: "/?sport=nfl&zip=83642" },
    { label: "NFL · Bills (BUF)", href: "/?sport=nfl&zip=83642&team=BUF" },
    { label: "NFL · Spirit Lake (51360)", href: "/?sport=nfl&zip=51360" },
    { label: "NBA · Today", href: "/?sport=nba&zip=83642" },
    { label: "NHL · Today", href: "/?sport=nhl&zip=83642" },
    { label: "WNBA · Off-season", href: "/?sport=wnba&zip=83642" },
  ];
  for (const preset of presets) {
    const btn = document.createElement("a");
    btn.href = preset.href;
    btn.textContent = preset.label;
    btn.style.cssText = [
      "padding:4px 8px",
      "border-radius:8px",
      "border:1px solid var(--line)",
      "background:var(--bg)",
      "color:var(--ink)",
      "text-decoration:none",
      "font-size:11px",
    ].join(";");
    presetsWrap.append(btn);
  }

  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";

  const mkBtn = (label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = [
      "padding:5px 9px",
      "border-radius:8px",
      "border:1px solid var(--line)",
      "background:var(--bg)",
      "color:var(--ink)",
      "cursor:pointer",
      "font-size:11px",
      "font-weight:600",
    ].join(";");
    return b;
  };

  const scrapeBtn = mkBtn("Scrape active ZIP");
  const clearBtn = mkBtn("Clear cache");
  const newsBtn = mkBtn("Preview #news-feed");
  actions.append(scrapeBtn, clearBtn, newsBtn);

  const logEl = document.createElement("pre");
  logEl.hidden = true;
  logEl.style.cssText = [
    "margin:0",
    "padding:8px",
    "border-radius:8px",
    "background:var(--bg)",
    "color:var(--muted)",
    "font-size:10px",
    "max-height:110px",
    "overflow:auto",
    "white-space:pre-wrap",
    "word-break:break-word",
  ].join(";");

  body.append(statusEl, presetsWrap, actions, logEl);
  host.append(toggle, body);
  document.body.append(host);

  let collapsed = false;
  toggle.addEventListener("click", () => {
    collapsed = !collapsed;
    body.style.display = collapsed ? "none" : "grid";
    toggle.textContent = collapsed ? "Dev tools" : "Hide dev tools";
  });
  toggle.textContent = "Hide dev tools";

  clearBtn.addEventListener("click", () => {
    onClearCache();
    logEl.hidden = false;
    logEl.textContent = "Cleared sp.espn.* and sp.listings.* caches. Reloading…";
    onReload();
  });

  let newsPreviewOn = false;
  newsBtn.addEventListener("click", () => {
    const slot = document.getElementById("news-feed");
    if (!slot) return;
    newsPreviewOn = !newsPreviewOn;
    slot.hidden = !newsPreviewOn;
    if (newsPreviewOn) {
      slot.innerHTML =
        `<div style="margin-top:24px;padding:16px;border:2px dashed var(--accent);border-radius:16px;background:var(--paper);color:var(--muted);">` +
        `<strong style="color:var(--ink);">News Feed mount point (#news-feed)</strong>` +
        `<p style="margin:6px 0 0;">Build this feature in <code>src/js/features/news/index.js</code>. See <code>src/js/features/news/README.md</code>.</p>` +
        `</div>`;
      slot.scrollIntoView({ behavior: "smooth", block: "nearest" });
      newsBtn.textContent = "Hide #news-feed";
    } else {
      slot.innerHTML = "";
      newsBtn.textContent = "Preview #news-feed";
    }
  });

  scrapeBtn.addEventListener("click", async () => {
    const s = getState();
    const zip = s.place?.zip || s.zip;
    if (!/^\d{5}$/.test(zip || "")) {
      logEl.hidden = false;
      logEl.textContent = "Pick a city or 5-digit ZIP first.";
      return;
    }
    scrapeBtn.disabled = true;
    scrapeBtn.textContent = `Scraping ${zip}…`;
    logEl.hidden = false;
    logEl.textContent = `Running: python3 scripts/listings/build.py --league ${s.sport} --zip ${zip}\n(Takes ~15-60s on first run, ~2s when cached.)`;
    try {
      const res = await fetch("/__dev/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ league: s.sport, zip }),
      });
      const data = await res.json();
      logEl.textContent = (data.output || data.error || "Done.").trim();
      if (data.ok) {
        onClearCache();
        onReload();
      }
    } catch (err) {
      logEl.textContent = `Scrape request failed: ${err.message}`;
    } finally {
      scrapeBtn.disabled = false;
      scrapeBtn.textContent = "Scrape active ZIP";
    }
  });

  function update(s) {
    const market = s.market ? `${s.market.market} (#${s.market.id})` : "none";
    const file = s.listings
      ? `loaded (${Object.keys(s.listings.games || {}).length} stations, ${s.listings.fetchedAt})`
      : "not found";
    const period = s.sport === "nfl" ? `week ${s.week ?? "…"}` : s.day;
    const team = s.team || "all";
    const cacheKeys = Object.keys(localStorage).filter((k) => k.startsWith("sp.")).length;
    statusEl.innerHTML = [
      `<strong style="color:var(--ink);">Localhost Dev Mode</strong> (stripped on build)`,
      `Sport: <code>${s.sport}</code> · ${period} · team: <code>${team}</code>`,
      `Market: ${market}`,
      `Listings JSON: <code>${file}</code>`,
      `Games: ${s.games.length} · Cache entries: ${cacheKeys}`,
    ].join("<br>");
    scrapeBtn.textContent = s.place?.zip ? `Scrape ${s.sport.toUpperCase()} (${s.place.zip})` : "Scrape active ZIP";
  }

  subscribe(update);
  update(getState());
}
