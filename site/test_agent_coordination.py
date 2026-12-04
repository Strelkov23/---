"""Regression coverage for task coordination when verification evidence is missing."""
import unittest
from copy import deepcopy
from agent_coordination import coordinate, macro_ready, MODEL_DOMAINS, domain_state, signal_state
from research_synthesis import synthesize


class CoordinatorEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.task=dict(id="task", diagnostic="Test", year=2025, question="Check?", source_codes=["X"],
                       state="prepare_assumptions", models=["balance"])
        models=[dict(id=k,title=k,href="atlas.html",state="needs_assumptions",
                     limit="Conditional",assumptions=[],checks=[]) for k in MODEL_DOMAINS]
        self.planning={"model_passports":{"tasks":[self.task],"models":models}}
        self.agents={"statistical_dossiers":{"rows":[]},"literature_dossiers":{"rows":[]}}
        self.audit={"domains":[{"domain":"sector","state":"checked","count":1},
                               {"domain":"macro","state":"checked","count":1}],
                    "rows":[{"domain":"sector","id":"source","state":"reproduced"},
                            {"domain":"macro","id":"task","state":"reproduced"}]}
        self.diag={"rows":[dict(id="task",title="Test",year=2025,codes=["X"],value=1,
                                unit="index",status="signal",formula="X",note="Conditional")]}

    def states(self,audit):
        c=coordinate(self.planning,self.agents,audit,[],{})
        s=synthesize(self.diag,self.planning,self.agents,audit,{},[],{})
        return c["rows"][0]["routes"][0],s["rows"][0]

    def test_complete_evidence(self):
        route,brief=self.states(self.audit)
        self.assertEqual(route["state"],"prepare_assumptions")
        self.assertEqual(brief["state"],"research_draft")

    def test_fail_closed(self):
        for variant in ("absent","unavailable","count","missing","mismatch","boolean"):
            with self.subTest(variant=variant):
                audit=deepcopy(self.audit)
                if variant=="absent":audit["domains"].pop()
                if variant=="unavailable":audit["domains"][1]["state"]="unavailable"
                if variant=="count":audit["domains"][1]["count"]=2
                if variant=="missing":audit["rows"].pop()
                if variant=="mismatch":audit["rows"][1]["state"]="mismatch"
                if variant=="boolean":audit["domains"][1]["count"]=True
                route,brief=self.states(audit)
                self.assertEqual(route["state"],"verify_arithmetic")
                self.assertEqual(brief["state"],"verify_first")
                self.assertIn("arithmetic",route["blockers"])
                self.assertIn("arithmetic",brief["blockers"])

    def test_model_domain_inventory(self):
        for count in (0,2,True,None):
            with self.subTest(count=count):
                audit=deepcopy(self.audit)
                audit["domains"][0]["count"]=count
                route,brief=self.states(audit)
                self.assertEqual(route["arithmetic"],"unavailable")
                self.assertEqual(route["state"],"verify_arithmetic")
                self.assertEqual(brief["state"],"verify_first")

    def test_uncovered_labor_route(self):
        self.task["models"]=["labor"]
        route,brief=self.states(self.audit)
        self.assertEqual(route["arithmetic"],"not_covered")
        self.assertEqual(route["state"],"verify_arithmetic")
        self.assertEqual(brief["state"],"verify_first")

    def test_signal_inventory_requires_paired_rows(self):
        domains={"signal":{"state":"checked","count":2}}
        checks={("signal","x"):"reproduced",("signal_source","x"):"reproduced"}
        self.assertEqual(signal_state(domains,checks,"x"),"reproduced")
        self.assertEqual(signal_state(domains,checks,"missing"),"unavailable")
        self.assertEqual(signal_state(domains,{("signal","x"):"reproduced",("signal_source","y"):"reproduced"},"x"),"unavailable")
        for count in (True,1,3):
            self.assertEqual(signal_state({"signal":{"state":"checked","count":count}},checks,"x"),"unavailable")
        self.assertEqual(signal_state({"signal":{"state":"unavailable","count":2}},checks,"x"),"unavailable")
        self.assertEqual(signal_state(domains,{**checks,("signal_source","x"):"mismatch"},"x"),"mismatch")

    def test_duplicate_route(self):
        self.task["models"]=["balance","balance"]
        with self.assertRaises(ValueError):
            coordinate(self.planning,self.agents,self.audit,[],{})


if __name__=="__main__":
    unittest.main()
