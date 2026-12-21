import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classifyGame, isListingsReady } from "../../src/js/services/classify.js";
import { findMarketForPlace, searchPlaces } from "../../src/js/services/location.js";
import { describeSeo, gameSlug } from "../../src/js/seoEngine.js";

const NFL = { id: "nfl", label: "NFL", path: "football/nfl", schedule: "week" };
const NBA = { id: "nba", label: "NBA", path: "basketball/nba", schedule: "day" };

const BOISE_PLACE = {
  city: "Meridian",
  state: "ID",
  stateName: "Idaho",
  zip: "83642",
  lat: 43.6121,
  lon: -116.3915,
  timeZone: "America/Boise",
};

const BOISE_MARKET = {
  id: 138,
  market: "Boise, ID",
  stations: [
    { callsign: "KNIN", network: "FOX", channel: "9" },
    { callsign: "KBOI", network: "CBS", channel: "2" },
    { callsign: "KTVB", network: "NBC", channel: "7" },
    { callsign: "KIVI", network: "ABC", channel: "6" },
  ],
};

const NFL_LISTINGS_W15 = {
  league: "nfl",
  marketId: 138,
  week: 15,
  fetchedAt: "2026-12-18",
  dates: ["2026-12-20"],
  games: {
    "KNIN|FOX": [{ start: "2026-12-20 13:00:00", show: "NFL Football", episode: "Seattle Seahawks at San Francisco 49ers" }],
    "KBOI|CBS": [{ start: "2026-12-20 13:00:00", show: "NFL Football", episode: "Chicago Bears at Buffalo Bills" }],
  },
  sites: {
    "KNIN|FOX": "https://www.kivitv.com/entertainment/tv-listings",
    "KTVB|NBC": "https://www.ktvb.com/tv-listings",
  },
};

function makeGame(awayShort, awayName, homeShort, homeName, networks) {
  return {
    id: "1",
    kickoff: "2026-12-20T18:00:00Z",
    state: "pre",
    detail: "",
    away: { abbr: awayShort.slice(0, 3).toUpperCase(), short: awayShort, name: awayName, score: "" },
    home: { abbr: homeShort.slice(0, 3).toUpperCase(), short: homeShort, name: homeName, score: "" },
    networks,
    neutral: false,
  };
}

describe("isListingsReady", () => {
  it("returns true for matching NFL week", () => {
    assert.equal(
      isListingsReady({ sport: NFL, week: 15, day: "", place: BOISE_PLACE, market: BOISE_MARKET, listings: NFL_LISTINGS_W15 }),
      true,
    );
  });

  it("returns false for mismatched NFL week", () => {
    assert.equal(
      isListingsReady({ sport: NFL, week: 14, day: "", place: BOISE_PLACE, market: BOISE_MARKET, listings: NFL_LISTINGS_W15 }),
      false,
    );
  });

  it("returns false when league does not match", () => {
    assert.equal(
      isListingsReady({ sport: NBA, week: null, day: "2026-12-20", place: BOISE_PLACE, market: BOISE_MARKET, listings: NFL_LISTINGS_W15 }),
      false,
    );
  });
});

describe("classifyGame", () => {
  it("marks FOX game local with sourceUrl when both teams appear in episode", () => {
    const game = makeGame("Seahawks", "Seattle Seahawks", "49ers", "San Francisco 49ers", ["FOX"]);
    const res = classifyGame(game, {
      sport: NFL,
      week: 15,
      day: "",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: NFL_LISTINGS_W15,
    });
    assert.equal(res.bucket, "local");
    assert.equal(res.callsign, "KNIN 9");
    assert.equal(res.sourceUrl, "https://www.kivitv.com/entertainment/tv-listings");
  });

  it("marks CBS game elsewhere without sourceUrl when station has rows but not that matchup", () => {
    const game = makeGame("Ravens", "Baltimore Ravens", "Steelers", "Pittsburgh Steelers", ["CBS"]);
    const res = classifyGame(game, {
      sport: NFL,
      week: 15,
      day: "",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: NFL_LISTINGS_W15,
    });
    assert.equal(res.bucket, "elsewhere");
    assert.equal(res.sourceUrl, "");
  });

  it("marks FOX game unplaced when NFL week does not match listings", () => {
    const game = makeGame("Seahawks", "Seattle Seahawks", "49ers", "San Francisco 49ers", ["FOX"]);
    const res = classifyGame(game, {
      sport: NFL,
      week: 12,
      day: "",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: NFL_LISTINGS_W15,
    });
    assert.equal(res.bucket, "unplaced");
  });

  it("marks NFL FOX/CBS game unplaced when station has empty [] rows (guide not posted yet)", () => {
    const emptyListings = {
      ...NFL_LISTINGS_W15,
      games: { "KNIN|FOX": [] },
    };
    const game = makeGame("Seahawks", "Seattle Seahawks", "49ers", "San Francisco 49ers", ["FOX"]);
    const res = classifyGame(game, {
      sport: NFL,
      week: 15,
      day: "",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: emptyListings,
    });
    assert.equal(res.bucket, "unplaced");
  });

  it("treats NFL NBC game as local when NBC station has no rows in listings", () => {
    const game = makeGame("Rams", "LA Rams", "Broncos", "Denver Broncos", ["NBC"]);
    const res = classifyGame(game, {
      sport: NFL,
      week: 15,
      day: "",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: NFL_LISTINGS_W15,
    });
    assert.equal(res.bucket, "local");
    assert.equal(res.callsign, "KTVB 7");
  });

  it("never applies NFL listings to NBA games", () => {
    const game = makeGame("Lakers", "Los Angeles Lakers", "Celtics", "Boston Celtics", ["ABC"]);
    const res = classifyGame(game, {
      sport: NBA,
      week: null,
      day: "2026-12-20",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: NFL_LISTINGS_W15,
    });
    assert.equal(res.bucket, "unplaced");
    assert.equal(res.sourceUrl, "");
  });

  it("marks Prime Video and ESPN as national", () => {
    const game = makeGame("Chiefs", "Kansas City Chiefs", "Bills", "Buffalo Bills", ["Prime Video"]);
    const res = classifyGame(game, {
      sport: NFL,
      week: 15,
      day: "",
      place: null,
      market: null,
      listings: null,
    });
    assert.equal(res.bucket, "national");
  });

  it("does not treat NBC Sports regional networks as national NBC", () => {
    const game = makeGame("Blue Jackets", "Columbus Blue Jackets", "Flyers", "Philadelphia Flyers", [
      "NBC Sports Phil",
      "ESPN+",
    ]);
    const res = classifyGame(game, {
      sport: { id: "nhl", label: "NHL", path: "hockey/nhl", schedule: "day" },
      week: null,
      day: "2026-12-21",
      place: BOISE_PLACE,
      market: BOISE_MARKET,
      listings: null,
    });
    assert.notEqual(res.bucket, "local");
    assert.notEqual(res.bucket, "elsewhere");
  });
});

describe("location helpers", () => {
  const samplePlaces = [
    BOISE_PLACE,
    { city: "Meridian", state: "ID", stateName: "Idaho", zip: "83646", lat: 43.63, lon: -116.4, timeZone: "America/Boise" },
    { city: "Boise", state: "ID", stateName: "Idaho", zip: "83702", lat: 43.62, lon: -116.2, timeZone: "America/Boise" },
  ];

  it("ignores queries shorter than 2 characters", () => {
    assert.deepEqual(searchPlaces(samplePlaces, "8"), []);
    assert.deepEqual(searchPlaces(samplePlaces, " "), []);
  });

  it("finds ZIP prefixes and deduplicates city/state searches", () => {
    assert.equal(searchPlaces(samplePlaces, "83642").length, 1);
    assert.equal(searchPlaces(samplePlaces, "meridian").length, 1);
  });

  it("picks the nearest market and still resolves rural ZIPs beyond 100 miles", () => {
    const sanDiegoPlace = { city: "San Diego", state: "CA", zip: "92101", lat: 32.7157, lon: -117.1611 };
    const markets = [
      { id: 10, name: "San Diego", state: "CA", pop: 3_300_000, lat: 32.72, lon: -117.16, stations: [] },
      { id: 2, name: "Los Angeles", state: "CA", pop: 18_000_000, lat: 34.05, lon: -118.24, stations: [] },
    ];
    assert.equal(findMarketForPlace(markets, sanDiegoPlace)?.id, 10);
    // Rural ZIP > 100 miles from the only market still resolves to the closest market
    assert.equal(findMarketForPlace([markets[1]], BOISE_PLACE)?.id, 2);
  });
});

describe("seoEngine", () => {
  it("formats away-vs-home slugs cleanly", () => {
    const game = makeGame("49ers", "San Francisco 49ers", "Seahawks", "Seattle Seahawks", ["FOX"]);
    assert.equal(gameSlug(game), "49ers-vs-seahawks");
  });

  it("builds local market + game titles and descriptions", () => {
    const game = makeGame("Seahawks", "Seattle Seahawks", "49ers", "San Francisco 49ers", ["FOX"]);
    const meta = describeSeo({
      sport: NFL,
      game,
      dateLabel: "Sunday, Dec 20",
      params: new URLSearchParams("sport=nfl&game=seahawks-vs-49ers"),
      market: BOISE_MARKET,
      info: { bucket: "local", callsign: "KNIN 9" },
    });
    assert.match(meta.title, /Is Seattle Seahawks vs San Francisco 49ers On in Boise, ID\? \(KNIN 9\)/);
    assert.match(meta.description, /airs locally in Boise, ID on KNIN 9/);
    assert.equal(meta.event?.sport, "NFL");
  });
});
