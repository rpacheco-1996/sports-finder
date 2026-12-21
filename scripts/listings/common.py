"""Shared helpers for building local OTA station listings.

Fetches station guides politely: one request at a time, a short pause between
requests, a 10-second timeout, a clear User-Agent, and a disk cache so reruns
avoid hammering station sites.

Browsers never call these sites directly; only this offline script does.
"""

from __future__ import annotations

import html
import http.client
import json
import math
import re
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

PAUSE = 1.25
READ_TIMEOUT = 10
META_CACHE_TTL_DAYS = 30
DAY_CACHE_TTL_DAYS = 2
NETWORKS = ("FOX", "CBS", "NBC", "ABC")
# Regional/cable brands that contain an OTA name but are not the national network.
_OTA_REJECT = {
    "FOX": re.compile(r"\b(?:FOX SPORTS|FS1|FS2|FOX DEPORTES)\b"),
    "CBS": re.compile(r"\b(?:CBS SPORTS|CBSSN)\b"),
    "NBC": re.compile(r"\b(?:NBC SPORTS|NBCSN)\b"),
    "ABC": re.compile(r"\b(?:ABC NEWS|FREEFORM)\b"),
}
SITEMAP = "https://www.tvpassport.com/sitemap.stations.xml"
UA = "SpecialPancakes/1.0 (personal local-TV lookup; one request at a time)"
PACIFIC = ZoneInfo("America/Los_Angeles")

LEAGUES: dict[str, dict[str, Any]] = {
    "nfl": {
        "sport": "football",
        "schedule": "week",
        "keywords": ("nfl", "football"),
        "exclude": ("college", "ncaa"),
    },
    "mlb": {
        "sport": "baseball",
        "schedule": "day",
        "window_days": 2,
        "keywords": ("mlb", "baseball"),
        "exclude": ("college", "ncaa", "little league"),
    },
    "nba": {
        "sport": "basketball",
        "schedule": "day",
        "window_days": 3,
        "keywords": ("nba", "basketball"),
        "exclude": ("college", "ncaa", "wnba", "women"),
    },
    "nhl": {
        "sport": "hockey",
        "schedule": "day",
        "window_days": 3,
        "keywords": ("nhl", "hockey"),
        "exclude": ("college", "ncaa"),
    },
    "wnba": {
        "sport": "basketball",
        "schedule": "day",
        "window_days": 3,
        "keywords": ("wnba",),
        "exclude": ("college", "ncaa"),
    },
}

ITEM = re.compile(r"<div\b([^>]*\blist-group-item\b[^>]*)>", re.I)
SITE_ID = re.compile(r"titantvguide\.com/\?siteid=(\d+)", re.I)
LISTING_LINK = re.compile(r"tv-?listings|/listings\b|tvguide", re.I)
SKIP_HOSTS = (
    "tvpassport.",
    "tvmedia.",
    "google.",
    "facebook.",
    "amazon.",
    "doubleclick.",
    "googletagmanager.",
)


def pause() -> None:
    time.sleep(PAUSE)


def read_cache(path: Path, ttl_days: int) -> Any | None:
    if not path.exists():
        return None
    age = time.time() - path.stat().st_mtime
    if age > ttl_days * 86400:
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def write_cache(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")


def _is_dns_error(error: BaseException) -> bool:
    if isinstance(error, socket.gaierror):
        return True
    if isinstance(error, urllib.error.URLError) and isinstance(error.reason, socket.gaierror):
        return True
    return False


def _is_timeout_error(error: BaseException) -> bool:
    if isinstance(error, (TimeoutError, socket.timeout)):
        return True
    if isinstance(error, urllib.error.URLError) and isinstance(error.reason, (TimeoutError, socket.timeout)):
        return True
    return False


def _is_ssl_error(error: BaseException) -> bool:
    if isinstance(error, ssl.SSLError):
        return True
    if isinstance(error, urllib.error.URLError) and isinstance(error.reason, ssl.SSLError):
        return True
    return False


def _fetch(url: str, *, retries: int = 2, quiet: bool = False) -> tuple[str, str, str]:
    """Fetch one page. Returns (final_url, body, status) where status is
    'ok', 'dns', 'blocked', 'http', 'timeout', 'ssl', or 'error'."""
    request = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept": "text/html,application/json"},
    )
    attempts = max(1, retries)
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=READ_TIMEOUT) as response:
                try:
                    body = response.read()
                except http.client.IncompleteRead as error:
                    partial = error.partial or b""
                    if partial:
                        if not quiet:
                            print(f"Warning: truncated response from {url}. Using partial page.", flush=True)
                        return response.geturl(), partial.decode("utf-8", "replace"), "ok"
                    if not quiet:
                        print(f"Warning: truncated response from {url}. Skipping.", flush=True)
                    return url, "", "error"
                return response.geturl(), body.decode("utf-8", "replace"), "ok"
        except urllib.error.HTTPError as error:
            if error.code == 429 and attempt + 1 < attempts:
                if not quiet:
                    print(f"Warning: HTTP 429 from {url}. Pausing 20s before retry.", flush=True)
                time.sleep(20)
                continue
            status = "blocked" if error.code in (403, 429) else "http"
            if not quiet:
                print(f"Warning: HTTP {error.code} from {url}. Skipping.", flush=True)
            return url, "", status
        except http.client.IncompleteRead as error:
            partial = error.partial or b""
            if partial:
                if not quiet:
                    print(f"Warning: truncated response from {url}. Using partial page.", flush=True)
                return url, partial.decode("utf-8", "replace"), "ok"
            if attempt + 1 < attempts:
                time.sleep(1)
                continue
            if not quiet:
                print(f"Warning: truncated response from {url}. Skipping.", flush=True)
            return url, "", "error"
        except (
            urllib.error.URLError,
            http.client.HTTPException,
            ssl.SSLError,
            TimeoutError,
            ConnectionError,
            OSError,
        ) as error:
            if _is_dns_error(error):
                if not quiet:
                    print(f"Warning: could not resolve {url}. Skipping.", flush=True)
                return url, "", "dns"
            if attempt + 1 < attempts:
                time.sleep(1)
                continue
            status = "timeout" if _is_timeout_error(error) else "ssl" if _is_ssl_error(error) else "error"
            if not quiet:
                print(f"Warning: could not read {url}: {error}. Skipping.", flush=True)
            return url, "", status
        except Exception as error:
            if not quiet:
                print(f"Warning: could not read {url}: {error}. Skipping.", flush=True)
            return url, "", "error"
    return url, "", "error"


def polite_get(url: str) -> tuple[str, str]:
    """Fetch one page. Returns (final_url, '') on station failure so builds continue."""
    final, body, _status = _fetch(url, retries=2, quiet=False)
    return final, body


def get(url: str) -> str:
    """Fetch a required resource (ESPN or sitemap). Raises on empty response."""
    _final, body = polite_get(url)
    if not body:
        raise urllib.error.URLError(f"empty response from {url}")
    return body


def scoreboard(league: str, *, week: int | None = None, date_str: str | None = None) -> dict[str, Any]:
    """Fetch an ESPN scoreboard payload (only used here to learn which dates to scrape)."""
    sport = LEAGUES[league]["sport"]
    base = f"https://site.web.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard"
    params: list[str] = []
    if LEAGUES[league]["schedule"] == "week":
        params.append("seasontype=2")
        if week is not None:
            params.append(f"week={week}")
    elif date_str:
        params.append(f"dates={date_str.replace('-', '')}")
    url = f"{base}?{'&'.join(params)}" if params else base
    return json.loads(get(url))


def _kickoffs(events: list[dict[str, Any]]) -> list[datetime]:
    stamps: list[datetime] = []
    for event in events:
        raw = event.get("date") or ""
        try:
            stamps.append(datetime.fromisoformat(raw.replace("Z", "+00:00")))
        except ValueError:
            continue
    return stamps


def is_ota_broadcast(name: str, network: str) -> bool:
    """True when an ESPN broadcast name is the national OTA network, not a regional/cable brand."""
    upper = str(name or "").upper()
    reject = _OTA_REJECT.get(network)
    if reject and reject.search(upper):
        return False
    return bool(re.search(rf"\b{re.escape(network)}\b", upper))


def _dates_for_events(events: list[dict[str, Any]]) -> dict[str, list[str]]:
    dates: dict[str, set[str]] = {network: set() for network in NETWORKS}
    for event in events:
        raw = event.get("date") or ""
        try:
            kick = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            continue
        day = kick.astimezone(PACIFIC).date().isoformat()
        names: set[str] = set()
        for competition in event.get("competitions") or []:
            for broadcast in competition.get("broadcasts") or []:
                for name in broadcast.get("names") or []:
                    names.add(str(name).upper())
        for network in NETWORKS:
            if any(is_ota_broadcast(name, network) for name in names):
                dates[network].add(day)
    return {network: sorted(days) for network, days in dates.items()}


def espn_window(league: str, requested_week: int | None = None) -> tuple[int | None, int | None, dict[str, list[str]]]:
    """Return (season_year, week_or_none, dates_by_ota_network) for the league."""
    cfg = LEAGUES[league]
    if cfg["schedule"] == "week":
        payload = scoreboard(league, week=requested_week)
        week = (payload.get("week") or {}).get("number")
        events = payload.get("events") or []
        played = _kickoffs(events)
        if (
            requested_week is None
            and isinstance(week, int)
            and played
            and max(played) < datetime.now(timezone.utc)
        ):
            nxt = week + 1
            if nxt <= 18:
                follow = scoreboard(league, week=nxt)
                if follow.get("events"):
                    print(f"Week {week} is over. Building week {nxt}.", flush=True)
                    payload = follow
                    events = payload.get("events") or []
                    week = (payload.get("week") or {}).get("number") or nxt
        season = (payload.get("season") or {}).get("year")
        return (
            season if isinstance(season, int) else None,
            week if isinstance(week, int) else None,
            _dates_for_events(events),
        )

    today = datetime.now(PACIFIC).date()
    all_events: list[dict[str, Any]] = []
    season: int | None = None
    for offset in range(int(cfg["window_days"])):
        day = (today + timedelta(days=offset)).isoformat()
        payload = scoreboard(league, date_str=day)
        if season is None:
            raw_year = (payload.get("season") or {}).get("year")
            if isinstance(raw_year, int):
                season = raw_year
        all_events.extend(payload.get("events") or [])
    return season, None, _dates_for_events(all_events)


def _attr(blob: str, name: str) -> str:
    found = re.search(rf'data-{name}="([^"]*)"', blob)
    return html.unescape(found.group(1)) if found else ""


def _matches_league(title: str, episode: str, league: str) -> bool:
    cfg = LEAGUES[league]
    text = f"{title} {episode}".lower()
    if any(bad in text for bad in cfg["exclude"]):
        return False
    return any(word in text for word in cfg["keywords"])


def tvpassport_rows(page: str, league: str) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    for match in ITEM.finditer(page):
        blob = match.group(1)
        show = _attr(blob, "showName")
        episode = _attr(blob, "episodeTitle")
        if not _matches_league(show, episode, league):
            continue
        if " at " not in episode.lower() and " vs " not in episode.lower():
            continue
        rows.append({"start": _attr(blob, "st"), "show": show, "episode": episode})
    return rows


def station_index(sitemap: str) -> list[tuple[str, str, int, str]]:
    rows: list[tuple[str, str, int, str]] = []
    for url in re.findall(r"<loc>([^<]+)</loc>", sitemap):
        parts_url = url.rstrip("/").split("/")
        if len(parts_url) < 2:
            continue
        slug = parts_url[-2]
        parts = slug.split("-")
        if len(parts) < 3:
            continue
        network = parts[0].upper()
        callsign = parts[1].upper()
        if network not in NETWORKS or not re.fullmatch(r"[A-Z]{3,5}\d?", callsign):
            continue
        rank = 0 if "-hd" in slug else 1
        rows.append((network, callsign, rank, url.split("?")[0].rstrip("/")))
    return rows


def lookup_station(
    index: list[tuple[str, str, int, str]],
    network: str,
    callsign: str,
) -> str | None:
    exact = [row for row in index if row[0] == network and row[1] == callsign]
    pool = exact or [
        row
        for row in index
        if row[0] == network and row[1].startswith(callsign) and row[1][len(callsign) :].isdigit()
    ]
    if not pool:
        return None
    pool.sort(key=lambda row: row[2])
    return pool[0][3]


def _open_station(url: str) -> tuple[str, str, str]:
    """Open an optional station website once, preferring HTTPS and skipping dead retries."""
    if url.startswith("http://"):
        https_url = "https://" + url[len("http://") :]
        final, body, status = _fetch(https_url, retries=1, quiet=True)
        if body or status in ("dns", "blocked", "timeout", "http"):
            return final, body, status
        return _fetch(url, retries=1, quiet=True)
    return _fetch(url, retries=1, quiet=True)


def _official_site(page: str) -> str:
    match = re.search(r'href="(https?://[^"]+)"[^>]*>\s*Visit website\s*</a>', page, re.I)
    if not match:
        return ""
    url = html.unescape(match.group(1)).strip()
    host = urllib.parse.urlparse(url).netloc.lower()
    if not host or any(bad in host for bad in SKIP_HOSTS):
        return ""
    return url


def _titan_text(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts: list[str] = []
        for item in value:
            if isinstance(item, dict) and item.get("Text"):
                parts.append(str(item["Text"]))
            elif isinstance(item, str):
                parts.append(item)
        return " ".join(parts)
    return ""


def _channel_key(channel: dict[str, object], wanted: set[str]) -> str:
    callsign = re.match(r"[A-Z]+", str(channel.get("CallSign") or "").upper())
    network = str(channel.get("Network") or "").upper()
    if not callsign:
        return ""
    for name in NETWORKS:
        if name in re.findall(r"[A-Z]+", network) and f"{callsign.group(0)}|{name}" in wanted:
            return f"{callsign.group(0)}|{name}"
    return ""


def titan_rows(payload: dict[str, object], league: str) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    body = payload.get("Json")
    channels = body.get("Channels") if isinstance(body, dict) else None
    if not isinstance(channels, list):
        return rows
    for channel in channels:
        days = channel.get("Days") if isinstance(channel, dict) else None
        if not isinstance(days, list):
            continue
        for day in days:
            shows = day.get("Shows") if isinstance(day, dict) else None
            if not isinstance(shows, list):
                continue
            for show in shows:
                if not isinstance(show, dict):
                    continue
                title = _titan_text(show.get("Title"))
                episode = _titan_text(show.get("EpisodeTitle"))
                if not _matches_league(title, episode, league):
                    continue
                matchup = episode
                if " at " not in matchup.lower() and " vs " not in matchup.lower() and "@" not in matchup:
                    matchup = title.split(":", 1)[1].strip() if ":" in title else title
                matchup = re.sub(r"\s*@\s*", " at ", matchup)
                if " at " not in matchup.lower() and " vs " not in matchup.lower():
                    continue
                rows.append({"start": str(show.get("StartTime") or ""), "show": title, "episode": matchup})
    return rows


def _find_site_id(page: str) -> str:
    match = SITE_ID.search(page)
    return match.group(1) if match else ""


def _listings_link(page: str, page_url: str) -> str:
    host = urllib.parse.urlparse(page_url).netloc.lower()
    for match in re.finditer(r'href="([^"]+)"', page, re.I):
        href = match.group(1)
        if not LISTING_LINK.search(href):
            continue
        absolute = urllib.parse.urljoin(page_url, html.unescape(href))
        if urllib.parse.urlparse(absolute).netloc.lower() != host:
            continue
        return absolute.split("#")[0]
    return ""


def enrich_from_stations(
    wanted: dict[str, tuple[str, str]],
    dates: dict[str, list[str]],
    games: dict[str, list[dict[str, str]]],
    cache_dir: Path,
    league: str,
) -> dict[str, str]:
    """Prefer a station's own TitanTV guide; keep TV Passport rows when unavailable."""
    sites: dict[str, str] = {}
    guides: dict[str, dict[str, Any]] = {}
    station_rows: dict[str, list[dict[str, str]]] = {}
    used_guides: dict[str, str] = {}

    print("Looking up station websites and embedded guides…", flush=True)
    for index, (key, (guide_url, _network)) in enumerate(wanted.items(), start=1):
        station_id = guide_url.rstrip("/").split("/")[-1]
        cache_path = cache_dir / f"site-{station_id}.json"
        cached = read_cache(cache_path, META_CACHE_TTL_DAYS)
        if cached is None:
            _final, page = polite_get(guide_url)
            cached = {"website": _official_site(page) if page else ""}
            write_cache(cache_path, cached)
            pause()
            if index % 25 == 0:
                print(f"Station websites {index}/{len(wanted)}…", flush=True)
        website = str(cached.get("website") or "")
        if website:
            sites[key] = website

    hosts: dict[str, str] = {}
    for website in sites.values():
        host = urllib.parse.urlparse(website).netloc.lower().removeprefix("www.")
        hosts.setdefault(host, website)

    print(f"{len(hosts)} station websites. Checking for embedded guides…", flush=True)
    counts = {"ok": 0, "guide": 0, "blocked": 0, "dns": 0, "timeout": 0, "other": 0, "cached": 0}
    for index, (host, website) in enumerate(hosts.items(), start=1):
        cache_path = cache_dir / f"guide-{re.sub(r'[^a-z0-9.-]', '', host)}.json"
        cached = read_cache(cache_path, META_CACHE_TTL_DAYS)
        if cached is not None and "status" in cached:
            counts["cached"] += 1
        else:
            final, page, status = _open_station(website)
            site_id = ""
            opened = final if page else ""
            page_url = opened or website
            if page:
                pause()
                site_id = _find_site_id(page)
                if not site_id:
                    link = _listings_link(page, final)
                    if link and link.rstrip("/") != final.rstrip("/"):
                        sub_final, sub_page, _sub_status = _fetch(link, retries=1, quiet=True)
                        pause()
                        if sub_page:
                            site_id = _find_site_id(sub_page)
                            if site_id:
                                page_url = sub_final
            cached = {
                "siteid": site_id,
                "page": page_url if site_id else opened,
                "opened": opened,
                "status": status,
                "lineup": "",
                "channels": {},
            }
            if status in ("ok", "blocked", "dns", "timeout"):
                counts[status] += 1
            else:
                counts["other"] += 1
            if site_id:
                counts["guide"] += 1
                try:
                    _f, lineup_page = polite_get(f"https://www.titantvguide.com/data/lineups/{site_id}")
                    pause()
                    lineup = json.loads(lineup_page) if lineup_page else {}
                    entries = lineup.get("Json") if isinstance(lineup, dict) else None
                    lineup_id = str(entries[0].get("LineupId") or "") if isinstance(entries, list) and entries else ""
                    cached["lineup"] = lineup_id
                    if lineup_id:
                        _f, channel_page = polite_get(
                            f"https://www.titantvguide.com/data/channels/{site_id}/{lineup_id}"
                        )
                        pause()
                        channels = json.loads(channel_page) if channel_page else {}
                        body = channels.get("Json") if isinstance(channels, dict) else None
                        found: dict[str, int] = {}
                        raw_channels = body.get("Channels") if isinstance(body, dict) else None
                        if isinstance(raw_channels, list):
                            for channel in raw_channels:
                                if not isinstance(channel, dict):
                                    continue
                                matched = _channel_key(channel, set(wanted))
                                if matched and matched not in found:
                                    found[matched] = int(channel.get("ChannelIndex") or 0)
                        cached["channels"] = found
                except (json.JSONDecodeError, ValueError) as error:
                    print(f"Guide for {host} unreadable ({error}). Using fallback.", flush=True)
                    cached["siteid"] = ""
            write_cache(cache_path, cached)
            if index % 50 == 0:
                print(f"Checked {index}/{len(hosts)} websites…", flush=True)
        guides[host] = cached

    print(
        f"Website check complete ({len(hosts)} hosts, {counts['cached']} cached): "
        f"{counts['ok']} reachable ({counts['guide']} with embedded guide), "
        f"{counts['blocked']} blocked (403/429), {counts['dns']} dead/DNS, "
        f"{counts['timeout']} timed out, {counts['other']} other. "
        "TV Passport fallback kept for skipped stations.",
        flush=True,
    )

    for key, website in list(sites.items()):
        host = urllib.parse.urlparse(website).netloc.lower().removeprefix("www.")
        guide = guides.get(host) or {}
        opened = str(guide.get("opened") or "")
        opened_host = urllib.parse.urlparse(opened).netloc.lower().removeprefix("www.") if opened else ""
        same = bool(opened_host) and (host in opened_host or opened_host in host)
        if guide.get("siteid") and opened and same:
            sites[key] = opened
        elif not opened and not guide.get("siteid"):
            sites.pop(key, None)
        elif opened and not same and not guide.get("siteid"):
            sites.pop(key, None)
        elif same:
            sites[key] = opened

    for host, guide in guides.items():
        page = str(guide.get("page") or "")
        channels = guide.get("channels") if isinstance(guide.get("channels"), dict) else {}
        site_id = str(guide.get("siteid") or "")
        lineup_id = str(guide.get("lineup") or "")
        if not site_id or not lineup_id:
            continue
        for key, channel_index in channels.items():
            if key not in wanted or not channel_index:
                continue
            network = key.split("|", 1)[1]
            rows: list[dict[str, str]] = []
            loaded = True
            for day in dates.get(network, []):
                day_path = cache_dir / f"titan-{league}-{site_id}-{channel_index}-{day}.json"
                cached_rows = read_cache(day_path, DAY_CACHE_TTL_DAYS)
                if isinstance(cached_rows, list):
                    rows.extend(cached_rows)
                    continue
                stamp = day.replace("-", "") + "0000"
                url = f"https://www.titantvguide.com/data/events/{site_id}/{lineup_id}/{stamp}/1440/{channel_index}/1"
                _f, body = polite_get(url)
                if not body:
                    loaded = False
                    break
                try:
                    parsed = titan_rows(json.loads(body), league)
                except json.JSONDecodeError:
                    print(f"Could not parse TitanTV JSON for {key} on {day}.", flush=True)
                    loaded = False
                    break
                if parsed:
                    write_cache(day_path, parsed)
                rows.extend(parsed)
                pause()
            if not loaded:
                continue
            own = key.split("|", 1)[0].lower() in host
            previous = used_guides.get(key)
            if previous and previous != host and not own:
                continue
            if previous and key.split("|", 1)[0].lower() in previous and not own:
                continue
            station_rows[key] = rows
            used_guides[key] = host
            if page:
                sites[key] = page

    replaced = 0
    for key, rows in station_rows.items():
        games[key] = rows
        replaced += 1
    print(f"{replaced} stations updated from their own guide.", flush=True)
    return sites


def _miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    h = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
    )
    return 2 * 3958.8 * math.asin(min(1.0, math.sqrt(h)))


def resolve_zip_to_market(
    zip_code: str,
    places_path: Path,
    markets: list[dict[str, Any]],
) -> dict[str, Any] | None:
    """Resolve a 5-digit US ZIP to the nearest RabbitEars market (tie-break by population)."""
    target = zip_code.strip()
    coords: tuple[float, float] | None = None
    for line in places_path.read_text(encoding="utf-8").splitlines():
        parts = line.split("\t")
        if len(parts) >= 5 and parts[2] == target:
            coords = (float(parts[3]), float(parts[4]))
            break
    if coords is None or not markets:
        return None
    lat, lon = coords
    ranked = [
        (market, _miles(lat, lon, float(market["lat"]), float(market["lon"])))
        for market in markets
    ]
    ranked.sort(key=lambda item: (item[1], -int(item[0].get("pop") or 0)))
    return ranked[0][0]
