"""Build per-market local OTA station listings for Special Pancakes.

Examples:
    python3 scripts/listings/build.py --league nfl
    python3 scripts/listings/build.py --league nfl --zip 83642
    python3 scripts/listings/build.py --league nfl --market 102 --week 16
    python3 scripts/listings/build.py --league nba --zip 83642

Output layout:
    public/listings/{league}/index.json
    public/listings/{league}/markets/{marketId}.json

This script never dumps raw ESPN scoreboard JSON into the repository. The browser
fetches live scores, times, and national networks directly from ESPN.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from common import (
    DAY_CACHE_TTL_DAYS,
    LEAGUES,
    NETWORKS,
    SITEMAP,
    enrich_from_stations,
    espn_window,
    get,
    lookup_station,
    pause,
    read_cache,
    resolve_zip_to_market,
    station_index,
    tvpassport_rows,
    write_cache,
)

ROOT = Path(__file__).resolve().parents[2]
MARKETS_PATH = ROOT / "public" / "data" / "markets.json"
PLACES_PATH = ROOT / "public" / "places.txt"
CACHE_DIR = ROOT / "scripts" / "cache" / "listings"
LISTINGS_ROOT = ROOT / "public" / "listings"


def _select_markets(
    all_markets: list[dict[str, Any]],
    market_id: int | None,
    zip_code: str | None,
) -> tuple[list[dict[str, Any]], bool]:
    if market_id is not None:
        matched = [m for m in all_markets if int(m["id"]) == market_id]
        if not matched:
            raise SystemExit(f"Market ID {market_id} not found in {MARKETS_PATH.name}.")
        return matched, True
    if zip_code:
        chosen = resolve_zip_to_market(zip_code, PLACES_PATH, all_markets)
        if not chosen:
            raise SystemExit(f"Could not resolve ZIP {zip_code} to a TV market.")
        print(f"ZIP {zip_code} -> {chosen['name']}, {chosen['state']} (market {chosen['id']})", flush=True)
        return [chosen], True
    return all_markets, False


def build(
    league: str,
    *,
    requested_week: int | None = None,
    market_id: int | None = None,
    zip_code: str | None = None,
) -> int:
    print(f"Building {league.upper()} local listings…", flush=True)
    all_markets: list[dict[str, Any]] = json.loads(MARKETS_PATH.read_text(encoding="utf-8"))
    target_markets, single_market = _select_markets(all_markets, market_id, zip_code)

    season, week, dates = espn_window(league, requested_week)
    active_dates = {net: days for net, days in dates.items() if days}
    if not active_dates:
        print(f"No FOX/CBS/NBC/ABC games scheduled for {league.upper()} in this window; skipping.", flush=True)
        return 0

    label = f"week {week}" if week is not None else "date window"
    print(f"{league.upper()} {label}. Guide dates: {active_dates}", flush=True)

    print("Downloading station index (one file)…", flush=True)
    index = station_index(get(SITEMAP))

    wanted: dict[str, tuple[str, str]] = {}
    missing: list[str] = []
    for market in target_markets:
        for station in market.get("stations") or []:
            network = str(station.get("network") or "")
            callsign = str(station.get("callsign") or "")
            if network not in NETWORKS or not dates.get(network):
                continue
            key = f"{callsign}|{network}"
            if key in wanted:
                continue
            url = lookup_station(index, network, callsign)
            if not url:
                missing.append(key)
                continue
            wanted[key] = (url, network)

    jobs: list[tuple[str, str, str]] = [
        (key, url, day)
        for key, (url, network) in wanted.items()
        for day in dates[network]
    ]
    print(f"{len(wanted)} stations, {len(jobs)} day pages, {len(missing)} not in index.", flush=True)
    if missing[:12]:
        print("Missing:", ", ".join(missing[:12]), flush=True)

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    games: dict[str, list[dict[str, str]]] = {key: [] for key in wanted}
    covered_days: dict[str, set[str]] = {key: set() for key in wanted}

    fetched = 0
    for idx, (key, url, day) in enumerate(jobs, start=1):
        station_id = url.rstrip("/").split("/")[-1]
        cache_path = CACHE_DIR / f"tvp-{league}-{station_id}-{day}.json"
        cached = read_cache(cache_path, DAY_CACHE_TTL_DAYS)
        if isinstance(cached, list):
            rows = cached
        else:
            page_url = f"{url}/{day}"
            try:
                page = get(page_url)
            except Exception as error:
                print(f"Could not read {page_url}: {error}. Skipping.", flush=True)
                pause()
                continue
            rows = tvpassport_rows(page, league)
            if rows:
                write_cache(cache_path, rows)
            fetched += 1
            pause()
            if fetched % 25 == 0:
                print(f"Fetched {fetched} fallback pages ({idx}/{len(jobs)})…", flush=True)
        covered_days[key].add(day)
        seen = {(row["start"], row["episode"]) for row in games[key]}
        for row in rows:
            identity = (row["start"], row["episode"])
            if identity not in seen:
                games[key].append(row)
                seen.add(identity)

    complete = {
        key: games[key]
        for key, (_, network) in wanted.items()
        if covered_days[key] == set(dates[network])
    }
    sites = enrich_from_stations(wanted, dates, complete, CACHE_DIR, league)

    stations_with_games = sum(1 for rows in complete.values() if rows)
    if not single_market and stations_with_games == 0:
        print(
            f"Error: ESPN listed OTA dates for {league.upper()}, but 0 station listings were found. "
            "Refusing to overwrite existing files.",
            file=sys.stderr,
            flush=True,
        )
        return 1

    fetched_at = time.strftime("%Y-%m-%d")
    covered = sorted({day for days in active_dates.values() for day in days})
    season_year = season or datetime.now(ZoneInfo("America/Denver")).year

    league_dir = LISTINGS_ROOT / league
    markets_dir = league_dir / "markets"
    markets_dir.mkdir(parents=True, exist_ok=True)

    index_path = league_dir / "index.json"
    existing_markets: dict[str, str] = {}
    if single_market and index_path.exists():
        try:
            prev = json.loads(index_path.read_text(encoding="utf-8"))
            if isinstance(prev.get("markets"), dict):
                existing_markets = {str(k): str(v) for k, v in prev["markets"].items()}
        except (OSError, json.JSONDecodeError):
            existing_markets = {}

    written = 0
    for market in target_markets:
        mid = str(market["id"])
        m_games: dict[str, list[dict[str, str]]] = {}
        m_sites: dict[str, str] = {}
        for station in market.get("stations") or []:
            key = f"{station['callsign']}|{station['network']}"
            if key in complete:
                m_games[key] = complete[key]
            if key in sites:
                m_sites[key] = sites[key]
        payload = {
            "league": league,
            "marketId": int(market["id"]),
            "name": market["name"],
            "state": market["state"],
            "season": season_year,
            "week": week,
            "fetchedAt": fetched_at,
            "dates": covered,
            "games": m_games,
            "sites": m_sites,
        }
        (markets_dir / f"{mid}.json").write_text(
            json.dumps(payload, separators=(",", ":")),
            encoding="utf-8",
        )
        existing_markets[mid] = fetched_at
        written += 1

    index_payload = {
        "league": league,
        "season": season_year,
        "week": week,
        "fetchedAt": fetched_at,
        "dates": covered,
        "markets": dict(sorted(existing_markets.items(), key=lambda kv: int(kv[0]))),
    }
    index_path.write_text(json.dumps(index_payload, separators=(",", ":")), encoding="utf-8")

    print(
        f"Wrote {written} market file(s) to public/listings/{league}/markets/ "
        f"({stations_with_games} stations with a game, {len(sites)} site links, {fetched} fallback fetches).",
        flush=True,
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build per-market local OTA station listings.")
    parser.add_argument("--league", choices=tuple(LEAGUES), default="nfl", help="League to build (default: nfl).")
    parser.add_argument("--week", type=int, default=None, help="Optional NFL regular-season week.")
    parser.add_argument("--market", type=int, default=None, help="Optional single RabbitEars market ID.")
    parser.add_argument("--zip", dest="zip_code", default=None, help="Optional 5-digit ZIP to resolve one market.")
    args = parser.parse_args()
    return build(args.league, requested_week=args.week, market_id=args.market, zip_code=args.zip_code)


if __name__ == "__main__":
    sys.exit(main())
