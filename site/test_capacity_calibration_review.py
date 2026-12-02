import unittest
import capacity_calibration_review as C
STAMP="2026-12-02T09:00:00+00:00"
def fixture():
    return {"capacity":[dict(code="coal",title="Уголь",group="Добыча",coverage="Без малого бизнеса",source="https://example.org/data",table="16.5",year=y,utilization_pct=u,comparison_status="first_year" if y==2022 else "same_published_label") for y,u in [(2022,80),(2023,70),(2024,75)]]}
class CapacityReviewTests(unittest.TestCase):
    def row(self,d,stamp=STAMP):return C.collect(d,stamp,{})["rows"][0]
    def test_reference(self):
        r=self.row(fixture())
        self.assertEqual(r["state"],"reference")
        self.assertEqual(r["historical_reference_pct"],80)
        self.assertAlmostEqual(r["conditional_extra_pct"],100*(80/75-1))
        self.assertAlmostEqual(r["arithmetic_full_utilization_pct"],100*(100/75-1))
        self.assertEqual(r["model_admission"],"not_admitted")
    def test_definition_change_and_gap(self):
        d=fixture();d["capacity"][1]["comparison_status"]="definition_changed"
        self.assertEqual(self.row(d)["state"],"definition_changed")
        d=fixture();d["capacity"][1]["coverage"]="Все предприятия"
        self.assertEqual(self.row(d)["state"],"definition_changed")
        d=fixture();d["capacity"].pop(1)
        self.assertEqual(self.row(d)["state"],"short_history")
    def test_stale_and_zero(self):
        self.assertEqual(self.row(fixture(),"2028-12-02T09:00:00+00:00")["state"],"stale")
        d=fixture();d["capacity"][-1]["utilization_pct"]=0
        self.assertEqual(self.row(d)["state"],"zero_base")
        self.assertIsNone(self.row(d)["conditional_extra_pct"])
        d["capacity"][-1]["utilization_pct"]=101
        self.assertEqual(self.row(d)["state"],"missing")
    def test_duplicate_and_future(self):
        d=fixture();d["capacity"].append(dict(d["capacity"][-1]))
        with self.assertRaises(ValueError):self.row(d)
        d=fixture();d["capacity"].append(dict(d["capacity"][-1],year=2026,utilization_pct=100))
        self.assertEqual(self.row(d)["last_year"],2024)
    def test_current_peak(self):
        d=fixture();d["capacity"][-1]["utilization_pct"]=90
        self.assertEqual(self.row(d)["conditional_extra_pct"],0)
if __name__=="__main__":unittest.main()
