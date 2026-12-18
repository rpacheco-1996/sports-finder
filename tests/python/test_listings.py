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


if __name__ == "__main__":
    unittest.main()
