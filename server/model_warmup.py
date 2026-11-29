"""Optional, bounded startup preload of an already-installed local Ollama model."""
import http.client
import json
import os
import sys
import time

import chat_gateway as g


def normalized(name):
    if not isinstance(name, str) or not name:
        return None
    return name if ":" in name.rsplit("/", 1)[-1] else name + ":latest"


def request_json(method, path, body=None, timeout=3, factory=http.client.HTTPConnection):
    conn = factory("127.0.0.1", g.PORT, timeout=timeout)
    try:
        conn.request(method, path, body=body, headers={"Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError("Ollama unavailable")
        raw = response.read(g.MAX_REPLY + 1)
        if not raw or len(raw) > g.MAX_REPLY:
            raise ValueError("Invalid response size")
        result = json.loads(raw)
        if not isinstance(result, dict):
            raise ValueError("Invalid response")
        return result
    finally:
        conn.close()


def model_entry(result, model):
    rows = result.get("models")
    if not isinstance(rows, list) or len(rows) > 1024:
        raise ValueError("Invalid model list")
    matches = [row for row in rows if isinstance(row, dict)
               and normalized(row.get("name")) == normalized(model)]
    if len(matches) > 1:
        raise ValueError("Ambiguous model")
    return matches[0] if matches else None


def preload(request=request_json, clock=time.monotonic):
    if g.KEEP_ALIVE_SECONDS <= 0:
        raise ValueError("Preload needs positive keep-alive")
    started = clock()
    # Do not pull a missing model or substitute another model.
    if not model_entry(request("GET", "/api/tags"), g.MODEL):
        return {"state": "not_installed"}
    resident = model_entry(request("GET", "/api/ps"), g.MODEL)
    # Refresh the residency lease even if already loaded, using exactly the
    # inference context profile. Empty messages request loading, not generation.
    payload = {"model": g.MODEL, "messages": [], "stream": False,
               "keep_alive": f"{g.KEEP_ALIVE_SECONDS}s",
               "options": {"num_ctx": g.CONTEXT_TOKENS}}
    reply = request("POST", "/api/chat", json.dumps(payload).encode(), timeout=35)
    if (reply.get("done") is not True or reply.get("done_reason") != "load"
            or normalized(reply.get("model")) != normalized(g.MODEL)):
        raise ValueError("Unexpected preload result")
    loaded = model_entry(request("GET", "/api/ps"), g.MODEL)
    if not loaded:
        raise ValueError("Model not reported resident")
    result = {"state": "resident_reported", "was_resident": resident is not None,
              "elapsed_ms": max(0, round((clock() - started) * 1000)),
              "keep_alive_seconds": g.KEEP_ALIVE_SECONDS,
              "requested_context_tokens": g.CONTEXT_TOKENS}
    # These are Ollama-reported allocation values, not total system usage.
    for field in ("size", "size_vram", "context_length"):
        value = loaded.get(field)
        if type(value) is int and 0 <= value <= 2**53 - 1:
            result[field] = value
    return result


def main():
    enabled = os.getenv("ECONOMIC_AI_PREWARM_ON_START", "0")
    if enabled == "0":
        print(json.dumps({"state": "disabled"}))
        return 0
    if enabled != "1":
        print(json.dumps({"state": "invalid_configuration"}))
        return 1
    try:
        result = preload()
    except (OSError, ValueError, TypeError, RecursionError, http.client.HTTPException):
        # No model payloads, prompts, addresses or credentials in logs.
        result = {"state": "prewarm_failed"}
    print(json.dumps(result))
    return 0 if result["state"] == "resident_reported" else 1


if __name__ == "__main__":
    sys.exit(main())
