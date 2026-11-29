import unittest

from resource_profile import plan


class ProfileTests(unittest.TestCase):
    def test_matching_capacity_and_context(self):
        p = plan(2, 8192, 768, 300, 11434, 12, 12, 4)
        self.assertIn("ECONOMIC_AI_MAX_INFERENCE=2", p["gateway_env_fragment"])
        self.assertIn('Environment="OLLAMA_NUM_PARALLEL=2"', p["ollama_systemd_dropin"])
        self.assertIn('Environment="OLLAMA_CONTEXT_LENGTH=8192"', p["ollama_systemd_dropin"])
        self.assertEqual(p["parallel_context_tokens"], 16384)
        self.assertEqual(p["prompt_byte_budget"], 14336)

    def test_isolated_host_no_quantization_reduction(self):
        p = plan(1, 4096, 768, 300, 12345, 4, 12, 1)
        for setting in ('OLLAMA_HOST=127.0.0.1:12345', 'OLLAMA_NO_CLOUD=1',
                        'OLLAMA_MAX_LOADED_MODELS=1', 'OLLAMA_KV_CACHE_TYPE=f16'):
            self.assertIn(setting, p["ollama_systemd_dropin"])
        self.assertIn("ECONOMIC_AI_OLLAMA_PORT=12345", p["gateway_env_fragment"])

    def test_invalid_bounds_and_no_headroom(self):
        for args in ((True,8192,768,300,11434,12,12,4),
                     (4,8192,768,300,11434,4,12,4),
                     (1,8192,768,300,11434,4,12,5),
                     (1,2048,768,300,11434,12,12,4),
                     (1,8192,769,300,11434,12,12,4)):
            with self.assertRaises(ValueError):
                plan(*args)


if __name__ == "__main__":
    unittest.main()
