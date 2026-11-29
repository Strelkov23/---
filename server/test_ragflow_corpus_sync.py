import copy
import unittest
from unittest.mock import Mock, call

import ragflow_corpus_sync as s


def entry(sid="rosstat", text="Индекс выпуска 105."):
    return {"source_id": sid, "title": "Проверенный текст", "source_url": "https://example.org/report",
            "publication_date": "2026-01-01", "rights_basis": "Test permission",
            "approved_public": True, "text": text, "text_sha256": s.digest(text.encode())}


def manifest(*rows):
    return {"schema": "economic-public-corpus-v1", "documents": list(rows)}


class CorpusTests(unittest.TestCase):
    def test_hash_version_and_plan(self):
        item = s.prepare(manifest(entry()))[0]
        self.assertEqual(item["version_sha256"], s.digest(item["body"]))
        self.assertIn(b"https://example.org/report", item["body"])
        self.assertEqual(s.run_sync([item])[0]["state"], "planned")
        self.assertEqual(item, s.prepare(manifest(entry()))[0])
        self.assertNotEqual(item["name"], s.prepare(manifest(entry(text="Новая версия")))[0]["name"])

    def test_invalid_manifest(self):
        for changes in ({"approved_public": False}, {"source_id": "../x"}, {"text_sha256": "0"*64},
                        {"source_url": "http://example.org"}, {"source_url": "https://u:p@example.org/"},
                        {"publication_date": "2026-02-31"}, {"rights_basis": ""},
                        {"text": "a\x00b"}, {"text": "я"*100001}):
            with self.subTest(changes=str(changes)[:80]), self.assertRaises(ValueError):
                s.prepare(manifest({**entry(), **changes}))
        for rows in ((entry(), entry()), (entry(), entry("other")), ()):
            with self.assertRaises(ValueError):
                s.prepare(manifest(*rows))

    def test_separate_dataset(self):
        with self.assertRaises(ValueError):
            s.staging_config(9380, "public", "token", ["public"])
        self.assertEqual(s.staging_config(9380, "staging", "token", ["public"])[1], "staging")

    def test_new_and_existing(self):
        item = s.prepare(manifest(entry()))[0]
        c = Mock()
        c.find.return_value = None
        c.upload.return_value = {"id": "doc"}
        self.assertEqual(s.run_sync([item], c, True)[0]["state"], "parse_requested")
        self.assertEqual(c.method_calls, [call.find(item["name"]), call.upload(item),
                                         call.verify_bytes({"id":"doc"}, item), call.parse({"id":"doc"})])
        c.reset_mock()
        row = {"id": "doc", "run": "DONE", "chunk_count": 2}
        c.find.return_value = row
        self.assertEqual(s.run_sync([item], c, True)[0]["state"], "indexed_reported")
        c.upload.assert_not_called()
        c.parse.assert_not_called()
        c.verify_bytes.assert_called_once_with(row, item)

    def test_states_and_hash_error(self):
        item = s.prepare(manifest(entry()))[0]
        for run, state in (("UNSTART", "parse_requested"), ("SCHEDULE", "pending"),
                           ("RUNNING", "pending"), ("FAIL", "needs_review"), ("DONE", "needs_review")):
            c = Mock()
            c.find.return_value = {"id": "doc", "run": run, "chunk_count": 0}
            self.assertEqual(s.run_sync([item], c, True)[0]["state"], state)
            c.upload.assert_not_called()
            self.assertEqual(c.parse.call_count, int(run == "UNSTART"))
        c = Mock()
        c.find.return_value = None
        c.upload.return_value = {"id": "doc"}
        c.verify_bytes.side_effect = ValueError("hash")
        with self.assertRaises(ValueError):
            s.run_sync([item], c, True)
        c.parse.assert_not_called()

    def test_lookup_and_remote_hash(self):
        client = s.Client(9380, "staging", "token")
        client.request = Mock()
        item = s.prepare(manifest(entry()))[0]
        doc = {"name": item["name"], "id": "doc", "knowledgebase_id": "staging"}
        client.request.return_value = {"docs": [doc], "total_datasets": 1}
        self.assertEqual(client.find(item["name"]), doc)
        for payload in ({"docs": [doc], "total_datasets": 2},
                        {"docs": [{**doc, "knowledgebase_id": "other"}], "total_datasets": 1},
                        {"docs": [{**doc, "name": "wrong"}], "total_datasets": 1}):
            client.request.return_value = payload
            with self.assertRaises(ValueError):
                client.find(item["name"])
        client.request.return_value = item["body"]
        client.verify_bytes(doc, item)
        client.request.return_value = b"changed"
        with self.assertRaises(ValueError):
            client.verify_bytes(doc, item)

    def test_upload_and_parse_contract(self):
        client = s.Client(9380, "staging", "token")
        client.request = Mock()
        item = s.prepare(manifest(entry()))[0]
        doc = {"name": item["name"], "id": "doc", "dataset_id": "staging"}
        client.request.return_value = [doc]
        self.assertEqual(client.upload(item), doc)
        args = client.request.call_args.args
        self.assertEqual(args[:2], ("POST", "/documents"))
        self.assertIn(item["body"], args[2])
        self.assertIn(item["name"].encode(), args[2])
        self.assertTrue(args[3].startswith("multipart/form-data; boundary="))
        client.parse(doc)
        self.assertEqual(client.request.call_args.args[:2], ("POST", "/chunks"))

    def test_transport_no_redirect(self):
        c = Mock()
        c.getresponse.return_value.status = 302
        factory = Mock(return_value=c)
        client = s.Client(9380, "staging", "secret", factory=factory)
        with self.assertRaises(ValueError):
            client.request("GET", "/documents")
        factory.assert_called_once_with("127.0.0.1", 9380, timeout=20)
        c.request.assert_called_once()
        c.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
