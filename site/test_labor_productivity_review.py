import unittest
import labor_productivity_review as L
STAMP="2026-12-02T09:00:00+00:00"
def fixture():
    rows=[]
    for y in range(2020,2026):
        v=100*(1.1**(y-2020))
        rows.append(dict(sector="industry",title="Промышленность",year=y,productivity_usd2015_per_worker=v,workers_per_million_usd2015_va=1e6/v,productivity_source="https://example.org/productivity",productivity_checked=STAMP))
    return {"broad":rows}
class LaborReviewTests(unittest.TestCase):
    def row(self,d,stamp=STAMP):return L.collect(d,stamp,{})["rows"][1]
    def test_reference(self):
        r=self.row(fixture())
        self.assertEqual(r["state"],"reference")
        self.assertAlmostEqual(r["median_annual_growth_pct"],10)
        self.assertAlmostEqual(r["cagr_pct"],10)
        self.assertAlmostEqual(r["conditional_employment_change_pct"],100*(1/1.1-1))
        self.assertEqual(r["model_admission"],"not_admitted")
    def test_window_calibration(self):
        import reference_backtest as B
        values={y:float((y%5)*2) for y in range(1995,2026)}
        r=B.calibrate(values)
        self.assertEqual(r["state"],"review_only")
        self.assertEqual(len(r["holdout"]),5)
        self.assertGreaterEqual(len(r["development"]),5)
        self.assertLess(r["development"][-1]["year"],r["holdout"][0]["year"])
        self.assertTrue(all(max(x["train_years"])<x["year"] for x in r["development"]+r["holdout"]))
        self.assertEqual(r["selected"],min(r["development_mae"],key=r["development_mae"].get))
        changed={**values,**{x["year"]:1000.0 for x in r["holdout"]}}
        q=B.calibrate(changed)
        self.assertEqual(q["selected"],r["selected"])
        self.assertEqual(q["development_mae"],r["development_mae"])
        self.assertNotEqual(q["holdout_mae"],r["holdout_mae"])
        self.assertEqual(B.calibrate({y:1 for y in range(2020,2026)})["state"],"insufficient")
        self.assertEqual(r["candidate_year"],2026)
        self.assertEqual(r["admission"],"not_admitted")
        flat=B.calibrate({y:1 for y in range(1995,2026)})
        self.assertEqual(flat["selected"],"last")
        self.assertEqual(flat["candidate"],1)
        with self.assertRaises(ValueError):B.calibrate({2025:float("nan")})
        self.assertEqual(self.row(fixture())["window_calibration"]["state"],"insufficient")
    def test_independent_productivity_audit(self):
        import copy
        import agent_verification as A
        data=fixture()
        for row in data["broad"]:
            row["productivity_usd2015_per_worker"]*=1+0.01*(row["year"]%3)
            row["workers_per_million_usd2015_va"]=1e6/row["productivity_usd2015_per_worker"]
        report=L.collect(data,STAMP,{})
        rows=A.check_productivity(report,data)
        self.assertEqual(len(rows),3)
        self.assertTrue(all(r["state"]=="reproduced" for r in rows))
        for key in ("median","actual","last"):
            altered=copy.deepcopy(report)
            altered["rows"][1]["reference_test"]["rows"][0][key]+=1
            self.assertEqual(A.check_productivity(altered,data)[1]["state"],"mismatch")
        altered=copy.deepcopy(report)
        altered["rows"][1]["reference_test"]["mae"]["median"]+=1
        self.assertEqual(A.check_productivity(altered,data)[1]["state"],"mismatch")
        altered=copy.deepcopy(report)
        altered["rows"][1]["reference_test"]["rows"].clear()
        self.assertEqual(A.check_productivity(altered,data)[1]["state"],"mismatch")
        altered=copy.deepcopy(report)
        altered["rows"][1]["reference_test"]["rows"][0]["train_years"]=[2023,2024,2025]
        self.assertEqual(A.check_productivity(altered,data)[1]["state"],"mismatch")
    def test_calibration_release_gate(self):
        import copy
        import agent_verification as A
        import agent_release as G
        data=fixture()
        template=data["broad"][0]
        data["broad"]=[]
        v=100.0
        for year in range(1995,2026):
            v*=1+((year%7)-2)/100
            data["broad"].append(dict(template,year=year,productivity_usd2015_per_worker=v,workers_per_million_usd2015_va=1e6/v))
        report=L.collect(data,STAMP,{})
        rows=A.check_productivity(report,data)
        self.assertTrue(all(r["state"]=="reproduced" for r in rows))
        expected=rows+[A.item("productivity","sources","Хеш исходных данных производительности",[("sha256",True)])]
        audit=dict(domains=[dict(domain="productivity",state="checked",count=4)],rows=expected)
        self.assertTrue(G.require_productivity(audit,expected))
        altered=copy.deepcopy(report)
        altered["rows"][1]["window_calibration"]["holdout"][0]["median5"]+=1
        self.assertEqual(A.check_productivity(altered,data)[1]["state"],"mismatch")
        altered=copy.deepcopy(report)
        altered["rows"][1]["window_calibration"]["selected"]="invalid"
        self.assertEqual(A.check_productivity(altered,data)[1]["state"],"mismatch")
        for changed in (dict(audit,domains=[]),dict(audit,rows=expected[:-1]),dict(audit,rows=[dict(expected[0],state="mismatch")]+expected[1:])):
            with self.assertRaises(ValueError):G.require_productivity(changed,expected)
    def test_gap_and_source(self):
        d=fixture();d["broad"].pop(2)
        self.assertEqual(self.row(d)["state"],"short_history")
        d=fixture();d["broad"][2]["productivity_source"]="https://example.org/new"
        self.assertEqual(self.row(d)["state"],"source_changed")
    def test_invalid_reciprocal_and_duplicate(self):
        d=fixture();d["broad"][1]["workers_per_million_usd2015_va"]=9
        with self.assertRaises(ValueError):self.row(d)
        d=fixture();d["broad"].append(dict(d["broad"][0]))
        with self.assertRaises(ValueError):self.row(d)
    def test_missing_and_stale(self):
        self.assertEqual(self.row(fixture(),"2029-12-02T09:00:00+00:00")["state"],"stale")
        d=fixture();d["broad"][-1]["productivity_usd2015_per_worker"]=0
        self.assertEqual(self.row(d)["state"],"missing")
        self.assertIsNone(self.row(d)["conditional_employment_change_pct"])
    def test_future_and_unavailable_sector(self):
        d=fixture();d["broad"].append(dict(d["broad"][-1],year=2026))
        self.assertEqual(self.row(d)["last_year"],2025)
        report=L.collect(d,STAMP,{})
        self.assertEqual(report["counts"]["missing"],2)
        self.assertIn("не коэффициенты",L.render(report))
if __name__=="__main__":unittest.main()
