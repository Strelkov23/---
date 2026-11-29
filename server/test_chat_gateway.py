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

    def test_model_host_overload_is_distinct(self):
        for status in (429, 503):
            with self.assertRaises(g.ModelBusy):
                self.events(b"", status=status)
            response = Mock(status=status)
            connection = Mock()
            connection.getresponse.return_value = response
            with patch.object(g.http.client, "HTTPConnection", return_value=connection), self.assertRaises(g.ModelBusy):
                g.infer(g.validate(request_body()))
            connection.close.assert_called_once()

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


class HTTPFixture(unittest.TestCase):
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

class HTTPTests(HTTPFixture):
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

    def test_invalid_request_never_acquires_model_slot(self):
        slots = Mock()
        with patch.object(g, "SLOTS", slots), patch.object(g, "infer") as infer:
            self.assertEqual(self.call(body={})[0], 400)
            slots.acquire.assert_not_called()
            infer.assert_not_called()

    def test_validation_before_model_slot(self):
        with patch.object(g, "SLOTS", threading.BoundedSemaphore(1)) as slots:
            original = g.validate
            def validate_without_slot(payload):
                self.assertTrue(slots.acquire(blocking=False))
                slots.release()
                return original(payload)
            with patch.object(g, "validate", side_effect=validate_without_slot), patch.object(g, "infer", return_value={"choices": []}):
                self.assertEqual(self.call()[0], 200)

    def test_upstream_busy_and_recovery(self):
        for stream in (False, True):
            with patch.object(g, "infer", side_effect=g.ModelBusy("private")), patch.object(g, "infer_stream", side_effect=lambda payload: busy_events()):
                def busy_events():
                    raise g.ModelBusy("private")
                    yield {}
                status, headers, body = self.call(body={**request_body(), "stream": stream})
                self.assertEqual((status, body), (503, {"error": "busy"}))
                self.assertEqual(headers["Access-Control-Allow-Origin"], g.ORIGIN)
        with patch.object(g, "infer", return_value={"choices": []}):
            self.assertEqual(self.call()[0], 200)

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


    def test_knowledge_disabled(self):
        with patch.object(g, "KNOWLEDGE_CONFIG", None), patch.object(g.rag, "retrieve") as retrieve:
            self.assertEqual(self.call(path=g.KNOWLEDGE_PATH)[0], 404)
            self.assertEqual(self.call("OPTIONS", g.KNOWLEDGE_PATH)[0], 403)
            retrieve.assert_not_called()


class KnowledgeHTTPTests(HTTPFixture):
    def setUp(self):
        super().setUp()
        for name, value in (("KNOWLEDGE_CONFIG", (9380, ("public",), "server-secret")),
                            ("KNOWLEDGE_RATE", g.RateGate(12)),
                            ("KNOWLEDGE_SLOTS", threading.BoundedSemaphore(1))):
            patcher = patch.object(g, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_knowledge_disabled(self):
        with patch.object(g, "KNOWLEDGE_CONFIG", None), patch.object(g.rag, "retrieve") as retrieve:
            self.assertEqual(self.search()[0], 404)
            self.assertEqual(self.call("OPTIONS", g.KNOWLEDGE_PATH)[0], 403)
            retrieve.assert_not_called()

    def search(self, body=None, **kwargs):
        return self.call(path=g.KNOWLEDGE_PATH,
                         body={"question": "ВВП", "confirm_public_search": True} if body is None else body,
                         **kwargs)

    def test_knowledge_success_and_no_chat(self):
        source = {"source_id": "R1", "excerpt": "ВВП"}
        with patch.object(g.rag, "retrieve", return_value=[source]) as retrieve, patch.object(g, "infer") as infer:
            status, headers, body = self.search()
            self.assertEqual(status, 200)
            self.assertEqual(body, {"sources": [source], "scope": "public_collection_excerpts"})
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertEqual(headers["Access-Control-Allow-Origin"], g.ORIGIN)
            self.assertNotIn("server-secret", json.dumps(body))
            retrieve.assert_called_once_with("ВВП", 9380, ("public",), "server-secret")
            infer.assert_not_called()
            self.assertEqual(self.call("OPTIONS", g.KNOWLEDGE_PATH)[0], 204)

    def test_knowledge_invalid_and_no_origin(self):
        with patch.object(g.rag, "retrieve") as retrieve:
            for body in ({}, {"question": "x", "confirm_public_search": False},
                         {"question": "x", "confirm_public_search": 1},
                         {"question": "x", "confirm_public_search": True, "dataset_ids": ["private"]},
                         {"question": "x", "confirm_public_search": True, "messages": []},
                         {"question": "я"*1100, "confirm_public_search": True}):
                self.assertEqual(self.search(body=body)[0], 400)
            self.assertEqual(self.search(origin="https://invalid.example")[0], 403)
            self.assertEqual(self.search(origin=None)[0], 403)
            self.assertEqual(self.search(body={"question": "x"*9000, "confirm_public_search": True})[0], 413)
            retrieve.assert_not_called()

    def test_knowledge_limits_and_recovery(self):
        with patch.object(g, "KNOWLEDGE_RATE", g.RateGate(0)):
            self.assertEqual(self.search()[0], 429)
        with patch.object(g, "KNOWLEDGE_SLOTS", threading.BoundedSemaphore(1)) as slots:
            slots.acquire()
            self.assertEqual(self.search()[0], 503)
        with patch.object(g.rag, "retrieve", side_effect=ValueError("private upstream detail")):
            self.assertEqual(self.search()[2], {"error": "knowledge_unavailable"})
        with patch.object(g.rag, "retrieve", return_value=[]):
            self.assertEqual(self.search()[0], 200)

    def test_invalid_knowledge_never_occupies_slot(self):
        slots = Mock()
        with patch.object(g, "KNOWLEDGE_SLOTS", slots), patch.object(g.rag, "retrieve") as retrieve:
            self.assertEqual(self.search(body={})[0], 400)
            slots.acquire.assert_not_called()
            retrieve.assert_not_called()

    def test_knowledge_config(self):
        with patch.dict(g.os.environ, {"ECONOMIC_AI_KNOWLEDGE_ENABLED": "0"}):
            self.assertIsNone(g.knowledge_config())
        with patch.dict(g.os.environ, {"ECONOMIC_AI_KNOWLEDGE_ENABLED": "1",
                                       "ECONOMIC_AI_RAGFLOW_PORT": "9380",
                                       "ECONOMIC_AI_RAGFLOW_DATASETS": "public",
                                       "ECONOMIC_AI_RAGFLOW_TOKEN": "secret"}):
            self.assertEqual(g.knowledge_config(), (9380, ("public",), "secret"))
        with patch.dict(g.os.environ, {"ECONOMIC_AI_KNOWLEDGE_ENABLED": "1",
                                       "ECONOMIC_AI_RAGFLOW_TOKEN": ""}):
            with self.assertRaises(ValueError):
                g.knowledge_config()



class SnapshotHTTPTests(HTTPFixture):
    def test_disabled_default(self):
        with patch.object(g, "SNAPSHOT_CONFIG", None):
            self.assertEqual(self.call(path=g.SNAPSHOT_PATH)[0], 404)
            self.assertEqual(self.call("OPTIONS", g.SNAPSHOT_PATH)[0], 403)

    def test_only_exact_reviewed_snapshot_no_inference(self):
        from test_web_snapshots import example
        manifest = example()
        url = manifest["pages"][0]["url"]
        payload = {"url": url, "confirm_public_read": True}
        with patch.object(g, "SNAPSHOT_CONFIG", g.snapshots.prepare(manifest)), patch.object(g, "SNAPSHOT_RATE", g.RateGate(12)), patch.object(g, "infer") as infer:
            status, headers, body = self.call(path=g.SNAPSHOT_PATH, body=payload)
            self.assertEqual(status, 200)
            self.assertEqual(body["text"], manifest["pages"][0]["text"])
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertEqual(headers["Access-Control-Allow-Origin"], g.ORIGIN)
            self.assertEqual(self.call("OPTIONS", g.SNAPSHOT_PATH)[0], 204)
            self.assertEqual(self.call(path=g.SNAPSHOT_PATH, body={**payload, "url": url+"?different"})[0], 404)
            self.assertEqual(self.call(path=g.SNAPSHOT_PATH, body=payload, origin=None)[0], 403)
            self.assertEqual(self.call(path=g.SNAPSHOT_PATH, body={**payload, "confirm_public_read": False})[0], 400)
            self.assertEqual(self.call(path=g.SNAPSHOT_PATH, body={**payload, "url": "x"*5000})[0], 413)
            infer.assert_not_called()
            with patch.object(g, "SNAPSHOT_RATE", g.RateGate(0)):
                self.assertEqual(self.call(path=g.SNAPSHOT_PATH, body=payload)[0], 429)


if __name__ == "__main__":
    unittest.main()
