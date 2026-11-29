"""Offline tests only; no HTTP requests are made."""
import threading
import unittest

import concurrency_probe as p


def good(first=100, total=500):
    return {"http_status": 200, "cors_ok": True, "transport_ok": True, "quality_ok": True,
            "first_text_ms": first, "total_ms": total}


def reject(status=503, total=50, cors=True):
    return {"http_status": status, "cors_ok": cors, "transport_ok": False, "total_ms": total}


class ConcurrentProbeTests(unittest.TestCase):
    def report(self, rows, workers=2, minimum=1):
        return p.summarize(rows, workers, minimum, 1000, 5000, 300)

    def test_two_successes(self):
        result = self.report([good(), good(200, 700)], minimum=2)
        self.assertTrue(result["passed"])
        self.assertEqual(result["median_first_text_ms"], 150)
        self.assertEqual(result["max_total_ms"], 700)

    def test_expected_fast_rejection(self):
        for status in (429, 503):
            result = self.report([good(), reject(status)])
            self.assertTrue(result["passed"])
            self.assertEqual(result["fast_http_rejections"], 1)
        self.assertFalse(self.report([good(), reject()], minimum=2)["passed"])
        self.assertFalse(self.report([reject(), reject()])["passed"])

    def test_failures_are_not_overload_success(self):
        for row in (reject(502), reject(total=301), reject(cors=False), {"error": "network"},
                    {**good(), "quality_ok": False}, {**good(), "cors_ok": False}):
            with self.subTest(row=row):
                self.assertFalse(self.report([good(), row])["passed"])

    def test_latency_and_count(self):
        self.assertFalse(self.report([good(1001, 2000), good()])["passed"])
        self.assertFalse(self.report([good(100, 5001), good()])["passed"])
        self.assertFalse(self.report([good()])["passed"])

    def test_bounded_validation(self):
        for args in ((1, 1, 1, 2, 1), (5, 1, 1, 2, 1), (2, 3, 1, 2, 1),
                     (2, 1, 3, 2, 1), (2, 1, 1, 2, 3)):
            with self.assertRaises(ValueError):
                p.validate(*args)
        with self.assertRaises(ValueError):
            p.sample("http://127.0.0.1:8080/v1/chat", 5)

    def test_single_burst_no_retries(self):
        barrier = threading.Barrier(3, timeout=2)
        calls = []
        lock = threading.Lock()

        def fake(url, case, streaming):
            with lock:
                calls.append((url, case[0], streaming))
            barrier.wait()
            return good()

        rows, elapsed = p.sample("http://127.0.0.1:8080/v1/chat", 3, fake)
        self.assertEqual(len(calls), 3)
        self.assertEqual({c[1] for c in calls}, {"arithmetic", "russian", "json"})
        self.assertEqual([r["request_index"] for r in rows], [0, 1, 2])
        self.assertGreaterEqual(elapsed, 0)
        self.assertTrue(self.report(rows, 3, 3)["passed"])


if __name__ == "__main__":
    unittest.main()
