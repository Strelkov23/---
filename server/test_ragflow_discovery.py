import hashlib
import json
from pathlib import Path
import tempfile
import unittest

import ragflow_discovery as d

TIME = "2026-01-02T00:00:00+00:00"
FIRST = "2026-01-01T00:00:00+00:00"
URL = "https://www.novatek.ru/ru/press/releases/index.php?id_4=1"


def write_snapshot(root, overrides=None):
    data = {
        "economic-corporate-discovery.json": {"schema": 1, "sources": {"novatek": {"status": "ok"}},
            "rows": {URL: {"company": "novatek", "url": URL, "title": "Report", "first_seen": FIRST, "last_seen": TIME}}},
        "corporate-discovery.json": {"schema": 1, "rows": {"x5": {"status": "ok", "success": TIME,
            "candidates": [{"url": "https://www.x5.ru/report.pdf", "title": "X5"}]}}},
        "economic-web-crawl.json": {"schema": 1, "status": "ok", "rows": {
            "https://www.federalreserve.gov/econres/feds/test.htm": {"title": "Research", "first_seen": FIRST, "last_seen": TIME}}},
        "project-source-discovery.json": {"schema": 1, "rows": {"region": {"status": "ok", "success": TIME,
            "candidates": [{"url": "https://adm-nmar.ru/images/report.xlsx", "title": "Registry"}]}}},
    }
    data.update(overrides or {})
    files = {}
    for name, content in data.items():
        raw = json.dumps(content).encode()
        (root / name).write_bytes(raw)
        files[name] = {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
    (root / "data-manifest.json").write_text(json.dumps({"files": files, "built": TIME, "data_fingerprint": "a"*64}))


class DiscoveryTests(unittest.TestCase):
    def test_four_families_no_approval(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write_snapshot(root)
            a = d.build_queue(root)
            self.assertEqual(a, d.build_queue(root))
            self.assertEqual(a["unique_candidates"], 4)
            self.assertEqual([x["feed"] for x in a["candidates"]], list(d.FEEDS.values()))
            self.assertTrue(all(x["publication_date"] is None and x["approved_public"] is False for x in a["candidates"]))
            self.assertIsNone(a["candidates"][-1]["first_seen"])

    def test_snapshot_integrity(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write_snapshot(root)
            (root / "economic-web-crawl.json").write_text("{}")
            with self.assertRaises(ValueError):
                d.build_queue(root)

    def test_url_validation(self):
        for url in ("http://www.novatek.ru/a", "https://www.novatek.ru.evil.org/a",
                    "https://u@www.novatek.ru/a", "https://www.novatek.ru/a#frag",
                    "https://www.novatek.ru:443/a", "https://www.novatek.ru/a\nb"):
            with self.assertRaises(ValueError):
                d.candidate(url, "title", TIME, "corporate")
        with self.assertRaises(ValueError):
            d.candidate(URL, "title", FIRST, "corporate", TIME)

    def test_unavailable_source_not_promoted(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write_snapshot(root, {"economic-web-crawl.json": {"schema": 1, "status": "unavailable",
                          "rows": {"https://www.federalreserve.gov/a": {"title": "old", "last_seen": TIME}}}})
            a = d.build_queue(root)
            self.assertEqual(a["coverage"]["research"], {"eligible": 0, "skipped": 1})
            self.assertEqual(a["unique_candidates"], 3)

    def test_fair_bounded_queue(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rows = {f"https://www.federalreserve.gov/econres/feds/{i}.htm":
                    {"title": "Research", "last_seen": TIME} for i in range(60)}
            write_snapshot(root, {"economic-web-crawl.json": {"schema": 1, "status": "ok", "rows": rows}})
            a = d.build_queue(root)
            self.assertEqual(len(a["candidates"]), 40)
            self.assertEqual(a["omitted_from_queue"], 23)
            self.assertEqual(set(x["feed"] for x in a["candidates"][:4]), set(d.FEEDS.values()))

    def test_duplicate_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            item = {"url": "https://www.x5.ru/report.pdf", "title": "Report"}
            write_snapshot(root, {"corporate-discovery.json": {"schema": 1, "rows": {
                "x5": {"status": "ok", "success": TIME, "candidates": [item, item]}}}})
            a = d.build_queue(root)
            self.assertEqual(a["unique_candidates"], 4)
            self.assertEqual(a["coverage"]["corporate_catalog"]["eligible"], 2)


if __name__ == "__main__":
    unittest.main()
