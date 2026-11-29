import json
import threading
import unittest
from unittest.mock import patch
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import chat_gateway as g


def request_body(text="Объясни ВВП"):
    return {"messages": [{"role": "user", "content": text}]}


class ValidationTests(unittest.TestCase):
    def test_fixed_model_and_context(self):
        actual = g.validate(request_body())
        self.assertEqual(actual["model"], g.MODEL)
        self.assertFalse(actual["stream"])
        self.assertEqual(actual["options"]["num_ctx"], 4096)

    def test_invalid_requests(self):
        for body in (None, {}, {"messages": []}, {"messages": [{}]},
                     {**request_body(), "model": "other"},
                     {**request_body(), "max_tokens": True},
                     {**request_body(), "max_tokens": 769},
                     {**request_body(), "temperature": float("nan")},
                     request_body("я" * 8001),
                     {"messages": [{"role": "tool", "content": "x"}]},
                     {"messages": [{"role": "assistant", "content": "x"}]}):
            with self.subTest(body=repr(body)[:80]):
                with self.assertRaises(ValueError):
                    g.validate(body)

    def test_rate_window(self):
        t = [0]
        gate = g.RateGate(2, 60, lambda: t[0])
        self.assertTrue(gate.allow())
        self.assertTrue(gate.allow())
        self.assertFalse(gate.allow())
        t[0] = 60
        self.assertTrue(gate.allow())


class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.rate = patch.object(g, "RATE", g.RateGate())
        self.rate.start()
        self.addCleanup(self.rate.stop)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), g.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def call(self, method="POST", path="/v1/chat", body=None, origin=g.ORIGIN, **headers):
        h = {"Content-Type": "application/json", **headers}
        if origin is not None:
            h["Origin"] = origin
        data = json.dumps(request_body() if body is None else body) if method == "POST" else None
        c = HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        try:
            c.request(method, path, body=data, headers=h)
            r = c.getresponse()
            raw = r.read()
            return r.status, dict(r.getheaders()), json.loads(raw) if raw else None
        finally:
            c.close()

    def test_success_and_no_cache(self):
        expected = {"choices": [{"message": {"role": "assistant", "content": "Ответ"}}]}
        with patch.object(g, "infer", return_value=expected) as mock:
            status, headers, body = self.call()
            self.assertEqual((status, body), (200, expected))
            self.assertEqual(headers["Access-Control-Allow-Origin"], g.ORIGIN)
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertEqual(mock.call_args.args[0]["model"], g.MODEL)

    def test_origin_preflight(self):
        self.assertEqual(self.call("OPTIONS")[0], 204)
        self.assertEqual(self.call("OPTIONS", origin="https://invalid.example")[0], 403)
        with patch.object(g, "infer") as mock:
            for origin in (None, "https://invalid.example"):
                status, headers, _ = self.call(origin=origin)
                self.assertEqual(status, 403)
                self.assertNotIn("Access-Control-Allow-Origin", headers)
            mock.assert_not_called()

    def test_invalid_body_and_path(self):
        with patch.object(g, "infer") as mock:
            self.assertEqual(self.call(body={})[0], 400)
            self.assertEqual(self.call(path="/other")[0], 404)
            self.assertEqual(self.call(body=request_body("x" * g.MAX_BODY))[0], 413)
            mock.assert_not_called()

    def test_model_failure_and_slot_release(self):
        with patch.object(g, "infer", side_effect=RuntimeError("secret upstream detail")):
            status, _, body = self.call()
            self.assertEqual(status, 502)
            self.assertEqual(body, {"error": "model_unavailable"})
        with patch.object(g, "infer", return_value={"choices": []}):
            self.assertEqual(self.call()[0], 200)

    def test_busy_and_rate_limit(self):
        with patch.object(g, "SLOTS", threading.BoundedSemaphore(1)) as slots:
            slots.acquire()
            self.assertEqual(self.call()[0], 503)
        with patch.object(g, "RATE", g.RateGate(0)):
            self.assertEqual(self.call()[0], 429)

    def test_liveness_is_not_readiness(self):
        self.assertEqual(self.call("GET", "/healthz")[2], {"status": "alive"})


if __name__ == "__main__":
    unittest.main()
