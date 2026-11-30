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

if __name__=="__main__":unittest.main()
