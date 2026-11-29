import io
import json
import unittest
from unittest.mock import Mock

import ragflow_retrieval as r


def row(**overrides):
    return {"dataset_id": "public", "document_id": "doc", "id": "chunk",
            "document_keyword": "Статистика", "content": "Выпуск 42", "similarity": 0.8,
            **overrides}


def data(*rows):
    return {"code": 0, "data": {"chunks": list(rows)}}


def connection(payload, status=200, mime="application/json"):
    c = Mock()
    response = Mock()
    response.status = status
    response.getheader.return_value = mime
    response.read.return_value = json.dumps(payload).encode()
    c.getresponse.return_value = response
    return c


class RetrievalTests(unittest.TestCase):
    def test_scoped_request(self):
        c = connection(data(row()))
        factory = Mock(return_value=c)
        result = r.retrieve("Выпуск", 9380, ["public"], "secret", factory)
        factory.assert_called_once_with("127.0.0.1", 9380, timeout=12)
        args, kwargs = c.request.call_args
        self.assertEqual(args, ("POST", "/api/v1/retrieval"))
        body = json.loads(kwargs["body"])
        self.assertEqual(body["dataset_ids"], ["public"])
        self.assertEqual(body["question"], "Выпуск")
        self.assertFalse(body["include_knowledge_compilation"])
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer secret")
        self.assertEqual(result[0]["excerpt"], "Выпуск 42")
        self.assertEqual(result[0]["source_id"], "R1")
        self.assertNotIn("secret", json.dumps(result))
        c.close.assert_called_once()

    def test_reject_wrong_dataset_and_malformed(self):
        for value in (data(row(dataset_id="private")), data(row(id="")), data(row(similarity=float("nan"))),
                      data(row(content=None)), data(row(document_keyword=" ")), {"code": 102},
                      {"code": False, "data": {"chunks": []}}, data(*[row()] * 7)):
            with self.subTest(value=value), self.assertRaises(ValueError):
                r.normalize(value, ["public"])

    def test_empty_and_duplicate(self):
        self.assertEqual(r.normalize(data(), ["public"]), [])
        self.assertEqual(len(r.normalize(data(row(), row()), ["public"])), 1)

    def test_context_limit_and_no_html_highlight(self):
        rows = [row(id=str(i), content="я" * 2400, highlight="<script>") for i in range(6)]
        result = r.normalize(data(*rows), ["public"])
        self.assertLessEqual(sum(len(x["excerpt"].encode()) for x in result), r.MAX_CONTEXT)
        self.assertTrue(all("highlight" not in x for x in result))

    def test_invalid_config_and_query_no_network(self):
        factory = Mock()
        for question, port, datasets, token in (
                ("", 9380, ["public"], "secret"), ("я" * 1100, 9380, ["public"], "secret"),
                ("x\nheader", 9380, ["public"], "secret"), ("x", 80, ["public"], "secret"),
                ("x", 9380, [], "secret"), ("x", 9380, ["public", "public"], "secret"),
                ("x", 9380, ["public"], "bad\r\nheader")):
            with self.assertRaises(ValueError):
                r.retrieve(question, port, datasets, token, factory)
        factory.assert_not_called()

    def test_no_redirect_retry_or_leaked_error(self):
        for status, mime in ((302, "application/json"), (429, "application/json"), (200, "text/html")):
            c = connection(data(row()), status, mime)
            with self.assertRaises(ValueError):
                r.retrieve("x", 9380, ["public"], "secret", lambda *a, **k: c)
            c.request.assert_called_once()
            c.close.assert_called_once()

    def test_oversized_response(self):
        c = connection(data())
        c.getresponse.return_value.read.return_value = b"x" * (r.MAX_REPLY + 1)
        with self.assertRaises(ValueError):
            r.retrieve("x", 9380, ["public"], "secret", lambda *a, **k: c)
        c.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
