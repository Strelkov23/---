import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock

import ragflow_review_manifest as m
from ragflow_pdf_prepare import make_draft
from ragflow_corpus_sync import prepare
from test_ragflow_pdf_prepare import meta, RAW, parsed


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.meta = meta()
        self.draft = make_draft(self.meta, RAW, "artifacts", Mock(return_value=parsed()))
        self.write_files()

    def write_files(self):
        data = {"source.pdf": RAW, "source.approval.json": json.dumps(self.meta).encode(),
                "source.draft.json": json.dumps(self.draft).encode()}
        for name, raw in data.items():
            (self.root / name).write_bytes(raw)
        self.entry = {"draft": "source.draft.json", "draft_sha256": m.sha(data["source.draft.json"]),
                      "original": "source.pdf", "original_sha256": m.sha(RAW),
                      "approval": "source.approval.json", "approval_sha256": m.sha(data["source.approval.json"]),
                      "approved_public": True, "reviewed_pages": True, "reviewed_tables": True,
                      "reviewed_rights_and_date": True}

    def plan(self, *entries):
        return {"schema": "economic-corpus-review-v1", "entries": list(entries or (self.entry,))}

    def test_valid_existing_import_contract(self):
        raw = m.assemble(self.root, self.plan())
        manifest = json.loads(raw)
        self.assertTrue(manifest["documents"][0]["approved_public"])
        self.assertEqual(len(prepare(manifest)), 1)
        self.assertEqual(raw, m.assemble(self.root, self.plan(), manifest))
        self.assertFalse(self.draft["document"]["approved_public"])

    def test_explicit_checks_and_hashes(self):
        for key in ("approved_public", "reviewed_pages", "reviewed_tables", "reviewed_rights_and_date"):
            with self.assertRaises(ValueError):
                m.assemble(self.root, self.plan({**self.entry, key: False}))
        for key in ("draft_sha256", "original_sha256", "approval_sha256"):
            with self.assertRaises(ValueError):
                m.assemble(self.root, self.plan({**self.entry, key: "0"*64}))

    def test_paths_and_modified_file(self):
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan({**self.entry, "draft": "../source.draft.json"}))
        (self.root / "source.pdf").write_bytes(RAW+b"changed")
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan())

    def test_metadata_and_page_sequence(self):
        self.draft["document"]["title"] = "Changed"
        self.write_files()
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan())
        self.draft["document"]["title"] = self.meta["title"]
        self.draft["pages"] = 3
        self.write_files()
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan())

    def test_preserve_other_sources_and_reject_duplicate(self):
        prior = json.loads(m.assemble(self.root, self.plan()))
        old = {**prior["documents"][0], "source_id": "another", "text": "Other source",
               "text_sha256": m.sha(b"Other source")}
        prior["documents"].append(old)
        result = json.loads(m.assemble(self.root, self.plan(), prior))
        self.assertEqual([x["source_id"] for x in result["documents"]], ["another", "report"])
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan(self.entry, self.entry))

    def test_no_date_regression_or_silent_source_change(self):
        prior = json.loads(m.assemble(self.root, self.plan()))
        prior["documents"][0]["publication_date"] = "2026-02-01"
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan(), prior)
        prior["documents"][0]["publication_date"] = self.meta["publication_date"]
        prior["documents"][0]["source_url"] = "https://example.org/report.pdf"
        with self.assertRaises(ValueError):
            m.assemble(self.root, self.plan(), prior)


if __name__ == "__main__":
    unittest.main()
