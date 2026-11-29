import unittest
import search_discovery

class VerificationTests(unittest.TestCase):
    def test_optional(self):
        self.assertEqual(search_discovery.verification_meta(), "")
    def test_tokens(self):
        self.assertIn('name="yandex-verification" content="abc123"', search_discovery.verification_meta("abc123"))
        self.assertIn('name="google-site-verification"', search_discovery.verification_meta("", "abc_123"))
    def test_injection(self):
        with self.assertRaises(ValueError):
            search_discovery.verification_meta('"><script>')
