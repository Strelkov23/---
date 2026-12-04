import unittest
from unittest.mock import patch,MagicMock
from urllib.error import HTTPError
import link_audit
class LinkRecovery(unittest.TestCase):
    def test_range(self):
        url="https://rosstat.gov.ru/test.xlsx"
        reply=MagicMock();reply.__enter__.return_value.status=200
        with patch.object(link_audit,"urlopen",side_effect=[HTTPError(url,416,"range",{},None),reply]) as get:
            self.assertEqual(link_audit.http_check(url),(url,"ok","200 (без Range)"))
            self.assertEqual(get.call_count,2)
            self.assertIsNone(get.call_args.args[0].get_header("Range"))
    def test_restricted(self):
        url="https://fedstat.ru/indicator/1"
        with patch.object(link_audit,"urlopen",side_effect=HTTPError(url,403,"forbidden",{},None)) as get:
            self.assertEqual(link_audit.http_check(url),(url,"restricted","403"))
            self.assertEqual(get.call_count,1)
    def test_unknown(self):
        with patch.object(link_audit,"urlopen") as get:
            self.assertEqual(link_audit.http_check("https://example.test/")[1],"unchecked")
            get.assert_not_called()

class LinkInventory(unittest.TestCase):
    def test_local_absolute_and_protocol_relative(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as tmp:
            out=Path(tmp)
            (out/"index.html").write_text("""
              <a href="https://strelkov23.github.io/---/">Home</a>
              <a href="//strelkov23.github.io/---/guide.html#start">Guide</a>
              <a href="https://strelkov23.github.io/---/missing.html">Missing</a>
              <a href="/---/guide.html#missing">Missing section</a>
              <a href="guide.html#start:~:text=abc">Text fragment</a>
              <a href="guide.html#:~:text=abc">Text only</a>
              <a href="guide.html?view=1#start">Query</a>
              <a href="//rosstat.gov.ru/data">External</a>
              <a href="https://strelkov23.github.io/presentation-ai/">Other project</a>
              <a href="../escape.html">Escape</a>
              <a href="/---/%2e%2e/escape.html">Encoded escape</a>
            """,encoding="utf-8")
            (out/"guide.html").write_text('<h1 id="start">Guide</h1>',encoding="utf-8")
            issues,external=link_audit.scan(out)
            self.assertEqual({u for _,u,_ in issues},{
              "https://strelkov23.github.io/---/missing.html",
              "/---/guide.html#missing","../escape.html","/---/%2e%2e/escape.html"})
            self.assertEqual(external,{"https://rosstat.gov.ru/data","https://strelkov23.github.io/presentation-ai/"})

    def test_nested_directory(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as tmp:
            out=Path(tmp);(out/"sub").mkdir()
            (out/"index.html").write_text('<a href="sub/">Sub</a>',encoding="utf-8")
            (out/"sub/index.html").write_text('<a href="../index.html">Home</a>',encoding="utf-8")
            self.assertEqual(link_audit.scan(out),([],set()))

    def test_oldest_checked_rotates(self):
        a,b,c,d,e=("https://rosstat.gov.ru/"+x for x in "abcde")
        old={a:("ok","200","2026-12-03"),b:("missing","404","2026-11-01"),
             c:("error","TLS","2026-11-02")}
        self.assertEqual(link_audit.select_checks({a,b,c,d,e},{a,b},old,3,1),[b,d,e])
        old.update({d:("ok","200","2026-12-04"),e:("ok","200","2026-12-04")})
        self.assertEqual(link_audit.select_checks({a,b,c,d,e},{a,b},old,3,1),[b,c,a])
