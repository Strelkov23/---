import copy, unittest
import calibration_history as C
def grid():
    return dict(schema=1,built="2026-12-02T09:00:00+00:00",mode="hypothetical_sensitivity",balanceYear=2021,hashes={"sectors.json":"a"*64},base=dict(years=5,growth=3,spare=5,investment=1000,capitalRatio=3,depreciation=5,importLimit=500),admission="not_admitted",cases=[dict(capitalRatio=r,depreciation=d,assumptionOnly=True,rows=[dict(id=i,deltaPP=0,deltaDemand=0) for i in ("output","gap","maximin")]) for r in (2,3,4) for d in (2,5,8)])
def blank():return dict(schema=1,note=C.NOTE,entries=[],dropped=0)
class CalibrationHistory(unittest.TestCase):
    def test_deduplicate(self):
        g=grid();d=C.advance(blank(),g,g["built"])
        later=copy.deepcopy(g);later["built"]="2026-12-03T09:00:00+00:00"
        C.advance(d,later,later["built"])
        self.assertEqual(len(d["entries"]),1)
        later["hashes"]["sectors.json"]="b"*64
        C.advance(d,later,later["built"])
        self.assertEqual(len(d["entries"]),2)
    def test_control(self):
        g=grid();g["cases"][4]["rows"][0]["deltaPP"]=1
        with self.assertRaises(ValueError):C.validate_grid(g)
    def test_admission(self):
        g=grid();g["admission"]="admitted"
        with self.assertRaises(ValueError):C.validate_grid(g)
    def test_rotation(self):
        d=blank()
        for i in range(35):
            g=grid();g["hashes"]["sectors.json"]=format(i,"064x")
            C.advance(d,g,g["built"])
        self.assertEqual(len(d["entries"]),30);self.assertEqual(d["dropped"],5)
    def test_tamper(self):
        g=grid();d=C.advance(blank(),g,g["built"])
        d["entries"][0]["id"]="bad"
        with self.assertRaises(ValueError):C.validate(d)
if __name__=="__main__":unittest.main()
