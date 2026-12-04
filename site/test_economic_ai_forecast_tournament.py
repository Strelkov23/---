import unittest
from economic_ai_forecast_tournament import *
def row(i,last=12,trend=10):
    y=2000+i
    return dict(code="X",source="https://example.org",unit="u",horizon=1,origin=str(y-1),target=str(y),issued=f"{y-1}-12-01T00:00:00+00:00",predictions={"last":last,"trend8":trend},actual=10,seen=f"{y+1}-01-01T00:00:00+00:00")
class TournamentTests(unittest.TestCase):
    def test_small(self):
        self.assertIsNone(summarize([row(i) for i in range(11)])[0]["recommendation"])
    def test_candidate(self):
        self.assertEqual(summarize([row(i) for i in range(12)])[0]["recommendation"],"trend8")
    def test_holdout_failure(self):
        self.assertIsNone(summarize([row(i,trend=10 if i<8 else 20) for i in range(12)])[0]["recommendation"])
    def test_targets(self):
        rows=[row(i) for i in range(11)]+[row(0)]
        self.assertEqual(summarize(rows)[0]["n"],11)
    def test_separate_methods(self):
        rows=[row(i) for i in range(12)];rows[0]["predictions"]["mean3"]=10
        self.assertEqual(len(summarize(rows)),2)
    def test_invalid_issued(self):
        d=empty();r=row(0);r["issued"]="2000-01-01T00:00:00+00:00";d["rows"]=[r]
        with self.assertRaises(ValueError):validate(d)
    def test_timezone_order_selects_first_issuance(self):
        a=row(12,last=11,trend=10)
        b=dict(a,issued="2011-12-01T00:15:00-01:00",predictions={"last":20,"trend8":10})
        a["issued"]="2011-12-01T01:00:00+00:00"
        self.assertEqual(summarize([b,a])[0]["development"]["last"],1)
        d=empty();d["rows"]=[a]
        a["issued"]="2012-01-01T00:15:00+01:00"
        self.assertTrue(validate(d))
        a["issued"]="2011-12-31T23:15:00-01:00"
        with self.assertRaises(ValueError):validate(d)
    def test_backdated_update_preserves_ledger(self):
        from copy import deepcopy
        d=empty()
        d["rows"]=[row(12)]
        d["built"]="2014-01-01T00:00:00+00:00"
        old=deepcopy(d)
        with self.assertRaises(ValueError):advance(d,{"series":[]},"2013-12-31T23:59:59+00:00")
        self.assertEqual(d,old)
    def test_duplicate_observation_rejected(self):
        from copy import deepcopy
        d=empty();old=deepcopy(d)
        data={"series":[{"code":"X","source":"https://example.org","unit":"u","history":[{"period":"2025","value":10},{"period":"2025","value":12}]}]}
        with self.assertRaises(ValueError):advance(d,data,"2026-01-01T00:00:00+00:00")
        self.assertEqual(d,old)
    def test_boolean_horizon_rejected(self):
        d=empty();d["rows"]=[dict(row(12),horizon=True)]
        with self.assertRaises(ValueError):validate(d)
    def test_failed_validation_preserves_existing_tournament(self):
        from copy import deepcopy
        d=empty()
        d["rows"]=[dict(row(12),actual=None,seen=None)]
        old=deepcopy(d)
        series={"code":"X","source":"https://example.org","unit":"u","monthly":False,
                "history":[{"period":str(y),"value":10} for y in range(2005,2014)],
                "results":[{"origin":"2013","target":"2015","horizon":True,"development":{"last":0,"trend8":0}}]}
        with self.assertRaisesRegex(ValueError,"Invalid issuance"):
            advance(d,{"series":[series]},"2014-01-01T00:00:00+00:00")
        self.assertEqual(d,old)
        series["results"][0]["horizon"]=2
        self.assertIs(advance(d,{"series":[series]},"2014-01-01T00:00:00+00:00"),d)
        self.assertEqual(len(d["rows"]),2)
        self.assertEqual(next(r for r in d["rows"] if r["target"]=="2012")["actual"],10)
    def test_publication_rejects_stale_time_and_forged_summary(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        # Synthetic observations only.
        d=empty()
        d["rows"]=[row(i) for i in range(12)]
        d["summary"]=summarize(d["rows"])
        d["built"]="2013-01-01T00:00:00+00:00"
        with TemporaryDirectory() as directory:
            previous=Path(directory)/"previous";previous.mkdir()
            out=Path(directory)/"out";out.mkdir()
            path=previous/FILE
            def archive():
                path.write_text(json.dumps(d),encoding="utf-8")
                (previous/"data-manifest.json").write_text(json.dumps({"files":{FILE:provenance.file_info(path)}}),encoding="utf-8")
            archive()
            with self.assertRaisesRegex(ValueError,"time moved backwards"):
                publish(out,previous,"2012-12-31T23:59:59+00:00",False)
            self.assertFalse((out/FILE).exists())
            publish(out,previous,"2013-02-01T00:00:00+00:00",False)
            saved=read(out/FILE)
            self.assertEqual(saved["rows"],d["rows"])
            self.assertEqual(saved["summary"],d["summary"])
            self.assertEqual(saved["built"],"2013-02-01T00:00:00+00:00")
            prior=(out/FILE).read_bytes()
            d["summary"][0]["recommendation"]="mean3"
            archive()
            for refresh in (False,True):
                with self.assertRaisesRegex(ValueError,"summary does not match"):
                    publish(out,previous,"2013-03-01T00:00:00+00:00",refresh)
                self.assertEqual((out/FILE).read_bytes(),prior)
if __name__=="__main__":unittest.main()
