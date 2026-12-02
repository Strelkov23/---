import unittest
import development_research_queue as q

class ResearchQueueTests(unittest.TestCase):
    def setUp(self):
        names={r[4] for r in q.RULES.values()}|{"regional-mining-energy.json","economic-ai-agents.json"}
        self.m={"data_fingerprint":"a"*64,"files":{n:{"sha256":"b"*64} for n in names}}
        self.agent={"baseline":"verified","sha256":"b"*64,"states":{x:"ok" for x in q.AGENTS}}
        self.report={"fingerprint":"a"*64,"cases":[{"id":"a","title":"A","state":"calculated","current":{"verified":list(names),"checks":{k:"within" for k in q.RULES}}}]}
    def test_constraint_matrix_does_not_infer_joint_feasibility(self):
        c=self.report["cases"][0]
        c["endYear"]=2030
        c["current"]["fingerprint"]=self.report["fingerprint"]
        c["current"]["checks"]["investment"]="constraint"
        c["current"]["verified"].remove("regional-mining-energy.json")
        self.report["cases"].append({"id":"b","state":"unavailable","current":None,"endYear":2035})
        result=q.constraint_matrix(self.report,self.m)
        rows={r["id"]:r for r in result["rows"]}
        self.assertEqual(len(rows),8)
        self.assertEqual(rows["investment"]["blocked"],1)
        self.assertEqual(rows["regional"]["cells"][0],{"case":"a","state":"unknown","inputVerified":False})
        self.assertEqual(result["cases"][0]["screen"],"constraint")
        self.assertEqual(result["cases"][1]["counts"]["unknown"],8)
        self.assertFalse(result["jointFeasibilityEstablished"])
        self.assertFalse(result["financingEstablished"])
        c["current"]["fingerprint"]="c"*64
        self.assertEqual(q.constraint_matrix(self.report,self.m)["cases"][0]["counts"]["unknown"],8)
    def test_constraint_matrix_all_within_still_not_joint_plan(self):
        c=self.report["cases"][0]
        c["current"]["fingerprint"]=self.report["fingerprint"]
        result=q.constraint_matrix(self.report,self.m)
        self.assertEqual(result["cases"][0]["screen"],"within_separate_screens")
        self.assertFalse(result["jointFeasibilityEstablished"])
        self.report["cases"].append(c)
        with self.assertRaises(ValueError):q.constraint_matrix(self.report,self.m)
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

class ShadowHistoryTests(unittest.TestCase):
    def receipt(self,day,actual=20):
        import development_research_execution as x
        return {"fingerprint":"a"*64,"built":f"2026-12-{day:02d}T00:00:00+00:00","researchExecution":{"shadowValidation":{"scope":x.SHADOW_SCOPE,"planningEligibleCount":0,"series":[{"code":"SL.TLF.TOTL.IN","unit":"persons","origin":2023,"rows":[{"year":2024,"actual":actual,"last":18,"drift":20}],"mae":{"last":abs(actual-18),"drift":abs(actual-20)}}]}}}
    def test_history_dedup_bounds_and_unavailable(self):
        from development_public_replay import shadow_history
        h=shadow_history(None,self.receipt(1))
        self.assertEqual(len(h["versions"]),1)
        self.assertFalse(h["adopted"])
        self.assertEqual(shadow_history({"shadowHistory":h},self.receipt(2)),h)
        self.assertEqual(shadow_history({"shadowHistory":h},{"researchExecution":{}}),h)
        for day in range(2,12):
            h=shadow_history({"shadowHistory":h},self.receipt(day,20+day))
        self.assertEqual(len(h["versions"]),8)
        self.assertEqual(h["versions"][0]["built"],self.receipt(4)["built"])
        self.assertEqual(h["versions"][-1]["rows"][0]["mae"]["drift"],11)
    def test_invalid_prior_history_and_clock(self):
        from development_public_replay import shadow_history
        h=shadow_history(None,self.receipt(2))
        self.assertEqual(shadow_history({"shadowHistory":h},self.receipt(1,25)),h)
        h["versions"][0]["rows"][0]["mae"]["drift"]=-1
        clean=shadow_history({"shadowHistory":h},self.receipt(3))
        self.assertEqual(len(clean["versions"]),1)
        self.assertEqual(clean["versions"][0]["built"],self.receipt(3)["built"])

if __name__=="__main__":
    unittest.main()
