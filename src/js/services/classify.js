const NATIONAL_RE = /PRIME|AMAZON|NETFLIX|PEACOCK|ESPN|ESPN2|TNT|TBS|TRUTV|NFL NET|APPLE TV|MAX|PARAMOUNT|NBA TV|MLB NET|NHL NET/i;
const OTA_NETWORKS = ["FOX", "CBS", "NBC", "ABC"];
const OTA_REJECT = {
  FOX: /\b(FOX SPORTS|FS1|FS2|FOX DEPORTES)\b/,
  CBS: /\b(CBS SPORTS|CBSSN)\b/,
  NBC: /\b(NBC SPORTS|NBCSN)\b/,
  ABC: /\b(ABC NEWS|FREEFORM)\b/,
};

export function otaNetworkFor(name) {
  const upper = String(name || "").toUpperCase();
  for (const net of OTA_NETWORKS) {
    if (OTA_REJECT[net].test(upper)) continue;
    if (new RegExp(`\\b${net}\\b`).test(upper)) return net;
  }
  return "";
}

function norm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function namesMatch(episode, away, home) {
  const text = norm(episode);
  const a = norm(away);
  const h = norm(home);
  return Boolean(text && a && h && text.includes(a) && text.includes(h));
}

function isGeneric(name) {
  return /^(tbd|tba|national|local|tv|network)?$/i.test(String(name || "").trim());
}

/**
 * Determine whether a listings file matches the currently viewed schedule period.
 */
export function isListingsReady({ sport, week, day, place, market, listings }) {
  if (!place || !market || !listings || !listings.games) return false;
  if (sport.id !== listings.league) return false;
  if (sport.schedule === "week") {
    return week != null && listings.week === week;
  }
  return Boolean(day && Array.isArray(listings.dates) && listings.dates.includes(day));
}

/**
 * Classify a game for display:
 * - "local": confirmed on a local OTA station in the user's market
 * - "elsewhere": OTA broadcast, but not listed on the user's local affiliate
 * - "national": national TV or streaming broadcast
 * - "unplaced": network known from ESPN, no local station file for this game/period
 */
export function classifyGame(game, { sport, week, day, place, market, listings }) {
  const networks = (game.networks || []).filter((name) => !isGeneric(name));
  const upper = networks.map((name) => name.toUpperCase());

  const ready = isListingsReady({ sport, week, day, place, market, listings });
  const ota = OTA_NETWORKS.find((net) => (game.networks || []).some((name) => otaNetworkFor(name) === net)) || "";

  if (ota) {
    const station = (market?.stations || []).find((item) => item.network === ota);
    const key = station ? `${station.callsign}|${ota}` : "";
    const rows = ready && key ? listings.games[key] : undefined;
    const listed = Array.isArray(rows)
      ? rows.some(
          (row) =>
            namesMatch(row.episode, game.away.short, game.home.short) ||
            namesMatch(row.episode, game.away.name, game.home.name),
        )
      : false;

    let bucket = "unplaced";
    if (ota === "FOX" || ota === "CBS") {
      if (!ready || rows === undefined) {
        bucket = "unplaced";
      } else if (sport.id === "nfl" && rows.length === 0) {
        // An empty NFL FOX/CBS slate almost always means the station's guide hasn't published matchups yet.
        bucket = "unplaced";
      } else {
        bucket = listed ? "local" : "elsewhere";
      }
    } else if (ota === "NBC" || ota === "ABC") {
      if (ready && rows !== undefined) {
        bucket = listed ? "local" : "elsewhere";
      } else if (sport.id === "nfl" && station) {
        bucket = "local";
      }
    }

    const sourceUrl = bucket === "local" && key && listings?.sites ? listings.sites[key] || "" : "";
    const callsign = bucket === "local" && station ? `${station.callsign} ${station.channel}` : "";
    return { bucket, sourceUrl, callsign, ready };
  }

  if (upper.some((name) => NATIONAL_RE.test(name))) {
    return { bucket: "national", sourceUrl: "", callsign: "", ready: true };
  }

  return { bucket: "unplaced", sourceUrl: "", callsign: "", ready };
}
