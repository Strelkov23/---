import io
import json
import unittest
from unittest.mock import Mock
import acceptance_probe as p


class Response(io.BytesIO):
    def __init__(self, value, mime="application/x-ndjson", status=200, origin=p.ORIGIN):
        super().__init__(value)
        self.mime, self.status, self.origin = mime, status, origin

    def getheader(self, name, default=None):
        return {"Content-Type": self.mime, "Access-Control-Allow-Origin": self.origin}.get(name, default)


def stream(*events):
    return b"".join(json.dumps(e, ensure_ascii=False).encode("utf-8") + b"\n" for e in events)


class AcceptanceTests(unittest.TestCase):
    def test_endpoint(self):
        for url in ("http://127.0.0.1:8080/v1/chat", "https://example.org/v1/chat"):
            self.assertEqual(p.endpoint(url).path, "/v1/chat")
        for url in ("http://example.org/v1/chat", "https://u:p@example.org/v1/chat",
                    "https://example.org/v1/chat?q=x", "https://example.org/v1/chat#x",
                    "https://example.org/other", "https://example.org:99999/v1/chat"):
            with self.assertRaises(ValueError):
                p.endpoint(url)

    def test_exact_quality(self):
        self.assertTrue(p.quality("42\n", "number"))
        self.assertFalse(p.quality("42 руб.", "number"))
        self.assertTrue(p.quality("Инфляция", "word"))
        self.assertTrue(p.quality('{"value":42}', "json"))
        self.assertFalse(p.quality('{"value":42.0}', "json"))
        self.assertFalse(p.quality('{"value":42,"other":0}', "json"))
        self.assertIsNone(p.quality("Номинальный ВВП", "review"))

    def test_stream_timing(self):
        response = Response(stream({"delta": " "}, {"delta": "42"}, {"done": True, "finish_reason": "stop"}))
        ticks = iter([1., 2., 3., 4., 5.])
        answer, first, total, chunks = p.consume(response, True, 0., lambda: next(ticks))
        self.assertEqual(answer, " 42")
        self.assertEqual(first, 3.)
        self.assertEqual(total, 5.)
        self.assertEqual(chunks, 2)

    def test_invalid_stream(self):
        for value in (b"", stream({"delta": "partial"}),
                      stream({"delta": "42"}, {"done": True, "finish_reason": "length"}),
                      stream({"error": "model_unavailable"}), stream({"done": True, "finish_reason": "stop"}),
                      b"x" * 32768):
            with self.subTest(value=value[:50]), self.assertRaises(ValueError):
                p.consume(Response(value), True, 0., lambda: 1.)

    def test_json_response(self):
        value = {"choices": [{"message": {"content": "42"}, "finish_reason": "stop"}]}
        answer, first, total, chunks = p.consume(Response(json.dumps(value).encode(), "application/json"), False, 0., lambda: 2.)
        self.assertEqual((answer, first, total, chunks), ("42", None, 2., 1))

    def test_probe_no_redirect_or_retry(self):
        connection = Mock()
        connection.getresponse.return_value = Response(b"", status=302)
        result = p.probe("https://example.org/v1/chat", p.CASES[0], True,
                         connection_factory=lambda *a, **k: connection)
        self.assertFalse(result["transport_ok"])
        self.assertEqual(result["http_status"], 302)
        connection.request.assert_called_once()
        connection.close.assert_called_once()

    def test_cors_is_required(self):
        connection = Mock()
        connection.getresponse.return_value = Response(stream({"delta": "42"}, {"done": True, "finish_reason": "stop"}), origin=None)
        result = p.probe("https://example.org/v1/chat", p.CASES[0], True,
                         connection_factory=lambda *a, **k: connection)
        self.assertFalse(result["transport_ok"])

    def test_summary(self):
        good = {"transport_ok": True, "quality_ok": True, "stream": True, "first_text_ms": 100, "total_ms": 500}
        review = {**good, "quality_ok": None}
        result = p.summarize([good, review], 1000, 1000)
        self.assertTrue(result["passed"])
        self.assertEqual(result["manual_review"], 1)
        self.assertFalse(p.summarize([good], 50, 1000)["passed"])
        self.assertFalse(p.summarize([{**good, "quality_ok": False}], 1000, 1000)["passed"])
        self.assertFalse(p.summarize([], 1000, 1000)["passed"])


if __name__ == "__main__":
    unittest.main()
