import { sportById } from "../../config/sports.js";
import { classifyGame, isListingsReady } from "../../services/classify.js";
import { gameSlug } from "../../seoEngine.js";

const $ = (selector) => document.querySelector(selector);

function activeTimeZone(state) {
  return state.place?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function formatWhen(iso, timeZone) {
  if (!iso) return { dayKey: "tbd", dayLabel: "Time TBD", timeLabel: "TBD" };
  const date = new Date(iso);
  return {
    dayKey: new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date),
    dayLabel: new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(date),
    timeLabel: new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date),
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function matchesFollowedTeam(game, teamAbbr) {
  if (!teamAbbr) return true;
  const target = teamAbbr.toUpperCase();
  return (
    String(game.away.abbr || "").toUpperCase() === target ||
    String(game.home.abbr || "").toUpperCase() === target
  );
}

export function renderTeamSelect(state) {
  const select = $("#team");
  const field = $("#team-field");
  if (!select || !field) return;

  if (!state.teams.length) {
    field.hidden = true;
    return;
  }

  field.hidden = false;
  select.innerHTML = [
    `<option value="">All teams</option>`,
    ...state.teams.map(
      (team) => `<option value="${escapeHtml(team.abbr)}">${escapeHtml(team.name)}</option>`,
    ),
  ].join("");
  select.value = state.team || "";
}

export function renderGames(state, { onSelectGame, onRefreshSeo }) {
  const sport = sportById(state.sport);
  const zone = activeTimeZone(state);

  document.querySelectorAll(".pill").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.sport === sport.id);
  });

  $("#period").textContent =
    sport.schedule === "week"
      ? `Week ${state.week || "…"}`
      : formatWhen(`${state.day}T12:00:00`, zone).dayLabel;

  const ready = isListingsReady({
    sport,
    week: state.week,
    day: state.day,
    place: state.place,
    market: state.market,
    listings: state.listings,
  });

  const note = $("#note");
  const indexWeek = state.listings?.week ?? state.listingsIndex?.week ?? null;
  if (!state.place) {
    note.textContent = "Enter a city or zip to see which games are on your local stations.";
  } else if (sport.id === "nfl" && !ready && state.week && indexWeek != null && indexWeek !== state.week) {
    note.textContent = "Local station maps are optimized for the current NFL week.";
  } else if (sport.id !== "nfl" && !ready) {
    note.textContent = "Showing live networks from ESPN. Local OTA station guides load when available for this date.";
  } else {
    note.textContent = "";
  }

  const placeEl = $("#place");
  if (state.place) {
    const majors = ["FOX", "CBS", "NBC", "ABC"].flatMap((network) => {
      const station = state.market?.stations.find((item) => item.network === network);
      return station ? [`${station.callsign} ${station.channel} ${network}`] : [];
    });
    const updated = state.listings?.fetchedAt ? ` · Updated ${escapeHtml(state.listings.fetchedAt)}` : "";
    placeEl.hidden = false;
    placeEl.innerHTML =
      `<strong>${escapeHtml(state.place.city)}, ${escapeHtml(state.place.stateName)}</strong> ` +
      `<span>${escapeHtml(state.place.zip)}</span>` +
      `<p class="stations">${
        state.market
          ? `${escapeHtml(state.market.market)} · ${escapeHtml(majors.join(" · "))}${updated}`
          : "No nearby TV market on file."
      }</p>`;
  } else {
    placeEl.hidden = true;
  }

  const board = $("#games");
  board.innerHTML = "";
  if (state.loading) {
    board.innerHTML = `<div class="skeleton" aria-hidden="true"><span></span><span></span><span></span></div>`;
    $("#error").textContent = "";
    return;
  }

  $("#error").textContent = state.error;

  const visibleGames = state.games.filter((game) => matchesFollowedTeam(game, state.team));
  if (!visibleGames.length) {
    board.innerHTML = `<p class="empty">${
      state.team && state.games.length
        ? "No games for that team on this slate."
        : "No games on this slate."
    }</p>`;
    onRefreshSeo();
    return;
  }

  let lastDay = "";
  for (const game of visibleGames) {
    const when = formatWhen(game.kickoff, zone);
    const info = classifyGame(game, {
      sport,
      week: state.week,
      day: state.day,
      place: state.place,
      market: state.market,
      listings: state.listings,
    });

    if (when.dayKey !== lastDay) {
      lastDay = when.dayKey;
      const heading = document.createElement("h3");
      heading.className = "day-label";
      heading.textContent = when.dayLabel;
      board.append(heading);
    }

    const card = document.createElement("button");
    card.type = "button";
    card.className = `card${info.bucket === "local" ? " is-local" : ""}${
      game.state === "in" ? " is-live" : ""
    }${gameSlug(game) === state.game ? " is-selected" : ""}`;

    const nets = game.networks.length ? game.networks : ["TBD"];
    const badges = nets
      .map((network) => {
        const regional = ["FOX", "CBS", "NBC", "ABC"].find((name) =>
          network.toUpperCase().includes(name),
        );
        const station =
          info.bucket === "local" && regional
            ? (state.market?.stations || []).find((item) => item.network === regional)
            : null;
        const label = station ? `${station.callsign} ${station.channel} · ${network}` : network;
        const tone =
          info.bucket === "local"
            ? "local"
            : info.bucket === "national"
              ? "national"
              : info.bucket === "elsewhere"
                ? "out"
                : "";
        return `<span class="badge ${tone}">${escapeHtml(label)}</span>`;
      })
      .join("");

    const timeHtml = info.sourceUrl
      ? `<a href="${escapeHtml(info.sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(when.timeLabel)}</a>`
      : `<span>${escapeHtml(when.timeLabel)}</span>`;
    const statusHtml = game.detail ? `<span class="status">${escapeHtml(game.detail)}</span>` : "";

    card.innerHTML = `
      <div class="when">${timeHtml}${statusHtml}</div>
      <div>
        <p class="side"><span>${escapeHtml(game.away.short || game.away.name)}</span><span class="score">${escapeHtml(game.away.score || "")}</span></p>
        <p class="side"><span>${escapeHtml(game.home.short || game.home.name)}</span><span class="score">${escapeHtml(game.home.score || "")}</span></p>
      </div>
      <div class="badges">${badges}</div>`;

    card.addEventListener("click", (event) => {
      if (event.target.closest("a")) return;
      onSelectGame(game);
    });
    board.append(card);
  }

  onRefreshSeo();
}
