import unittest
from economic_ai_planning import *
STAMP="2026-11-27T15:00:00+00:00"
def fixture():
    return {"schema":1,"rows":[dict(id=k,title=k,year=2025,status="ordinary",value=1,age=0,note="test",codes=["a","b"]) for k in RULES]}
class PlanningTests(unittest.TestCase):
    def test_signal(self):
        d=fixture();d["rows"][0]["status"]="signal"
        self.assertEqual(build(d,STAMP)["rows"][0]["priority"],"investigate")
    def test_stale(self):
        d=fixture();d["rows"][0].update(status="signal",age=3)
        self.assertEqual(build(d,STAMP)["rows"][0]["priority"],"refresh_first")
    def test_missing(self):
        d=fixture();d["rows"][0].update(status="missing",value=None,year=None,age=None)
        self.assertEqual(build(d,STAMP)["rows"][0]["priority"],"data_required")
    def test_incomplete(self):
        d=fixture();d["rows"].pop()
        with self.assertRaises(ValueError):build(d,STAMP)
    def test_short(self):
        d=fixture();d["rows"][0]["status"]="short"
        self.assertEqual(build(d,STAMP)["counts"]["history_required"],1)
    def test_sensitivity_requires_diagnostic_review(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        d=fixture();d["rows"][0].update(status="signal",robustness=dict(eligible=9,signals=4,classification="sensitive"))
        result=build(d,STAMP)
        self.assertEqual(result["rows"][0]["priority"],"investigate")
        with TemporaryDirectory() as tmp:
            tasks=model_passports(Path(tmp),result,STAMP)["tasks"]
            self.assertEqual(tasks[0]["state"],"verify_diagnostic")
            self.assertEqual(tasks[0]["robustness"]["classification"],"sensitive")
        d["rows"][0]["robustness"]["classification"]="stable_signal"
        with self.assertRaises(ValueError):build(d,STAMP)
    def test_routes(self):
        self.assertEqual(len(build(fixture(),STAMP)["rows"]),13)

    def test_model_passports(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        import json
        with TemporaryDirectory() as tmp:
            out=Path(tmp);planning=build(fixture(),STAMP)
            missing=model_passports(out,planning,STAMP)
            self.assertEqual(len(missing["tasks"]),13)
            self.assertTrue(all(m["state"]=="missing_inputs" for m in missing["models"]))
            names=[str(i) for i in range(19)]
            matrix=[[0]*19 for _ in names]
            base=dict(names=names,output=[100]*19,demand=[50]*19)
            sectors=dict(base,flows=matrix,effects=matrix)
            prices=dict(base,year=2021,compatible=True,A=matrix,imported=[.1]*19,residual=[.9]*19)
            def put(name,data):
                (out/name).write_text(json.dumps(data),encoding="utf-8")
            put("sectors.json",sectors);put("price-data.json",prices)
            put("compare.json",{"test":{"values":{"2025":1}}})
            put("forecast.json",{"multivariate":{"results":[{"horizon":1}]}})
            d=model_passports(out,planning,STAMP)
            by={m["id"]:m for m in d["models"]}
            self.assertTrue(all(m["state"]=="needs_assumptions" for m in by.values()))
            self.assertEqual(len(by["capital"]["inputs"][0]["sha256"]),64)
            self.assertEqual(next(t for t in d["tasks"] if t["id"]=="trade")["models"],["substitution","feasibility"])
            self.assertTrue(all(t["state"]=="prepare_assumptions" for t in d["tasks"]))
            prices["output"][0]=101
            put("price-data.json",prices)
            d=model_passports(out,planning,STAMP)
            self.assertEqual(next(m for m in d["models"] if m["id"]=="capital")["state"],"review_inputs")
            stale=fixture();stale["rows"][0]["age"]=3
            q=model_passports(out,build(stale,STAMP),STAMP)
            self.assertEqual(next(t for t in q["tasks"] if t["id"]==stale["rows"][0]["id"])["state"],"verify_diagnostic")
            (out/"price-data.json").write_text("invalid",encoding="utf-8")
            q=model_passports(out,planning,STAMP)
            self.assertEqual(next(m for m in q["models"] if m["id"]=="price")["state"],"missing_inputs")


    def test_agent_coordination(self):
        from agent_coordination import coordinate,MODEL_DOMAINS
        from copy import deepcopy
        models=[dict(id=k,title=k,href="scenario.html",state="needs_assumptions",limit="Conditional") for k in MODEL_DOMAINS]
        task=dict(id="t",diagnostic="Test",year=2025,question="Check",source_codes=["WDI"],models=["balance","labor"],state="prepare_assumptions")
        planning=dict(model_passports=dict(models=models,tasks=[task]))
        agents=dict(statistical_dossiers=dict(rows=[dict(id="s",title="Signal",period="2025")]))
        audit=dict(domains=[dict(domain="sector",state="checked",count=1),dict(domain="macro",state="checked",count=1),dict(domain="signal",state="checked",count=2)],rows=[dict(domain=k,id=i,state="reproduced") for k,i in [("sector","0"),("signal","s"),("signal_source","s"),("macro","t")]])
        catalog=[dict(id="s",code="WDI")]
        def run():return coordinate(planning,agents,audit,catalog,{})
        r=run();self.assertEqual(r["counts"]["prepare_assumptions"],1)
        self.assertEqual(r["counts"]["verify_arithmetic"],1)
        self.assertEqual(r["rows"][0]["routes"][1]["state"],"verify_arithmetic")
        self.assertEqual(r["rows"][0]["routes"][1]["arithmetic"],"not_covered")
        audit["rows"][0]["state"]="mismatch"
        self.assertEqual(run()["rows"][0]["routes"][0]["state"],"verify_arithmetic")
        audit["rows"][1]["state"]="mismatch"
        self.assertEqual(run()["counts"]["verify_arithmetic"],2)
        models[0]["state"]="review_inputs"
        self.assertEqual(run()["counts"]["verify_inputs"],1)
        task["state"]="verify_diagnostic"
        self.assertEqual(run()["counts"]["verify_diagnostic"],2)
        task["state"]="prepare_assumptions";models[0]["state"]="needs_assumptions"
        task["source_codes"]=["OTHER"]
        self.assertEqual(run()["rows"][0]["signals"],[])
        audit["domains"][0]["state"]="unavailable"
        self.assertEqual(run()["rows"][0]["routes"][0]["arithmetic"],"unavailable")
        audit["rows"].append(deepcopy(audit["rows"][0]))
        with self.assertRaises(ValueError):run()

    def test_agent_release_crosscheck(self):
        from agent_release import crosscheck
        from copy import deepcopy
        c=dict(rows=[dict(id="t",year=2025,source_codes=["A"],question="Q",signals=[dict(id="s",code="A",period="2025",state="reproduced")],routes=[dict(model="balance",href="scenario.html",arithmetic="reproduced",state="prepare_assumptions",blockers=[])])],counts=dict(verify_diagnostic=0,verify_inputs=0,verify_arithmetic=0,prepare_assumptions=1))
        s=dict(rows=[dict(id="t",observation=dict(year=2025,codes=["A"]),question="Q",signals=[dict(id="s",code="A",period="2025",audit="reproduced")],models=[dict(id="balance",href="scenario.html",arithmetic="reproduced")],blockers=[],state="research_draft")],counts=dict(verify_first=0,research_draft=1))
        self.assertEqual(crosscheck(c,s),1)
        for modify in (
            lambda x:x["rows"][0]["models"][0].update(arithmetic="mismatch"),
            lambda x:x["rows"][0]["signals"][0].update(period="2024"),
            lambda x:x["rows"][0]["observation"].update(year=2024),
            lambda x:x["rows"][0]["models"].clear(),
            lambda x:x["counts"].update(research_draft=2),
            lambda x:x["rows"].append(deepcopy(x["rows"][0])),
            lambda x:x["rows"][0].update(state="verify_first"),
        ):
            bad=deepcopy(s);modify(bad)
            with self.assertRaises(ValueError):crosscheck(c,bad)
        bad=deepcopy(c);bad["rows"][0]["routes"][0]["blockers"]=["arithmetic"]
        with self.assertRaises(ValueError):crosscheck(bad,s)


class MacroAuditTests(unittest.TestCase):
    def test_paired_annual_signal(self):
        import macro_audit as M
        a,b,op=M.RULES["manufacturing"]
        x={str(y):10+(y%4)**2 for y in range(2010,2026)}
        x["2025"]=100
        data={a:{"values":x},b:{"values":{str(y):5 for y in range(2010,2026)}}}
        r=M.reproduce(data,(a,b,op),2025)
        self.assertEqual(r["year"],2025)
        self.assertEqual(r["value"],95)
        self.assertEqual(r["status"],"signal")
        self.assertEqual(r["history_count"],10)
        del x["2024"]
        self.assertEqual(M.reproduce(data,(a,b,op),2025)["status"],"missing")
    def test_robustness_grid(self):
        import macro_audit as M
        changes={y:float((y%7)+1) for y in range(2010,2025)}
        changes[2025]=1000
        self.assertEqual(M.robustness(changes,2025),dict(eligible=9,signals=9,classification="stable_signal"))
        self.assertEqual(M.robustness({},2025),dict(eligible=0,signals=0,classification="incomplete"))
        self.assertEqual(M.robustness(changes,2025),M.robustness(changes|{2026:999999},2025))
    def test_ratio_missing_and_zero(self):
        import macro_audit as M
        a,b,op=M.RULES["fixed-savings"]
        data={a:{"values":{"2023":20,"2024":25,"2025":27}},b:{"values":{"2023":10,"2024":0,"2025":-1}}}
        r=M.reproduce(data,(a,b,op),2025)
        self.assertEqual(r["year"],2023)
        self.assertEqual(r["value"],200)
        self.assertEqual(r["age"],2)
        self.assertEqual(M.reproduce({},(a,b,op),2025)["year"],None)
    def test_full_registry_and_tampering(self):
        import macro_audit as M
        report={"schema":1,"built":STAMP,"closed_year":2025,"window":10,"threshold":3.5,"min_history":5,"rows":[dict(id=k,title=k,codes=list(rule[:2]),formula=M.FORMULAS[rule[2]],sources=[None,None],**M.reproduce({},rule,2025)) for k,rule in M.RULES.items()]}
        self.assertEqual(len(M.audit(report,{},{})),13)
        self.assertTrue(all(r["state"]=="reproduced" for r in M.audit(report,{},{})))
        report["rows"][0]["robustness"]["signals"]=9
        self.assertEqual(M.audit(report,{},{})[0]["state"],"mismatch")
        report["rows"][0]["robustness"]["signals"]=0
        report["rows"][0]["value"]=1
        self.assertEqual(M.audit(report,{},{})[0]["state"],"mismatch")
        report["rows"].pop()
        with self.assertRaises(ValueError):M.audit(report,{},{})

class HypothesesTests(unittest.TestCase):
    def fixtures(self):
        import research_hypotheses as H
        obs=dict(year=2025,value=3.0,unit="%",status="signal",formula="test",codes=["a","b"],limit="test")
        p={"schema":1,"rows":[dict(id=k,priority="investigate" if i<2 else "monitor",year=2025,inputs=["a","b"]) for i,k in enumerate(H.RULES)]}
        b={"schema":1,"rows":[dict(id=k,title=k,observation=dict(obs),state="verify_first" if i==1 else "research_draft",blockers=["inputs"] if i==1 else [],models=[dict(id="balance",href="atlas.html",state="needs_assumptions",arithmetic="reproduced",limit="test")]) for i,k in enumerate(H.RULES)]}
        return b,p
    def test_hypotheses(self):
        import research_hypotheses as H
        b,p=self.fixtures();d=H.build(b,p,STAMP,{})
        self.assertEqual(d["counts"],{"proposed":1,"requires_verification":1})
        self.assertTrue(all(r["test_result"]=="not_run" and r["hypothesis"]!=r["alternative"] and r["required_evidence"] for r in d["rows"]))
        self.assertIn("Альтернативное объяснение",H.render(d))
        self.assertIn("Проверка не запускалась",H.render(d))
    def test_blocked_and_empty(self):
        import research_hypotheses as H
        b,p=self.fixtures();p["rows"][0]["priority"]="refresh_first";p["rows"][1]["priority"]="monitor"
        d=H.build(b,p,STAMP,{})
        self.assertFalse(d["rows"]);self.assertIn("Нет активных сигналов",H.render(d))
    def test_invalid_signal_and_registry(self):
        import research_hypotheses as H
        b,p=self.fixtures();b["rows"][0]["observation"]["value"]=float("nan")
        with self.assertRaises(ValueError):H.build(b,p,STAMP,{})
        b,p=self.fixtures();b["rows"][0]["observation"]["year"]=2024
        with self.assertRaises(ValueError):H.build(b,p,STAMP,{})
        b,p=self.fixtures();b["rows"].pop()
        with self.assertRaises(ValueError):H.build(b,p,STAMP,{})
    def test_output_escaping(self):
        import research_hypotheses as H
        b,p=self.fixtures();b["rows"][0]["title"]="<script>alert(1)</script>"
        b["rows"][0]["models"][0]["href"]="javascript:alert(1)"
        s=H.render(H.build(b,p,STAMP,{}))
        self.assertNotIn("<script>",s);self.assertNotIn("javascript:",s)

if __name__=="__main__":unittest.main()
