"""Self-hosted, bounded chat gateway. Deploy behind a TLS reverse proxy.
No secrets or model weights are sent to the browser. Not a public production
service without edge rate limits, monitoring and a configured model host.
"""
import json
import os
import threading
import time
import http.client
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import ragflow_retrieval as rag
import web_snapshots as snapshots

ORIGIN = os.getenv("ECONOMIC_AI_ORIGIN", "https://strelkov23.github.io")
MODEL = os.getenv("ECONOMIC_AI_MODEL", "qwen2.5:7b")
PORT = int(os.getenv("ECONOMIC_AI_OLLAMA_PORT", "11434"))
MAX_BODY = 32768
MAX_REPLY = 131072
MAX_MESSAGES = 16
MAX_CONTEXT = 16000


def env_int(name, default, low, high):
    raw = os.getenv(name, str(default))
    if not raw.isascii() or not raw.isdigit() or len(raw) > 8:
        raise ValueError(f"Invalid {name}")
    value = int(raw)
    if not low <= value <= high:
        raise ValueError(f"Invalid {name}")
    return value


MAX_CONNECTIONS = env_int("ECONOMIC_AI_MAX_CONNECTIONS", 12, 4, 64)
MAX_INFERENCE = env_int("ECONOMIC_AI_MAX_INFERENCE", 2, 1, 8)
REQUESTS_PER_MINUTE = env_int("ECONOMIC_AI_RATE_LIMIT", 12, 1, 240)
CONTEXT_TOKENS = env_int("ECONOMIC_AI_CONTEXT_TOKENS", 8192, 4096, 32768)
KEEP_ALIVE_SECONDS = env_int("ECONOMIC_AI_KEEP_ALIVE_SECONDS", 300, 0, 3600)
MAX_OUTPUT_TOKENS = env_int("ECONOMIC_AI_MAX_OUTPUT_TOKENS", 768, 128, 768)
# Use the fixed, administrator-selected context capacity. Variable num_ctx can
# trigger runner reallocation and interfere with keeping the model warm.
# A byte-based admission limit is not a tokenizer and cannot prove a fit.
# Reserve space for the output and chat template; retain the absolute byte cap.
PROMPT_BYTE_BUDGET = min(MAX_CONTEXT, max(1024, (CONTEXT_TOKENS - MAX_OUTPUT_TOKENS - 256) * 2))
if MAX_INFERENCE >= MAX_CONNECTIONS:
    raise ValueError("Inference concurrency must be below connection limit")
SLOTS = threading.BoundedSemaphore(MAX_INFERENCE)


class RateGate:
    def __init__(self, limit=12, window=60, clock=time.monotonic):
        self.limit, self.window, self.clock = limit, window, clock
        self.events = deque()
        self.lock = threading.Lock()

    def allow(self):
        with self.lock:
            now = self.clock()
            while self.events and self.events[0] <= now - self.window:
                self.events.popleft()
            if len(self.events) >= self.limit:
                return False
            self.events.append(now)
            return True


RATE = RateGate(REQUESTS_PER_MINUTE)

KNOWLEDGE_PATH = '/v1/knowledge/search'
KNOWLEDGE_MAX_BODY = 8192
KNOWLEDGE_RATE = RateGate(env_int('ECONOMIC_AI_KNOWLEDGE_RATE', 6, 1, 60))
KNOWLEDGE_SLOTS = threading.BoundedSemaphore(1)


def knowledge_config():
    enabled = os.getenv('ECONOMIC_AI_KNOWLEDGE_ENABLED', '0')
    if enabled == '0':
        return None
    if enabled != '1':
        raise ValueError('Invalid knowledge switch')
    return rag.config(env_int('ECONOMIC_AI_RAGFLOW_PORT', 9380, 1024, 65535),
                      os.getenv('ECONOMIC_AI_RAGFLOW_DATASETS', '').split(','),
                      os.getenv('ECONOMIC_AI_RAGFLOW_TOKEN', ''))


KNOWLEDGE_CONFIG = knowledge_config()

SNAPSHOT_PATH = "/v1/web/snapshot"
SNAPSHOT_RATE = RateGate(env_int("ECONOMIC_AI_SNAPSHOT_RATE", 12, 1, 60))


def snapshot_config():
    path = os.getenv("ECONOMIC_AI_SNAPSHOT_MANIFEST", "")
    return snapshots.load(path) if path else None


SNAPSHOT_CONFIG = snapshot_config()


def validate_knowledge(payload):
    if (not isinstance(payload, dict) or set(payload) != {'question', 'confirm_public_search'}
            or payload['confirm_public_search'] is not True):
        raise ValueError('Invalid knowledge request')
    return rag.query_text(payload['question'])


def validate(payload):
    if not isinstance(payload, dict) or set(payload) - {"messages", "max_tokens", "temperature", "stream"}:
        raise ValueError("invalid request")
    messages = payload.get("messages")
    if not isinstance(messages, list) or not 1 <= len(messages) <= MAX_MESSAGES:
        raise ValueError("invalid messages")
    clean = []
    total = 0
    for item in messages:
        if not isinstance(item, dict) or set(item) != {"role", "content"}:
            raise ValueError("invalid message")
        role, content = item["role"], item["content"]
        if role not in ("system", "user", "assistant") or not isinstance(content, str) or not content.strip():
            raise ValueError("invalid message")
        total += len(content.encode("utf-8"))
        clean.append({"role": role, "content": content})
    if total > PROMPT_BYTE_BUDGET or clean[-1]["role"] != "user":
        raise ValueError("invalid context")
    tokens = payload.get("max_tokens", 420)
    temperature = payload.get("temperature", 0.1)
    if type(tokens) is not int or not 1 <= tokens <= 768:
        raise ValueError("invalid token budget")
    tokens = min(tokens, MAX_OUTPUT_TOKENS)
    if type(temperature) not in (int, float) or not 0 <= temperature <= 1:
        raise ValueError("invalid temperature")
    stream = payload.get("stream", False)
    if type(stream) is not bool:
        raise ValueError("invalid stream flag")
    return {"model": MODEL, "messages": clean, "stream": stream,
            "keep_alive": f"{KEEP_ALIVE_SECONDS}s",
            "options": {"num_predict": tokens, "temperature": temperature, "num_ctx": CONTEXT_TOKENS}}


class ModelBusy(RuntimeError):
    """The local model host rejected admission, not a malformed answer."""


def infer(payload):
    connection = http.client.HTTPConnection("127.0.0.1", PORT, timeout=90)
    try:
        connection.request("POST", "/api/chat", body=json.dumps(payload).encode(),
                           headers={"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status in (429, 503):
            raise ModelBusy("model host busy")
        if response.status != 200:
            raise RuntimeError("model unavailable")
        raw = response.read(MAX_REPLY + 1)
        if len(raw) > MAX_REPLY:
            raise RuntimeError("oversized reply")
        result = json.loads(raw)
        answer = result["message"]["content"]
        if not isinstance(answer, str) or not answer.strip() or len(answer) > 16000:
            raise RuntimeError("invalid reply")
        return {"choices": [{"message": {"role": "assistant", "content": answer},
                             "finish_reason": "length" if result.get("done_reason") == "length" else "stop"}]}
    finally:
        connection.close()


def infer_stream(payload):
    """Yield only bounded, validated text events; never relay raw model metadata."""
    connection = http.client.HTTPConnection("127.0.0.1", PORT, timeout=90)
    try:
        connection.request("POST", "/api/chat", body=json.dumps(payload).encode(),
                           headers={"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status in (429, 503):
            raise ModelBusy("model host busy")
        if response.status != 200:
            raise RuntimeError("model unavailable")
        received = characters = 0
        nonempty = False
        deadline = time.monotonic() + 90
        while True:
            if time.monotonic() >= deadline:
                raise RuntimeError("model deadline exceeded")
            raw = response.readline(min(32768, MAX_REPLY - received + 1))
            received += len(raw)
            if not raw or len(raw) >= 32768 or received > MAX_REPLY or not raw.endswith(b"\n"):
                raise RuntimeError("incomplete or oversized model stream")
            event = json.loads(raw)
            if not isinstance(event, dict) or "error" in event or type(event.get("done")) is not bool:
                raise RuntimeError("invalid model stream")
            message = event.get("message", {})
            if not isinstance(message, dict):
                raise RuntimeError("invalid message")
            delta = message.get("content", "")
            if not isinstance(delta, str):
                raise RuntimeError("invalid delta")
            characters += len(delta)
            if characters > 16000:
                raise RuntimeError("oversized model answer")
            if delta:
                # Reject malformed Unicode before the HTTP response is written.
                delta.encode("utf-8")
                nonempty = nonempty or bool(delta.strip())
                yield {"delta": delta}
            if event["done"]:
                if not nonempty:
                    raise RuntimeError("empty model answer")
                yield {"done": True, "finish_reason": "length" if event.get("done_reason") == "length" else "stop"}
                return
    finally:
        connection.close()


def model_present():
    """Check that the configured model is installed, not that it can infer."""
    connection = http.client.HTTPConnection("127.0.0.1", PORT, timeout=3)
    try:
        connection.request("GET", "/api/tags")
        response = connection.getresponse()
        if response.status != 200:
            return False
        raw = response.read(MAX_REPLY + 1)
        if len(raw) > MAX_REPLY:
            return False
        result = json.loads(raw)
        models = result.get("models")
        if not isinstance(models, list):
            return False
        def normalized(name):
            return name if ":" in name.rsplit("/", 1)[-1] else name + ":latest"
        return any(isinstance(item, dict) and isinstance(item.get("name"), str)
                   and normalized(item["name"]) == normalized(MODEL)
                   for item in models)
    except (OSError, ValueError, TypeError, AttributeError, RecursionError, http.client.HTTPException):
        return False
    finally:
        connection.close()


class BoundedHTTPServer(ThreadingHTTPServer):
    """Bound accepted workers as well as inference slots; edge limits still required."""
    daemon_threads = True
    request_queue_size = 16

    def __init__(self, address, handler, max_connections=MAX_CONNECTIONS):
        self.connections = threading.BoundedSemaphore(max_connections)
        super().__init__(address, handler)

    def process_request(self, request, client_address):
        if not self.connections.acquire(blocking=False):
            # No request headers have been parsed; never reflect an unverified Origin.
            try:
                request.settimeout(0.25)
                request.sendall(b"HTTP/1.0 503 Service Unavailable\r\n"
                                b"Content-Length: 0\r\nCache-Control: no-store\r\n"
                                b"Connection: close\r\n\r\n")
            except OSError:
                pass
            finally:
                self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.connections.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.connections.release()

    def handle_error(self, request, client_address):
        # BaseServer's default error output includes the client address.
        pass


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, fmt, *args):
        # Do not log request paths, prompts, IPs or model responses.
        pass

    def send_json(self, status, value):
        raw = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Vary", "Origin")
        if self.headers.get_all("Origin", []) == [ORIGIN]:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.end_headers()
        if raw:
            self.wfile.write(raw)

    def send_stream(self, payload):
        events = infer_stream(payload)
        failures = (OSError, ValueError, KeyError, TypeError, RuntimeError,
                    RecursionError, http.client.HTTPException)
        try:
            try:
                first = next(events)
            except ModelBusy:
                return self.send_json(503, {"error": "busy"})
            except (StopIteration,) + failures:
                return self.send_json(502, {"error": "model_unavailable"})
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
            self.send_header("Cache-Control", "no-store, no-transform")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True

            def write_event(event):
                self.wfile.write(json.dumps(event, ensure_ascii=False).encode("utf-8") + b"\n")
                self.wfile.flush()

            try:
                write_event(first)
                for event in events:
                    write_event(event)
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                return
            except failures:
                try:
                    write_event({"error": "model_unavailable"})
                except OSError:
                    pass
        finally:
            events.close()

    def do_GET(self):
        if self.path == "/healthz":
            # Liveness only, not a claim that model inference works.
            self.send_json(200, {"status": "alive"})
        elif self.path == "/readyz":
            present = model_present()
            self.send_json(200 if present else 503,
                           {"status": "model_present" if present else "model_unavailable"})
        else:
            self.send_json(404, {"error": "not_found"})

    def do_OPTIONS(self):
        allowed = {"/v1/chat"}
        if KNOWLEDGE_CONFIG is not None:
            allowed.add(KNOWLEDGE_PATH)
        if SNAPSHOT_CONFIG is not None:
            allowed.add(SNAPSHOT_PATH)
        if self.path not in allowed or self.headers.get_all("Origin", []) != [ORIGIN]:
            return self.send_json(403, {"error": "forbidden"})
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Vary", "Origin")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        if self.path == SNAPSHOT_PATH and SNAPSHOT_CONFIG is not None:
            return self.do_snapshot()
        if self.path == KNOWLEDGE_PATH and KNOWLEDGE_CONFIG is not None:
            return self.do_knowledge()
        if self.path != "/v1/chat":
            return self.send_json(404, {"error": "not_found"})
        if self.headers.get_all("Origin", []) != [ORIGIN]:
            return self.send_json(403, {"error": "forbidden"})
        if self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "unsupported_request"})
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
            return self.send_json(400, {"error": "invalid_length"})
        if len(lengths[0]) > 8:
            return self.send_json(413, {"error": "request_too_large"})
        size = int(lengths[0])
        if size < 1 or size > MAX_BODY:
            return self.send_json(413, {"error": "request_too_large"})
        if not RATE.allow():
            return self.send_json(429, {"error": "rate_limited"})
        # Slow or invalid request bodies must not occupy a scarce model slot.
        # The connection and request-rate bounds still apply during parsing.
        try:
            raw = self.rfile.read(size)
            if len(raw) != size:
                raise ValueError("incomplete body")
            payload = validate(json.loads(raw))
        except (ValueError, UnicodeError, RecursionError, OSError):
            return self.send_json(400, {"error": "invalid_request"})
        if not SLOTS.acquire(blocking=False):
            return self.send_json(503, {"error": "busy"})
        try:
            if payload["stream"]:
                return self.send_stream(payload)
            try:
                result = infer(payload)
            except ModelBusy:
                return self.send_json(503, {"error": "busy"})
            except (OSError, ValueError, KeyError, TypeError, RuntimeError, http.client.HTTPException):
                return self.send_json(502, {"error": "model_unavailable"})
            self.send_json(200, result)
        finally:
            SLOTS.release()


    def do_snapshot(self):
        if self.headers.get_all("Origin", []) != [ORIGIN]:
            return self.send_json(403, {"error": "forbidden"})
        if self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "unsupported_request"})
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
            return self.send_json(400, {"error": "invalid_length"})
        if len(lengths[0]) > 8 or not 1 <= int(lengths[0]) <= 4096:
            return self.send_json(413, {"error": "request_too_large"})
        if not SNAPSHOT_RATE.allow():
            return self.send_json(429, {"error": "rate_limited"})
        try:
            size = int(lengths[0])
            raw = self.rfile.read(size)
            if len(raw) != size:
                raise ValueError("incomplete body")
            result = snapshots.lookup(json.loads(raw, object_pairs_hook=snapshots.unique_object), SNAPSHOT_CONFIG)
        except (ValueError, UnicodeError, RecursionError, OSError):
            return self.send_json(400, {"error": "invalid_request"})
        if result is None:
            return self.send_json(404, {"error": "snapshot_not_available"})
        return self.send_json(200, result)

    def do_knowledge(self):
        if self.headers.get_all("Origin", []) != [ORIGIN]:
            return self.send_json(403, {"error": "forbidden"})
        if self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "unsupported_request"})
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
            return self.send_json(400, {"error": "invalid_length"})
        if len(lengths[0]) > 8:
            return self.send_json(413, {"error": "request_too_large"})
        size = int(lengths[0])
        if not 1 <= size <= KNOWLEDGE_MAX_BODY:
            return self.send_json(413, {"error": "request_too_large"})
        if not KNOWLEDGE_RATE.allow():
            return self.send_json(429, {"error": "rate_limited"})
        # Slow or invalid request bodies must not occupy a scarce model slot.
        # The connection and request-rate bounds still apply during parsing.
        try:
            raw = self.rfile.read(size)
            if len(raw) != size:
                raise ValueError("incomplete body")
            question = validate_knowledge(json.loads(raw))
        except (ValueError, UnicodeError, RecursionError, OSError):
            return self.send_json(400, {"error": "invalid_request"})
        if not KNOWLEDGE_SLOTS.acquire(blocking=False):
            return self.send_json(503, {"error": "busy"})
        try:
            try:
                port, datasets, token = KNOWLEDGE_CONFIG
                sources = rag.retrieve(question, port, datasets, token)
            except (OSError, ValueError, TypeError, RecursionError, http.client.HTTPException):
                return self.send_json(502, {"error": "knowledge_unavailable"})
            return self.send_json(200, {"sources": sources, "scope": "public_collection_excerpts"})
        finally:
            KNOWLEDGE_SLOTS.release()


if __name__ == "__main__":
    BoundedHTTPServer(("127.0.0.1", env_int("ECONOMIC_AI_GATEWAY_PORT", 8080, 1024, 65535)), Handler).serve_forever()
