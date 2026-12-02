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
if __name__=="__main__":unittest.main()
