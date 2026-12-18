import { todayKey } from "../state/store.js";

const CACHE_PREFIX = "sp.espn.v1";
const TTL_LIVE_MS = 60 * 60 * 1000; // 1 hour
const TTL_PAST_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Fetch the live scoreboard directly from ESPN's public CORS-enabled endpoint.
 * Note: site.web.api.espn.com sends Access-Control-Allow-Origin: *;
 * site.api.espn.com returns 403 from browsers.
 */
export async function fetchScoreboard({ sport, week, day, refresh = false }) {
  const cacheKey =
    sport.schedule === "week"
      ? `${CACHE_PREFIX}|${sport.id}|week:${week || "current"}`
      : `${CACHE_PREFIX}|${sport.id}|day:${day}`;

  if (!refresh) {
    const cached = readCache(cacheKey);
    if (cached) return cached;
  }

  const params = new URLSearchParams();
  if (sport.schedule === "week") {
    params.set("seasontype", "2");
    if (week) params.set("week", String(week));
  } else if (day) {
    params.set("dates", day.replaceAll("-", ""));
  }

  const query = params.toString();
  const url = `https://site.web.api.espn.com/apis/site/v2/sports/${sport.path}/scoreboard${query ? `?${query}` : ""}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`ESPN scoreboard failed (${response.status})`);
  }

  const data = await response.json();
  const games = (data.events || []).map(parseEvent).filter(Boolean);
  const board = { games, week: data.week?.number ?? null };

  const isPastDay = sport.schedule === "day" && day && day < todayKey();
  const hasActiveOrUpcoming = games.some(
    (game) => game.state !== "post" || Date.parse(game.kickoff) > Date.now(),
  );
  const ttl = isPastDay || !hasActiveOrUpcoming ? TTL_PAST_MS : TTL_LIVE_MS;
  writeCache(cacheKey, board, ttl);

  return board;
}

function readCache(key) {
  try {
    const entry = JSON.parse(localStorage.getItem(key) || "null");
    if (entry?.board && Date.now() - entry.savedAt < entry.ttl) {
      return entry.board;
    }
  } catch {
    // Ignore storage or JSON errors
  }
  return null;
}

function writeCache(key, board, ttl) {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), ttl, board }));
  } catch {
    // Ignore quota or storage restrictions
  }
}

function parseEvent(event) {
  const comp = event.competitions?.[0];
  if (!comp || !event.date) return null;

  const rawState = comp.status?.type?.state;
  const gameState = rawState === "in" || rawState === "post" ? rawState : "pre";

  const side = (homeAway) => {
    const competitor = (comp.competitors || []).find((item) => item.homeAway === homeAway);
    const team = competitor?.team || {};
    return {
      abbr: team.abbreviation || "",
      name: team.displayName || "",
      short: team.shortDisplayName || team.abbreviation || "",
      score: gameState === "pre" ? "" : String(competitor?.score ?? ""),
    };
  };

  const networks = [];
  for (const broadcast of comp.broadcasts || []) {
    for (const name of broadcast.names || []) {
      if (name && !networks.includes(name)) {
        networks.push(name);
      }
    }
  }

  return {
    id: event.id || event.date,
    kickoff: event.date,
    state: gameState,
    detail: comp.status?.type?.shortDetail || (gameState === "post" ? "Final" : ""),
    away: side("away"),
    home: side("home"),
    networks,
    neutral: Boolean(comp.neutralSite),
  };
}
