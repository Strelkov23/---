import json
import io
import threading
import unittest
from unittest.mock import patch, Mock
from http.client import HTTPConnection
import chat_gateway as g


def request_body(text="Объясни ВВП"):
    return {"messages": [{"role": "user", "content": text}]}


class ValidationTests(unittest.TestCase):
    def test_fixed_model_and_context(self):
        actual = g.validate(request_body())
        self.assertEqual(actual["model"], g.MODEL)
        self.assertFalse(actual["stream"])
        self.assertEqual(actual["options"]["num_ctx"], g.CONTEXT_TOKENS)
        self.assertEqual(actual["keep_alive"], f"{g.KEEP_ALIVE_SECONDS}s")

    def test_resource_profiles_are_admin_controlled(self):
        with patch.object(g, "MAX_OUTPUT_TOKENS", 256), patch.object(g, "CONTEXT_TOKENS", 8192), patch.object(g, "KEEP_ALIVE_SECONDS", 600):
            actual = g.validate({**request_body(), "max_tokens": 768})
            self.assertEqual(actual["options"]["num_predict"], 256)
            self.assertEqual(actual["options"]["num_ctx"], 8192)
            self.assertEqual(actual["keep_alive"], "600s")
        for extra in ({"keep_alive": "1h"}, {"options": {"num_ctx": 32768}}):
            with self.assertRaises(ValueError):
                g.validate({**request_body(), **extra})

    def test_profile_byte_budget(self):
        with patch.object(g, "PROMPT_BYTE_BUDGET", 100):
            self.assertEqual(g.validate(request_body("я"*50))["messages"][0]["content"], "я"*50)
            with self.assertRaises(ValueError):
                g.validate(request_body("я"*51))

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

    def test_stream_flag(self):
        self.assertTrue(g.validate({**request_body(), "stream": True})["stream"])
        for value in (1, "true", None):
            with self.assertRaises(ValueError):
                g.validate({**request_body(), "stream": value})

    def test_rate_window(self):
        t = [0]
        gate = g.RateGate(2, 60, lambda: t[0])
        self.assertTrue(gate.allow())
        self.assertTrue(gate.allow())
        self.assertFalse(gate.allow())
        t[0] = 60
        self.assertTrue(gate.allow())


class ModelStreamTests(unittest.TestCase):
    def events(self, raw, status=200):
        response = io.BytesIO(raw)
        response.status = status
        connection = Mock()
        connection.getresponse.return_value = response
        with patch.object(g.http.client, "HTTPConnection", return_value=connection):
            try:
                return list(g.infer_stream(g.validate({**request_body(), "stream": True})))
            finally:
                connection.close.assert_called_once()

    def test_filtered_events_and_token_limit(self):
        raw = (b'{"message":{"content":"Hello","thinking":"private"},"done":false}\n'
               b'{"message":{"content":""},"done":true,"done_reason":"length"}\n')
        self.assertEqual(self.events(raw), [{"delta": "Hello"},
                          {"done": True, "finish_reason": "length"}])

    def test_rejects_malformed_and_unfinished_streams(self):
        for raw in (b"", b"bad\n", b'{"done":true}\n',
                    b'{"done":false,"message":{"content":"partial"}}\n',
                    b'{"done":false,"message":{"content":7}}\n',
                    b'{"error":"private","done":false}\n',
                    b"x" * 32768):
            with self.subTest(raw=raw[:50]), self.assertRaises((ValueError, RuntimeError)):
                self.events(raw)
        with self.assertRaises(RuntimeError):
            self.events(b"", status=500)


class ReadinessTests(unittest.TestCase):
    def test_exact_model_presence(self):
        for models, expected in (([{"name": g.MODEL}], True), ([], False),
                                 ([{"name": "unrelated:latest"}], False)):
            response = io.BytesIO(json.dumps({"models": models}).encode())
            response.status = 200
            connection = Mock()
            connection.getresponse.return_value = response
            with patch.object(g.http.client, "HTTPConnection", return_value=connection):
                self.assertEqual(g.model_present(), expected)
                connection.request.assert_called_once_with("GET", "/api/tags")
                connection.close.assert_called_once()

    def test_model_probe_failure(self):
        for raw in (b"invalid", b"[]", b'{"models":null}', b"x" * (g.MAX_REPLY + 1)):
            response = io.BytesIO(raw)
            response.status = 200
            connection = Mock()
            connection.getresponse.return_value = response
            with patch.object(g.http.client, "HTTPConnection", return_value=connection):
                self.assertFalse(g.model_present())
                connection.close.assert_called_once()

    def test_configuration_limits(self):
        with patch.dict(g.os.environ, {"TEST_LIMIT": "9"}):
            self.assertEqual(g.env_int("TEST_LIMIT", 4, 1, 10), 9)
        for value in ("0", "11", "-1", "x", "١"):
            with patch.dict(g.os.environ, {"TEST_LIMIT": value}):
                with self.assertRaises(ValueError):
                    g.env_int("TEST_LIMIT", 4, 1, 10)


class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.rate = patch.object(g, "RATE", g.RateGate())
        self.rate.start()
        self.addCleanup(self.rate.stop)
        self.server = g.BoundedHTTPServer(("127.0.0.1", 0), g.Handler, max_connections=4)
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
            return r.status, dict(r.getheaders()), (list(map(json.loads, raw.splitlines())) if r.getheader("Content-Type", "").startswith("application/x-ndjson") else json.loads(raw)) if raw else None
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

    def test_stream_success(self):
        def events(payload):
            self.assertTrue(payload["stream"])
            yield {"delta": "Первый "}
            yield {"delta": "ответ"}
            yield {"done": True, "finish_reason": "stop"}
        with patch.object(g, "infer_stream", side_effect=events):
            status, headers, body = self.call(body={**request_body(), "stream": True})
        self.assertEqual(status, 200)
        self.assertEqual(headers["X-Accel-Buffering"], "no")
        self.assertEqual(headers["Access-Control-Allow-Origin"], g.ORIGIN)
        self.assertEqual(body, [{"delta": "Первый "}, {"delta": "ответ"},
                                {"done": True, "finish_reason": "stop"}])

    def test_stream_failure_before_and_after_first_event(self):
        def fail_early(payload):
            raise RuntimeError("PRIVATE upstream")
            yield {}
        def fail_late(payload):
            yield {"delta": "Часть"}
            raise RuntimeError("PRIVATE upstream")
        with patch.object(g, "infer_stream", side_effect=fail_early):
            self.assertEqual(self.call(body={**request_body(), "stream": True})[0], 502)
        with patch.object(g, "infer_stream", side_effect=fail_late):
            status, _, body = self.call(body={**request_body(), "stream": True})
            self.assertEqual(status, 200)
            self.assertEqual(body, [{"delta": "Часть"}, {"error": "model_unavailable"}])
        with patch.object(g, "infer", return_value={"choices": []}):
            self.assertEqual(self.call()[0], 200)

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

    def test_readiness_does_not_run_inference(self):
        with patch.object(g, "model_present", return_value=False), patch.object(g, "infer") as infer:
            self.assertEqual(self.call("GET", "/readyz")[0], 503)
            self.assertEqual(self.call("GET", "/healthz")[0], 200)
            infer.assert_not_called()
        with patch.object(g, "model_present", return_value=True):
            self.assertEqual(self.call("GET", "/readyz")[2], {"status": "model_present"})

    def test_connection_limit_and_recovery(self):
        for _ in range(4):
            self.assertTrue(self.server.connections.acquire(blocking=False))
        try:
            status, headers, body = self.call("GET", "/healthz")
            self.assertEqual(status, 503)
            self.assertIsNone(body)
            self.assertNotIn("Access-Control-Allow-Origin", headers)
        finally:
            for _ in range(4):
                self.server.connections.release()
        self.assertEqual(self.call("GET", "/healthz")[0], 200)



if __name__ == "__main__":
    unittest.main()
