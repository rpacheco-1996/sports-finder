import { SPORTS } from "../config/sports.js";

export function todayKey() {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Single shared application state.
 * Mutate via the main controller so URL routing, SEO, and rendering stay in sync.
 */
export const state = {
  sport: SPORTS[0].id,
  week: null,
  day: todayKey(),
  zip: "",
  game: "",
  team: "",

  place: null,
  market: null,

  // Loaded from /listings/{sport}/index.json (tiny catalog of available markets)
  listingsIndex: null,
  // Loaded from /listings/{sport}/markets/{marketId}.json (~2 KB)
  listings: null,

  teams: [],
  games: [],
  loading: false,
  error: "",

  places: [],
  markets: [],
  states: {},

  history: "replace",
};

const subscribers = new Set();

export function onStateChange(listener) {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export function notifyStateChange() {
  for (const listener of subscribers) {
    try {
      listener(state);
    } catch (error) {
      console.error("State subscriber error:", error);
    }
  }
}
