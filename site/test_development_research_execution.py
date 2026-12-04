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
            self.assertEqual(result["counts"]["inputs_unavailable"],1)
            self.assertFalse(result["rows"][0]["taskResolved"])
            (Path(d)/x.OBS).write_bytes(raw+b" ")
            failed=x.execute(d,self.m,self.q)
            self.assertEqual(failed["rows"][0]["state"],"inputs_unavailable")
            self.assertEqual(failed["rows"][0]["findings"],[])
            result["rows"][0]["taskResolved"]=True
            with self.assertRaises(ValueError):x.validate(result,self.q,self.m)
    def test_acquisition_shared_allowlist_on_verified_archive(self):
        # Synthetic WDI archive with scenario and approved sector reference
        # requests, matching the publisher's combined acquisition policy.
        import economic_ai_discovery as D
        import series
        from copy import deepcopy
        codes=["SL.TLF.TOTL.IN","NV.AGR.TOTL.KD","NV.IND.MANF.KD"]
        stamp=self.m["built"]
        wd=D.blank()
        wd.update(built=stamp,catalog_status="ok",catalog_checked=stamp,catalog_success=stamp)
        for code in codes:
            wd["rows"][code]=dict(url=series.api(code),status="ok",title="Synthetic test series",unit="test",definition="Synthetic fixture, not economic data",values={"2024":42},checked=stamp,success=stamp)
        wd["planning_priority"]=dict(requested=codes,attempted=codes,populated=codes)
        D.validate(wd)
        with tempfile.TemporaryDirectory() as d:
            raw=json.dumps(wd).encode()
            (Path(d)/x.WDI).write_bytes(raw)
            self.m["files"][x.WDI]={"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
            result=x.execute(d,self.m,self.q)
            self.assertEqual(result["acquisition"],wd["planning_priority"])
            self.assertTrue(x.validate(result,self.q,self.m))
            for bad in (
                dict(requested=["NV.UNKNOWN.INVALID"],attempted=[],populated=[]),
                dict(requested=[codes[0],codes[0]],attempted=[],populated=[]),
                dict(requested=codes,attempted=[codes[0]],populated=[codes[1]]),
                dict(requested=[codes[0]],attempted=[codes[1]],populated=[]),
                dict(requested=[{}],attempted=[],populated=[]),
            ):
                corrupt=deepcopy(result)
                corrupt["acquisition"]=bad
                with self.assertRaises(ValueError):x.validate(corrupt,self.q,self.m)
            corrupt=deepcopy(result)
            corrupt["sources"]=[dict(s,state="unavailable",sha256=None) if s["name"]==x.WDI else s for s in corrupt["sources"]]
            with self.assertRaises(ValueError):x.validate(corrupt,self.q,self.m)

    def test_release_preflight(self):
        import provenance
        import economic_ai_discovery as D
        with tempfile.TemporaryDirectory() as d:
            public=Path(d)
            wd=D.blank()
            files={x.WDI:wd,x.OBS:{"schema":1,"rows":[self.r]}}
            for name,data in files.items():
                raw=json.dumps(data).encode()
                (public/name).write_bytes(raw)
                self.m["files"][name]={"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
            self.m["schema"]=provenance.SCHEMA
            self.m["data_fingerprint"]=provenance.fingerprint(self.m["files"])
            (public/"data-manifest.json").write_text(json.dumps(self.m))
            report=x.release_preflight(public)
            self.assertEqual(report["routes"],len(set(x.CODES)|set(x.CONTEXT_TASKS)|x.CORPORATE_TASKS))
            self.assertEqual(sum(report["counts"].values()),report["routes"])
            (public/x.WDI).write_text("{}")
            with self.assertRaisesRegex(ValueError,"Required research archive input unavailable"):
                x.release_preflight(public)
            self.m["data_fingerprint"]="b"*64
            (public/"data-manifest.json").write_text(json.dumps(self.m))
            with self.assertRaisesRegex(ValueError,"Invalid preflight manifest"):
                x.release_preflight(public)

    def test_contextual_research_routes(self):
        import regional_manufacturing as R
        from unittest.mock import patch
        regional={"rows":[{"group":"total","level":"Регион","year":2024,"region":"A","value":10},{"group":"total","level":"Регион","year":2024,"region":"B","value":None},{"group":"total","level":"Страна","year":2024,"region":"Россия","value":100}]}
        programmes={"mode":"manual documentary snapshot","rows":[{"id":"social","scope":"Отдельная госпрограмма, федеральный бюджет","unit":"млн руб.","year":2025,"title":"Социальная поддержка граждан","actual":42,"actual_source":"https://base.garant.ru/411685101/"}]}
        q={"fingerprint":self.q["fingerprint"],"tasks":[{"id":"scenario-regional"},{"id":"scenario-programmes"}]}
        with tempfile.TemporaryDirectory() as d:
            for name,data in [(x.REGIONAL,regional),(x.PROGRAMMES,programmes)]:
                raw=json.dumps(data).encode()
                (Path(d)/name).write_bytes(raw)
                self.m["files"][name]={"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
            with patch.object(R,"quality"):
                result=x.execute(d,self.m,q)
                self.assertTrue(x.validate(result,q,self.m))
                self.assertEqual(result["counts"]["evidence_found"],2)
                self.assertEqual(result["rows"][0]["findings"][0]["value"],1)
                self.assertEqual(result["rows"][1]["findings"][0]["value"],42)
                self.assertTrue(all(not r["taskResolved"] for r in result["rows"]))
                (Path(d)/x.REGIONAL).write_text("{}")
                self.assertEqual(x.execute(d,self.m,q)["rows"][0]["state"],"inputs_unavailable")
            result["rows"][1]["findings"][0]["source"]="https://example.org/"
            with self.assertRaises(ValueError):x.validate(result,q,self.m)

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
        disjoint=screen([self.r],{**candidate,"values":{"2025":43}})
        self.assertEqual(disjoint["state"],"unverified_overlap")
        self.assertEqual((disjoint["registeredYears"],disjoint["candidateYears"],disjoint["matchingYears"],disjoint["newYears"]),(1,1,0,1))
        self.assertFalse(disjoint["planningEligible"])
        self.assertEqual(screen([self.r],{**candidate,"values":{"2024":41}})["state"],"conflict")
        self.assertEqual(screen([self.r],{**candidate,"unit":"millions"})["state"],"conflict")
        self.assertEqual(screen([self.r],{**candidate,"unit":""})["state"],"insufficient_metadata")
        self.assertEqual(screen([self.r,self.r])["state"],"conflict")
        self.assertEqual(screen([self.r,{**self.r,"period":"2023","source":"https://other.example"}])["state"],"conflict")
        self.assertEqual(screen([{**self.r,"source":""}])["state"],"conflict")
        self.assertEqual(screen([self.r],{**candidate,"status":"error"})["state"],"no_candidate")
    def test_reference_supplement(self):
        code=self.r["series"]
        candidate={"status":"ok","title":self.r["title"],"unit":self.r["unit"],"definition":"Labor force definition","success":"2026-01-01T00:00:00Z","url":"https://api.worldbank.org/v2/country/RUS/indicator/"+code+"?format=json&per_page=200","values":{"2024":42,"2025":43,"2026":44}}
        normalized={"rows":[self.r]}
        discovered={"rows":{code:candidate}}
        sources=[{"name":x.OBS,"state":"verified","sha256":"a"*64},{"name":x.WDI,"state":"verified","sha256":"b"*64}]
        screen=x.observation_admission(normalized,discovered,[code],2025)
        supplement=x.reference_supplement(normalized,discovered,screen,sources,2025)
        self.assertEqual(supplement["observationCount"],1)
        self.assertEqual(supplement["series"][0]["values"],{"2025":"43"})
        self.assertFalse(supplement["series"][0]["planningEligible"])
        self.assertEqual(normalized["rows"],[self.r])
        missing=x.observation_admission(None,discovered,[code],2025)
        self.assertEqual(missing["rows"][0]["state"],"inputs_unavailable")
        self.assertEqual(x.reference_supplement(None,discovered,missing,sources,2025)["series"],[])
        self.assertEqual(x.reference_supplement(normalized,discovered,screen,sources[:1],2025)["series"],[])
        conflict={"rows":{code:{**candidate,"values":{"2024":41,"2025":43}}}}
        self.assertEqual(x.reference_supplement(normalized,conflict,x.observation_admission(normalized,conflict,[code],2025),sources,2025)["series"],[])
        disjoint={"rows":{code:{**candidate,"values":{"2025":43}}}}
        self.assertEqual(x.reference_supplement(normalized,disjoint,x.observation_admission(normalized,disjoint,[code],2025),sources,2025)["series"],[])
    def test_single_pass_subset_preserves_conflicts_and_missingness(self):
        code=self.r["series"]
        other=[{**self.r,"dataset":"other"},{**self.r,"territory":"Москва"},{**self.r,"series":"UNRELATED"},{**self.r,"frequency":"monthly"}]
        matching=[self.r,{**self.r,"period":"2026"},{**self.r,"period":"invalid"},dict(self.r)]
        archive={"schema":1,"rows":other+matching}
        subset=x.planning_observation_subset(archive,[code])
        self.assertEqual(subset["rows"],matching)
        self.assertIsNone(x.planning_observation_subset(None,[code]))
        self.assertEqual(x.planning_observation_subset(archive,[])["rows"],[])
        self.assertEqual(x.exact_observations(archive,[code],2025),x.exact_observations(subset,[code],2025))
        candidate={"status":"ok","title":self.r["title"],"unit":self.r["unit"],"definition":"Labor force definition","success":"2026-01-01T00:00:00Z","values":{"2024":42,"2025":43}}
        discovered={"rows":{code:candidate}}
        original=x.observation_admission(archive,discovered,[code],2025)
        self.assertEqual(original,x.observation_admission(subset,discovered,[code],2025))
        self.assertEqual(original["rows"][0]["state"],"conflict")
    def test_shadow_forward_only_and_rolling_origin(self):
        code=self.r["series"]
        normalized={"rows":[{**self.r,"period":str(y),"value":str(v)} for y,v in zip(range(2018,2023),(10,12,14,16,18))]}
        series={"code":code,"unit":"persons","state":"candidate_extension","values":{"2017":"8","2023":"20","2024":"25","2025":"30","2026":"100"}}
        trial=x.shadow_validation(normalized,{"series":[series]},2025)["series"][0]
        self.assertEqual(trial["trainCount"],5)
        self.assertEqual([r["year"] for r in trial["rows"]],[2023,2024,2025])
        self.assertEqual(trial["rows"][0],{"year":2023,"actual":20.0,"last":18.0,"drift":20.0})
        self.assertEqual(trial["rows"][1]["last"],20.0)
        self.assertEqual(trial["rows"][1]["drift"],22.0)
        self.assertLess(trial["mae"]["drift"],trial["mae"]["last"])
        self.assertFalse(trial["planningEligible"])
        self.assertEqual(x.shadow_validation(normalized,{"series":[{**series,"state":"candidate_new_series"}]},2025)["series"],[])
        self.assertEqual(x.shadow_validation(normalized,{"series":[{**series,"values":{"2024":"25"}}]},2025)["series"],[])
        self.assertEqual(x.shadow_validation({"rows":normalized["rows"][1:]},{"series":[series]},2025)["series"],[])
    def test_shadow_history_rejects_mixed_identity(self):
        code=self.r["series"]
        history=[{**self.r,"period":str(y),"value":str(y)} for y in range(2018,2023)]
        series={"code":code,"unit":"persons","state":"candidate_extension","values":{"2023":"42"}}
        def run(rows):
            return x.shadow_validation({"rows":rows},{"series":[series]},2025)
        self.assertEqual(run(history)["coverage"][0]["state"],"evaluated")
        for extra in ({**history[0],"dataset":"other"},{**history[0],"territory":"Москва"},{**history[0],"kind":"scenario"},{**history[0],"frequency":"monthly"}):
            self.assertEqual(run(history+[extra]),run(history))
        for altered in ([*history,history[0]],[{**history[0],"source":"https://other.example"},*history[1:]], [{**history[0],"unit":"million"},*history[1:]], [{**history[0],"title":"Other definition"},*history[1:]], [{**history[0],"value":None},*history[1:]]):
            self.assertEqual(run(altered)["series"],[])
            self.assertEqual(run(altered)["coverage"][0]["state"],"missing_history")

    def test_shadow_coverage_accounts_for_every_candidate(self):
        code=self.r["series"]
        normalized={"rows":[{**self.r,"period":str(y),"value":str(v)} for y,v in zip(range(2018,2023),(10,12,14,16,18))]}
        series={"code":code,"unit":"persons","state":"candidate_extension","values":{"2023":"20","2024":"25"}}
        def coverage(history,s):
            return x.shadow_validation(history,{"series":[s]},2025)["coverage"]
        self.assertEqual(coverage(normalized,series),[{"code":code,"state":"evaluated","tested":2}])
        self.assertEqual(coverage(normalized,{**series,"state":"candidate_new_series"})[0]["state"],"new_series")
        self.assertEqual(coverage(None,series)[0]["state"],"inputs_unavailable")
        self.assertEqual(coverage({"rows":[]},series)[0]["state"],"missing_history")
        self.assertEqual(coverage({"rows":normalized["rows"][1:]},series)[0]["state"],"short_history")
        self.assertEqual(coverage(normalized,{**series,"values":{"2024":"25"}})[0]["state"],"no_forward_window")
        self.assertEqual(coverage(normalized,{**series,"values":{"2023":"1e101"}})[0]["state"],"numeric_limit")
    def test_shadow_method_screen_distinct_targets_and_robust_gain(self):
        def row(year,last,drift):
            return {"year":year,"actual":100,"last":100+last,"drift":100+drift}
        favorable=[row(y,10,5) for y in range(2021,2024)]
        result=x.shadow_method_screen(favorable)
        self.assertEqual(result["state"],"candidate_for_review")
        self.assertEqual(result["relativeGain"],.5)
        self.assertEqual(result["wins"],3)
        self.assertFalse(result["adopted"])
        self.assertEqual(x.shadow_method_screen(favorable[:2])["state"],"insufficient_targets")
        self.assertEqual(x.shadow_method_screen([row(y,0,0) for y in range(2021,2024)])["state"],"baseline_exact")
        self.assertEqual(x.shadow_method_screen([row(2021,100,0),row(2022,1,2),row(2023,1,2)])["state"],"no_robust_gain")
        self.assertEqual(x.shadow_method_screen([row(y,100,95) for y in range(2021,2024)])["state"],"no_robust_gain")
        with self.assertRaises(ValueError):x.shadow_method_screen([favorable[0]]*3)
    def test_documented_missing_unit_is_reference_only(self):
        code="NE.GDI.FTOT.KD"
        candidate={"status":"ok","title":"Gross fixed capital formation (constant 2015 US$)","unit":"","definition":"This indicator is expressed in constant prices. The reference year for this adjustment is 2015. This indicator is expressed in United States dollars.","success":"2026-12-01T18:06:53+00:00","url":"https://api.worldbank.org/v2/country/RUS/indicator/"+code+"?format=json&per_page=200","values":{str(y):100+y for y in range(1991,2026)}}
        normalized={"rows":[]}
        discovered={"rows":{code:candidate}}
        sources=[{"name":x.OBS,"state":"verified","sha256":"a"*64},{"name":x.WDI,"state":"verified","sha256":"b"*64}]
        admission=x.observation_admission(normalized,discovered,[code],2025)
        self.assertEqual(admission["rows"][0]["state"],"candidate_new_series")
        supplement=x.reference_supplement(normalized,discovered,admission,sources,2025)
        self.assertEqual(supplement["observationCount"],35)
        self.assertEqual(supplement["series"][0]["unit"],"constant 2015 US$")
        self.assertEqual(supplement["series"][0]["unitOrigin"],"provider_title_and_definition")
        self.assertFalse(supplement["series"][0]["planningEligible"])
        self.assertEqual(candidate["unit"],"")
        self.assertEqual(x.discovered_observations(discovered,[code],2025)[0]["unit"],"constant 2015 US$")
        self.assertEqual(x.reference_unit(code,{**candidate,"definition":"Changed definition"}),("","unavailable"))
        self.assertEqual(x.reference_unit("NE.GDI.TOTL.ZS",candidate),("","unavailable"))
        self.assertEqual(x.reference_unit(code,{**candidate,"title":"Gross fixed capital formation (current US$)"}),("","unavailable"))
        self.assertEqual(x.reference_unit(code,{**candidate,"unit":"USD"}),("USD","provider_field"))
    def test_investment_experiment_uses_only_prior_years(self):
        values={str(y):str(100*1.1**(y-2015)) for y in range(2015,2027)}
        s={"code":x.INVESTMENT_CODE,"unit":"constant 2015 US$","state":"candidate_new_series","values":values}
        result=x.investment_experiment({"series":[s]},2025)
        self.assertEqual(result["state"],"calculated")
        self.assertEqual(result["observations"],11)
        self.assertEqual([r["year"] for r in result["rows"]],list(range(2021,2026)))
        self.assertAlmostEqual(result["latestGrowth"],10)
        self.assertAlmostEqual(result["mae"]["median5"],0)
        self.assertFalse(result["adopted"])
        self.assertFalse(result["planningEligible"])
        altered={**s,"values":{**values,"2025":"1000","2026":"1"}}
        changed=x.investment_experiment({"series":[altered]},2025)
        self.assertEqual(changed["rows"][-1]["median5"],result["rows"][-1]["median5"])
        self.assertNotEqual(changed["latestGrowth"],result["latestGrowth"])
        self.assertEqual(x.investment_experiment({"series":[{**s,"unit":"current US$"}]},2025)["state"],"unavailable")
        gap={**s,"values":{k:v for k,v in values.items() if k!="2020"}}
        self.assertEqual(x.investment_experiment({"series":[gap]},2025)["state"],"insufficient_history")
    def test_investment_gdp_link_matches_closed_years(self):
        levels={str(y):str(100+y-2000+(y-2000)**2) for y in range(2000,2027)}
        s={"code":x.INVESTMENT_CODE,"unit":"constant 2015 US$","state":"candidate_new_series","values":levels}
        gdp={str(y):100*(float(levels[str(y)])/float(levels[str(y-1)])-1) for y in range(2001,2027)}
        result=x.investment_gdp_link({"series":[s]},gdp,2025)
        self.assertEqual(result["state"],"calculated")
        self.assertEqual(result["full"]["count"],25)
        self.assertAlmostEqual(result["full"]["correlation"],1)
        self.assertEqual(result["recent"]["count"],10)
        self.assertEqual(result["lastYear"],2025)
        self.assertFalse(result["adopted"])
        self.assertFalse(result["planningEligible"])
        self.assertEqual(x.investment_gdp_link({"series":[s]},{},2025)["state"],"insufficient_pairs")
        self.assertIsNone(x.investment_gdp_link({"series":[s]},{y:0 for y in gdp},2025)["full"]["correlation"])
        row={**self.r,"series":x.GDP_GROWTH_CODE,"title":"Реальный прирост ВВП","unit":"% за год","period":"2025","value":"2"}
        self.assertEqual(x.gdp_growth_observations({"rows":[row,{**row,"period":"2026"}]},2025),{"2025":2.0})
        self.assertEqual(x.gdp_growth_observations({"rows":[row,row]},2025),{})
        for change in ({"dataset":"other"},{"territory":"Москва"},{"kind":"scenario"},{"frequency":"monthly"}):
            self.assertEqual(x.gdp_growth_observations({"rows":[{**row,**change}]},2025),{})
            self.assertEqual(x.gdp_growth_observations({"rows":[row,{**row,**change}]},2025),{"2025":2.0})
        self.assertEqual(x.gdp_growth_observations({"rows":[{**row,"unit":"руб."}]},2025),{})
    def test_unrelated_archive(self):
        with self.assertRaises(ValueError):x.execute(".",self.m,{**self.q,"fingerprint":"b"*64})

if __name__=="__main__":unittest.main()
