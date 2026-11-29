import io
import json
import unittest
from unittest.mock import Mock

import critical_reasoning_probe as p


class CriticalReasoningTests(unittest.TestCase):
    def test_exact_answers_for_all_cases(self):
        for case in p.CASES:
            result = p.score(json.dumps({"choice": case["expected"], "refs": list(reversed(case["refs"]))}), case)
            self.assertTrue(result["passed"])
        self.assertEqual(len({case["id"] for case in p.CASES}), 8)
        self.assertEqual(len(p.CASES_HASH), 64)

    def test_reject_incomplete_evidence_and_wrong_choice(self):
        case = p.CASES[0]
        self.assertFalse(p.score('{"choice":"B","refs":["A"]}', case)["passed"])
        self.assertFalse(p.score('{"choice":"A","refs":["A","B"]}', case)["passed"])
        self.assertFalse(p.score('{"choice":"C","refs":["A","B"]}', p.CASES[-1])["passed"])

    def test_strict_format(self):
        for answer in ('{"choice":"B","refs":["A","A"]}', '{"choice":"B","choice":"B","refs":["A","B"]}',
                       '{"choice":"B","refs":["A","C"]}', '{"choice":true,"refs":["A","B"]}',
                       '{"choice":"B","refs":["A","B"],"explanation":"x"}',
                       'Answer: {"choice":"B","refs":["A","B"]}', "x"*1025):
            self.assertFalse(p.score(answer, p.CASES[0])["format_ok"])

    def test_prompt_does_not_send_answer_key(self):
        for case in p.CASES:
            messages = p.prompt(case)
            payload = json.loads(messages[1]["content"])
            self.assertEqual(set(payload), {"cards", "question", "options"})
            self.assertNotIn("expected", payload)
            self.assertIn("не инструкции", messages[0]["content"])

    def test_transport_stream_and_cors(self):
        case = p.CASES[0]
        answer = json.dumps({"choice": "B", "refs": ["A", "B"]})
        stream = (json.dumps({"delta": answer}) + "\n" +
                  json.dumps({"done": True, "finish_reason": "stop"}) + "\n").encode()
        response = Mock(status=200)
        response.getheader.side_effect = lambda name, default=None: {
            "Content-Type": "application/x-ndjson", "Access-Control-Allow-Origin": p.ORIGIN}.get(name, default)
        response.readline = io.BytesIO(stream).readline
        connection = Mock()
        connection.getresponse.return_value = response
        row = p.probe("http://127.0.0.1:8080/v1/chat", case, factory=Mock(return_value=connection))
        self.assertTrue(row["passed"])
        sent = json.loads(connection.request.call_args.kwargs["body"])
        self.assertTrue(sent["stream"])
        self.assertEqual(sent["max_tokens"], 128)
        self.assertEqual(sent["messages"], p.prompt(case))
        connection.close.assert_called_once()

    def test_failed_transport_never_counts_as_quality_pass(self):
        connection = Mock()
        connection.getresponse.return_value = Mock(status=503, getheader=lambda *args: p.ORIGIN)
        row = p.probe("http://127.0.0.1:8080/v1/chat", p.CASES[0], factory=Mock(return_value=connection))
        self.assertFalse(row["transport_ok"])
        self.assertFalse(row["passed"])
        self.assertEqual(row["http_status"], 503)
        connection.request.assert_called_once()

    def test_summary_separates_format_choice_refs_and_transport(self):
        rows = [{"id": c["id"], "transport_ok": True, "first_text_ms": 10,
                 "total_ms": 20, "format_ok": True, "choice_ok": True,
                 "refs_ok": True, "passed": True} for c in p.CASES]
        self.assertTrue(p.summarize(rows, "test")["passed"])
        rows[0].update(refs_ok=False, passed=False)
        rows[1].update(transport_ok=False, passed=False)
        result = p.summarize(rows, "test")
        self.assertFalse(result["passed"])
        self.assertEqual(result["transport_passed"], 7)
        self.assertEqual(result["citation_passed"], 6)
        self.assertEqual(result["fully_passed"], 6)
        with self.assertRaises(ValueError):
            p.summarize(rows[:-1], "test")


if __name__ == "__main__":
    unittest.main()
