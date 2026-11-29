"""Regression checks for the public server configuration metadata."""
import unittest
from search_discovery import server_chat_meta


class ServerChatConfigTests(unittest.TestCase):
    def test_disabled(self):
        self.assertEqual(server_chat_meta(""), "")
        self.assertEqual(server_chat_meta("  "), "")

    def test_valid(self):
        self.assertEqual(
            server_chat_meta("https://ai.example.org/v1/chat"),
            '<meta name="economic-ai-server" content="https://ai.example.org/v1/chat">',
        )
        self.assertIn("https://ai.example.org:8443/v1/chat",
                      server_chat_meta("https://ai.example.org:8443/v1/chat"))

    def test_invalid(self):
        for value in ("http://ai.example.org/v1/chat", "https:///v1/chat",
                      "https://u:p@ai.example.org/v1/chat", "https://ai.example.org/v1/chat?",
                      "https://ai.example.org/v1/chat#fragment", "https://ai.example.org/other",
                      "https://ai.example.org:99999/v1/chat", "https://ai.example.org:bad/v1/chat",
                      "https://ai.example.org\\evil/v1/chat", "https://ai.example.org/v1/chat\nmore",
                      'https://ai.example.org/v1/chat"><script>', "https://"+"a"*300+"/v1/chat"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    server_chat_meta(value)


if __name__ == "__main__":
    unittest.main()
