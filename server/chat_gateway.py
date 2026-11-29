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

ORIGIN = os.getenv("ECONOMIC_AI_ORIGIN", "https://strelkov23.github.io")
MODEL = os.getenv("ECONOMIC_AI_MODEL", "qwen2.5:7b")
PORT = int(os.getenv("ECONOMIC_AI_OLLAMA_PORT", "11434"))
MAX_BODY = 32768
MAX_REPLY = 131072
MAX_MESSAGES = 16
MAX_CONTEXT = 16000
SLOTS = threading.BoundedSemaphore(2)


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


RATE = RateGate()


def validate(payload):
    if not isinstance(payload, dict) or set(payload) - {"messages", "max_tokens", "temperature"}:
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
    if total > MAX_CONTEXT or clean[-1]["role"] != "user":
        raise ValueError("invalid context")
    tokens = payload.get("max_tokens", 420)
    temperature = payload.get("temperature", 0.1)
    if type(tokens) is not int or not 1 <= tokens <= 768:
        raise ValueError("invalid token budget")
    if type(temperature) not in (int, float) or not 0 <= temperature <= 1:
        raise ValueError("invalid temperature")
    return {"model": MODEL, "messages": clean, "stream": False,
            "options": {"num_predict": tokens, "temperature": temperature, "num_ctx": 4096}}


def infer(payload):
    connection = http.client.HTTPConnection("127.0.0.1", PORT, timeout=90)
    try:
        connection.request("POST", "/api/chat", body=json.dumps(payload).encode(),
                           headers={"Content-Type": "application/json"})
        response = connection.getresponse()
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
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.end_headers()
        if raw:
            self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/healthz":
            # Liveness only, not a claim that model inference works.
            self.send_json(200, {"status": "alive"})
        else:
            self.send_json(404, {"error": "not_found"})

    def do_OPTIONS(self):
        if self.path != "/v1/chat" or self.headers.get("Origin") != ORIGIN:
            return self.send_json(403, {"error": "forbidden"})
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Vary", "Origin")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        if self.path != "/v1/chat":
            return self.send_json(404, {"error": "not_found"})
        if self.headers.get("Origin") != ORIGIN:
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
        if not SLOTS.acquire(blocking=False):
            return self.send_json(503, {"error": "busy"})
        try:
            try:
                raw = self.rfile.read(size)
                if len(raw) != size:
                    raise ValueError("incomplete body")
                payload = validate(json.loads(raw))
            except (ValueError, UnicodeError, RecursionError, OSError):
                return self.send_json(400, {"error": "invalid_request"})
            try:
                result = infer(payload)
            except (OSError, ValueError, KeyError, TypeError, RuntimeError, http.client.HTTPException):
                return self.send_json(502, {"error": "model_unavailable"})
            self.send_json(200, result)
        finally:
            SLOTS.release()


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(os.getenv("ECONOMIC_AI_GATEWAY_PORT", "8080"))), Handler).serve_forever()
