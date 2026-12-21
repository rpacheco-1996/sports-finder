const SITE = "https://specialpancakes.com";
const BRAND = "Special Pancakes";

export function gameSlug(game) {
  const part = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  return `${part(game.away.short || game.away.name)}-vs-${part(game.home.short || game.home.name)}`;
}

export function marketSlug(name, state) {
  const part = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  return state ? `${part(name)}-${part(state)}` : part(name);
}

export function describeSeo({ sport, game, dateLabel, params, market, info }) {
  const canonical = canonicalUrl(params);
  const marketLabel = market?.market || "";
  const sportLabel = sport?.label || "NFL";

  if (game) {
    const away = game.away.name || game.away.short;
    const home = game.home.name || game.home.short;
    const networks = (game.networks || []).join(" / ");
    const whenText = dateLabel ? ` on ${dateLabel}` : "";
    const statusMap = {
      in: "https://schema.org/EventScheduled",
      pre: "https://schema.org/EventScheduled",
      post: "https://schema.org/EventCompleted",
    };

    const event = {
      "@type": "SportsEvent",
      name: `${away} vs ${home}`,
      sport: sportLabel,
      url: canonical,
      eventStatus: statusMap[game.state] || "https://schema.org/EventScheduled",
      homeTeam: { "@type": "SportsTeam", name: home },
      awayTeam: { "@type": "SportsTeam", name: away },
    };
    if (game.kickoff) event.startDate = game.kickoff;
    if (networks) {
      event.broadcastAffiliate = { "@type": "BroadcastService", name: networks };
      event.workFeatured = {
        "@type": "BroadcastEvent",
        name: `${away} vs ${home} live broadcast`,
        isLiveBroadcast: true,
        ...(game.kickoff ? { startDate: game.kickoff } : {}),
        ...(info?.callsign
          ? { publishedOn: { "@type": "BroadcastService", name: `${info.callsign} (${networks})` } }
          : {}),
      };
    }

    if (marketLabel) {
      if (info?.bucket === "local" && info.callsign) {
        return {
          title: `Is ${away} vs ${home} On in ${marketLabel}? (${info.callsign}) | ${BRAND}`,
          description: `Yes — ${away} vs ${home} airs locally in ${marketLabel} on ${info.callsign}${networks ? ` (${networks})` : ""}${whenText}. Free local TV & streaming listings on ${BRAND}.`,
          canonical,
          event,
        };
      }
      if (info?.bucket === "elsewhere") {
        return {
          title: `Is ${away} vs ${home} On in ${marketLabel}? | ${BRAND}`,
          description: `${away} vs ${home} is an out-of-market ${networks || "regional"} broadcast in ${marketLabel}${whenText}. See which local games are airing instead on ${BRAND}.`,
          canonical,
          event,
        };
      }
      if (info?.bucket === "national" && networks) {
        return {
          title: `What Channel is ${away} vs ${home} On in ${marketLabel}? (${networks}) | ${BRAND}`,
          description: `${away} vs ${home} airs nationally on ${networks}${whenText} in ${marketLabel}. Check kickoff time, local TV, and streaming options on ${BRAND}.`,
          canonical,
          event,
        };
      }
      return {
        title: `What Channel is ${away} vs ${home} On in ${marketLabel}? | ${BRAND}`,
        description: `Check whether ${away} vs ${home} is on local TV in ${marketLabel}${whenText}${networks ? ` (${networks})` : ""}. Instant local and national listings on ${BRAND}.`,
        canonical,
        event,
      };
    }

    return {
      title: `What Channel is ${away} vs ${home} On? (${dateLabel || "today"}) | ${BRAND}`,
      description: `Find out what channel, local TV station, or streaming service is broadcasting ${away} vs ${home}${networks ? ` (${networks})` : ""}. Instant local and national listings on ${BRAND}.`,
      canonical,
      event,
    };
  }

  if (marketLabel) {
    const stations = (market.stations || [])
      .map((s) => `${s.callsign} ${s.channel} ${s.network}`)
      .join(", ");
    return {
      title: `${marketLabel} ${sportLabel} TV Schedule & Local Channels | ${BRAND}`,
      description: `See which ${sportLabel} games are on local TV in ${marketLabel}${stations ? ` (${stations})` : ""}, plus national and streaming channels.`,
      canonical,
      event: null,
    };
  }

  if (sport && sport.id !== "nfl") {
    return {
      title: `What Channel is ${sportLabel} On Today? | ${BRAND}`,
      description: `See what channel ${sportLabel} is on today, including local TV and national or streaming broadcasts across the U.S.`,
      canonical,
      event: null,
    };
  }

  return {
    title: `What Channel is the Game On? | ${BRAND}`,
    description:
      "Find what channel the game is on today in your local TV market. Instant local and national TV and streaming listings for NFL, NBA, MLB, NHL, and WNBA from Special Pancakes.",
    canonical,
    event: null,
  };
}

export function applySeo({ sport, game, dateLabel, params, market, info }) {
  try {
    const meta = describeSeo({ sport, game, dateLabel, params, market, info });
    document.title = meta.title;
    setMeta("name", "description", meta.description);
    setLink("canonical", meta.canonical);
    setMeta("property", "og:title", meta.title);
    setMeta("property", "og:description", meta.description);
    setMeta("property", "og:url", meta.canonical);
    setMeta("property", "og:type", game ? "event" : "website");
    setMeta("property", "og:site_name", BRAND);
    setMeta("property", "og:image", `${SITE}/logo.png`);
    setMeta("property", "og:image:alt", "Special Pancakes logo");
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", meta.title);
    setMeta("name", "twitter:description", meta.description);
    setMeta("name", "twitter:image", `${SITE}/logo.png`);
    setSchema(meta.event);
  } catch {
    /* Metadata must never block the slate. */
  }
}

function canonicalUrl(params) {
  const query = params ? params.toString() : "";
  return query ? `${SITE}/?${query}` : `${SITE}/`;
}

function setMeta(attr, key, content) {
  let node = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!node) {
    node = document.createElement("meta");
    node.setAttribute(attr, key);
    document.head.appendChild(node);
  }
  node.setAttribute("content", content);
}

function setLink(rel, href) {
  let node = document.head.querySelector(`link[rel="${rel}"]`);
  if (!node) {
    node = document.createElement("link");
    node.setAttribute("rel", rel);
    document.head.appendChild(node);
  }
  node.setAttribute("href", href);
}

function setSchema(event) {
  const website = {
    "@type": "WebSite",
    "@id": `${SITE}/#website`,
    name: BRAND,
    url: `${SITE}/`,
    description: "Find what channel the game is on today in your local U.S. TV market.",
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE}/?zip={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
  const id = "sports-event";
  let node = document.getElementById(id);
  if (!node) {
    node = document.createElement("script");
    node.id = id;
    node.setAttribute("type", "application/ld+json");
    document.head.appendChild(node);
  }
  node.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": event ? [website, event] : [website],
  });
}
