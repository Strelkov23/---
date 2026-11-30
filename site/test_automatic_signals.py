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
            review=a.read(out,"weekly-signals.json")
            scope=changed["builds"][0]["scope"]
            self.assertEqual(scope["wdi"],dict(catalogue=1,eligible=1,scored=1,unusual=0,unassessed=0,outside_scope=0))
            self.assertEqual(scope["regional"],dict(catalogue=1,eligible=0,scored=0,unusual=0,unassessed=0,outside_scope=1))
            counts=a.quality(out,changed,review)
            self.assertEqual(counts["automatic_signal_scanned"],1)
            self.assertEqual(counts["automatic_signal_warnings"],0)
            self.assertEqual(counts["automatic_signal_builds"],2)
            with self.assertRaises(ValueError):
                a.quality(out,changed,dict(review,scanned=99))
            tampered=json.loads(json.dumps(changed))
            tampered["builds"][0]["states"]["within"]=2
            with self.assertRaises(ValueError):
                a.quality(out,tampered,review)
            put(prev,"automatic-signals.json",changed)
            put(out,"compare.json",{"X":{"values":dict(zip(map(str,range(2017,2026)),[10,11,13,16,20,21,23,26,55]))}})
            returned=a.publish(lambda *_:None,out,prev,"2026-12-01")
            self.assertEqual(len(returned["builds"]),3)
            self.assertEqual(returned["builds"][0]["input_fingerprint"],returned["builds"][2]["input_fingerprint"])
            self.assertNotEqual(returned["builds"][0]["input_fingerprint"],returned["builds"][1]["input_fingerprint"])
            self.assertEqual(a.quality(out,returned,a.read(out,"weekly-signals.json"))["automatic_signal_builds"],3)

            self.assertEqual(len(a.history(changed["builds"][0],{"schema":1,"method":a.METHOD,"builds":[dict(first["builds"][0],input_fingerprint=str(i)) for i in range(20)]})),12)


    def test_weekly_review_coverage_and_recurring(self):
        def row(ident,state,period="2025",definition="same"):
            return dict(id=ident,title=ident,state=state,period=period,comparison="2024",frequency="годовая",unit="%",score=4 if state=="unusual" else 1,change=2,definition_fingerprint=definition)
        def batch(stamp,rows,fingerprint):
            return dict(built=stamp,input_fingerprint=fingerprint,scanned=len(rows),states={},diagnostics=rows,warnings=[r for r in rows if r["state"]=="unusual"])
        before=batch("2026-11-20",[row("a","within"),row("b","unusual"),row("c","unusual"),row("d","unusual"),row("e","unusual"),row("f","unusual","2024"),row("g","unusual")],"old")
        after=batch("2026-11-30",[row("a","unusual"),row("b","within"),row("c","quality"),row("e","within",definition="different"),row("f","unusual"),row("g","unusual"),row("h","unusual")],"new")
        review=a.weekly_review({"builds":[after,before]})
        self.assertEqual(review["baseline"]["input_fingerprint"],"old")
        self.assertEqual({r["id"]:r["kind"] for r in review["events"]},{"a":"new_signal","b":"below_threshold","c":"unassessed","d":"coverage_changed","e":"incompatible","f":"still_flagged","g":"still_flagged","h":"coverage_changed"})
        self.assertEqual([r["id"] for r in review["recurring"]],["f"])
        self.assertEqual(review["recurring"][0]["periods"],["2024","2025"])
        unavailable=a.weekly_review({"builds":[after]})
        self.assertIsNone(unavailable["baseline"])
        self.assertEqual(unavailable["events"],[])
        self.assertIn("Изменения за неделю не оцениваются",a.review_html(unavailable))
        self.assertIn("weekly-signals.json",a.review_html(review))
        stable=dict(after,first_seen="2026-11-21")
        self.assertEqual(a.weekly_review({"builds":[stable]})["baseline"]["field"],"first_seen")

    def test_scope_unassessed_is_not_normal(self):
        r=self.row()
        catalogue=[r,dict(r,id="wdi:Y",code="Y"),dict(r,id="forecast:Z",group="forecast",mode="derived")]
        scope=a.scope_summary(catalogue,[dict(id="wdi:X",state="unusual"),dict(id="wdi:Y",state="no_scale")])
        self.assertEqual(scope["wdi"],dict(catalogue=2,eligible=2,scored=1,unusual=1,unassessed=1,outside_scope=0))
        self.assertEqual(scope["forecast"]["outside_scope"],1)
        self.assertEqual(scope["forecast"]["scored"],0)
