const indexCache = new Map();
const STORAGE_PREFIX = "sp.listings.v1";

export function clearListingsCache() {
  indexCache.clear();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(STORAGE_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Load the lightweight index for a sport:
 *   /listings/{sport}/index.json
 * Returns null if that sport does not have generated local listings yet.
 */
export async function loadListingsIndex(sportId) {
  if (indexCache.has(sportId)) {
    return indexCache.get(sportId);
  }
  try {
    const response = await fetch(`/listings/${sportId}/index.json`);
    if (!response.ok) {
      indexCache.set(sportId, null);
      return null;
    }
    const data = await response.json();
    indexCache.set(sportId, data);
    return data;
  } catch {
    return null;
  }
}

/**
 * Load the ~2 KB per-market station listing file:
 *   /listings/{sport}/markets/{marketId}.json
 * Uses localStorage keyed by sport + period (week or fetchedAt) + marketId.
 */
export async function loadMarketListings({ sportId, marketId, week = null, index = null }) {
  if (!marketId) return null;

  const periodKey = week != null ? `w${week}` : index?.fetchedAt || "latest";
  const storageKey = `${STORAGE_PREFIX}|${sportId}|${periodKey}|${marketId}`;

  // If the index tells us a newer file exists for this market, skip stale storage.
  const indexFetchedAt = index?.markets?.[String(marketId)] || index?.fetchedAt || "";
  const cached = readStorage(storageKey);
  if (cached && (!indexFetchedAt || cached.fetchedAt === indexFetchedAt)) {
    return cached;
  }

  // If the index is present and doesn't list this market at all, return any cached copy or null.
  if (index && index.markets && !Object.prototype.hasOwnProperty.call(index.markets, String(marketId))) {
    return cached || null;
  }

  try {
    const response = await fetch(`/listings/${sportId}/markets/${marketId}.json`);
    if (!response.ok) return cached || null;
    const data = await response.json();
    if (data?.marketId != null) {
      const savePeriod = data.week != null ? `w${data.week}` : data.fetchedAt || "latest";
      writeStorage(`${STORAGE_PREFIX}|${sportId}|${savePeriod}|${marketId}`, data);
    }
    return data;
  } catch {
    return cached || null;
  }
}

function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restrictions
  }
}
