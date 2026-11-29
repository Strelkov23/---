"""Small opt-in live inference acceptance probe; no private data or model downloads.
Use only against a server you administer. No automatic retries or load tests.
"""
import argparse
import http.client
import json
import math
import statistics
import sys
import time
from urllib.parse import urlsplit

MAX_REPLY = 131072
MAX_TEXT = 16000
ORIGIN = "https://strelkov23.github.io"
CASES = (
    ("arithmetic", "Вычисли 17 + 25. Ответь только числом.", "number"),
    ("russian", "Как называется рост общего уровня цен? Ответь одним словом.", "word"),
    ("json", 'Верни только JSON-объект с полем "value", равным целому числу 42.', "json"),
    ("economics", "Кратко объясни, почему номинальный ВВП может расти при неизменном реальном выпуске.", "review"),
)


def endpoint(value):
    if not isinstance(value, str) or len(value) > 300 or any(c.isspace() or ord(c) < 33 or c == "\\" for c in value):
        raise ValueError("Invalid endpoint")
    parsed = urlsplit(value)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username is not None or parsed.password is not None or parsed.path != "/v1/chat" or parsed.query or parsed.fragment:
        raise ValueError("Expected HTTPS /v1/chat endpoint")
    if parsed.scheme == "http" and parsed.hostname not in ("127.0.0.1", "::1", "localhost"):
        raise ValueError("Plain HTTP is allowed only on loopback")
    if parsed.port is not None and not 1 <= parsed.port <= 65535:
        raise ValueError("Invalid port")
    return parsed


def quality(text, kind):
    text = text.strip()
    if kind == "number":
        return text == "42"
    if kind == "word":
        return text.casefold() == "инфляция"
    if kind == "json":
        try:
            value = json.loads(text)
            return isinstance(value, dict) and set(value) == {"value"} and type(value["value"]) is int and value["value"] == 42
        except ValueError:
            return False
    if kind == "review":
        return None  # Manual economic review, not a keyword-based accuracy claim.
    raise ValueError("Unknown task")


def consume(response, streaming, started, clock=time.monotonic):
    if response.status != 200:
        raise RuntimeError("HTTP " + str(response.status))
    mime = response.getheader("Content-Type", "").split(";")[0].strip().lower()
    if mime != ("application/x-ndjson" if streaming else "application/json"):
        raise ValueError("Unexpected content type")
    if not streaming:
        raw = response.read(MAX_REPLY + 1)
        if len(raw) > MAX_REPLY:
            raise ValueError("Oversized response")
        choice = json.loads(raw)["choices"][0]
        answer = choice["message"]["content"]
        if not isinstance(answer, str) or not answer.strip() or len(answer) > MAX_TEXT or choice.get("finish_reason") != "stop":
            raise ValueError("Incomplete response")
        return answer, None, clock() - started, 1
    parts, received, chars, first, events = [], 0, 0, None, 0
    while True:
        if clock() - started > 120:
            raise RuntimeError("Probe deadline exceeded")
        line = response.readline(min(32768, MAX_REPLY - received + 1))
        received += len(line)
        if not line or len(line) >= 32768 or received > MAX_REPLY or not line.endswith(b"\n"):
            raise ValueError("Incomplete stream")
        event = json.loads(line.decode("utf-8"))
        if not isinstance(event, dict):
            raise ValueError("Invalid stream event")
        if set(event) == {"delta"} and isinstance(event["delta"], str) and event["delta"]:
            delta = event["delta"]
            chars += len(delta)
            if chars > MAX_TEXT:
                raise ValueError("Oversized text")
            if first is None and delta.strip():
                first = clock() - started
            events += 1
            parts.append(delta)
        elif set(event) == {"done", "finish_reason"} and event["done"] is True and event["finish_reason"] == "stop" and first is not None:
            return "".join(parts), first, clock() - started, events
        else:
            raise ValueError("Incomplete or invalid stream")


def probe(url, case, streaming, timeout=100, clock=time.monotonic, connection_factory=None):
    target = endpoint(url)
    key, question, kind = case
    factory = connection_factory or (http.client.HTTPSConnection if target.scheme == "https" else http.client.HTTPConnection)
    connection = factory(target.hostname, target.port, timeout=timeout)
    started = clock()
    record = {"case": key, "stream": streaming, "transport_ok": False, "quality_ok": None}
    try:
        payload = {"messages": [{"role": "user", "content": question}], "max_tokens": 220, "temperature": 0, "stream": streaming}
        connection.request("POST", target.path, body=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                           headers={"Content-Type": "application/json", "Origin": ORIGIN})
        response = connection.getresponse()
        record["http_status"] = response.status
        record["cors_ok"] = response.getheader("Access-Control-Allow-Origin") == ORIGIN
        if not record["cors_ok"]:
            raise ValueError("Missing or incorrect CORS origin")
        answer, first, elapsed, chunks = consume(response, streaming, started, clock)
        record.update(transport_ok=True, quality_ok=quality(answer, kind), first_text_ms=None if first is None else round(first * 1000),
                      total_ms=round(elapsed * 1000), chunks=chunks, answer=answer[:2000])
    except (OSError, ValueError, TypeError, KeyError, IndexError, UnicodeError, RuntimeError, http.client.HTTPException):
        record.update(total_ms=round((clock()-started)*1000), error="request_or_protocol_failure")
    finally:
        connection.close()
    return record


def summarize(records, first_limit_ms, total_limit_ms):
    passed = all(r["transport_ok"] and r["quality_ok"] is not False for r in records)
    stream_times = [r["first_text_ms"] for r in records if r["transport_ok"] and r["stream"]]
    total_times = [r["total_ms"] for r in records if r["transport_ok"]]
    limits_ok = bool(stream_times) and all(t <= first_limit_ms for t in stream_times) and bool(total_times) and all(t <= total_limit_ms for t in total_times)
    return {"passed": bool(records) and passed and limits_ok, "transport_passed": sum(r["transport_ok"] for r in records),
            "exact_quality_passed": sum(r["quality_ok"] is True for r in records),
            "exact_quality_failed": sum(r["quality_ok"] is False for r in records),
            "manual_review": sum(r["transport_ok"] and r["quality_ok"] is None for r in records),
            "median_first_text_ms": round(statistics.median(stream_times)) if stream_times else None,
            "max_total_ms": max(total_times, default=None), "latency_targets_met": limits_ok,
            "limits_ms": {"first_text": first_limit_ms, "total": total_limit_ms},
            "scope": "Small sequential synthetic sample. Not a load test, uptime guarantee or general quality assessment."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8080/v1/chat")
    parser.add_argument("--first-ms", type=int, default=15000)
    parser.add_argument("--total-ms", type=int, default=60000)
    parser.add_argument("--pause", type=float, default=5.5)
    parser.add_argument("--confirm-owned-server", action="store_true", required=True)
    args = parser.parse_args()
    try:
        endpoint(args.url)
        if not 1 <= args.first_ms <= args.total_ms <= 120000 or not math.isfinite(args.pause) or not 1 <= args.pause <= 60:
            raise ValueError("Invalid acceptance targets")
    except ValueError as exc:
        parser.error(str(exc))
    records = []
    # Four stream tasks, one normal JSON task. No retries on rate limits or failures.
    tasks = [(case, True) for case in CASES] + [(CASES[2], False)]
    for i, (case, stream) in enumerate(tasks):
        if i:
            time.sleep(args.pause)
        records.append(probe(args.url, case, stream))
    result = summarize(records, args.first_ms, args.total_ms)
    print(json.dumps({"summary": result, "cases": records}, ensure_ascii=False, indent=2))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
