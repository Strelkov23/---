import unittest
from economic_ai_forecast_memory import *
def sample(actual=None,point=120,unit="руб."):
    hist=[{"period":"2025","value":100}]
    if actual is not None:hist.append({"period":"2027","value":actual})
    return {"series":[{"code":"X","title":"Test","unit":unit,"source":"https://example.org","history":hist,"results":[{"origin":"2025","target":"2027","horizon":2,"point":point,"low":100,"high":140,"selected":"trend"}]}]}
class ForecastMemoryTests(unittest.TestCase):
    def test_freeze_and_score(self):
        d=advance(empty(),sample(),"2026-11-27T00:00:00+00:00")
        d=advance(d,sample(point=130),"2026-12-01T00:00:00+00:00")
        self.assertEqual(len(d["rows"]),1);self.assertEqual(d["rows"][0]["point"],120)
        d=advance(d,sample(110),"2028-01-01T00:00:00+00:00")
        self.assertEqual(d["summary"][0]["mae"],10);self.assertEqual(d["summary"][0]["naive_mae"],10)
        d=advance(d,sample(125),"2028-02-01T00:00:00+00:00")
        self.assertEqual(d["rows"][0]["first_actual"],110);self.assertEqual(d["rows"][0]["latest_actual"],125)
    def test_no_hindsight(self):
        self.assertEqual(advance(empty(),sample(),"2027-01-01T00:00:00+00:00")["rows"],[])
    def test_no_cross_unit(self):
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d=advance(d,sample(110,unit="%"),"2028-01-01T00:00:00+00:00")
        self.assertIsNone(d["rows"][0]["first_actual"])
    def test_missing_not_zero(self):
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d=advance(d,sample(),"2028-01-01T00:00:00+00:00")
        self.assertEqual(d["summary"],[])
    def test_revision_diagnostics_preserve_first_score(self):
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d=advance(d,sample(110),"2028-01-01T00:00:00+00:00")
        d=advance(d,sample(125),"2028-02-01T00:00:00+00:00")
        s=d["summary"][0]
        self.assertEqual(s["mae"],10)
        self.assertEqual(s["revision"],dict(n=1,revised=1,first_mae=10,latest_mae=5,mae_change=-5,mean_absolute_revision=15))
        d=advance(d,sample(),"2028-03-01T00:00:00+00:00")
        self.assertEqual(d["summary"][0]["mae"],10)
        self.assertIsNone(d["summary"][0]["revision"])
    def test_paired_sample_excludes_missing_latest(self):
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d=advance(d,sample(110),"2028-01-01T00:00:00+00:00")
        row=d["rows"][0]
        second=dict(row,target="2028",first_actual=90,latest_actual=None)
        s=summarize([row,second])[0]
        self.assertEqual(s["n"],2)
        self.assertEqual(s["mae"],20)
        self.assertEqual(s["revision"]["n"],1)
        self.assertEqual(s["revision"]["first_mae"],10)
    def test_future_fact_not_treated_as_revision(self):
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d=advance(d,sample(110),"2026-12-01T00:00:00+00:00")
        self.assertIsNone(d["rows"][0]["latest_actual"])
        self.assertIsNone(d["rows"][0]["first_actual"])
        self.assertEqual(d["summary"],[])
    def test_timezone_boundary(self):
        self.assertTrue(before("2027-01-01T00:30:00+01:00","2027"))
        self.assertFalse(before("2026-12-31T23:30:00-01:00","2027"))
        self.assertTrue(before("2027-02-01T00:30:00+01:00","2027-02"))
        self.assertFalse(before("2027-01-31T23:30:00-01:00","2027-02"))
        self.assertEqual(len(advance(empty(),sample(),"2027-01-01T00:30:00+01:00")["rows"]),1)
        self.assertEqual(advance(empty(),sample(),"2026-12-31T23:30:00-01:00")["rows"],[])
    def test_reject_backdated_refresh_without_mutation(self):
        from copy import deepcopy
        d=advance(empty(),sample(),"2026-01-02T00:00:00+00:00")
        old=deepcopy(d)
        for stamp in ("2026-01-01T23:30:00+00:00","2026-01-02T00:30:00+01:00","2026-01-02T00:00:00"):
            with self.assertRaises(ValueError):advance(d,sample(110),stamp)
            self.assertEqual(d,old)
    def test_first_actual_chronology_uses_instant(self):
        d=advance(empty(),sample(),"2026-12-31T23:30:00+00:00")
        d=advance(d,sample(110),"2027-01-01T00:00:00+00:00")
        self.assertEqual(d["rows"][0]["first_actual"],110)
        self.assertEqual(validate(d),1)
        d["rows"][0]["first_seen"]="2027-01-01T00:15:00+01:00"
        with self.assertRaises(ValueError):validate(d)
    def test_invalid_new_forecast_does_not_mutate_existing_facts(self):
        from copy import deepcopy
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        old=deepcopy(d)
        bad=sample(110)
        bad["series"][0]["results"].append(dict(origin="2025",target="2029",horizon=4,point=120,low=140,high=150,selected="trend"))
        with self.assertRaises(ValueError):
            advance(d,bad,"2028-01-01T00:00:00+00:00")
        self.assertEqual(d,old)
        self.assertIsNone(d["rows"][0]["first_actual"])
        self.assertIs(advance(d,sample(110),"2028-01-01T00:00:00+00:00"),d)
        self.assertEqual(d["rows"][0]["first_actual"],110)
    def test_revision_requires_first_observation(self):
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d["rows"][0]["latest_actual"]=110
        with self.assertRaisesRegex(ValueError,"Invalid revised fact"):
            validate(d)
    def test_offline_publication_preserves_chronology_and_scores(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        # All values in this fixture are synthetic, not statistical observations.
        d=advance(empty(),sample(),"2026-01-01T00:00:00+00:00")
        d=advance(d,sample(110),"2028-01-01T00:00:00+00:00")
        with TemporaryDirectory() as directory:
            previous=Path(directory)/"previous";previous.mkdir()
            out=Path(directory)/"out";out.mkdir()
            path=previous/FILE
            def archive():
                path.write_text(json.dumps(d),encoding="utf-8")
                (previous/"data-manifest.json").write_text(json.dumps({"files":{FILE:provenance.file_info(path)}}),encoding="utf-8")
            archive()
            with self.assertRaisesRegex(ValueError,"time moved backwards"):
                publish(out,previous,"2027-12-31T23:59:59+00:00",False)
            self.assertFalse((out/FILE).exists())
            result=publish(out,previous,"2028-02-01T00:00:00+00:00",False)
            self.assertEqual(result["rows"],d["rows"])
            self.assertEqual(result["summary"],d["summary"])
            self.assertEqual(result["built"],"2028-02-01T00:00:00+00:00")
            prior_bytes=(out/FILE).read_bytes()
            d["summary"][0]["mae"]=0
            archive()
            with self.assertRaisesRegex(ValueError,"summary does not match"):
                publish(out,previous,"2028-03-01T00:00:00+00:00",False)
            self.assertEqual((out/FILE).read_bytes(),prior_bytes)
if __name__=="__main__":unittest.main()
