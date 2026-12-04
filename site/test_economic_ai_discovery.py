import unittest
from economic_ai_discovery import *
STAMP="2026-11-27T03:17:00+00:00"
def metadata(page):
    return [{"page":1,"pages":1,"total":2},[{"id":"NY.TEST","source":{"id":"2"},"name":"Test","unit":"USD","sourceNote":"Definition"},{"id":"SL.TEST","source":{"id":"2"},"name":"Labour","unit":"%","sourceNote":"Definition"}]]
def observation(code):
    return [{"pages":1,"total":3,"lastupdated":"2026-01-01"},[{"countryiso3code":"RUS","indicator":{"id":code},"date":y,"value":v} for y,v in [("1990",7),("2025",3),("2024",None)]]]
class DiscoveryTests(unittest.TestCase):
    def test_discovery(self):
        self.assertEqual(set(discover({"SL.TEST"},metadata)),{"NY.TEST"})
    def test_coverage_candidates_prioritize_underrepresented_domains(self):
        rows={"NY.OLD1":{},"NY.OLD2":{},"SL.OLD":{}}
        candidates={code:{} for code in ("NY.OLD1","NY.NEW","SL.NEW1","SL.NEW2","EG.NEW1","EG.NEW2")}
        self.assertEqual(coverage_candidates(candidates,rows,4),["EG.NEW1","SL.NEW1","EG.NEW2","NY.NEW"])
        self.assertEqual(coverage_candidates(candidates,rows,0),[])
        self.assertEqual(len(coverage_candidates(candidates,rows,100)),5)
        self.assertEqual(len(rows),3)
        with self.assertRaises(ValueError):coverage_candidates(candidates,rows,-1)
    def test_coverage_selection_keeps_existing_records(self):
        rows={"NY.A":{"status":"metadata_missing"}}
        candidates={"NY.A":{},"NY.B":{},"SL.A":{}}
        self.assertEqual(coverage_candidates(candidates,rows,1),["SL.A"])
    def test_import(self):
        data=advance(blank(),{"SL.TEST"},STAMP,True,metadata,observation)
        self.assertEqual(validate(data)["discovery_observations"],1)
        self.assertEqual(data["rows"]["NY.TEST"]["values"],{"2025":3.0})
    def test_balanced_queue(self):
        rows={}
        for i in range(40):
            rows["NY.NEW"+str(i)]=dict(status="waiting",checked=None)
        for i in range(12):
            rows["NY.OLD"+str(i)]=dict(status="ok",checked="2026-10-01T00:00:00+00:00")
        for i in range(8):
            rows["NY.ERR"+str(i)]=dict(status="error",checked="2026-11-01T00:00:00+00:00")
        selected=[code for code,_ in refresh_queue(rows,STAMP)]
        self.assertEqual(len(selected),MAX_BATCH)
        self.assertEqual(sum(code.startswith("NY.ERR") for code in selected),RETRY_BATCH)
        self.assertEqual(sum(code.startswith("NY.OLD") for code in selected),3)
        self.assertEqual(sum(code.startswith("NY.NEW") for code in selected),3)
    def test_freshness_after_failed_update(self):
        data=advance(blank(),set(),STAMP,True,metadata,observation)
        self.assertEqual(freshness(data,STAMP)["fresh"],2)
        def fail(*a):raise OSError()
        now="2026-12-28T03:17:00+00:00"
        data=advance(data,set(),now,True,fail,fail)
        metrics=freshness(data,now)
        self.assertEqual(metrics["stale"],2)
        self.assertEqual(metrics["cached_after_error"],2)
        self.assertEqual(metrics["fresh"],0)
        self.assertEqual(metrics["pending"],0)
    def test_offline(self):
        def fail(*a):self.fail("Unexpected network")
        self.assertEqual(advance(blank(),set(),STAMP,False,fail,fail)["rows"],{})
    def test_error_retains(self):
        data=advance(blank(),set(),STAMP,True,metadata,observation)
        def fail(*a):raise OSError()
        data=advance(data,set(),"2026-12-28T03:17:00+00:00",True,fail,fail)
        self.assertEqual(data["rows"]["NY.TEST"]["values"],{"2025":3.0})
        self.assertEqual(data["rows"]["NY.TEST"]["status"],"error")
    def test_wrong_country(self):
        d=observation("NY.TEST");d[1][0]["countryiso3code"]="USA"
        with self.assertRaises(ValueError):values_from_payload(d,"NY.TEST",STAMP)
    def test_incomplete(self):
        def bad(p):
            x=metadata(p);x[0]["total"]=3;return x
        with self.assertRaises(ValueError):discover(set(),bad)
    def test_changed_definition(self):
        data=advance(blank(),set(),STAMP,True,metadata,observation)
        def changed(p):
            x=metadata(p);x[1][0]["sourceNote"]="Changed";return x
        def fail(*a):raise OSError()
        data=advance(data,set(),"2026-12-05T03:17:00+00:00",True,changed,fail)
        self.assertEqual(data["rows"]["NY.TEST"]["values"],{})
    def test_null_withdrawal(self):
        data=advance(blank(),set(),STAMP,True,metadata,observation)
        def empty(code):
            x=observation(code);x[1][1]["value"]=None;return x
        data=advance(data,set(),"2026-12-28T03:17:00+00:00",True,metadata,empty)
        self.assertEqual(data["rows"]["NY.TEST"]["status"],"empty")
        self.assertEqual(data["rows"]["NY.TEST"]["values"],{})
    def test_planning_priority_preserves_budget_and_due_dates(self):
        priority=["SL.TLF.TOTL.IN","GC.DOD.TOTL.GD.ZS","NE.GDI.FTOT.ZS"]
        rows={c:dict(status="waiting",checked=None) for c in priority}
        rows.update({"NY.NEW"+str(i):dict(status="waiting",checked=None) for i in range(40)})
        rows.update({"NY.ERR"+str(i):dict(status="error",checked="2026-11-01T00:00:00+00:00") for i in range(5)})
        selected=[code for code,_ in refresh_queue(rows,STAMP,priority)]
        self.assertEqual(len(selected),MAX_BATCH)
        self.assertEqual(sum(code.startswith("NY.ERR") for code in selected),RETRY_BATCH)
        self.assertGreaterEqual(len(set(selected)&set(priority)),PRIORITY_BATCH)
        rows[priority[0]].update(status="ok",checked=STAMP)
        self.assertNotIn(priority[0],[c for c,_ in refresh_queue(rows,STAMP,priority)])
        self.assertEqual(planning_codes(["NY.TEST",priority[1],priority[1]]),(priority[1],))
    def test_unresolved_existing_indicators_use_weekly_cooldown(self):
        labor="SL.TLF.TOTL.IN"
        investment="NE.GDI.FTOT.ZS"
        debt="GC.DOD.TOTL.GD.ZS"
        rows={
            labor:dict(status="ok",checked="2026-11-20T03:17:00+00:00"),
            investment:dict(status="empty",checked="2026-11-20T03:17:00+00:00"),
            debt:dict(status="ok",checked="2026-11-21T03:17:00+00:00"),
            "NY.ORDINARY":dict(status="ok",checked="2026-11-20T03:17:00+00:00"),
        }
        self.assertEqual(refresh_queue(rows,STAMP),[])
        self.assertEqual([code for code,_ in refresh_queue(rows,STAMP,[labor,investment,debt])],[labor,investment])
        rows[labor]["checked"]=STAMP
        rows[investment]["checked"]=STAMP
        self.assertEqual(refresh_queue(rows,STAMP,[labor,investment,debt]),[])
        # The faster interval ceases as soon as a code is no longer requested.
        rows[debt]["checked"]="2026-11-19T03:17:00+00:00"
        self.assertEqual(refresh_queue(rows,STAMP,[]),[])
        self.assertEqual([code for code,_ in refresh_queue(rows,STAMP,[debt])],[debt])
    def test_targeted_catalogue_import(self):
        code="SL.TLF.TOTL.IN"
        def catalogue(page):
            data=metadata(page)
            data[0]["total"]=3
            data[1].append({"id":code,"source":{"id":"2"},"name":"Labor force","unit":"persons","sourceNote":"Definition"})
            return data
        data=advance(blank(),set(),STAMP,True,catalogue,observation,priority_codes=[code])
        self.assertEqual(data["planning_priority"]["requested"],[code])
        self.assertEqual(data["planning_priority"]["attempted"],[code])
        self.assertEqual(data["planning_priority"]["populated"],[code])
        self.assertEqual(data["rows"][code]["values"],{"2025":3.0})
        self.assertNotIn(code,advance(blank(),{code},STAMP,True,catalogue,observation,priority_codes=[code])["rows"])
    def test_missing_priority_accelerates_catalogue_with_cooldown(self):
        code="SL.TLF.TOTL.IN"
        calls=[]
        def catalogue(page):
            calls.append(page)
            data=metadata(page)
            data[0]["total"]=3
            data[1].append({"id":code,"source":{"id":"2"},"name":"Labor force","unit":"persons","sourceNote":"Definition"})
            return data
        data=advance(blank(),set(),STAMP,True,metadata,observation)
        data=advance(data,set(),"2026-11-28T03:17:00+00:00",True,catalogue,observation,priority_codes=[code])
        self.assertEqual(calls,[])
        self.assertNotIn(code,data["rows"])
        data=advance(data,set(),"2026-11-29T03:17:00+00:00",True,catalogue,observation,priority_codes=[code])
        self.assertEqual(calls,[1])
        self.assertEqual(data["rows"][code]["values"],{"2025":3.0})
        data=advance(data,set(),"2026-12-01T03:17:00+00:00",True,catalogue,observation,priority_codes=[code])
        self.assertEqual(calls,[1])
    def test_priority_tie_respects_research_queue_order(self):
        codes=["SL.TLF.TOTL.IN","NE.GDI.FTOT.ZS","GC.DOD.TOTL.GD.ZS"]
        rows={c:dict(status="waiting",checked=None) for c in codes}
        rows.update({"NY.NEW"+str(i):dict(status="waiting",checked=None) for i in range(40)})
        selected=[c for c,_ in refresh_queue(rows,STAMP,codes)]
        self.assertEqual(selected[:PRIORITY_BATCH],codes[:PRIORITY_BATCH])
    def test_missing_metadata_does_not_trigger_every_build(self):
        code="SL.TLF.TOTL.IN"
        calls=[]
        def catalogue(page):
            calls.append(page)
            return metadata(page)
        data=advance(blank(),set(),STAMP,True,catalogue,observation,priority_codes=[code])
        data=advance(data,set(),"2026-11-29T03:17:00+00:00",True,catalogue,observation,priority_codes=[code])
        data=advance(data,set(),"2026-11-29T04:17:00+00:00",True,catalogue,observation,priority_codes=[code])
        self.assertEqual(calls,[1,1])
        self.assertNotIn(code,data["rows"])
    def test_research_feedback_rechecks_incomplete_evidence(self):
        from development_research_execution import CODES
        missing,stale,short,conflict,complete=CODES["scenario-investment"]
        queue={"tasks":[{"id":"scenario-investment","state":"needs_data"}]}
        def finding(code,year,count):
            return {"kind":"reference_observation","code":code,"year":year,"observations":count}
        result={"closedYear":2025,"rows":[{"id":"scenario-investment","findings":[
            finding(stale,2022,20),finding(short,2025,4),finding(conflict,2025,20),finding(complete,2025,20)
        ]}],"admission":{"rows":[{"code":conflict,"state":"conflict"},{"code":complete,"state":"already_registered"}]}}
        self.assertEqual(research_feedback_priorities(queue,result,set()),(missing,stale,short,conflict))
        self.assertEqual(research_feedback_priorities(queue,result,{missing,conflict}),(stale,short))
    def test_research_feedback_preserves_missing_first_and_allowlist(self):
        from development_research_execution import CODES
        labor=CODES["scenario-labor"];sector=CODES["scenario-sector"]
        queue={"tasks":[{"id":"scenario-labor","state":"review_constraint"},{"id":"scenario-sector","state":"needs_data"},{"id":"scenario-unknown","state":"needs_data"}]}
        result={"closedYear":2025,"rows":[
            {"id":"scenario-labor","findings":[{"kind":"reference_observation","code":labor[0],"year":2020,"observations":10}]},
            {"id":"scenario-sector","findings":[]},{"id":"scenario-unknown","findings":[]}
        ],"admission":{"rows":[]}}
        self.assertEqual(research_feedback_priorities(queue,result,set()),tuple(labor[1:])+tuple(sector)+(labor[0],))
        self.assertNotIn("NY.TEST",research_feedback_priorities(queue,result,set()))
        self.assertEqual(research_feedback_priorities({"tasks":[]},result,set()),())
    def test_no_prior_receipt(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(planning_priorities(Path(d),set(),STAMP),())

    def test_expansion_is_gradual_and_bounded(self):
        def large(page):
            codes=["NY.SAMPLE"+str(i).zfill(3) for i in range(250)]
            return [{"page":1,"pages":1,"total":len(codes)},[{"id":code,"source":{"id":"2"},"name":code,"unit":"%","sourceNote":"Definition"} for code in codes]]
        data=advance(blank(),set(),STAMP,True,large,observation)
        self.assertEqual(len(data["rows"]),INITIAL_LIMIT)
        data=advance(data,set(),"2026-12-05T03:17:00+00:00",True,large,observation)
        self.assertEqual(len(data["rows"]),INITIAL_LIMIT)
        for r in data["rows"].values():
            r.update(checked=STAMP,success=STAMP,status="ok",values={"2025":1})
        previous=set(data["rows"])
        data=advance(data,set(),"2026-12-13T03:17:00+00:00",True,large,observation)
        self.assertEqual(len(data["rows"]),INITIAL_LIMIT+EXPANSION_STEP)
        self.assertTrue(previous<=set(data["rows"]))
        self.assertLessEqual(len([r for r in data["rows"].values() if r["checked"]=="2026-12-13T03:17:00+00:00"]),MAX_BATCH)
    def test_research_coverage_distinguishes_periods_and_gaps(self):
        import statistical_discovery_coverage as C
        data=advance(blank(),set(),STAMP,True,metadata,observation)
        data["rows"]["NY.TEST"]["values"]={str(y):1 for y in range(2019,2027)}
        data["rows"]["SL.TEST"]["values"]={"2019":1,"2020":1,"2022":1,"2023":1,"2024":1}
        report=C.collect(data,STAMP)
        self.assertEqual(report["counts"]["review_candidate"],1)
        self.assertEqual(report["counts"]["gaps"],1)
        self.assertEqual(report["rows"][0]["last"],2025)
        self.assertEqual(report["counts"]["observations"],12)
        self.assertIn("Кандидат для проверки",C.render(report))
        data["rows"]["NY.TEST"]["status"]="metadata_missing"
        self.assertEqual(C.collect(data,STAMP)["counts"]["metadata_missing"],1)
    def test_acquisition_not_starved_by_overdue_catalogue(self):
        rows={"NY.NEW":dict(status="waiting",checked=None)}
        rows.update({"NY.OLD"+str(i):dict(status="ok",checked="2025-01-01T00:00:00+00:00") for i in range(40)})
        rows.update({"NY.ERR"+str(i):dict(status="error",checked="2025-01-01T00:00:00+00:00") for i in range(10)})
        selected=refresh_queue(rows,STAMP)
        self.assertIn("NY.NEW",[c for c,_ in selected])
        self.assertLessEqual(len(selected),MAX_BATCH)
        self.assertLessEqual(sum(r["status"]=="error" for _,r in selected),2)
    def test_calibration_feedback_verified_and_bounded(self):
        import tempfile,json,provenance
        from pathlib import Path
        from economic_ai_discovery import calibration_priorities
        from development_research_execution import CODES
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=root/"calibration-research.json"
            d=dict(schema=1,built=STAMP,rows=[dict(id=i,admission="not_admitted",state="assumption_sensitive") for i in ("output","gap","maximin")])
            p.write_text(json.dumps(d))
            (root/"data-manifest.json").write_text(json.dumps({"files":{p.name:provenance.file_info(p)}}))
            expected=tuple(dict.fromkeys(CODES["scenario-investment"]+CODES["scenario-capacity"]))
            self.assertEqual(calibration_priorities(root,set(),STAMP),expected)
            self.assertEqual(calibration_priorities(root,{expected[0]},STAMP),expected[1:])
            self.assertEqual(calibration_priorities(root,set(),"2027-01-01T00:00:00+00:00"),())
            p.write_text(json.dumps(dict(d,extra=True)))
            self.assertEqual(calibration_priorities(root,set(),STAMP),())
    def test_calibration_acquisition_verified_feedback(self):
        import tempfile,json,provenance
        from pathlib import Path
        import calibration_acquisition as A
        from economic_ai_discovery import combine_priorities
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for ident,title,file,sources,need,codes in A.SPECS:
                for n in sources:(root/n).write_text("{}")
                report=dict(schema=1,built=STAMP,hashes={n:provenance.file_info(root/n)["sha256"] for n in sources},rows=[dict(state="reference",model_admission="not_admitted")])
                (root/file).write_text(json.dumps(report))
            d=A.publish(root,STAMP)
            self.assertEqual(len(d["rows"]),4)
            self.assertTrue(all(r["admission"]=="not_admitted" for r in d["rows"]))
            files={p.name:provenance.file_info(p) for p in root.glob("*.json")}
            manifest=dict(schema=provenance.SCHEMA,files=files,data_fingerprint=provenance.fingerprint(files))
            (root/"data-manifest.json").write_text(json.dumps(manifest))
            expected=A.priorities(root,set(),STAMP)
            self.assertIn("SL.TLF.TOTL.IN",expected)
            self.assertIn("NE.GDI.FTOT.KD",expected)
            self.assertIn("NV.IND.MANF.KD.ZG",expected)
            self.assertEqual(A.priorities(root,{expected[0]},STAMP),tuple(x for x in expected if x!=expected[0]))
            self.assertEqual(A.priorities(root,set(),"2027-01-01T00:00:00+00:00"),())
            self.assertEqual(combine_priorities(("GC.DOD.TOTL.GD.ZS","GC.XPN.TOTL.GD.ZS"),("NE.GDI.FTOT.KD",),("SL.TLF.TOTL.IN",))[:3],("GC.DOD.TOTL.GD.ZS","NE.GDI.FTOT.KD","SL.TLF.TOTL.IN"))
            (root/"capital-data.json").write_text('{"tampered":true}')
            self.assertEqual(A.priorities(root,set(),STAMP),())
            self.assertIn("Потребности моделей",A.render(d))
    def test_analyst_queue_reports_actual_attempts_and_priority_cooldown(self):
        import statistical_discovery_coverage as C
        labor="SL.TLF.TOTL.IN"
        missing="NE.GDI.FTOT.ZS"
        def catalogue(page):
            data=metadata(page)
            data[0]["total"]=3
            data[1].append({"id":labor,"source":{"id":"2"},"name":"Labor <test>","unit":"persons","sourceNote":"Definition"})
            return data
        data=advance(blank(),set(),STAMP,True,catalogue,observation,priority_codes=[labor,missing])
        report=C.collect(data,STAMP)
        queue=report["queue"]
        self.assertEqual(queue["catalog_status"],"ok")
        self.assertEqual(queue["pending"],0)
        self.assertEqual(queue["next_batch"],[])
        self.assertEqual([(r["code"],r["attempted"],r["populated"],r["status"]) for r in queue["priority"]],[(labor,True,True,"ok"),(missing,False,False,"not_registered")])
        rendered=C.render(report)
        self.assertIn("Labor &lt;test&gt;",rendered)
        self.assertNotIn("Labor <test>",rendered)
        self.assertIn("Ожидает включения",rendered)
        later="2026-12-05T03:17:00+00:00"
        queue=C.collect(data,later)["queue"]
        self.assertEqual(queue["pending"],1)
        self.assertEqual(queue["next_batch"],[labor])
        self.assertTrue(queue["priority"][0]["pending"])
    def test_shared_schedule_matches_health_and_dashboard(self):
        import statistical_discovery_coverage as C
        labor="SL.TLF.TOTL.IN"
        def catalogue(page):
            data=metadata(page)
            data[0]["total"]=3
            data[1].append({"id":labor,"source":{"id":"2"},"name":"Labor","unit":"persons","sourceNote":"Definition"})
            return data
        data=advance(blank(),set(),STAMP,True,catalogue,observation,priority_codes=[labor])
        row=data["rows"][labor]
        self.assertEqual(next_check(labor,row,[labor]).isoformat(),"2026-12-04T03:17:00+00:00")
        self.assertEqual(next_check(labor,row,()).isoformat(),"2026-12-27T03:17:00+00:00")
        for now,n in [("2026-12-04T03:16:59+00:00",0),("2026-12-04T03:17:00+00:00",1)]:
            q=C.collect(data,now)["queue"]
            self.assertEqual(q["pending"],n)
            self.assertEqual(freshness(data,now)["pending"],n)
            self.assertEqual(q["priority"][0]["selected"],bool(n))
            self.assertEqual(q["priority"][0]["earliest_check"],"2026-12-04T03:17:00+00:00")
        row["status"]="error"
        self.assertEqual(next_check(labor,row,[labor]).isoformat(),"2026-11-29T03:17:00+00:00")
        row["status"]="metadata_missing"
        self.assertIsNone(next_check(labor,row,[labor]))
        self.assertEqual(eligible_rows(data["rows"],"2026-12-04T03:17:00+00:00",[labor]),[])
    def test_analyst_queue_legacy_ledger_without_priority(self):
        import statistical_discovery_coverage as C
        data=blank()
        report=C.collect(data,STAMP)
        self.assertEqual(report["queue"]["priority"],[])
        self.assertEqual(report["queue"]["pending"],0)
        self.assertIn("нет активных приоритетов",C.render(report))
    def test_sector_feedback_is_verified_and_bounded(self):
        import tempfile,json
        from pathlib import Path
        import classification_coverage as coverage
        import sector_acquisition as sectors
        codes=("NV.AGR.TOTL.KD","NV.IND.MANF.KD")
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            cov=coverage.create({"series":[]})
            raw=json.dumps(cov).encode()
            (root/sectors.INPUT).write_bytes(raw)
            queue=sectors.create(cov,STAMP,provenance.sha(raw))
            (root/sectors.FILE).write_text(json.dumps(queue))
            def manifest():
                files={name:provenance.file_info(root/name) for name in (sectors.INPUT,sectors.FILE)}
                (root/"data-manifest.json").write_text(json.dumps(dict(schema=provenance.SCHEMA,files=files,data_fingerprint=provenance.fingerprint(files))))
            manifest()
            self.assertEqual(sectors.priorities(root,set(),STAMP),codes)
            self.assertEqual(sectors.priorities(root,{codes[0]},STAMP),codes[1:])
            self.assertEqual(sectors.priorities(root,set(),"2026-12-28T03:17:00+00:00"),())
            self.assertEqual(planning_codes([*codes,"NY.TEST"]),codes)
            queue["tasks"][0]["priority"]=99
            (root/sectors.FILE).write_text(json.dumps(queue))
            self.assertEqual(sectors.priorities(root,set(),STAMP),())
            manifest()
            self.assertEqual(sectors.priorities(root,set(),STAMP),())
        def catalogue(page):
            rows=[dict(id=code,source={"id":"2"},name=code,unit="USD",sourceNote="Reference definition") for code in codes]
            return [{"page":1,"pages":1,"total":len(rows)},rows]
        data=advance(blank(),set(),STAMP,True,catalogue,observation,priority_codes=codes)
        self.assertEqual(data["planning_priority"]["populated"],list(codes))
        self.assertEqual(data["rows"][codes[0]]["values"],{"2025":3.0})
        self.assertEqual(refresh_queue(data["rows"],STAMP,codes),[])
if __name__=="__main__":unittest.main()
