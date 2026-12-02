import unittest
import capital_renewal_review as C
STAMP="2026-12-02T09:00:00+00:00"
def fixture():
    return {"assets":[dict(code="C",title="Обработка",year=y,stock_mrub=s,wear_pct=w,renewal_pct=r,disposal_pct=d,source="https://example.org/assets",tables="14.4; 14.6; 14.7") for y,s,w,r,d in [(2022,1000,40,4,1),(2023,1200,42,5,2),(2024,1500,41,6,3)]]}
class CapitalReviewTests(unittest.TestCase):
    def row(self,d,stamp=STAMP):return C.collect(d,stamp,{})["rows"][0]
    def test_reference(self):
        r=self.row(fixture())
        self.assertEqual(r["state"],"reference")
        self.assertEqual(r["medians"],{"wear_pct":41,"renewal_pct":5,"disposal_pct":2})
        self.assertEqual(r["wear_change_pp"],1)
        self.assertEqual(r["implied_new_assets_mrub"],90)
        self.assertIsNone(r["capital_ratio"])
        self.assertIsNone(r["capacity_depreciation"])
        self.assertEqual(r["model_admission"],"not_admitted")
    def test_missing_and_gap(self):
        d=fixture();d["assets"][-1]["stock_mrub"]=0
        self.assertEqual(self.row(d)["state"],"missing")
        d=fixture();d["assets"].pop(1)
        self.assertEqual(self.row(d)["state"],"short_history")
        d=fixture();d["assets"][-1]["renewal_pct"]=101
        self.assertEqual(self.row(d)["state"],"missing")
    def test_source_change_and_stale(self):
        d=fixture();d["assets"][1]["tables"]="Other"
        self.assertEqual(self.row(d)["state"],"source_changed")
        self.assertEqual(self.row(fixture(),"2029-12-02T09:00:00+00:00")["state"],"stale")
    def test_duplicate_and_future(self):
        d=fixture();d["assets"].append(dict(d["assets"][-1]))
        with self.assertRaises(ValueError):self.row(d)
        d=fixture();d["assets"].append(dict(d["assets"][-1],year=2026))
        self.assertEqual(self.row(d)["years"],[2022,2023,2024])
    def test_preserve_source_limits_and_empty(self):
        d=fixture();d["note"]="Расхождение первоисточника";d["verification"]="Ручной снимок"
        report=C.collect(d,STAMP,{})
        self.assertIn(d["note"],C.render(report))
        self.assertIn(d["verification"],C.render(report))
        self.assertEqual(C.collect({"assets":[]},STAMP,{})["rows"],[])
class ReferenceBacktestTests(unittest.TestCase):
    def test_paired_errors_and_future_exclusion(self):
        import reference_backtest as B
        r=B.compare({2022:1,2023:2,2024:3})
        self.assertEqual(r["targets"],1)
        self.assertEqual(r["mae"],{"last":1,"median":1.5})
        self.assertEqual(r["state"],"small_sample")
        self.assertEqual(r["rows"][0],B.compare({2022:1,2023:2,2024:3,2025:99})["rows"][0])
        self.assertEqual(r["admission"],"not_admitted")
    def test_missing_and_bounded(self):
        import reference_backtest as B
        self.assertEqual(B.compare({2020:1,2022:3,2023:4})["targets"],0)
        r=B.compare({y:y for y in range(1991,2026)})
        self.assertEqual(r["targets"],8)
        self.assertEqual(r["state"],"review_only")
        with self.assertRaises(ValueError):B.compare({2024:float("nan")})
    def test_capital_history_and_incompatible_source(self):
        d=fixture()
        r=C.collect(d,STAMP,{})["rows"][0]["reference_test"]["disposal_pct"]
        self.assertEqual(r["targets"],1)
        self.assertEqual(r["mae"]["last"],1)
        d["assets"][1]["source"]="other"
        self.assertEqual(C.collect(d,STAMP,{})["rows"][0]["reference_test"]["disposal_pct"]["targets"],0)
    def test_labor_history(self):
        import labor_productivity_review as L
        data={"broad":[dict(sector="industry",year=y,title="Промышленность",productivity_source="same",productivity_usd2015_per_worker=100*1.1**(y-2018)) for y in range(2018,2026)]}
        report=L.collect(data,STAMP,{})
        r=next(r for r in report["rows"] if r["sector"]=="industry")
        self.assertEqual(r["reference_test"]["targets"],4)
        self.assertAlmostEqual(r["reference_test"]["mae"]["median"],0)
        self.assertEqual(r["reference_test"]["state"],"small_sample")
        self.assertIn("Историческая проверка",L.render(report))
if __name__=="__main__":unittest.main()
