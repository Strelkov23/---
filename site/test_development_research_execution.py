import hashlib
import json
import tempfile
import unittest
from pathlib import Path
import development_research_execution as x

class ExecutionTests(unittest.TestCase):
    def setUp(self):
        self.m={"data_fingerprint":"a"*64,"built":"2026-12-01T00:00:00Z","files":{}}
        self.q={"fingerprint":"a"*64,"tasks":[{"id":"scenario-labor"},{"id":"scenario-regional"}]}
        self.r={"dataset":"wdi","kind":"fact","frequency":"annual","territory":"Россия","series":"SL.TLF.TOTL.IN","title":"Labor force","unit":"persons","source":"https://example.org","period":"2024","value":"42"}
    def test_exact_identity(self):
        a=x.exact_observations({"rows":[self.r,{**self.r,"period":"2026"},{**self.r,"territory":"Москва"}]},x.CODES["scenario-labor"],2025)
        self.assertEqual(len(a),1);self.assertEqual(a[0]["year"],2024);self.assertEqual(a[0]["value"],42)
        self.assertEqual(x.exact_observations({"rows":[self.r,{**self.r,"unit":"million"}]},x.CODES["scenario-labor"],2025),[])
        self.assertEqual(x.exact_observations({"rows":[self.r,self.r]},x.CODES["scenario-labor"],2025),[])
    def test_verified_execution(self):
        with tempfile.TemporaryDirectory() as d:
            raw=json.dumps({"schema":1,"rows":[self.r]}).encode()
            (Path(d)/x.OBS).write_bytes(raw)
            self.m["files"][x.OBS]={"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
            result=x.execute(d,self.m,self.q)
            self.assertTrue(x.validate(result,self.q,self.m))
            self.assertEqual(result["counts"]["evidence_found"],1)
            self.assertEqual(result["counts"]["not_configured"],1)
            self.assertFalse(result["rows"][0]["taskResolved"])
            (Path(d)/x.OBS).write_bytes(raw+b" ")
            failed=x.execute(d,self.m,self.q)
            self.assertEqual(failed["rows"][0]["state"],"inputs_unavailable")
            self.assertEqual(failed["rows"][0]["findings"],[])
            result["rows"][0]["taskResolved"]=True
            with self.assertRaises(ValueError):x.validate(result,self.q,self.m)
    def test_admission(self):
        code=self.r["series"]
        candidate={"status":"ok","title":self.r["title"],"unit":self.r["unit"],"definition":"Labor force definition","success":"2026-01-01T00:00:00Z","values":{"2024":42,"2025":43,"2026":44}}
        def screen(rows,record=candidate):
            return x.observation_admission({"rows":rows},{"rows":{code:record}},[code],2025)["rows"][0]
        r=screen([self.r])
        self.assertEqual((r["state"],r["matchingYears"],r["newYears"]),("candidate_extension",1,1))
        self.assertFalse(r["planningEligible"])
        self.assertEqual(screen([])["state"],"candidate_new_series")
        self.assertEqual(screen([self.r],{**candidate,"values":{"2024":42}})["state"],"already_registered")
        self.assertEqual(screen([self.r],{**candidate,"values":{"2024":41}})["state"],"conflict")
        self.assertEqual(screen([self.r],{**candidate,"unit":"millions"})["state"],"conflict")
        self.assertEqual(screen([self.r],{**candidate,"unit":""})["state"],"insufficient_metadata")
        self.assertEqual(screen([self.r,self.r])["state"],"conflict")
        self.assertEqual(screen([self.r],{**candidate,"status":"error"})["state"],"no_candidate")
    def test_unrelated_archive(self):
        with self.assertRaises(ValueError):x.execute(".",self.m,{**self.q,"fingerprint":"b"*64})

if __name__=="__main__":unittest.main()
