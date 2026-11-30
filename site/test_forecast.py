import unittest
import forecast as f
class ForecastTests(unittest.TestCase):
    def test_trend_and_seasonal(self):
        y=list(range(1,25))
        self.assertAlmostEqual(f.predict(y,3,"trend8",None),27)
        self.assertEqual(f.predict(y,1,"seasonal",None),13)
        self.assertEqual(f.predict(y,6,"seasonal",None),18)
        self.assertEqual(f.predict(y,3,"trend8",(0,25)),25)
    def test_gap_and_no_leakage(self):
        self.assertEqual(f.tail({2000:1,2002:2,2003:3}),[(2002,2),(2003,3)])
        values=[(2000+i,2*i+1) for i in range(30)]
        r=f.evaluate(values,3,False,None)
        self.assertEqual(r["selected"],"drift5")
        self.assertEqual(r["point"],65)
        self.assertEqual(r["holdout"][r["selected"]]["mae"],0)
        self.assertEqual(r["holdout"][r["selected"]]["n"],5)
        self.assertEqual(r["skill_vs_last_pct"],100)
        self.assertEqual(r["range_check"]["covered"],5)
        self.assertEqual(r["range_check"]["radius"],0)
        flat=f.evaluate([(2000+i,1) for i in range(30)],1,False,None)
        self.assertIsNone(flat["skill_vs_last_pct"])
        self.assertTrue(all(x["target"]<=r["selection_cutoff"] for rows in r["development_folds"].values() for x in rows))
        self.assertTrue(all(x["target"]>=r["holdout_start"] for rows in r["holdout_folds"].values() for x in rows))
        changed=values[:-3]+[(t,100000) for t,_ in values[-3:]]
        q=f.evaluate(changed,3,False,None)
        self.assertEqual(q["selected"],r["selected"])
        self.assertEqual(q["range_check"]["radius"],r["range_check"]["radius"])
        self.assertLess(q["range_check"]["covered"],5)
    def test_insufficient(self):
        self.assertIsNone(f.evaluate([(i,float(i)) for i in range(10)],1,False,None))
    def test_month(self):
        self.assertEqual(f.period_name(f.month_index("2026-12")+1,True),"2027-01")


    def test_multivariate_no_future_leakage(self):
        codes=f.MULTI_CODES
        def fixture():
            compare={c:dict(title=c,unit="%",values={str(1990+i):float((i*(j+1))%11+i/4) for i in range(35)}) for j,c in enumerate(codes)}
            catalog={c:dict(source="https://example.org/"+c) for c in codes}
            return compare,catalog
        compare,catalog=fixture()
        r=f.multivariate(compare,catalog,"2026-11-30")
        self.assertEqual(r["status"],"calculated")
        self.assertEqual(len(r["results"]),3)
        for q in r["results"]:
            self.assertEqual(len(q["folds"]),5)
            self.assertTrue(all(x["training_target_end"]==x["origin"] and x["target"]-x["origin"]==q["horizon"] for x in q["folds"]))
            self.assertEqual([x["target"] for x in q["folds"]],[x["target"] for x in q["baseline_folds"]])
            self.assertEqual(q["model"]["penalty"],1)
        origin=r["results"][0]["folds"][0]["origin"]
        for c in codes:
            for t in range(origin+1,2025):
                compare[c]["values"][str(t)]=99999.0
        changed=f.multivariate(compare,catalog,"2026-11-30")
        self.assertAlmostEqual(r["results"][0]["folds"][0]["prediction"],changed["results"][0]["folds"][0]["prediction"])
        compare,catalog=fixture()
        del compare[codes[1]]["values"]["2020"]
        self.assertEqual(f.multivariate(compare,catalog,"2026-11-30")["status"],"insufficient")
        del compare[codes[1]]
        self.assertEqual(f.multivariate(compare,catalog,"2026-11-30")["status"],"missing_series")
    def test_ridge_constant_feature(self):
        point,model=f.ridge([([1,1],3) for _ in range(12)],[1,1])
        self.assertEqual(point,3)
        self.assertEqual(model["standardized_coefficients"],[0,0])


    def test_paired_agent_review(self):
        def folds(errors):
            return [dict(origin=2000+i,target=2001+i,actual=0,prediction=e,error=e) for i,e in enumerate(errors)]
        baseline=folds([2]*5)
        stable=f.paired_review(folds([1]*5),baseline)
        self.assertEqual(stable["status"],"descriptive_advantage")
        self.assertEqual(stable["wins"],5)
        self.assertEqual(stable["leave_one_out_min"],1)
        fragile=f.paired_review(folds([0,2,2,2,2]),baseline)
        self.assertEqual(fragile["status"],"fragile_advantage")
        self.assertEqual(fragile["ties"],4)
        self.assertEqual(fragile["leave_one_out_min"],0)
        self.assertEqual(f.paired_review(folds([3]*5),baseline)["status"],"baseline_not_beaten")
        bad=folds([1]*5);bad[0]["actual"]=1
        with self.assertRaises(ValueError):f.paired_review(bad,baseline)
        bad=folds([1]*5);bad[0]["error"]=99
        with self.assertRaises(ValueError):f.paired_review(bad,baseline)
    def test_agent_range_cutoff(self):
        codes=f.MULTI_CODES
        compare={c:dict(title=c,unit="%",values={str(1970+i):float((i*(j+1))%11+i/4) for i in range(55)}) for j,c in enumerate(codes)}
        catalog={c:dict(source="https://example.org/"+c) for c in codes}
        r=f.multivariate(compare,catalog,"2026-11-30")
        a=f.forecast_agent(r,"2026-11-30")
        self.assertEqual(a["status"],"reviewed")
        self.assertEqual(len(a["rows"]),3)
        for q in a["rows"]:
            e=q["early_range"]
            self.assertLessEqual(e["last_development_target"],e["first_control_origin"])
            self.assertEqual(len(e["folds"]),5)
            self.assertAlmostEqual(q["comparison"]["mae_advantage"],q["baseline_mae"]-q["model_mae"])
        cutoff=a["rows"][0]["early_range"]["first_control_origin"]
        for c in codes:
            for t in range(cutoff+1,2025):
                compare[c]["values"][str(t)]=99999.0
        changed=f.forecast_agent(f.multivariate(compare,catalog,"2026-11-30"),"2026-11-30")
        self.assertEqual(a["rows"][0]["early_range"]["radius"],changed["rows"][0]["early_range"]["radius"])
        self.assertEqual(f.forecast_agent({"results":[]},"2026-11-30")["status"],"insufficient")


    def test_independent_agent_audit(self):
        from copy import deepcopy
        from agent_verification import check_sector,check_forecasts,check_signals
        from economic_ai_agents import sector_dossiers
        b=dict(names=["A","B"],output=[100,200],flows=[[10,40],[30,20]])
        p=dict(year=2021,names=b["names"],output=b["output"],A=[[.1,.2],[.3,.1]],imported=[.1,.2])
        r=sector_dossiers(b,p,{"sectors.json":"a"*64,"price-data.json":"b"*64})
        self.assertTrue(all(x["state"]=="reproduced" for x in check_sector(r,b,p)))
        bad=deepcopy(r);bad["rows"][0]["import_direct"]+=1
        self.assertEqual(check_sector(bad,b,p)[0]["state"],"mismatch")
        codes=f.MULTI_CODES
        compare={c:dict(title=c,unit="%",values={str(1970+i):float((i*(j+1))%11+i/4) for i in range(55)}) for j,c in enumerate(codes)}
        catalog={c:dict(source="https://example.org/"+c) for c in codes}
        data=dict(multivariate=f.multivariate(compare,catalog,"2026-11-30"))
        self.assertTrue(all(x["state"]=="reproduced" for x in check_forecasts(data,compare)))
        bad=deepcopy(data);bad["multivariate"]["results"][0]["holdout"]["mae"]+=1
        self.assertEqual(check_forecasts(bad,compare)[0]["state"],"mismatch")
        bad=deepcopy(compare);bad[codes[0]]["values"]["2020"]+=1
        self.assertTrue(all(x["state"]=="mismatch" for x in check_forecasts(data,bad)))
        from automatic_signals import diagnostic
        c=dict(id="s",code="s",group="wdi",title="Test",unit="%",frequency="годовая",source="https://example.org/s",count=10)
        values={str(2016+i):float(i*i) for i in range(10)}
        values["2025"]=1000.0
        row=diagnostic(c,list(values.items()),"2026-11-30");row["history_n"]=row["n"]
        self.assertEqual(row["state"],"unusual")
        self.assertEqual(check_signals({"rows":[row]},[c],{"wdi":{"s":{"values":values}}})[0]["state"],"reproduced")
        row["score"]+=1
        self.assertEqual(check_signals({"rows":[row]},[c],{"wdi":{"s":{"values":values}}})[0]["state"],"mismatch")
