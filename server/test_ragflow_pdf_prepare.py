import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
from types import SimpleNamespace

import ragflow_pdf_prepare as p

URL = "https://report.rosatom.ru/go/report.pdf"
RAW = b"%PDF-1.7\nsynthetic"
SHA = hashlib.sha256(RAW).hexdigest()


def meta(**changes):
    return {"schema": "economic-pdf-download-v1", "candidate_id": hashlib.sha256(URL.encode()).hexdigest()[:24],
            "feed": "corporate", "url": URL, "source_id": "report", "title": "Report",
            "publication_date": "2026-01-01", "rights_basis": "Synthetic test permission",
            "approved_download": True, "expected_sha256": SHA, **changes}


def parsed(**changes):
    return {"schema": "economic-docling-v1", "format": "pdf",
            "sections": [{"page": 1, "text": "Выпуск 105"}, {"page": 2, "text": ""}],
            "table_count": 1, "ocr": False, **changes}


class PDFPrepareTests(unittest.TestCase):
    def test_strict_approval(self):
        for changes in ({"approved_download": False}, {"url": "https://example.org/a.pdf"},
                        {"candidate_id": "bad"}, {"source_id": "../a"}, {"publication_date": "2026-02-31"},
                        {"rights_basis": ""}, {"expected_sha256": "bad"}, {"feed": "unknown"}):
            with self.assertRaises(ValueError):
                p.approval(meta(**changes))

    def test_download_metadata(self):
        fetcher = Mock(return_value=SimpleNamespace(requested_url=URL, final_url=URL,
                       media_type="application/pdf", raw=RAW, sha256=SHA))
        self.assertEqual(p.fetch_pdf(meta(), fetcher), (RAW, SHA))
        args, kwargs = fetcher.call_args
        self.assertEqual(args, (URL,))
        self.assertEqual(kwargs["hosts"], ("report.rosatom.ru",))
        self.assertFalse(kwargs["path_check"]("/other.pdf"))
        self.assertEqual(kwargs["max_bytes"], p.MAX_INPUT)

    def test_reject_bad_response(self):
        for changes in ({"media_type": "text/html"}, {"final_url": URL+"?x=1"},
                        {"sha256": "0"*64}, {"raw": b"not PDF"}):
            payload = dict(requested_url=URL, final_url=URL, media_type="application/pdf", raw=RAW, sha256=SHA)
            payload.update(changes)
            with self.assertRaises(ValueError):
                p.fetch_pdf(meta(), Mock(return_value=SimpleNamespace(**payload)))

    def test_pin_before_conversion(self):
        converter = Mock(return_value=parsed())
        for sha in (None, "0"*64):
            with self.assertRaises(ValueError):
                p.make_draft(meta(expected_sha256=sha), RAW, "artifacts", converter)
        converter.assert_not_called()

    def test_page_provenance_no_public_approval(self):
        converter = Mock(return_value=parsed())
        result = p.make_draft(meta(), RAW, "artifacts", converter)
        converter.assert_called_once_with(RAW, "pdf", "artifacts")
        self.assertEqual(result["original_sha256"], SHA)
        self.assertEqual(result["empty_pages"], 1)
        self.assertFalse(result["document"]["approved_public"])
        self.assertIn("[Страница 2]", result["document"]["text"])
        self.assertEqual(result["document"]["text_sha256"],
                         hashlib.sha256(result["document"]["text"].encode()).hexdigest())

    def test_reject_invalid_or_oversized_extraction(self):
        for invalid in (parsed(ocr=True), parsed(sections=[{"page": 2, "text": "x"}]),
                        parsed(sections=[{"page": 1, "text": ""}]),
                        parsed(sections=[{"page": 1, "text": "я"*60000}])):
            with self.assertRaises(ValueError):
                p.make_draft(meta(), RAW, "artifacts", Mock(return_value=invalid))

    def test_no_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "report.pdf"
            p.exclusive_write(path, RAW)
            with self.assertRaises(FileExistsError):
                p.exclusive_write(path, b"other")
            self.assertEqual(path.read_bytes(), RAW)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)


if __name__ == "__main__":
    unittest.main()
