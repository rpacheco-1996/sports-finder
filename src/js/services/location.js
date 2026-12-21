async function loadJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${url}`);
  return response.json();
}

export async function loadLocationData() {
  const [states, placesText, markets] = await Promise.all([
    loadJson("/data/states.json"),
    fetch("/places.txt").then((res) => {
      if (!res.ok) throw new Error("Failed to load /places.txt");
      return res.text();
    }),
    loadJson("/data/markets.json"),
  ]);

  const places = placesText
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [city, stateCode, zip, lat, lon] = line.split("\t");
      const meta = states[stateCode] || {};
      return {
        city,
        state: stateCode,
        stateName: meta.name || (stateCode === "DC" ? "District of Columbia" : stateCode),
        zip,
        lat: Number(lat),
        lon: Number(lon),
        timeZone: meta.timezone || "America/New_York",
      };
    });

  return { states, places, markets };
}

export async function loadTeamsForSport(sportId) {
  try {
    const data = await loadJson(`/data/sports/${sportId}.json`);
    return Array.isArray(data.teams) ? data.teams : [];
  } catch {
    return [];
  }
}

export function searchPlaces(places, query) {
  const text = query.trim().toLowerCase();
  if (text.length < 2) return [];

  if (/^\d{2,5}$/.test(text)) {
    return places.filter((place) => place.zip.startsWith(text)).slice(0, 8);
  }

  const [cityQuery, stateQuery = ""] = text.split(",").map((part) => part.trim());
  const seen = new Map();
  for (const place of places) {
    if (!place.city.toLowerCase().startsWith(cityQuery)) continue;
    if (
      stateQuery &&
      !place.state.toLowerCase().startsWith(stateQuery) &&
      !place.stateName.toLowerCase().startsWith(stateQuery)
    ) {
      continue;
    }
    const key = `${place.city}|${place.state}`;
    if (!seen.has(key)) {
      seen.set(key, place);
      if (seen.size >= 8) break;
    }
  }
  return [...seen.values()];
}

function miles(a, b) {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Pick the nearest RabbitEars TV market for the given place
 * (tie-breaking by larger population; no hard 100-mile cutoff so rural ZIPs still resolve).
 */
export function findMarketForPlace(markets, place) {
  if (!place || !markets?.length) return null;
  const ranked = markets
    .map((market) => ({ market, distance: miles(place, market) }))
    .sort((a, b) => a.distance - b.distance || (b.market.pop || 0) - (a.market.pop || 0));
  const chosen = ranked[0]?.market;
  if (!chosen) return null;
  return {
    id: chosen.id,
    market: `${chosen.name}, ${chosen.state}`,
    stations: chosen.stations || [],
  };
}
