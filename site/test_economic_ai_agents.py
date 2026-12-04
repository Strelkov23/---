import unittest
from economic_ai_agents import *
class AgentTests(unittest.TestCase):
    def test_literature_dossiers(self):
        from copy import deepcopy
        topic="Макроэкономика и рост"
        papers=[dict(title="Research "+str(i),doi="10.1234/"+str(i),published="2025-01-"+str(i+1).zfill(2),journal="J",topics=topic) for i in range(7)]
        papers += [dict(papers[0]),dict(title="Unrelated",doi="10.1234/other",topics="Прочие экономические исследования"),dict(title="Invalid",doi="bad",topics=topic)]
        series=[dict(group="wdi",territory="Россия",frequency="годовая",code=c,id="wdi-"+c,title=c,unit="%",count=10,last="2024",source="https://example.org/a") for c in LITERATURE_ROUTES[topic][0]]
        hashes={"literature.json":"a"*64,"data-registry.json":"b"*64}
        d=literature_dossiers(dict(articles=papers),series,hashes)
        self.assertEqual((d["catalogue"],d["unique_valid"],d["mapped_papers"]),(10,8,7))
        r=d["rows"][0]
        self.assertEqual((r["matched"],r["shown"],r["state"]),(7,5,"review_full_text"))
        self.assertEqual(r["papers"][0]["doi"],"10.1234/6")
        self.assertTrue(validate_literature_dossiers(dict(literature_dossiers=d)))
        ambiguous=literature_dossiers(dict(articles=papers),series+[dict(series[0])],hashes)
        self.assertEqual(ambiguous["rows"][0]["inputs"][0]["status"],"ambiguous")
        self.assertEqual(ambiguous["rows"][0]["state"],"check_inputs")
        bad=deepcopy(d);bad["rows"][0]["papers"][0]["doi"]="bad"
        with self.assertRaises(ValueError):validate_literature_dossiers(dict(literature_dossiers=bad))
        empty=literature_dossiers(dict(articles=[]),[],hashes)
        self.assertTrue(all(r["state"]=="no_papers" for r in empty["rows"]))

    def test_links(self):
        self.assertTrue(safe_url("https://example.org/a"))
        self.assertFalse(safe_url("javascript:alert(1)"))
        self.assertFalse(safe_url("https://a@b.org"))
    def test_new_documents(self):
        rows=[{"title":"old","url":"https://example.org/1","published":"2025-01-01"},{"title":"new","url":"https://example.org/2","published":"2026-01-01"}]
        self.assertEqual([x["title"] for x in latest(rows,"news",{"https://example.org/1"})],["new"])
    def test_paper(self):
        self.assertIsNone(doc({"title":"test","doi":"x"},"papers"))
        self.assertEqual(doc({"title":"test","doi":"10.1234/abc","journal":"J"},"papers")["url"],"https://doi.org/10.1234/abc")
    def test_cap(self):
        rows=[{"title":str(i),"url":"https://example.org/"+str(i),"published":"2026-01-01"} for i in range(20)]
        self.assertEqual(len(latest(rows,"news",set())),8)
    def test_continuity(self):
        from copy import deepcopy
        s1='2026-11-25T03:00:00+00:00';s2='2026-11-26T03:00:00+00:00';s3='2026-11-27T03:00:00+00:00'
        a=[dict(id='quality',state='attention'),dict(id='search',state='ok')]
        b=[dict(id='quality',state='attention'),dict(id='search',state='waiting')]
        c=continuity(a,s1)
        self.assertEqual(c['rows'][0]['transition'],'initial')
        self.assertEqual(c['rows'][0]['consecutive'],1)
        self.assertTrue(validate_continuity(dict(agents=a,built=s1,continuity=c)))
        prior=dict(built=s1,agents=a)
        c=continuity(b,s2,prior,'verified')
        self.assertEqual(c['rows'][0]['consecutive'],2)
        self.assertEqual(c['rows'][0]['since'],s1)
        self.assertEqual(c['rows'][1]['transition'],'changed')
        self.assertEqual(c['rows'][1]['since'],s2)
        self.assertTrue(validate_continuity(dict(agents=b,built=s2,continuity=c)))
        prior=dict(built=s2,agents=[dict(x,continuity=y) for x,y in zip(b,c['rows'])])
        c=continuity(b,s3,prior,'verified')
        self.assertEqual(c['rows'][0]['consecutive'],3)
        self.assertEqual(c['rows'][1]['consecutive'],2)
        self.assertEqual(continuity(b,s2,prior,'verified')['rows'][0]['consecutive'],2)
        self.assertEqual(continuity(b,s3,None,'unverified')['rows'][0]['consecutive'],1)
        bad=deepcopy(c);bad['rows'][0]['consecutive']=0
        with self.assertRaises(ValueError):validate_continuity(dict(agents=b,built=s3,continuity=bad))
    def test_prior_agent_report(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as tmp:
            root=Path(tmp);stamp='2026-11-27T03:00:00+00:00'
            self.assertEqual(prior_agent_report(root,stamp),(None,'missing'))
            (root/FILE).write_text('{}',encoding='utf-8')
            self.assertEqual(prior_agent_report(root,stamp),(None,'unverified'))
    def test_research_queue(self):
        stamp='2026-11-28T03:00:00+00:00'
        ids=[r[0] for r in TASK_RULES]
        def make(**states):
            agents=[dict(id=k,state=states.get(k,'ok')) for k in ids]
            return research_queue(agents,continuity(agents,stamp))
        self.assertEqual(make()['tasks'],[])
        q=make(quality='attention',planning='attention',forecast='waiting',research='waiting')
        self.assertEqual(q['counts'],dict(ready_for_review=1,blocked=2,needs_data=1))
        by={r['owner']:r for r in q['tasks']}
        self.assertEqual(by['quality']['state'],'ready_for_review')
        self.assertEqual(by['planning']['blockers'],['quality'])
        self.assertEqual(by['forecast']['state'],'blocked')
        self.assertEqual(by['research']['state'],'needs_data')
        self.assertEqual(q['tasks'][0]['owner'],'quality')
        self.assertEqual(q['mode'],'recommendations_only')
        self.assertEqual(by['quality']['consecutive'],1)
        self.assertEqual(make(planning='attention')['tasks'][0]['state'],'ready_for_review')
        self.assertEqual(make(coverage='waiting',diagnostics='attention')['tasks'][1]['blockers'],['coverage'])
    def test_preflight(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from copy import deepcopy
        stamp='2026-11-28T03:00:00+00:00'
        agents=[dict(id=r[0],state='attention' if r[0] in ('quality','diagnostics','search') else 'ok') for r in TASK_RULES]
        q=research_queue(agents,continuity(agents,stamp))
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/'freshness.json').write_text('{"rows":[]}',encoding='utf-8')
            (root/'source-pipeline.json').write_text('broken',encoding='utf-8')
            (root/'economic-search-audit.json').write_text('{"counts":{}}',encoding='utf-8')
            (root/'economic-search-index.json').write_text('{"rows":[]}',encoding='utf-8')
            p=preflight(root,q,stamp);by={r['id']:r for r in p['rows']}
            self.assertEqual(by['review-quality']['status'],'inputs_unavailable')
            self.assertEqual(by['review-quality']['files'][1]['status'],'unreadable')
            self.assertEqual(by['review-search']['status'],'inputs_readable')
            self.assertEqual(by['review-diagnostics']['status'],'deferred')
            self.assertEqual(by['review-diagnostics']['files'],[])
            self.assertEqual(by['review-search']['files'][0]['sha256'],provenance.file_info(root/'economic-search-audit.json')['sha256'])
            self.assertTrue(validate_preflight(dict(built=stamp,research_queue=q,preflight=p)))
            bad=deepcopy(p);bad['counts']['deferred']=9
            with self.assertRaises(ValueError):validate_preflight(dict(built=stamp,research_queue=q,preflight=bad))
            (root/'source-pipeline.json').unlink()
            p=preflight(root,q,stamp);by={r['id']:r for r in p['rows']}
            self.assertEqual(by['review-quality']['files'][1]['status'],'missing')
            (root/'source-pipeline.json').write_text('[]',encoding='utf-8')
            p=preflight(root,q,stamp);by={r['id']:r for r in p['rows']}
            self.assertEqual(by['review-quality']['files'][1]['status'],'empty_or_invalid')
    def test_preflight_history(self):
        from datetime import timedelta
        from copy import deepcopy
        stamp=datetime.fromisoformat('2026-10-01T03:00:00+00:00')
        prior=None
        for i in range(35):
            checked=(stamp+timedelta(days=i)).isoformat()
            row=dict(id='review-quality',status='deferred',files=[])
            current=dict(built=checked,mode='scheduled_refresh',preflight=dict(rows=[row],counts=dict(inputs_readable=0,inputs_unavailable=0,deferred=1)))
            current['preflight_history']=preflight_history(current,prior)
            prior=current
        h=current['preflight_history']
        self.assertEqual(len(h['snapshots']),30)
        self.assertEqual(h['snapshots'][0]['checked'],current['built'])
        self.assertEqual(h['snapshots'][-1]['checked'],(stamp+timedelta(days=5)).isoformat())
        self.assertTrue(validate_preflight_history(current))
        self.assertEqual(preflight_history(current,current),h)
        self.assertEqual(len(preflight_history(current,None)['snapshots']),1)
        old=deepcopy(current);old.pop('preflight_history')
        old['built']=stamp.isoformat()
        self.assertEqual(len(preflight_history(current,old)['snapshots']),2)
        for field in ('time','counts','id','files'):
            bad=deepcopy(current)
            row=bad['preflight_history']['snapshots'][1]
            if field=='time':row['checked']=current['built']
            elif field=='counts':row['counts']['deferred']=2
            elif field=='id':row['rows'][0]['id']='review-other'
            else:row['rows'][0]['files']=[dict(name='freshness.json',status='missing')]
            with self.assertRaises(ValueError):validate_preflight_history(bad)
    def test_forecast_revision_audit(self):
        def row(target,first,latest,point=10,naive=14,unit='руб.',code='GDP'):
            return dict(code=code,source='https://example.org/series',unit=unit,horizon=1,
                        target=target,first_actual=first,latest_actual=latest,point=point,naive=naive)
        d=forecast_revision_audit([row('2024',10,14),row('2025',10,14),row('2026',None,None),row('2023',8,None)])
        x=d['rows'][0]
        self.assertEqual((x['frozen'],x['first_scored'],x['paired']),(4,3,2))
        self.assertEqual((x['first_mae'],x['latest_mae']),(0,4))
        self.assertEqual((x['first_naive_mae'],x['latest_naive_mae']),(4,0))
        self.assertEqual(x['revised'],2)
        self.assertEqual(x['revision_mae'],4)
        self.assertTrue(x['advantage_changed'])
        self.assertEqual(x['status'],'small_sample')
        y=forecast_revision_audit([row('2025',None,None)])['rows'][0]
        self.assertEqual(y['status'],'waiting')
        self.assertIsNone(y['latest_mae'])
        self.assertIsNone(y['advantage_changed'])
        z=forecast_revision_audit([row('2025',0,0),row('2025',0,0)])['rows'][0]
        self.assertEqual(z['status'],'duplicate_targets')
        self.assertIsNone(z['first_mae'])
        self.assertEqual(len(forecast_revision_audit([row('2025',1,1),row('2025',1,1,unit='тонн')])['rows']),2)
        z=forecast_revision_audit([row(str(2000+i),10,10) for i in range(10)])['rows'][0]
        self.assertEqual(z['status'],'diagnostic')
        self.assertFalse(z['advantage_changed'])
        self.assertEqual(z['revision_mae'],0)
    def test_signal_memory(self):
        from copy import deepcopy
        stamp='2026-11-27T03:00:00+00:00'
        def row(id,status='signal',year=2025,value=10,unit='%'):
            return dict(id=id,title=id,unit=unit,year=year,value=value,status=status,formula='A-B',codes=['A','B'],sources=['https://example.org/a'],note='test')
        before=[row('a'),row('b','ordinary'),row('c'),row('d'),row('e'),row('f'),row('removed')]
        prior=dict(built=stamp,agents=[dict(id='diagnostics',items=before)])
        current=[row('a',value=11),row('b'),row('c','ordinary'),row('d','missing',None,None),row('e',year=2026),row('f',unit='руб.'),row('new')]
        m=signal_memory(current,prior);by={r['id']:r for r in m['rows']}
        self.assertEqual(by['a']['transition'],'persistent')
        self.assertEqual(by['a']['revision_delta'],1)
        self.assertEqual(by['b']['transition'],'new_signal')
        self.assertEqual(by['c']['transition'],'cleared')
        self.assertEqual(by['d']['transition'],'lost_observation')
        self.assertIsNone(by['d']['revision_delta'])
        self.assertEqual(by['e']['transition'],'period_changed')
        self.assertIsNone(by['e']['revision_delta'])
        self.assertEqual(by['f']['transition'],'method_changed')
        self.assertIsNone(by['f']['revision_delta'])
        self.assertEqual(by['new']['transition'],'initial')
        self.assertEqual(m['removed_ids'],['removed'])
        self.assertEqual(sum(m['counts'].values()),len(current))
        self.assertTrue(validate_signal_memory(dict(built=stamp,agents=[dict(id='diagnostics',items=current)],signal_memory=m)))
        self.assertTrue(all(r['transition']=='initial' for r in signal_memory(current)['rows']))
        bad=deepcopy(m);bad['rows'][0]['revision_delta']=99
        with self.assertRaises(ValueError):validate_signal_memory(dict(built=stamp,agents=[dict(id='diagnostics',items=current)],signal_memory=bad))
    def test_signal_dossiers(self):
        from copy import deepcopy
        r=dict(id='a',title='Показатель',status='signal',year=2025,value=2,unit='%',formula='A-B',codes=['A','B'],sources=['https://example.org/a','javascript:bad'],note='Ограничение',score=3)
        p=dict(id='a',status='signal',year=2025,inputs=['A','B'],title='Маршрут',href='scenario.html',action='Проверить',priority='investigate')
        agents=[dict(id='diagnostics',items=[r]),dict(id='planning',items=[p]),dict(id='quality',state='ok'),dict(id='coverage',state='ok')]
        m=signal_memory([r])
        d=signal_dossiers(agents,m);x=d['rows'][0]
        self.assertEqual(x['state'],'ready_for_review')
        self.assertEqual(x['route']['href'],'scenario.html')
        self.assertEqual(x['sources'],['https://example.org/a'])
        self.assertEqual(x['limit'],'Ограничение')
        self.assertEqual(x['value'],2)
        self.assertEqual(d['counts']['ready_for_review'],1)
        agents[2]['state']='attention'
        self.assertEqual(signal_dossiers(agents,m)['rows'][0]['state'],'check_inputs')
        self.assertEqual(signal_dossiers(agents,m)['rows'][0]['blockers'],['quality'])
        p['priority']='refresh_first'
        self.assertEqual(signal_dossiers(agents,m)['rows'][0]['state'],'refresh_first')
        p['year']=2024
        self.assertEqual(signal_dossiers(agents,m)['rows'][0]['state'],'unmatched_route')
        self.assertIsNone(signal_dossiers(agents,m)['rows'][0]['route'])
        old=deepcopy(r);r['status']='ordinary';p.update(status='ordinary',year=2025,priority='monitor')
        m=signal_memory([r],dict(built='2026-11-27T03:00:00+00:00',agents=[dict(id='diagnostics',items=[old])]))
        self.assertEqual(signal_dossiers(agents,m)['rows'][0]['state'],'review_transition')
        self.assertEqual(signal_dossiers(agents,signal_memory([r]))['rows'],[])
        agents[1]['items'].append(deepcopy(p))
        with self.assertRaises(ValueError):signal_dossiers(agents,m)

    def test_statistical_dossiers(self):
        from copy import deepcopy
        h='a'*64
        r=dict(id='a',title='Показатель',unit='%',frequency='годовая',source='https://example.org/a',group='wdi',method_definition='Определение')
        w=dict(r,source_file='compare.json',source_sha256=h,definition_fingerprint=h,period='2025',comparison='2024',change=10,median=0,mad=1,score=6.7448975,n=5)
        batch=dict(built='2026-11-30T00:00:00+00:00',input_fingerprint=h,file_hashes={'compare.json':h},warnings=[w],scanned=4,states={'unusual':1,'within':2,'missing':1})
        weekly=dict(current_fingerprint=h,baseline=None,events=[],recurring=[])
        d=statistical_dossiers(batch,weekly,[r])
        self.assertEqual((d['scanned'],d['scored'],d['unassessed'],d['warnings']),(4,3,1,1))
        self.assertEqual(d['rows'][0]['transition'],'no_baseline')
        self.assertEqual(d['rows'][0]['source_sha256'],h)
        self.assertTrue(validate_statistical_dossiers(dict(statistical_dossiers=d)))
        weekly.update(baseline={'observed_at':'2026-11-20'},events=[dict(id='a',kind='incompatible')],recurring=[dict(id='a',periods=['2024','2025'])])
        q=statistical_dossiers(batch,weekly,[r])
        self.assertEqual(q['rows'][0]['state'],'verify_source')
        self.assertEqual(q['rows'][0]['recurring_periods'],['2024','2025'])
        bad=deepcopy(batch);bad['warnings'][0]['score']=99
        with self.assertRaises(ValueError):statistical_dossiers(bad,weekly,[r])
        bad=deepcopy(batch);bad['warnings'][0]['source_sha256']='b'*64
        with self.assertRaises(ValueError):statistical_dossiers(bad,weekly,[r])
        bad=deepcopy(d);bad['warnings']=2
        with self.assertRaises(ValueError):validate_statistical_dossiers(dict(statistical_dossiers=bad))
        with self.assertRaises(ValueError):statistical_dossiers(batch,weekly,[r,r])


    def test_sector_dossiers(self):
        from copy import deepcopy
        balance=dict(names=["A","B"],output=[100,200],flows=[[10,40],[30,20]])
        prices=dict(year=2021,names=balance["names"],output=balance["output"],A=[[.1,.2],[.3,.1]],imported=[.1,.2])
        hashes={"sectors.json":"a"*64,"price-data.json":"b"*64}
        d=sector_dossiers(balance,prices,hashes)
        r=d["rows"][0]
        self.assertAlmostEqual(r["domestic_first"],.4)
        self.assertAlmostEqual(r["domestic_second"],.13)
        self.assertAlmostEqual(r["import_via_first_round"],.07)
        self.assertAlmostEqual(r["buyers"][0]["share"],.8)
        self.assertAlmostEqual(r["suppliers"][0]["share"],.75)
        self.assertAlmostEqual(r["upstream"][0]["second_round"],.07)
        self.assertTrue(validate_sector_dossiers(dict(sector_dossiers=d)))
        bad=deepcopy(d);bad["rows"][0]["upstream"][0]["top_paths"][0]["value"]+=1
        with self.assertRaises(ValueError):validate_sector_dossiers(dict(sector_dossiers=bad))
        bad=deepcopy(prices);bad["A"][0][0]=.2
        with self.assertRaises(ValueError):sector_dossiers(balance,bad,hashes)
        bad=deepcopy(prices);bad["names"].reverse()
        with self.assertRaises(ValueError):sector_dossiers(balance,bad,hashes)
        zero=dict(names=["A"],output=[100],flows=[[0]])
        p=dict(year=2021,names=["A"],output=[100],A=[[0]],imported=[0])
        self.assertEqual(sector_dossiers(zero,p,hashes)["rows"][0]["upstream"],[])


    def test_research_synthesis(self):
        from copy import deepcopy
        from research_synthesis import synthesize
        d=dict(rows=[dict(id="t",year=2025,codes=["A"],value=2,unit="%",status="signal",formula="A-B",title="Test",note="Limit")])
        p=dict(model_passports=dict(tasks=[dict(id="t",year=2025,source_codes=["A"],state="prepare_assumptions",models=["balance"],question="Check")],models=[dict(id="balance",title="Balance",href="atlas.html",state="needs_assumptions",limit="Conditional",assumptions=["Demand"],checks=["Residual"])]))
        sig=dict(id="s",title="Signal",period="2025",change=3,unit="%",score=4,source_file="compare.json",source_sha256="a"*64)
        lit=dict(topic="Growth",inputs=[dict(code="A")],matched=3,papers=[dict(doi="10.1234/1"),dict(doi="10.1234/2"),dict(doi="10.1234/3")],state="review_full_text")
        unrelated=dict(lit,topic="Other",inputs=[dict(code="AA")])
        agents=dict(statistical_dossiers=dict(rows=[sig]),literature_dossiers=dict(rows=[lit,unrelated]))
        a=dict(domains=[dict(domain="sector",state="checked",count=1),dict(domain="macro",state="checked",count=1),dict(domain="signal",state="checked",count=2),dict(domain="forecast",state="checked",count=1)],rows=[dict(domain=k,id=i,state="reproduced") for k,i in [("signal","s"),("signal_source","s"),("sector","0"),("forecast","1"),("macro","t")]])
        forecast=dict(multivariate=dict(target="A"),forecast_agent=dict(rows=[dict(horizon=1,target=2026,target_status="current_or_future",model_point=3,model_mae=2,baseline_mae=1,comparison=dict(status="baseline_not_beaten"),limit="Five points")]))
        c=[dict(id="s",code="A")]
        def run():return synthesize(d,p,agents,a,forecast,c,{})
        r=run();row=r["rows"][0]
        self.assertEqual(row["state"],"research_draft")
        self.assertEqual(len(row["literature"]),1)
        self.assertEqual(len(row["literature"][0]["papers"]),2)
        self.assertEqual(row["forecasts"][0]["comparison"],"baseline_not_beaten")
        a["rows"][0]["state"]="mismatch"
        self.assertEqual(run()["rows"][0]["blockers"],["arithmetic"])
        a["rows"][0]["state"]="reproduced";a["domains"][0]["state"]="unavailable"
        self.assertEqual(run()["rows"][0]["models"][0]["arithmetic"],"unavailable")
        p["model_passports"]["tasks"][0]["state"]="verify_diagnostic"
        self.assertIn("diagnostic",run()["rows"][0]["blockers"])
        d["rows"][0]["year"]=2024
        with self.assertRaises(ValueError):run()

if __name__=="__main__":unittest.main()
