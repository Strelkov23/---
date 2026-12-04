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
    def test_stress_thresholds(self):
        r=self.row(fixture())
        self.assertEqual([x["state"] for x in r["stress"]],["within_reference","above_reference","above_reference"])
        self.assertAlmostEqual(r["stress"][0]["required_utilization_pct"],78.75)
        self.assertEqual(C.stress_test(r,100/3)["state"],"above_reference")
        self.assertEqual(C.stress_test(r,34)["state"],"above_full")
        self.assertEqual(C.stress_test(r,0)["state"],"within_reference")
        for invalid in (-1,101,True,float("nan")):
            with self.assertRaises(ValueError):C.stress_test(r,invalid)
    def test_stress_missing_and_summary(self):
        d=fixture()
        d["capacity"].extend(dict(r,code="other",utilization_pct=95) for r in fixture()["capacity"])
        d["capacity"].extend(dict(r,code="missing",utilization_pct=None) for r in fixture()["capacity"])
        report=C.collect(d,STAMP,{})
        self.assertEqual(report["stress_summary"][0]["counts"],dict(within_reference=1,above_reference=1,above_full=0,unavailable=1))
        self.assertEqual(report["stress_summary"][1]["counts"],dict(within_reference=0,above_reference=1,above_full=1,unavailable=1))
        self.assertTrue(all(x["model_admission"]=="not_admitted" for x in report["rows"]))
        self.assertIn("Стресс-тест",C.render(report))
    def test_current_peak(self):
        d=fixture();d["capacity"][-1]["utilization_pct"]=90
        self.assertEqual(self.row(d)["conditional_extra_pct"],0)
if __name__=="__main__":unittest.main()
