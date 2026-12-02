import unittest
import material_cost_review as M
STAMP="2026-12-02T09:00:00+00:00"
def fixture():
    rows=[]
    for y,m in [(2022,60),(2023,70),(2024,65)]:
        rows.append(dict(code="A",title="Сельское хозяйство",year=y,materials=m,raw=m-8,fuel=5,energy=3,labor=10,insurance=5,depreciation=10,other=75-m,source="https://example.org/cost",table="15.8"))
    return {"rows":rows}
class MaterialReviewTests(unittest.TestCase):
    def row(self,d,stamp=STAMP):return M.collect(d,stamp,{})["rows"][0]
    def test_reference(self):
        r=self.row(fixture())
        self.assertEqual(r["state"],"reference")
        self.assertEqual(r["median_pct"],65)
        self.assertEqual(r["change_pp"],5)
        self.assertAlmostEqual(r["conditional_cost_change_pct"],6.5)
        self.assertEqual(r["model_admission"],"not_admitted")
    def test_gap_and_source(self):
        d=fixture();d["rows"].pop(1)
        self.assertEqual(self.row(d)["state"],"short_history")
        d=fixture();d["rows"][1]["source"]="https://example.org/other"
        self.assertEqual(self.row(d)["state"],"source_changed")
    def test_invalid_structure(self):
        d=fixture();d["rows"][0]["raw"]=100
        self.assertEqual(self.row(d)["state"],"invalid_structure")
        d=fixture();d["rows"][0]["other"]=0
        self.assertEqual(self.row(d)["state"],"invalid_structure")
        d=fixture();d["rows"][-1]["materials"]=None
        self.assertEqual(self.row(d)["state"],"missing")
    def test_stale_and_future(self):
        self.assertEqual(self.row(fixture(),"2029-12-02T09:00:00+00:00")["state"],"stale")
        d=fixture();d["rows"].append(dict(d["rows"][-1],year=2026))
        self.assertEqual(self.row(d)["years"],[2022,2023,2024])
    def test_duplicate_and_empty(self):
        d=fixture();d["rows"].append(dict(d["rows"][-1]))
        with self.assertRaises(ValueError):self.row(d)
        self.assertEqual(M.collect({"rows":[]},STAMP,{})["rows"],[])
if __name__=="__main__":unittest.main()
