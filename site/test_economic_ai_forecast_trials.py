import unittest
from economic_ai_forecast_trials import *
def row(y,actual=None,trend=10):
    return dict(code="X",source="https://example.org",unit="u",horizon=1,origin=str(y-1),target=str(y),issued=f"{y-1}-12-01T00:00:00+00:00",predictions={"last":12,"trend8":trend},actual=actual,seen=f"{y+1}-01-01T00:00:00+00:00" if actual is not None else None)
def source(rows):
    d=tournament.empty();d["rows"]=rows;d["summary"]=tournament.summarize(rows);return d
class TrialTests(unittest.TestCase):
    def initial(self):
        rows=[row(y,10) for y in range(2000,2012)]
        return rows,advance(empty(),source(rows),"2013-01-01T00:00:00+00:00")
    def test_freeze(self):
        rows,d=self.initial()
        self.assertEqual(len(d["trials"]),1);self.assertEqual(d["trials"][0]["candidate"],"trend8");self.assertEqual(d["trials"][0]["targets"],[])
    def test_no_retro_enrolment(self):
        rows,d=self.initial()
        d=advance(d,source(rows+[row(2014,10)]),"2015-01-01T00:00:00+00:00")
        self.assertEqual(d["trials"][0]["targets"],[])
    def test_confirm(self):
        rows,d=self.initial()
        for y in range(2014,2026,2):
            r=row(y);rows.append(r)
            d=advance(d,source(rows),r["issued"])
            r["actual"]=10;r["seen"]=f"{y+1}-01-01T00:00:00+00:00"
            # Score next time without replaying time backwards.
            if y==2024:d=advance(d,source(rows),r["seen"])
        self.assertEqual(d["trials"][0]["result"]["status"],"confirmed")
    def test_no_improvement(self):
        t={"targets":[dict(actual=10,candidate=20,naive=12) for _ in range(TARGETS)]}
        self.assertEqual(result(t)["status"],"not_confirmed")
    def test_missing(self):
        t={"targets":[dict(actual=10,candidate=10,naive=12) for _ in range(TARGETS-1)]+[dict(actual=None,candidate=10,naive=12)]}
        self.assertEqual(result(t)["status"],"collecting")
    def test_changed_frozen(self):
        rows,d=self.initial();r=row(2014);rows.append(r)
        d=advance(d,source(rows),r["issued"]);r["predictions"]["trend8"]=11
        with self.assertRaises(ValueError):advance(d,source(rows),"2014-01-01T00:00:00+00:00")
    def test_future_and_backdated_history_are_atomic(self):
        from copy import deepcopy
        rows,d=self.initial()
        saved=deepcopy(d)
        for ledger,stamp in (
            (source(rows),"2012-01-01T00:00:00+00:00"),
            (source(rows+[row(2014,10)]),"2013-12-01T00:00:00+00:00"),
            (source(rows+[row(2015)]),"2013-12-01T00:00:00+00:00"),
            ({**source(rows),"built":"2014-01-01T00:00:00+00:00"},"2013-12-01T00:00:00+00:00"),
        ):
            with self.assertRaises(ValueError):advance(d,ledger,stamp)
            self.assertEqual(d,saved)
    def test_frozen_first_observation_cannot_change(self):
        from copy import deepcopy
        rows,d=self.initial()
        r=row(2014);rows.append(r)
        advance(d,source(rows),r["issued"])
        r.update(actual=10,seen="2015-01-01T00:00:00+00:00")
        advance(d,source(rows),r["seen"])
        saved=deepcopy(d)
        for changed in (dict(actual=11),dict(seen="2015-01-02T00:00:00+00:00"),dict(actual=None,seen=None)):
            corrupt=deepcopy(rows)
            corrupt[-1].update(changed)
            with self.assertRaises(ValueError):advance(d,source(corrupt),"2015-01-03T00:00:00+00:00")
            self.assertEqual(d,saved)
        equivalent=deepcopy(rows)
        equivalent[-1]["seen"]="2014-12-31T23:00:00-01:00"
        advance(d,source(equivalent),"2015-01-03T00:00:00+00:00")
        self.assertEqual(d["trials"],saved["trials"])
    def test_summary_must_match_archived_observations(self):
        from copy import deepcopy
        rows=[row(y,10) for y in range(2000,2012)]
        valid=source(rows)
        for change in ({"n":99},{"recommendation":None},{"holdout":{"last":0,"trend8":0}}):
            altered=deepcopy(valid)
            altered["summary"][0].update(change)
            ledger=empty()
            original=deepcopy(ledger)
            with self.assertRaisesRegex(ValueError,"Tournament summary"):
                advance(ledger,altered,"2013-01-01T00:00:00+00:00")
            self.assertEqual(ledger,original)
        altered=deepcopy(valid)
        altered["summary"]=[]
        with self.assertRaisesRegex(ValueError,"Tournament summary"):
            advance(empty(),altered,"2013-01-01T00:00:00+00:00")
        self.assertEqual(len(advance(empty(),valid,"2013-01-01T00:00:00+00:00")["trials"]),1)
    def test_offline_build_cannot_rewind_trial_archive(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        # Synthetic observations only.
        rows,d=self.initial()
        rows.append(row(2014))
        advance(d,source(rows),rows[-1]["issued"])
        with TemporaryDirectory() as directory:
            previous=Path(directory)/"previous";previous.mkdir()
            out=Path(directory)/"out";out.mkdir()
            path=previous/FILE
            def archive():
                path.write_text(json.dumps(d),encoding="utf-8")
                (previous/"data-manifest.json").write_text(json.dumps({"files":{FILE:provenance.file_info(path)}}),encoding="utf-8")
            archive()
            with self.assertRaisesRegex(ValueError,"time moved backwards"):
                publish(out,previous,"2013-11-30T23:59:59+00:00",False)
            self.assertFalse((out/FILE).exists())
            publish(out,previous,"2014-01-01T00:00:00+00:00",False)
            saved=read(out/FILE)
            self.assertEqual(saved["trials"],d["trials"])
            self.assertEqual(saved["built"],"2014-01-01T00:00:00+00:00")
            prior=(out/FILE).read_bytes()
            d["built"]=None
            archive()
            with self.assertRaisesRegex(ValueError,"history is newer"):
                publish(out,previous,"2013-11-30T23:59:59+00:00",False)
            self.assertEqual((out/FILE).read_bytes(),prior)
if __name__=="__main__":unittest.main()
