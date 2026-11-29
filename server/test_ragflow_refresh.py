import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import ragflow_refresh as r
from test_ragflow_corpus_sync import entry, manifest
from ragflow_corpus_sync import prepare


class RefreshTests(unittest.TestCase):
    def setUp(self):
        self.items = prepare(manifest(entry()))
        self.item = self.items[0]
        self.client = Mock()
        self.client.dataset = "staging"
        self.doc = {"id": "doc", "name": self.item["name"], "dataset_id": "staging",
                    "chunk_count": 1, "run": "DONE"}
        self.chunk = {"id": "c1", "document_id": "doc", "docnm_kwd": self.item["name"],
                      "content": "Индекс выпуска 105.", "available": True}
        self.client.request.return_value = {"doc": self.doc, "chunks": [self.chunk], "total": 1}
        self.report = {k: self.item[k] for k in ("source_id", "text_sha256", "version_sha256", "name")}
        self.report.update(document_id="doc", state="indexed_reported")

    def test_exact_sample_and_provenance(self):
        self.assertEqual(r.audit_chunks(self.client, self.item, "doc"),
                         {"sampled_chunks": 1, "reported_chunks": 1})
        self.client.request.assert_called_once_with("GET", "/documents/doc/chunks?page=1&page_size=3")

    def test_bad_samples(self):
        for chunk in ({**self.chunk, "content": "Индекс выпуска 999."},
                      {**self.chunk, "available": False}, {**self.chunk, "document_id": "other"},
                      {**self.chunk, "docnm_kwd": "wrong"}, {**self.chunk, "content": "   "}):
            self.client.request.return_value = {"doc": self.doc, "chunks": [chunk], "total": 1}
            with self.assertRaises(ValueError):
                r.audit_chunks(self.client, self.item, "doc")
        for doc in ({**self.doc, "dataset_id": "other"}, {**self.doc, "run": "RUNNING"},
                    {**self.doc, "chunk_count": 2}):
            self.client.request.return_value = {"doc": doc, "chunks": [self.chunk], "total": 1}
            with self.assertRaises(ValueError):
                r.audit_chunks(self.client, self.item, "doc")

    def test_bounded_sample(self):
        chunks = [{**self.chunk, "id": "c" + str(i)} for i in range(3)]
        self.client.request.return_value = {"doc": {**self.doc, "chunk_count": 100}, "chunks": chunks, "total": 100}
        self.assertEqual(r.audit_chunks(self.client, self.item, "doc")["sampled_chunks"], 3)
        self.client.request.return_value["chunks"] = chunks[:2]
        with self.assertRaises(ValueError):
            r.audit_chunks(self.client, self.item, "doc")

    def test_preserve_candidate_on_pending_and_bad_sample(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            with patch.object(r, "run_sync", return_value=[self.report]):
                self.assertEqual(r.refresh(self.items, self.client, root)["state"], "sampled_candidate")
                original = (root / "last-sampled.json").read_bytes()
                self.client.request.return_value["chunks"] = [{**self.chunk, "content": "999"}]
                self.assertEqual(r.refresh(self.items, self.client, root)["documents"][0]["state"], "sample_needs_review")
                self.assertEqual((root / "last-sampled.json").read_bytes(), original)
            with patch.object(r, "run_sync", return_value=[{**self.report, "state": "pending"}]):
                self.assertEqual(r.refresh(self.items, self.client, root)["state"], "incomplete")
                self.assertEqual((root / "last-sampled.json").read_bytes(), original)
                self.assertEqual(json.loads((root / "latest-refresh.json").read_bytes())["state"], "incomplete")

    def test_continuity_blocks_removed_and_older_sources(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            with patch.object(r, "run_sync", return_value=[self.report]) as sync:
                r.refresh(self.items, self.client, root)
                prior = r.read_candidate(root / "last-sampled.json")
                for items, dataset in (([], "staging"),
                                       ([{**self.item, "publication_date": "2025-01-01"}], "staging"),
                                       (self.items, "other")):
                    with self.assertRaises(ValueError):
                        r.check_continuity(items, prior, dataset)
                sync.reset_mock()
                with self.assertRaises(ValueError):
                    r.refresh([], self.client, root)
                sync.assert_not_called()

    def test_invalid_prior_not_silently_discarded(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "last-sampled.json"
            path.write_text("{}")
            with self.assertRaises(ValueError):
                r.read_candidate(path)

    def test_atomic_report_rejects_oversize(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "latest-refresh.json"
            r.atomic_json(path, {"ok": True})
            with self.assertRaises(ValueError):
                r.atomic_json(path, {"x": "a" * (r.MAX_STATE + 1)})
            self.assertEqual(json.loads(path.read_bytes()), {"ok": True})
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)


if __name__ == "__main__":
    unittest.main()
