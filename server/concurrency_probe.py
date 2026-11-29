"""One explicitly authorized, bounded simultaneous inference sample.

Use only on an owned test deployment, not during public traffic. No retries,
loops, private data, or model downloads. Not a capacity or stress test.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import statistics
import sys
import threading
import time

from acceptance_probe import CASES, endpoint, probe


def validate(workers, min_success, first_ms, total_ms, reject_ms):
    if not 2 <= workers <= 4 or not 1 <= min_success <= workers:
        raise ValueError("Expected 2–4 requests and a valid minimum success count")
    if not 1 <= first_ms <= total_ms <= 120000 or not 1 <= reject_ms <= total_ms:
        raise ValueError("Invalid latency targets")


def sample(url, workers, request=probe):
    endpoint(url)
    if not 2 <= workers <= 4:
        raise ValueError("Expected 2–4 requests")
    gate = threading.Barrier(workers, timeout=5)

    def one(index):
        try:
            gate.wait()
        except threading.BrokenBarrierError:
            return {"case": index, "transport_ok": False, "error": "barrier_failed"}
        # All prompts are synthetic and exact-answer tasks.
        row = request(url, CASES[index % 3], True)
        return {**row, "request_index": index}

    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        rows = list(pool.map(one, range(workers)))
    return rows, round((time.monotonic() - started) * 1000)


def summarize(rows, workers, min_success, first_ms, total_ms, reject_ms):
    validate(workers, min_success, first_ms, total_ms, reject_ms)
    good, rejected, failures = [], [], []
    for row in rows:
        first = row.get("first_text_ms")
        total = row.get("total_ms")
        if (row.get("http_status") == 200 and row.get("cors_ok") is True
                and row.get("transport_ok") is True and row.get("quality_ok") is True
                and isinstance(first, int) and isinstance(total, int)
                and 0 <= first <= total):
            good.append(row)
        elif (row.get("http_status") in (429, 503)
              and row.get("cors_ok") is True and not row.get("transport_ok")
              and isinstance(total, int) and 0 <= total <= reject_ms):
            # A status code alone does not identify which layer rejected the request.
            rejected.append(row)
        else:
            failures.append(row)
    first_times = [r["first_text_ms"] for r in good]
    total_times = [r["total_ms"] for r in good]
    targets_met = bool(good) and max(first_times) <= first_ms and max(total_times) <= total_ms
    return {
        "passed": len(rows) == workers and len(good) >= min_success and not failures and targets_met,
        "requests": len(rows), "exact_success": len(good),
        "fast_http_rejections": len(rejected), "unexpected_failures": len(failures),
        "median_first_text_ms": round(statistics.median(first_times)) if good else None,
        "max_first_text_ms": max(first_times, default=None),
        "max_total_ms": max(total_times, default=None),
        "max_rejection_ms": max((r["total_ms"] for r in rejected), default=None),
        "latency_targets_met": targets_met,
        "targets": {"minimum_success": min_success, "first_ms": first_ms, "total_ms": total_ms, "reject_ms": reject_ms},
        "scope": "Single small concurrent sample; not proof of capacity, availability, or rejection cause."
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8080/v1/chat")
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--min-success", type=int, default=2)
    parser.add_argument("--first-ms", type=int, default=15000)
    parser.add_argument("--total-ms", type=int, default=60000)
    parser.add_argument("--reject-ms", type=int, default=3000)
    parser.add_argument("--confirm-owned-server", action="store_true", required=True)
    args = parser.parse_args()
    try:
        endpoint(args.url)
        validate(args.workers, args.min_success, args.first_ms, args.total_ms, args.reject_ms)
    except ValueError as exc:
        parser.error(str(exc))
    rows, wall = sample(args.url, args.workers)
    result = summarize(rows, args.workers, args.min_success, args.first_ms, args.total_ms, args.reject_ms)
    print(json.dumps({"summary": result, "wall_ms": wall, "cases": rows}, ensure_ascii=False, indent=2))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
