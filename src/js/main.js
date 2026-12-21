import { installAnalytics, track } from "./analytics.js";
import { SPORTS, sportById } from "./config/sports.js";
import { formatWhen, renderGames, renderTeamSelect } from "./features/games/renderGames.js";
import { initNews } from "./features/news/index.js";
import { onRoute, readRoute, writeRoute } from "./router.js";
import { applySeo, gameSlug } from "./seoEngine.js";
import { classifyGame } from "./services/classify.js";
import { fetchScoreboard } from "./services/espn.js";
import { clearListingsCache, loadListingsIndex, loadMarketListings } from "./services/listings.js";
import {
  findMarketForPlace,
  loadLocationData,
  loadTeamsForSport,
  searchPlaces,
} from "./services/location.js";
import { notifyStateChange, onStateChange, state } from "./state/store.js";
import { initTheme } from "./theme.js";

const $ = (selector) => document.querySelector(selector);

function syncUrl(mode) {
  const sport = sportById(state.sport);
  writeRoute(
    {
      sport: state.sport,
      week: sport.schedule === "week" ? state.week : null,
      day: sport.schedule === "day" ? state.day : "",
      zip: state.place?.zip || state.zip,
      game: state.game,
      team: state.team,
    },
    mode || state.history,
  );
  state.history = "replace";
}

function refreshSeo() {
  const sport = sportById(state.sport);
  const game = state.games.find((item) => gameSlug(item) === state.game) || null;
  const params = new URLSearchParams();
  if (game) {
    params.set("sport", sport.id);
    params.set("game", gameSlug(game));
  } else if (sport.schedule === "day") {
    params.set("sport", sport.id);
    if (state.day) params.set("day", state.day);
  } else if (state.week) {
    params.set("sport", "nfl");
    params.set("week", String(state.week));
  }
  const zone = state.place?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const info = game
    ? classifyGame(game, {
        sport,
        week: state.week,
        day: state.day,
        place: state.place,
        market: state.market,
        listings: state.listings,
      })
    : null;
  applySeo({
    sport,
    game,
    dateLabel: game ? formatWhen(game.kickoff, zone).dayLabel : "",
    params,
    market: state.market,
    info,
  });
}

function render() {
  renderGames(state, {
    onRefreshSeo: refreshSeo,
    onSelectGame(game) {
      const slug = gameSlug(game);
      state.history = "push";
      state.game = state.game === slug ? "" : slug;
      if (state.game) {
        track("view_game_details", {
          matchup: `${game.away.short} vs ${game.home.short}`,
          channel: game.networks[0] || "TBD",
        });
      }
      syncUrl("push");
      render();
    },
  });
}

async function refreshMarketListings() {
  const sport = sportById(state.sport);
  if (!state.market) {
    state.listings = null;
    return;
  }
  state.listings = await loadMarketListings({
    sportId: sport.id,
    marketId: state.market.id,
    week: sport.schedule === "week" ? state.week : null,
    index: state.listingsIndex,
  });
}

async function loadBoard(refresh) {
  const sport = sportById(state.sport);
  state.loading = true;
  state.error = "";
  render();

  try {
    const [teams, index, board] = await Promise.all([
      loadTeamsForSport(sport.id),
      loadListingsIndex(sport.id),
      fetchScoreboard({
        sport,
        week: state.week,
        day: state.day,
        refresh: Boolean(refresh),
      }),
    ]);

    state.teams = teams;
    state.listingsIndex = index;
    state.games = board.games;
    if (sport.schedule === "week" && !state.week && board.week) {
      state.week = board.week;
    }

    renderTeamSelect(state);
    await refreshMarketListings();
  } catch (error) {
    console.error(error);
    state.games = [];
    state.error = "The schedule didn’t load. Check your connection and try again.";
  }

  state.loading = false;
  render();
  notifyStateChange();
}

async function choosePlace(place) {
  state.place = place;
  state.zip = place.zip;
  state.market = findMarketForPlace(state.markets, place);
  state.history = "push";
  $("#query").value = `${place.city}, ${place.state} ${place.zip}`;
  $("#suggest").hidden = true;
  syncUrl("push");
  await refreshMarketListings();
  render();
  notifyStateChange();
}

function applyRoute(route) {
  const nextSport = sportById(route.sport).id;
  const sportChanged = nextSport !== state.sport;
  state.sport = nextSport;
  state.week = route.week;
  if (route.day) state.day = route.day;
  state.game = route.game || "";
  state.team = route.team || "";
  state.zip = route.zip || "";

  if (state.places.length && state.zip) {
    const found = state.places.find((place) => place.zip === state.zip);
    if (found) {
      state.place = found;
      state.market = findMarketForPlace(state.markets, found);
      $("#query").value = `${found.city}, ${found.state} ${found.zip}`;
    }
  }

  if (sportChanged) track("select_sport", { league: state.sport });
  syncUrl("replace");
  loadBoard(false);
}

function step(delta) {
  const sport = sportById(state.sport);
  state.history = "push";
  state.game = "";
  if (sport.schedule === "day") {
    const date = new Date(`${state.day}T12:00:00`);
    date.setDate(date.getDate() + delta);
    state.day = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } else {
    state.week = Math.min(18, Math.max(1, (state.week || 1) + delta));
  }
  syncUrl("push");
  loadBoard(false);
}

function bindEvents() {
  $("#leagues").innerHTML = SPORTS.map(
    (sport) => `<button class="pill" type="button" data-sport="${sport.id}">${sport.label}</button>`,
  ).join("");

  $("#leagues").addEventListener("click", (event) => {
    const button = event.target.closest("[data-sport]");
    if (!button || button.dataset.sport === state.sport) return;
    state.sport = button.dataset.sport;
    state.team = "";
    state.game = "";
    state.history = "push";
    track("select_sport", { league: state.sport });
    syncUrl("push");
    loadBoard(false);
  });

  $("#team").addEventListener("change", (event) => {
    state.team = event.target.value;
    const match = state.teams.find((team) => team.abbr === state.team);
    if (match) track("search_team", { team_query: match.name });
    state.history = "push";
    syncUrl("push");
    render();
    notifyStateChange();
  });

  const input = $("#query");
  const list = $("#suggest");
  input.addEventListener("input", () => {
    const found = searchPlaces(state.places, input.value);
    list.innerHTML = found
      .map(
        (place, index) =>
          `<li><button type="button" data-index="${index}">${place.city}, ${place.state} ${place.zip}</button></li>`,
      )
      .join("");
    list.hidden = found.length === 0;
    list._places = found;
  });

  list.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    choosePlace(list._places[Number(button.dataset.index)]);
  });

  $("#prev").addEventListener("click", () => step(-1));
  $("#next").addEventListener("click", () => step(1));
  $("#refresh").addEventListener("click", () => loadBoard(true));
  document.querySelector(".search").addEventListener("submit", (event) => event.preventDefault());

  document.querySelectorAll(".example").forEach((button) => {
    button.addEventListener("click", () => {
      const place = state.places.find((item) => item.zip === button.dataset.zip);
      if (place) choosePlace(place);
    });
  });

  onRoute((route) => applyRoute(route));
}

async function boot() {
  installAnalytics();
  initTheme();
  bindEvents();

  initNews({
    container: $("#news-feed"),
    getState: () => state,
    subscribe: onStateChange,
  });

  if (import.meta.env.DEV) {
    import("./dev/devPanel.js").then(({ initDevPanel }) => {
      initDevPanel({
        getState: () => state,
        subscribe: onStateChange,
        onClearCache() {
          clearListingsCache();
          try {
            for (const key of Object.keys(localStorage)) {
              if (key.startsWith("sp.espn.")) localStorage.removeItem(key);
            }
          } catch {
            // Ignore storage restrictions
          }
        },
        onReload: () => loadBoard(true),
      });
    });
  }

  try {
    const { states, places, markets } = await loadLocationData();
    state.states = states;
    state.places = places;
    state.markets = markets;
  } catch (error) {
    console.error(error);
    state.error = "The place list didn’t load.";
  }

  const route = readRoute();
  if (!route.day) route.day = state.day;
  applyRoute(route);
}

boot();
