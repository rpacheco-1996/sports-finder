"""Offline unit tests for scripts/listings/common.py."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "listings"))

import common  # noqa: E402


class TestLeagueMatching(unittest.TestCase):
    def test_nfl_excludes_college(self) -> None:
        self.assertTrue(common._matches_league("NFL Football", "Bears at Bills", "nfl"))
        self.assertFalse(common._matches_league("College Football", "Boise State at Oregon", "nfl"))

    def test_nba_excludes_wnba_and_college(self) -> None:
        self.assertTrue(common._matches_league("NBA Basketball", "Lakers at Celtics", "nba"))
        self.assertFalse(common._matches_league("WNBA Basketball", "Aces at Liberty", "nba"))
        self.assertFalse(common._matches_league("NCAA Basketball", "Duke at UNC", "nba"))

    def test_wnba_matches_only_wnba(self) -> None:
        self.assertTrue(common._matches_league("WNBA Basketball", "Aces at Liberty", "wnba"))
        self.assertFalse(common._matches_league("NBA Basketball", "Lakers at Celtics", "wnba"))


class TestParsers(unittest.TestCase):
    def test_tvpassport_rows(self) -> None:
        html_doc = """
        <div class="list-group-item" data-showName="NFL Football" data-episodeTitle="Seahawks at 49ers" data-st="2026-12-20 13:00:00"></div>
        <div class="list-group-item" data-showName="Local News" data-episodeTitle="At 5" data-st="2026-12-20 17:00:00"></div>
        <div class="list-group-item" data-showName="College Football" data-episodeTitle="A at B" data-st="2026-12-20 12:00:00"></div>
        """
        rows = common.tvpassport_rows(html_doc, "nfl")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["episode"], "Seahawks at 49ers")

    def test_titan_rows_colon_and_at_sign(self) -> None:
        payload = {
            "Json": {
                "Channels": [
                    {
                        "Days": [
                            {
                                "Shows": [
                                    {
                                        "Title": "NFL Football: Seahawks @ 49ers",
                                        "EpisodeTitle": "",
                                        "StartTime": "2026-12-20T18:00:00Z",
                                    },
                                    {
                                        "Title": "College Football: A @ B",
                                        "EpisodeTitle": "",
                                        "StartTime": "2026-12-20T15:00:00Z",
                                    },
                                ]
                            }
                        ]
                    }
                ]
            }
        }
        rows = common.titan_rows(payload, "nfl")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["episode"], "Seahawks at 49ers")


class TestStationIndex(unittest.TestCase):
    def test_prefers_hd_and_handles_subchannel_digits(self) -> None:
        sitemap = """
        <loc>https://www.tvpassport.com/tv-listings/stations/fox-knin-boise-id/100</loc>
        <loc>https://www.tvpassport.com/tv-listings/stations/fox-knin-boise-id-hd/101</loc>
        <loc>https://www.tvpassport.com/tv-listings/stations/cbs-kpth3-sioux-city-ia-hd/202</loc>
        <loc>https://www.tvpassport.com/tv-listings/stations/espn-hd/999</loc>
        """
        idx = common.station_index(sitemap)
        self.assertEqual(common.lookup_station(idx, "FOX", "KNIN"), "https://www.tvpassport.com/tv-listings/stations/fox-knin-boise-id-hd/101")
        self.assertEqual(common.lookup_station(idx, "CBS", "KPTH"), "https://www.tvpassport.com/tv-listings/stations/cbs-kpth3-sioux-city-ia-hd/202")
        self.assertIsNone(common.lookup_station(idx, "ABC", "ZZZZ"))


class TestDatesAndZip(unittest.TestCase):
    def test_dates_for_events_uses_pacific(self) -> None:
        # 2026-12-22 01:15 UTC is Monday 2026-12-21 17:15 PST
        events = [
            {
                "date": "2026-12-22T01:15:00Z",
                "competitions": [{"broadcasts": [{"names": ["ESPN", "ABC"]}]}],
            }
        ]
        dates = common._dates_for_events(events)
        self.assertEqual(dates["ABC"], ["2026-12-21"])
        self.assertEqual(dates["FOX"], [])

    def test_regional_nbc_sports_is_not_national_nbc(self) -> None:
        events = [
            {
                "date": "2026-12-22T00:00:00Z",
                "competitions": [{"broadcasts": [{"names": ["ESPN+", "NBC Sports Phil", "CBJNHL"]}]}],
            },
            {
                "date": "2026-12-23T02:40:00Z",
                "competitions": [{"broadcasts": [{"names": ["NBCSN", "NBC Sports BA"]}]}],
            },
        ]
        dates = common._dates_for_events(events)
        self.assertEqual(dates["NBC"], [])
        self.assertTrue(common.is_ota_broadcast("NBC", "NBC"))
        self.assertFalse(common.is_ota_broadcast("NBC Sports Phil", "NBC"))
        self.assertFalse(common.is_ota_broadcast("NBCSN", "NBC"))

    def test_resolve_zip_83642_to_boise(self) -> None:
        markets = json.loads((ROOT / "public" / "data" / "markets.json").read_text(encoding="utf-8"))
        chosen = common.resolve_zip_to_market("83642", ROOT / "public" / "places.txt", markets)
        self.assertIsNotNone(chosen)
        assert chosen is not None
        self.assertEqual(chosen["id"], 138)
        self.assertEqual(chosen["name"], "Boise")
        self.assertIsNone(common.resolve_zip_to_market("00000", ROOT / "public" / "places.txt", markets))


class TestCacheTTL(unittest.TestCase):
    def test_read_write_and_expiry(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "item.json"
            common.write_cache(path, {"ok": True})
            self.assertEqual(common.read_cache(path, ttl_days=2), {"ok": True})

            old = time.time() - (3 * 86400)
            os.utime(path, (old, old))
            self.assertIsNone(common.read_cache(path, ttl_days=2))

            path.write_text("{not-json", encoding="utf-8")
            self.assertIsNone(common.read_cache(path, ttl_days=2))


class TestOpenStationAndSites(unittest.TestCase):
    def test_prefers_https_and_skips_http_on_dns_or_blocked(self) -> None:
        from unittest.mock import patch

        for status in ("dns", "blocked", "timeout", "http"):
            seen: list[str] = []

            def fake_fetch(url: str, *, retries: int = 2, quiet: bool = False) -> tuple[str, str, str]:
                seen.append(url)
                return url, "", status

            with patch.object(common, "_fetch", side_effect=fake_fetch):
                final, body, got = common._open_station("http://www.upn46.com")
            self.assertEqual(seen, ["https://www.upn46.com"])
            self.assertEqual((final, body, got), ("https://www.upn46.com", "", status))

    def test_falls_back_to_http_on_ssl_error(self) -> None:
        from unittest.mock import patch

        seen: list[str] = []

        def fake_fetch(url: str, *, retries: int = 2, quiet: bool = False) -> tuple[str, str, str]:
            seen.append(url)
            if url.startswith("https://"):
                return url, "", "ssl"
            return url, "<html>ok</html>", "ok"

        with patch.object(common, "_fetch", side_effect=fake_fetch):
            final, body, status = common._open_station("http://legacy.example")
        self.assertEqual(seen, ["https://legacy.example", "http://legacy.example"])
        self.assertEqual((final, body, status), ("http://legacy.example", "<html>ok</html>", "ok"))

    def test_enrich_drops_unreachable_site_links(self) -> None:
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            cache_dir = Path(tmp)
            common.write_cache(cache_dir / "site-100.json", {"website": "http://www.upn46.com"})
            wanted = {"WUPN|FOX": ("https://www.tvpassport.com/tv-listings/stations/fox-wupn/100", "FOX")}
            games = {"WUPN|FOX": [{"start": "2026-12-20 13:00:00", "show": "NFL", "episode": "A at B"}]}
            with patch.object(common, "_open_station", return_value=("https://www.upn46.com", "", "dns")):
                sites = common.enrich_from_stations(wanted, {"FOX": ["2026-12-20"]}, games, cache_dir, "nfl")
            self.assertNotIn("WUPN|FOX", sites)
            self.assertEqual(len(games["WUPN|FOX"]), 1)


if __name__ == "__main__":
    unittest.main()
