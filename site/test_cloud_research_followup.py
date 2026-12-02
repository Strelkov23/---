import unittest
from urllib.parse import urlsplit,parse_qs
import cloud_research_history as H
import cloud_research_followup as F
from test_cloud_research_history import draft,report,STAMP
def make_history(kind,ref):
    d=draft()
    c=d["evidence"][0];c.update(id=ref,kind=kind)
    d["rows"][0]["ref"]=ref
    if kind=="signal":c["url"]="diagnostics.html"
    if kind=="paper":
        c.update(doi="10.1234/abc",scope="metadata_only",url="https://doi.org/10.1234/abc")
        d["hashes"]["literature.json"]="c"*64
    return H.advance(H.blank(),report(d),STAMP)
COORD={"schema":1,"rows":[{"id":"trade","year":2025,"routes":[{"model":"balance","title":"Баланс","state":"verify_inputs"},{"model":"capital","title":"Капитал","state":"prepare_assumptions"}]}]}
class FollowupTests(unittest.TestCase):
    def test_exact_signal_and_current_route_state(self):
        d=F.collect(make_history("signal","signal-trade"),COORD,STAMP,{})
        row=d["rows"][0]
        self.assertEqual(row["state"],"review_diagnostic")
        self.assertEqual(row["current_year"],2025)
        self.assertEqual([r["state"] for r in row["routes"]],["verify_inputs","prepare_assumptions"])
        self.assertEqual(parse_qs(urlsplit(row["routes"][0]["href"]).query),{"task":["trade"],"model":["balance"]})
        self.assertIn("прежние выводы не переносятся",F.render(d))
    def test_unmatched_and_external_evidence(self):
        for kind,ref,state in [("signal","signal-trade-other","review_route_missing"),("news","news-1","review_source"),("paper","paper-abcd","review_literature")]:
            row=F.collect(make_history(kind,ref),COORD,STAMP,{})["rows"][0]
            self.assertEqual(row["state"],state)
            self.assertEqual(row["routes"],[])
    def test_missing_and_invalid_coordination(self):
        self.assertFalse(F.collect(H.blank(),COORD,STAMP,{})["rows"])
        with self.assertRaises(ValueError):F.collect(H.blank(),{"schema":1,"rows":COORD["rows"]*2},STAMP,{})
if __name__=="__main__":unittest.main()
