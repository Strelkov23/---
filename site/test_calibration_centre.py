import json,unittest
from pathlib import Path
from tempfile import TemporaryDirectory
import calibration_centre as C
import provenance
STAMP="2026-12-02T09:00:00+00:00"
def sample(ident="capacity"):
    spec=next(s for s in C.SPECS if s[0]==ident)
    source=spec[3][0]
    state="review_candidate" if ident=="forecast" else "reference"
    hashes={n:"a"*64 for n in spec[3]}
    return dict(schema=1,built=STAMP,hashes=hashes,counts={state:1},rows=[dict(state=state,model_admission="not_admitted")]),hashes
class CalibrationCentreTests(unittest.TestCase):
    def test_missing_and_available_reports(self):
        d,h=sample()
        r=C.collect({"capacity":d},STAMP,h)
        self.assertEqual(r["available"],1)
        self.assertEqual(r["structural_admissions"],0)
        self.assertEqual(r["rows"][1]["reference_count"],1)
        self.assertIsNone(r["rows"][2]["rows"])
        self.assertIsNone(r["rows"][2]["href"])
        self.assertIn("capacity-calibration-review.html",C.render(r))
        self.assertNotIn("labor-productivity-review.html",C.render(r))
    def test_reject_stale_hash_and_mismatched_counts(self):
        d,h=sample()
        with self.assertRaises(ValueError):C.collect({"capacity":d},STAMP,{})
        d["counts"]["reference"]=2
        with self.assertRaises(ValueError):C.collect({"capacity":d},STAMP,h)
        d["counts"]["reference"]=1;d["built"]="2026-12-01T09:00:00+00:00"
        with self.assertRaises(ValueError):C.collect({"capacity":d},STAMP,h)
    def test_never_admit_structural_coefficient(self):
        d,h=sample()
        d["rows"][0]["model_admission"]="admitted"
        with self.assertRaises(ValueError):C.collect({"capacity":d},STAMP,h)
    def test_forecast_candidate_separate(self):
        d,h=sample("forecast")
        r=C.collect({"forecast":d},STAMP,h)
        self.assertEqual(r["rows"][0]["reference_count"],1)
        self.assertEqual(r["structural_admissions"],0)
    def test_publish_requires_exact_current_artifact(self):
        with TemporaryDirectory() as tmp:
            out=Path(tmp)
            (out/"capital-data.json").write_text("{}")
            d,h=sample()
            d["hashes"]["capital-data.json"]=provenance.sha((out/"capital-data.json").read_bytes())
            (out/"capacity-calibration-review.json").write_text(json.dumps(d))
            (out/"capacity-calibration-review.html").write_text("<h1>Review</h1>")
            self.assertEqual(C.publish(out,STAMP,{"capacity":d})["available"],1)
            (out/"capital-data.json").write_text('{"changed":true}')
            with self.assertRaises(ValueError):C.publish(out,STAMP,{"capacity":d})
if __name__=="__main__":unittest.main()
