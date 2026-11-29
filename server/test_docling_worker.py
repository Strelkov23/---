import io
import unittest
import zipfile
from unittest.mock import Mock
import docling_worker as d


def docx(extra=()):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<document/>")
        for name, value in extra:
            archive.writestr(name, value)
    return buf.getvalue()


class DoclingWorkerTests(unittest.TestCase):
    def test_input_guard(self):
        d.validate_input(b"%PDF-1.7\n", "pdf")
        d.validate_input(docx(), "docx")
        for data, kind in ((b"not pdf", "pdf"), (b"%PDF-1.7", "html"),
                           (b"%PDF-" + b"x"*d.MAX_INPUT, "pdf"),
                           (docx([("../secret", "x")]), "docx"),
                           (docx([("word/vbaProject.bin", "x")]), "docx"),
                           (docx([("word/a.xml", "<!DOCTYPE a><a/>")]), "docx"),
                           (docx([("word/_rels/document.xml.rels", '<Relationships><Relationship TargetMode="External"/></Relationships>')]), "docx")):
            with self.subTest(kind=kind, size=len(data)), self.assertRaises(ValueError):
                d.validate_input(data, kind)

    def test_pdf_page_mapping(self):
        model = Mock()
        model.pages = {1: object(), 2: object()}
        model.tables = [object()]
        model.export_to_text.side_effect = [" ВВП\r\n105 ", "A | B\n1 | 2"]
        result = d.package_document(model, "pdf")
        self.assertEqual(result["sections"], [{"page": 1, "text": "ВВП\n105"},
                                              {"page": 2, "text": "A | B\n1 | 2"}])
        self.assertEqual(result["table_count"], 1)
        self.assertFalse(result["ocr"])
        self.assertEqual(d.encode_result(result).decode().count("ВВП"), 1)

    def test_docx_no_fake_page(self):
        model = Mock()
        model.tables = []
        model.export_to_text.return_value = "Заголовок\nТекст"
        result = d.package_document(model, "docx")
        self.assertEqual(result["sections"], [{"page": None, "text": "Заголовок\nТекст"}])

    def test_reject_incomplete_or_oversize(self):
        model = Mock()
        model.pages = {2: object()}
        model.tables = []
        with self.assertRaises(ValueError):
            d.package_document(model, "pdf")
        model.pages = {1: object()}
        model.export_to_text.return_value = ""
        with self.assertRaises(ValueError):
            d.package_document(model, "pdf")
        model.export_to_text.return_value = "😀" * (d.MAX_TEXT // 2 + 1)
        with self.assertRaises(ValueError):
            d.package_document(model, "pdf")
        with self.assertRaises(ValueError):
            d.encode_result({"text": "x" * d.MAX_OUTPUT})


if __name__ == "__main__":
    unittest.main()
