import unittest
import calibration_research as R
import calibration_history as H
from test_calibration_history import grid,blank
class Research(unittest.TestCase):
    def test_ranges(self):
        g=grid();g["cases"][0]["rows"][0]["deltaPP"]=-2
        g["cases"][-1]["rows"][0]["deltaPP"]=3
        d=H.advance(blank(),g,g["built"])
        r=R.build(g,d,g["built"],{})
        self.assertEqual(r["rows"][0]["share_range_pp"],[-2,3])
        self.assertEqual(r["rows"][0]["sensitivity_span_pp"],5)
        self.assertEqual(r["rows"][0]["state"],"assumption_sensitive")
        self.assertEqual(r["rows"][1]["state"],"no_variation_in_grid")
        self.assertTrue(all(x["admission"]=="not_admitted" for x in r["rows"]))
    def test_missing_memory(self):
        g=grid()
        with self.assertRaises(ValueError):R.build(g,blank(),g["built"],{})
    def test_cloud_handoff(self):
        import cloud_research_drafts as C
        g=grid();g["cases"][0]["rows"][0]["deltaPP"]=-2
        d=H.advance(blank(),g,g["built"])
        report=R.build(g,d,g["built"],{})
        def request(cards,endpoint):
            self.assertEqual(cards[0]["id"],"signal-calibration-sensitivity")
            self.assertIn("не эмпирическая",cards[0]["limit"])
            return '{"drafts":[{"ref":"signal-calibration-sensitivity","question":"Какие наблюдения нужны для проверки?","alternative":"Возможна зависимость от структуры выпуска","test":"Сопоставить независимые отраслевые наблюдения"}]}'
        result=C.build({"schema":1,"agents":[]},{"schema":1,"rows":[]},g["built"],{},True,C.ENDPOINT,requester=request,calibration=report)
        self.assertEqual(result["status"],"generated")
        self.assertEqual(result["draft"]["rows"][0]["ref"],"signal-calibration-sensitivity")
        self.assertIsNone(R.evidence_card(R.build(grid(),H.advance(blank(),grid(),g["built"]),g["built"],{})))
if __name__=="__main__":unittest.main()
