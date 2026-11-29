import hashlib
import json
import tempfile
import unittest
from pathlib import Path

import web_snapshots as w


def example():
    text = "Публичный отрывок.\nСведения источника."
    return {"schema": "economic-public-web-snapshots-v1", "pages": [{
        "url": "https://data.example.org/report", "title": "Отчёт",
        "captured_at": "2026-11-29T12:00:00Z", "text": text,
        "text_sha256": hashlib.sha256(text.encode()).hexdigest(),
        "rights_basis": "Synthetic test fixture", "approved_public": True}]}


class SnapshotTests(unittest.TestCase):
    def test_exact_lookup_and_immutable_registry(self):
        manifest = example()
        pages = w.prepare(manifest)
        url = manifest["pages"][0]["url"]
        result = w.lookup({"url": url, "confirm_public_read": True}, pages)
        self.assertEqual(result["scope"], "reviewed_public_snapshot")
        self.assertEqual(result["text"], manifest["pages"][0]["text"])
        result["text"] = "changed"
        self.assertNotEqual(pages[url]["text"], result["text"])
        self.assertIsNone(w.lookup({"url": url + "?x=1", "confirm_public_read": True}, pages))
        with self.assertRaises(TypeError):
            pages[url]["text"] = "changed"

    def test_invalid_urls(self):
        for url in ("http://data.example.org/a", "https://127.0.0.1/a",
                    "https://host.local/a", "https://data.example.org:443/a",
                    "https://user@data.example.org/a", "https://data.example.org/a#x",
                    "https://data.example.org/a b", "https://data.example.org"):
            with self.assertRaises(ValueError):
                w.canonical_url(url)

    def test_review_integrity_and_schema(self):
        for changes in ({"approved_public": False}, {"approved_public": 1},
                        {"text_sha256": "0"*64}, {"text": "x"*24001},
                        {"captured_at": "2026-02-31T12:00:00Z"}, {"rights_basis": ""},
                        {"private": True}):
            data = example()
            data["pages"][0].update(changes)
            with self.assertRaises(ValueError):
                w.prepare(data)
        data = example()
        data["pages"] *= 2
        with self.assertRaises(ValueError):
            w.prepare(data)

    def test_request_shape(self):
        pages = w.prepare(example())
        for data in ({}, {"url": "https://data.example.org/report", "confirm_public_read": 1},
                     {"url": "https://data.example.org/report", "confirm_public_read": True, "path": "/etc/passwd"}):
            with self.assertRaises(ValueError):
                w.lookup(data, pages)

    def test_load_size_duplicate_keys_and_valid(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "manifest.json"
            path.write_text(json.dumps(example()), encoding="utf-8")
            self.assertEqual(len(w.load(path)), 1)
            path.write_bytes(b'{"schema":"x","schema":"y","pages":[]}')
            with self.assertRaises(ValueError):
                w.load(path)
            path.write_bytes(b"x"*(w.MAX_MANIFEST+1))
            with self.assertRaises(ValueError):
                w.load(path)


if __name__ == "__main__":
    unittest.main()
