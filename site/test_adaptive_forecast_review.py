import unittest
import adaptive_forecast_review as A
import economic_ai_forecast_trials as T
import economic_ai_forecast_tournament as C
STAMP="2026-12-02T09:00:00+00:00"
KEY=dict(code="TEST",source="https://example.org/data",unit="%",horizon=1)
def fixture():
    targets=[];rows=[]
    for year in range(2020,2026):
        origin=str(year-1);target=str(year)
        issued=f"{year-1}-12-01T00:00:00+00:00";seen=f"{year}-12-01T00:00:00+00:00"
        targets.append(dict(origin=origin,target=target,issued=issued,candidate=10,naive=0,actual=10,seen=seen))
        rows.append(dict(KEY,origin=origin,target=target,issued=issued,predictions={"last":0,"mean3":10},actual=10,seen=seen))
    t=dict(KEY,methods=["last","mean3"],candidate="mean3",selected="2019-01-01T00:00:00+00:00",selection_n=12,targets=targets)
    t["result"]=T.result(t)
    ledger=T.empty();ledger["trials"]=[t]
    competition=C.empty();competition.update(rows=rows,summary=C.summarize(rows))
    run=dict(horizon=1,selected="last",development={"last":{},"mean3":{}},holdout_folds={m:[dict(origin=str(y-1),target=str(y),actual=10,prediction=p,error=p-10) for y in range(2021,2026)] for m,p in (("last",0),("mean3",10))})
    current={"series":[dict(KEY,title="Показатель",history=[{"period":str(y),"value":10} for y in range(2020,2026)],results=[run])]}
    return current,ledger,competition
class AdaptiveReviewTests(unittest.TestCase):
    def row(self,current,ledger,competition):
        return A.collect(current,ledger,competition,STAMP,{})["rows"][0]
    def test_candidate_with_all_gates(self):
        current,ledger,competition=fixture()
        r=self.row(current,ledger,competition)
        self.assertEqual(r["state"],"review_candidate")
        self.assertEqual(r["corroborated"],6)
        self.assertEqual(r["first_vintage"]["candidate_mae"],0)
        self.assertEqual(r["selected"],"last")
        self.assertIn("Кандидат на рассмотрение",A.render(A.collect(current,ledger,competition,STAMP,{})))
        current["series"][0]["results"][0]["selected"]="mean3"
        self.assertEqual(self.row(current,ledger,competition)["state"],"already_selected")
    def test_selected_historical_robustness(self):
        current,ledger,competition=fixture()
        run=current["series"][0]["results"][0]
        for rows in run["holdout_folds"].values():
            for fold in rows:fold["error"]=fold["prediction"]-fold["actual"]
        run["selected"]="mean3"
        report=A.collect(current,ledger,competition,STAMP,{})
        self.assertEqual(report["historical_robustness"]["descriptive_advantage"],1)
        self.assertEqual(report["rows"][0]["selected_robustness"]["wins"],5)
        self.assertEqual(report["rows"][0]["state"],"already_selected")
        run["selected"]="last"
        report=A.collect(current,ledger,competition,STAMP,{})
        self.assertEqual(report["historical_robustness"]["baseline_not_beaten"],1)
        self.assertEqual(report["rows"][0]["state"],"review_candidate")
        run["holdout_folds"]["last"][0]["error"]=99
        with self.assertRaises(ValueError):A.collect(current,ledger,competition,STAMP,{})
    def test_revision_and_missing_data(self):
        current,ledger,competition=fixture()
        for o in current["series"][0]["history"]:o["value"]=0
        self.assertEqual(self.row(current,ledger,competition)["state"],"revision_reversal")
        current["series"][0]["history"].pop()
        self.assertEqual(self.row(current,ledger,competition)["state"],"revision_missing")
    def test_historical_guard(self):
        current,ledger,competition=fixture()
        for o in current["series"][0]["results"][0]["holdout_folds"]["mean3"]:o.update(prediction=100,error=90)
        self.assertEqual(self.row(current,ledger,competition)["state"],"historical_guard")
    def test_no_trial_and_conflicting_evidence(self):
        current,ledger,competition=fixture()
        self.assertEqual(self.row(current,T.empty(),competition)["state"],"no_trial")
        competition["rows"][0]["predictions"]["mean3"]=11
        competition["summary"]=C.summarize(competition["rows"])
        with self.assertRaises(ValueError):self.row(current,ledger,competition)
    def test_rotated_evidence(self):
        current,ledger,competition=fixture()
        competition["rows"].pop()
        competition["summary"]=C.summarize(competition["rows"])
        self.assertEqual(self.row(current,ledger,competition)["state"],"revision_missing")
if __name__=="__main__":unittest.main()
