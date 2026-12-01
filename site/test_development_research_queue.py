import unittest
import development_research_queue as q

class ResearchQueueTests(unittest.TestCase):
    def setUp(self):
        names={r[4] for r in q.RULES.values()}|{"regional-mining-energy.json","economic-ai-agents.json"}
        self.m={"data_fingerprint":"a"*64,"files":{n:{"sha256":"b"*64} for n in names}}
        self.agent={"baseline":"verified","sha256":"b"*64,"states":{x:"ok" for x in q.AGENTS}}
        self.report={"fingerprint":"a"*64,"cases":[{"id":"a","title":"A","state":"calculated","current":{"verified":list(names),"checks":{k:"within" for k in q.RULES}}}]}
    def test_constraints_and_unknown(self):
        self.report["cases"][0]["current"]["checks"].update(sector="constraint",enterprises="unknown")
        r=q.build(self.report,self.agent,self.m)
        self.assertEqual(r["counts"],{"needs_data":1,"review_constraint":1})
        self.assertEqual(r["tasks"][0]["owner"],"discovery")
        self.assertTrue(q.validate(r,self.report,self.m))
        r["tasks"][0]["state"]="completed"
        with self.assertRaises(ValueError):q.validate(r,self.report,self.m)
    def test_unavailable_not_success(self):
        self.report["cases"][0].update(state="unavailable",current=None)
        r=q.build(self.report,self.agent,self.m)
        self.assertEqual(len(r["tasks"]),1)
        self.assertEqual(r["tasks"][0]["state"],"needs_data")
    def test_unverified_source(self):
        self.report["cases"][0]["current"]["checks"]["regional"]="constraint"
        self.report["cases"][0]["current"]["verified"].remove("regional-mining-energy.json")
        r=q.build(self.report,self.agent,self.m)
        self.assertEqual(r["tasks"][0]["state"],"needs_data")
    def test_missing_check(self):
        self.assertEqual(set(q.scenario_checks({},"target").values()),{"unknown"})
        d={"review":{"variants":[{"id":"target","checks":[{"domain":"macro","label":"Инвестиции","state":"constraint"}]}]}}
        self.assertEqual(q.scenario_checks(d,"target")["investment"],"constraint")

if __name__=="__main__":
    unittest.main()
