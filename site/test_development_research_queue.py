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
    def test_agent_timestamp_and_exact_hash(self):
        import hashlib,json,tempfile
        from pathlib import Path
        from unittest.mock import patch
        import economic_ai_agents
        d={"built":"2026-12-01T11:09:00+00:00","agents":[{"id":a,"state":"ok"} for a in q.AGENTS]}
        raw=json.dumps(d).encode()
        m={**self.m,"built":"2026-12-01T11:09:01+00:00","files":{**self.m["files"],"economic-ai-agents.json":{"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest()}}}
        with tempfile.TemporaryDirectory() as tmp, patch.object(economic_ai_agents,"validate",return_value=True):
            path=Path(tmp)/"economic-ai-agents.json";path.write_bytes(raw)
            self.assertEqual(q.agent_context(Path(tmp),m)["baseline"],"verified")
            self.assertEqual(q.agent_context(Path(tmp),{**m,"built":"2026-12-02T11:09:01+00:00"})["baseline"],"unverified")
            path.write_bytes(raw+b" ")
            self.assertEqual(q.agent_context(Path(tmp),m)["baseline"],"unverified")
    def test_missing_check(self):
        self.assertEqual(set(q.scenario_checks({},"target").values()),{"unknown"})
        d={"review":{"variants":[{"id":"target","checks":[{"domain":"macro","label":"Инвестиции","state":"constraint"}]}]}}
        self.assertEqual(q.scenario_checks(d,"target")["investment"],"constraint")


class AutonomousReplayTests(unittest.TestCase):
    def setUp(self):
        self.manifest={"data_fingerprint":"a"*64,"files":{"compare.json":{"sha256":"b"*64}}}
        self.report={"fingerprint":"a"*64,"base":{"year":2025},"years":5}
    def audit(self):
        from development_public_replay import autonomous_audit
        return autonomous_audit(self.report,self.manifest)
    def test_missing_not_adopted(self):
        result=self.audit()
        self.assertFalse(result["adopted"])
        self.assertEqual(result["forecast"]["state"],"unavailable")
        self.assertEqual(result["research"]["tasks"],[])
    def test_verified_forecast(self):
        def point(origin):
            return {"origin":origin,"outcomeYear":origin+1,"adaptive":100.0,
                    "weights":[.25]*4,"training":[{"origin":y,"outcomeYear":y+1} for y in range(origin-5,origin)]}
        self.report["adaptiveForecast"]={"state":"calculated","adopted":False,"results":[
            {"years":1,"state":"calculated","current":point(2025),"count":5,
             "evaluated":[point(y) for y in range(2020,2025)],
             "metrics":{"adaptive":2.0,"equal":3.0,"flat":4.0,"median10":5.0}},
            {"years":3,"state":"unavailable"},{"years":5,"state":"unavailable"}]}
        result=self.audit()
        self.assertEqual(result["forecast"]["rows"][0]["mape"]["adaptive"],2.0)
        self.report["adaptiveForecast"]["results"][0]["current"]["training"][0]["outcomeYear"]=2026
        with self.assertRaises(AssertionError):self.audit()
    def test_reject_unverified_admission(self):
        self.report["admission"]={"state":"calculated","fingerprint":"a"*64,"adopted":False,
                                  "source":{"name":"compare.json","sha256":"c"*64}}
        with self.assertRaises(AssertionError):self.audit()
    def test_bridge_matches_selected_scenario_and_agent_assignments(self):
        from development_public_replay import verify_research_bridge
        checks={k:"within" for k in q.RULES}
        checks.update(labor="constraint",enterprises="unknown")
        rows=[{"id":k,"state":checks[k],"owner":q.RULES[k][2],"taskResolved":False,"planningEligible":False} for k in ("labor","enterprises")]
        bridge={"state":"calculated","reference":"target","rows":rows}
        report={"agentBridge":bridge}
        self.assertTrue(verify_research_bridge(report,"target",checks))
        self.assertFalse(verify_research_bridge({},"target",checks))
        with self.assertRaises(ValueError):verify_research_bridge(report,"central",checks)
        bridge["rows"]=rows[:1]
        with self.assertRaises(ValueError):verify_research_bridge(report,"target",checks)
        bridge["rows"]=rows+[rows[0]]
        with self.assertRaises(ValueError):verify_research_bridge(report,"target",checks)
        bridge["rows"]=rows
        rows[0]["owner"]="planning"
        with self.assertRaises(ValueError):verify_research_bridge(report,"target",checks)
        rows[0]["owner"]="coverage";rows[0]["taskResolved"]=True
        with self.assertRaises(ValueError):verify_research_bridge(report,"target",checks)
    def test_reject_adoption(self):
        self.report["adaptiveForecast"]={"state":"calculated","adopted":True}
        with self.assertRaises(AssertionError):self.audit()

if __name__=="__main__":
    unittest.main()
