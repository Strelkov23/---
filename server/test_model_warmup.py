import json
import unittest
from unittest.mock import Mock, patch

import model_warmup as w


class WarmupTests(unittest.TestCase):
    def setUp(self):
        self.model = {"name": w.g.MODEL}
        self.resident = {**self.model, "size": 5000, "size_vram": 4000, "context_length": 8192}
        self.reply = {"model": w.g.MODEL, "done": True, "done_reason": "load"}

    def test_preload_uses_same_profile_and_no_generation(self):
        request = Mock(side_effect=[{"models": [self.model]}, {"models": []},
                                   self.reply, {"models": [self.resident]}])
        with patch.object(w.g, "KEEP_ALIVE_SECONDS", 1800), patch.object(w.g, "CONTEXT_TOKENS", 8192):
            result = w.preload(request)
        self.assertEqual(result["state"], "resident_reported")
        self.assertFalse(result["was_resident"])
        self.assertEqual(result["size_vram"], 4000)
        self.assertEqual(request.call_count, 4)
        args, kwargs = request.call_args_list[2]
        self.assertEqual(args[:2], ("POST", "/api/chat"))
        self.assertEqual(json.loads(args[2]), {"model": w.g.MODEL, "messages": [],
                         "stream": False, "keep_alive": "1800s", "options": {"num_ctx": 8192}})
        self.assertEqual(kwargs["timeout"], 35)

    def test_refresh_existing_lease(self):
        request = Mock(side_effect=[{"models": [self.model]}, {"models": [self.resident]},
                                   self.reply, {"models": [self.resident]}])
        self.assertTrue(w.preload(request)["was_resident"])

    def test_missing_model_never_pulled(self):
        request = Mock(return_value={"models": []})
        self.assertEqual(w.preload(request), {"state": "not_installed"})
        request.assert_called_once_with("GET", "/api/tags")

    def test_zero_lease_rejected_before_network(self):
        request = Mock()
        with patch.object(w.g, "KEEP_ALIVE_SECONDS", 0), self.assertRaises(ValueError):
            w.preload(request)
        request.assert_not_called()

    def test_invalid_load_or_missing_residency(self):
        for reply, models in (({**self.reply, "done": False}, [self.resident]),
                               ({**self.reply, "done_reason": "stop"}, [self.resident]),
                               ({**self.reply, "model": "other"}, [self.resident]),
                               (self.reply, [])):
            request = Mock(side_effect=[{"models": [self.model]}, {"models": []},
                                       reply, {"models": models}])
            with self.assertRaises(ValueError):
                w.preload(request)

    def test_disabled_default_and_bad_switch(self):
        for value, expected in (("0", 0), ("bad", 1)):
            with patch.dict(w.os.environ, {"ECONOMIC_AI_PREWARM_ON_START": value}), patch.object(w, "preload") as preload, patch("builtins.print"):
                self.assertEqual(w.main(), expected)
                preload.assert_not_called()

    def test_transport_no_redirect_retry(self):
        conn = Mock()
        conn.getresponse.return_value.status = 302
        factory = Mock(return_value=conn)
        with self.assertRaises(ValueError):
            w.request_json("GET", "/api/ps", factory=factory)
        factory.assert_called_once_with("127.0.0.1", w.g.PORT, timeout=3)
        conn.request.assert_called_once()
        conn.close.assert_called_once()

    def test_ambiguous_model_refused(self):
        with self.assertRaises(ValueError):
            w.model_entry({"models": [self.model, self.model]}, w.g.MODEL)


if __name__ == "__main__":
    unittest.main()
