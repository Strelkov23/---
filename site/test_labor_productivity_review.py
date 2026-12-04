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
