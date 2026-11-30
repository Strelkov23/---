import json
import tempfile
import unittest
from pathlib import Path
import automatic_signals as a

class AutomaticSignalTests(unittest.TestCase):
    def row(self, **kw):
        return dict(id="wdi:X", group="wdi", code="X", title="Example", unit="%", frequency="годовая", territory="Россия", mode="auto", source="https://example.org", count=9, **kw)
    def test_unusual_and_normal(self):
        r=self.row()
        pairs=list(zip(map(str,range(2017,2026)),[10,11,13,16,20,21,23,26,55]))
        v=a.diagnostic(r,pairs,"2026-11-30")
        self.assertEqual(v["state"],"unusual")
        self.assertEqual(v["change"],29)
        self.assertEqual(v["n"],7)
        self.assertAlmostEqual(v["score"],18.21122325)
        pairs[-1]=("2025",28)
        self.assertEqual(a.diagnostic(r,pairs,"2026-11-30")["state"],"within")
    def test_quality_missing_and_monthly(self):
        r=self.row()
        pairs=list(zip(map(str,range(2017,2026)),range(9)))
        self.assertEqual(a.diagnostic(r,pairs,"2026-11-30")["state"],"no_scale")
        self.assertEqual(a.diagnostic(r,pairs+[pairs[0]],"2026-11-30")["state"],"quality")
        self.assertEqual(a.diagnostic(dict(r,count=8),pairs[:-2]+pairs[-1:],"2026-11-30")["state"],"missing")
        monthly=[(p+"-02",v) for p,v in pairs]
        self.assertEqual(a.diagnostic(dict(r,frequency="месячная"),monthly,"2026-11-30")["state"],"no_scale")
        self.assertEqual(a.diagnostic(r,pairs,"2024-12-31")["state"],"quality")
    def test_publication_history(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"out";out.mkdir()
            prev=Path(tmp)/"prev";prev.mkdir()
            r=self.row()
            def put(folder,name,data):
                (folder/name).write_text(json.dumps(data),encoding="utf-8")
            put(out,"data-registry.json",{"rows":[r,dict(r,id="other",group="regional")]})
            put(out,"compare.json",{"X":{"values":dict(zip(map(str,range(2017,2026)),[10,11,13,16,20,21,23,26,55]))}})
            put(out,"national.json",{})
            put(out,"industrial.json",{"series":[]})
            pages={}
            first=a.publish(lambda name,body:pages.update({name:body}),out,prev,"2026-11-29")
            self.assertEqual(first["builds"][0]["scanned"],1)
            self.assertEqual(len(first["builds"][0]["warnings"]),1)
            self.assertIn("automatic-signals.html",pages)
            self.assertIn("data-registry.html?id=wdi%3AX",pages["automatic-signals.html"])
            put(prev,"automatic-signals.json",first)
            same=a.publish(lambda *_:None,out,prev,"2026-11-30")
            self.assertEqual(len(same["builds"]),1)
            self.assertEqual(same["builds"][0]["input_fingerprint"],first["builds"][0]["input_fingerprint"])
            put(out,"compare.json",{"X":{"values":dict(zip(map(str,range(2017,2026)),[10,11,13,16,20,21,23,26,28]))}})
            changed=a.publish(lambda *_:None,out,prev,"2026-11-30")
            self.assertEqual(len(changed["builds"]),2)
            self.assertEqual(changed["builds"][0]["states"],{"within":1})
            self.assertEqual(changed["builds"][0]["warnings"],[])
            self.assertEqual(len(a.history(changed["builds"][0],{"schema":1,"method":a.METHOD,"builds":[dict(first["builds"][0],input_fingerprint=str(i)) for i in range(20)]})),12)
