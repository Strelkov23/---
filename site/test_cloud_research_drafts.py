import unittest,json
from tempfile import TemporaryDirectory
from pathlib import Path
import cloud_research_drafts as C
import provenance
STAMP="2026-12-02T09:00:00+00:00"
AGENTS={"schema":1,"agents":[{"id":"research","items":[{"kind":"news","title":"Проверяемая новость","date":"2026-12-02","source":"Источник","url":"https://example.org/news"},{"kind":"papers","title":"Не новость","url":"https://example.org/paper"},{"kind":"news","title":"Небезопасный URL","url":"javascript:alert(1)"}]}]}
BRIEF={"schema":1,"rows":[{"id":"trade","state":"research_draft","blockers":[],"title":"Внешняя торговля","question":"Проверить структуру","observation":{"status":"signal","limit":"Условный сигнал"}},{"id":"saving","state":"verify_first","blockers":["inputs"],"observation":{"status":"signal"}}]}
HASHES={"economic-ai-agents.json":"a"*64,"research-synthesis.json":"b"*64}
ROW={"ref":"news-1","question":"Как изменился состав спроса?","alternative":"Возможна смена состава продукции.","test":"Сопоставить наблюдения одинаковых периодов."}
def answer(row=ROW):return json.dumps({"drafts":[row]},ensure_ascii=False)
class CloudResearchTests(unittest.TestCase):
    def test_gateway_contract(self):
        cards=[{"id":str(i),"title":"Я"*2000,"url":"https://example.org"} for i in range(12)]
        payload=C.cloud_payload(cards)
        self.assertLessEqual(payload["max_tokens"],768)
        self.assertIn('не копируй даты, номера',payload['messages'][0]['content'])
        self.assertLessEqual(sum(len(m["content"].encode()) for m in payload["messages"]),16000)
        sent=json.loads(payload["messages"][-1]["content"])
        self.assertGreater(len(sent),0)
        self.assertLess(len(sent),len(cards))
        self.assertTrue(all("url" not in row for row in sent))

    def test_cycle_reason_is_bounded_and_persistent(self):
        def timeout(*_):raise TimeoutError("private diagnostic detail")
        first=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=lambda *_:answer())
        report=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,first["draft"],requester=timeout)
        self.assertEqual(report["last_cycle"]["reason"],"timeout")
        self.assertEqual(report["draft"],first["draft"])
        self.assertNotIn("private diagnostic detail",json.dumps(report))
        self.assertIn(C.FAILURE_LABELS["timeout"],C.render(report))
        later="2026-12-03T10:00:00+00:00"
        self.assertEqual(C.build(AGENTS,BRIEF,later,HASHES,False,C.ENDPOINT,last_cycle=report["last_cycle"])["last_cycle"],report["last_cycle"])
        self.assertIsNone(C.valid_cycle(dict(report["last_cycle"],reason="raw error"),later))
        rejected=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=lambda *_:"invalid")
        self.assertEqual(rejected["last_cycle"]["reason"],"invalid_response")
        from urllib.error import HTTPError
        self.assertEqual(C.failure_reason(HTTPError(C.ENDPOINT,429,"secret",None,None)),"rate_limited")
        self.assertEqual(C.failure_reason(HTTPError(C.ENDPOINT,503,"secret",None,None)),"gateway_unavailable")

    def test_archive_records_only_transmitted_evidence(self):
        from unittest.mock import patch
        cards=[{"id":"news-"+str(i),"title":"Я"*2000,"url":"https://example.org","kind":"news"} for i in range(1,13)]
        expected=json.loads(C.cloud_payload(cards)["messages"][-1]["content"])
        self.assertLess(len(expected),len(cards))
        def fake(sent,endpoint):
            self.assertEqual([x["id"] for x in sent],[x["id"] for x in expected])
            return answer(dict(ROW,ref=sent[0]["id"]))
        with patch.object(C,"evidence",return_value=cards):
            result=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=fake)
            self.assertEqual(result["status"],"generated")
            self.assertEqual([x["id"] for x in result["draft"]["evidence"]],[x["id"] for x in expected])
            bad=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=lambda *_:answer(dict(ROW,ref=cards[-1]["id"])))
            self.assertEqual(bad["status"],"unavailable_or_rejected")
            self.assertEqual(bad["last_cycle"]["reason"],"invalid_response")

    def test_decode_cloud_contract_and_bounded_diagnostics(self):
        cards=C.evidence(AGENTS,BRIEF)
        def envelope(content,finish="stop"):
            return json.dumps({"choices":[{"finish_reason":finish,"message":{"content":content}}]}).encode()
        self.assertEqual(C.decode_cloud_answer(envelope(answer()),cards),answer())
        fenced="```json\n"+answer()+"\n```"
        self.assertEqual(C.decode_cloud_answer(envelope(fenced),cards),answer())
        cases=[
            (b'{}',"invalid_envelope"),
            (envelope(None),"invalid_envelope"),
            (envelope(answer(),"length"),"incomplete_response"),
            (envelope("private text "+fenced),"invalid_draft_json"),
            (envelope('{"drafts":[]}'),"invalid_draft_schema"),
            (envelope(answer(dict(ROW,ref="invented"))),"invalid_draft_reference"),
            (envelope(answer(dict(ROW,test="Проверить изменение на 10%."))),"invalid_draft_content"),
        ]
        for raw,reason in cases:
            with self.subTest(reason=reason):
                with self.assertRaises(C.CloudCycleError) as caught:
                    C.decode_cloud_answer(raw,cards)
                self.assertEqual(C.failure_reason(caught.exception),reason)
                self.assertEqual(str(caught.exception),reason)
                self.assertIsNotNone(C.valid_cycle({"at":STAMP,"status":"unavailable_or_rejected","reason":reason},STAMP))

    def test_cloud_preflight_and_request_deadline(self):
        from unittest.mock import patch
        status=b'{"status":"alive","inference":true}'
        response=json.dumps({"choices":[{"finish_reason":"stop","message":{"content":answer()}}]}).encode()
        cards=C.evidence(AGENTS,BRIEF)
        with patch.object(C,"cloud_http",side_effect=[status,response]) as transport:
            self.assertEqual(C.cloud_request(cards,C.ENDPOINT),answer())
        calls=transport.call_args_list
        self.assertEqual([x.args[1] for x in calls],["GET","POST"])
        self.assertEqual(calls[0].args[0],C.ENDPOINT.rsplit("/",1)[0]+"/status")
        self.assertGreater(calls[1].args[4],45)
        for payload,reason in [(b'{"status":"alive","inference":false}',"gateway_disabled"),(b'{}',"gateway_status_invalid")]:
            with patch.object(C,"cloud_http",return_value=payload) as transport:
                with self.assertRaises(C.CloudCycleError) as caught:C.cloud_request(cards,C.ENDPOINT)
                self.assertEqual(caught.exception.reason,reason)
                self.assertEqual(transport.call_count,1)

    def test_curl_transport_bounded_and_classified(self):
        from unittest.mock import patch
        from pathlib import Path
        import subprocess
        url=C.ENDPOINT.rsplit("/",1)[0]+"/status"
        def fake(cmd,**kwargs):
            self.assertEqual(cmd[0:2],["curl","-q"])
            self.assertEqual(cmd[-1],url)
            self.assertIn("Origin: https://strelkov23.github.io",cmd)
            self.assertNotIn("--location",cmd)
            self.assertNotIn("--retry",cmd)
            self.assertIn("--max-filesize",cmd)
            self.assertEqual(kwargs["stderr"],subprocess.DEVNULL)
            Path(cmd[cmd.index("--output")+1]).write_bytes(b'{}')
            return subprocess.CompletedProcess(cmd,0,b"200\napplication/json; charset=utf-8")
        with patch.object(C.subprocess,"run",side_effect=fake):
            self.assertEqual(C.cloud_http(url,"GET",None,16384,15),b"{}")
        for target,method,body,reason in [(url,"GET",None,"gateway_preflight_forbidden"),(C.ENDPOINT,"POST",b"{}","gateway_inference_forbidden")]:
            with patch.object(C.subprocess,"run",return_value=subprocess.CompletedProcess([],0,b"403\ntext/html")) as run:
                with self.assertRaises(C.CloudCycleError) as caught:C.cloud_http(target,method,body,16384,15)
                self.assertEqual(caught.exception.reason,reason)
                self.assertEqual(run.call_count,1)
        with self.assertRaises(ValueError):C.cloud_http("https://example.org/","GET",None,16384,15)

    def test_legacy_failure_recovery_is_bounded(self):
        old={"at":STAMP,"status":"unavailable_or_rejected"}
        later="2026-12-03T10:00:00+00:00"
        self.assertTrue(C.cycle_enabled("bootstrap",None,later))
        self.assertTrue(C.cycle_enabled("bootstrap",old,later))
        self.assertFalse(C.cycle_enabled("0",old,later))
        self.assertFalse(C.cycle_enabled("bootstrap",dict(old,reason="gateway_disabled"),later))
        self.assertTrue(C.cycle_enabled("bootstrap",dict(old,reason="gateway_forbidden"),later))
        self.assertFalse(C.cycle_enabled("bootstrap",dict(old,reason="gateway_preflight_forbidden"),later))
        self.assertFalse(C.cycle_enabled("bootstrap",dict(old,reason="gateway_inference_forbidden"),later))
        self.assertFalse(C.cycle_enabled("bootstrap",dict(old,status="generated"),later))
        self.assertTrue(C.cycle_enabled("1",dict(old,reason="timeout"),later))

    def test_only_public_cards(self):
        cards=C.evidence(AGENTS,BRIEF)
        self.assertEqual([r["id"] for r in cards],["news-1","signal-trade"])
        self.assertEqual(C.validate(answer(),cards),[ROW])
    def test_reject_invalid_reference_and_content(self):
        cards=C.evidence(AGENTS,BRIEF)
        for changes in ({"ref":"invented"},{"question":"Как изменился выпуск на 10%?"},{"test":"Открыть https://example.org"},{"question":"Это утверждение без вопроса."}):
            with self.assertRaises(ValueError):C.validate(answer(dict(ROW,**changes)),cards)
        with self.assertRaises(ValueError):C.validate(json.dumps({"drafts":[ROW,ROW]}),cards)
    def test_schedule_and_safe_fallback(self):
        calls=[]
        def fake(cards,endpoint):
            calls.append(endpoint);return answer()
        args=(AGENTS,BRIEF,STAMP,HASHES)
        first=C.build(*args,True,C.ENDPOINT,requester=fake)
        self.assertEqual(first["status"],"generated")
        self.assertEqual(len(calls),1)
        old=first["draft"]
        skipped=C.build(*args,False,C.ENDPOINT,old,requester=fake)
        self.assertEqual(skipped["draft"],old);self.assertEqual(len(calls),1)
        self.assertEqual(C.build(*args,True,"https://other.invalid/v1/chat",old,requester=fake)["status"],"endpoint_not_approved")
        rejected=C.build(*args,True,C.ENDPOINT,old,requester=lambda *_:"invalid")
        self.assertEqual(rejected["status"],"unavailable_or_rejected")
        self.assertEqual(rejected["draft"],old)
        self.assertIn("Последний сохранённый черновик",C.render(rejected))
    def test_last_cycle_persists_across_ordinary_builds(self):
        args=(AGENTS,BRIEF,STAMP,HASHES)
        first=C.build(*args,True,C.ENDPOINT,requester=lambda *_:answer())
        self.assertEqual(first["last_cycle"],{"at":STAMP,"status":"generated"})
        later="2026-12-02T10:00:00+00:00"
        skipped=C.build(AGENTS,BRIEF,later,HASHES,False,C.ENDPOINT,first["draft"],last_cycle=first["last_cycle"])
        self.assertEqual(skipped["status"],"not_scheduled")
        self.assertEqual(skipped["last_cycle"],first["last_cycle"])
        self.assertIn("Последний запланированный цикл",C.render(skipped))
        self.assertIsNone(C.valid_cycle({"at":"2027-01-01T00:00:00+00:00","status":"generated"},later))
        self.assertIsNone(C.valid_cycle({"at":STAMP,"status":"not_scheduled"},later))
        with TemporaryDirectory() as tmp:
            p=Path(tmp)
            (p/C.FILE).write_text(json.dumps(skipped),encoding="utf-8")
            (p/"data-manifest.json").write_text(json.dumps({"files":{C.FILE:provenance.file_info(p/C.FILE)}}))
            self.assertEqual(C.prior_cycle(p,later),first["last_cycle"])
            (p/C.FILE).write_text("{}")
            self.assertIsNone(C.prior_cycle(p,later))
    def test_empty_and_prior_hash(self):
        empty=C.build({"schema":1,"agents":[]},{"schema":1,"rows":[]},STAMP,HASHES,True,C.ENDPOINT)
        self.assertEqual(empty["status"],"no_evidence")
        with TemporaryDirectory() as tmp:
            p=Path(tmp);report=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=lambda *_:answer())
            (p/C.FILE).write_text(json.dumps(report,ensure_ascii=False),encoding="utf-8")
            (p/"data-manifest.json").write_text(json.dumps({"files":{C.FILE:provenance.file_info(p/C.FILE)}}))
            self.assertEqual(C.prior_draft(p),report["draft"])
            (p/C.FILE).write_text("{}")
            self.assertIsNone(C.prior_draft(p))

    def test_scientific_evidence_license_and_metadata(self):
        lic={"version":"vor","url":C.economic_abstracts.LICENSE,"start":"2025-01-01"}
        p={"doi":"10.1234/abc","title":"Внешняя торговля и структура производства","authors":"А. Автор","journal":"Test Journal","published":"2025-02-01","topics":"Внешняя торговля","licensed_abstract":{"license":C.economic_abstracts.LICENSE,"text":"Проверяемый текст аннотации. "*60},"access":{"licenses":[lic]}}
        q=dict(p,doi="10.1234/def",access={"licenses":[]})
        z=dict(p,doi="10.1234/ghi",access={"licenses":[dict(lic,start="2027-01-01")]})
        cards=C.evidence(AGENTS,BRIEF,{"articles":[p,q,z,p]},STAMP)
        papers=[r for r in cards if r["kind"]=="paper"]
        self.assertEqual(len(papers),3)
        licensed=next(r for r in papers if r["doi"]=="10.1234/abc")
        self.assertEqual(licensed["scope"],"licensed_abstract_excerpt")
        self.assertEqual(len(licensed["abstract_excerpt"]),1000)
        self.assertTrue(licensed["excerpt_truncated"])
        self.assertTrue(all("abstract_excerpt" not in r and r["scope"]=="metadata_only" for r in papers if r is not licensed))
        hashes=dict(HASHES,**{"literature.json":"c"*64})
        report=C.build(AGENTS,BRIEF,STAMP,hashes,True,C.ENDPOINT,requester=lambda *_:answer(dict(ROW,ref=licensed["id"])),literature={"articles":[p,q,z]})
        self.assertEqual(report["status"],"generated")
        self.assertIn("CC BY 4.0",C.render(report))
        self.assertIn("А. Автор",C.render(report))
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/C.FILE).write_text(json.dumps(report,ensure_ascii=False),encoding="utf-8")
            (root/"data-manifest.json").write_text(json.dumps({"files":{C.FILE:provenance.file_info(root/C.FILE)}}))
            self.assertEqual(C.prior_draft(root),report["draft"])
    def test_scientific_evidence_bounded_with_many_signals(self):
        rows=[dict(BRIEF["rows"][0],id="trade-"+str(i)) for i in range(20)]
        papers={"articles":[{"doi":"10.1234/"+str(i),"title":"Trade and manufacturing","published":"2025","authors":"A. Author"} for i in range(8)]}
        cards=C.evidence({"schema":1,"agents":[]},{"schema":1,"rows":rows},papers,STAMP)
        self.assertEqual(len(cards),12)
        self.assertEqual(sum(r["kind"]=="paper" for r in cards),3)
        self.assertEqual(len({r["id"] for r in cards}),12)
    def test_doaj_topic_relevance_and_provenance(self):
        import economic_doaj as D
        import cloud_research_history as H
        import cloud_research_followup as F
        d=D.blank()
        def add(key,doi,topic,year=2025):
            d["rows"][key]=dict(title="Manufacturing study",year=year,journal="Test",authors=["Author"],doi=doi,url="https://doaj.org/article/"+key,updated=STAMP,seen=STAMP,topics=[topic])
        add("a"*32,"10.1234/industry","industry")
        add("b"*32,"10.1234/industry","industry")
        add("c"*32,"10.1234/finance","finance")
        add("d"*32,"10.1234/future","industry",2027)
        add("e"*32,"","industry")
        context=[{"title":"Производственные мощности","question":"Как изменился выпуск?"}]
        cards=C.doaj_cards(d,context,STAMP,set())
        self.assertEqual([r["doi"] for r in cards],["10.1234/industry"])
        self.assertEqual(cards[0]["scope"],"metadata_only")
        self.assertNotIn("abstract_excerpt",cards[0])
        self.assertEqual(C.doaj_cards(d,context,STAMP,{"10.1234/industry"}),[])
        self.assertEqual(C.doaj_cards(d,[],STAMP,set()),[])
        brief={"schema":1,"rows":[dict(BRIEF["rows"][0],title="Производственные мощности")]}
        hashes=dict(HASHES,**{C.DOAJ_FILE:"c"*64})
        result=C.build(AGENTS,brief,STAMP,hashes,True,C.ENDPOINT,requester=lambda *_:answer(dict(ROW,ref=cards[0]["id"])),doaj=d)
        self.assertEqual(result["status"],"generated")
        draft=result["draft"]
        H.check_draft(draft)
        history=H.advance(H.blank(),result,STAMP)
        follow=F.collect(history,{"schema":1,"rows":[]},STAMP,{})
        self.assertEqual(follow["rows"][0]["href"],"open-research.html")
        self.assertIn("DOAJ",C.render(result))
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/C.FILE).write_text(json.dumps(result),encoding="utf-8")
            (root/"data-manifest.json").write_text(json.dumps({"files":{C.FILE:provenance.file_info(root/C.FILE)}}))
            self.assertEqual(C.prior_draft(root),draft)
        with self.assertRaises(ValueError):H.check_draft(dict(draft,hashes=HASHES))
        card=next(r for r in draft["evidence"] if r["kind"]=="paper")
        card["abstract_excerpt"]="Unlicensed"
        with self.assertRaises(ValueError):H.check_draft(draft)
    def test_optional_source_hashes_are_bounded(self):
        self.assertTrue(C.valid_hashes(HASHES))
        self.assertTrue(C.valid_hashes(dict(HASHES,**{C.DOAJ_FILE:"c"*64,"calibration-research.json":"d"*64})))
        self.assertFalse(C.valid_hashes(dict(HASHES,**{"arbitrary.json":"c"*64})))
        self.assertFalse(C.valid_hashes({C.DOAJ_FILE:"c"*64}))
    def test_acquisition_context_history_and_followup(self):
        import calibration_acquisition as A
        import cloud_research_history as H
        import cloud_research_followup as F
        report=dict(schema=1,built=STAMP,rows=[dict(id=i,title=t,source=file,state="needs_structural_data",required=need,admission="not_admitted") for i,t,file,sources,need,codes in A.SPECS])
        cards=C.acquisition_cards(report,STAMP)
        self.assertEqual(len(cards),2)
        hashes=dict(HASHES,**{C.ACQUISITION_FILE:"c"*64})
        chosen=cards[0]["id"]
        result=C.build(AGENTS,BRIEF,STAMP,hashes,True,C.ENDPOINT,requester=lambda *_:answer(dict(ROW,ref=chosen)),acquisition=report)
        self.assertEqual(result["status"],"generated")
        draft=result["draft"]
        H.check_draft(draft)
        self.assertNotIn(chosen,[c["id"] for c in C.acquisition_cards(report,STAMP,draft)])
        history=H.advance(H.blank(),result,STAMP)
        follow=F.collect(history,{"schema":1,"rows":[]},STAMP,{})
        self.assertEqual(follow["rows"][0]["href"],"calibration-centre.html")
        with self.assertRaises(ValueError):H.check_draft(dict(draft,hashes=HASHES))
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/C.FILE).write_text(json.dumps(result),encoding="utf-8")
            (root/"data-manifest.json").write_text(json.dumps({"files":{C.FILE:provenance.file_info(root/C.FILE)}}))
            self.assertEqual(C.prior_draft(root),draft)
        report["rows"][0]["admission"]="admitted"
        with self.assertRaises(ValueError):C.acquisition_cards(report,STAMP)
    def test_bilingual_calibration_relevance(self):
        papers={"articles":[{"doi":"10.1234/old","title":"Capital investment and capacity utilization","published":"2020"},{"doi":"10.1234/new","title":"Unrelated contemporary topic","published":"2026"}]}
        cards=C.science_cards(papers,[{"title":"Инвестиции и загрузка мощностей"}],STAMP)
        self.assertEqual(cards[0]["doi"],"10.1234/old")
    def test_calibration_keeps_scientific_slots(self):
        from calibration_research import build
        from calibration_history import advance
        from test_calibration_history import grid,blank
        g=grid();g["cases"][0]["rows"][0]["deltaPP"]=-2
        report=build(g,advance(blank(),g,g["built"]),g["built"],{})
        papers={"articles":[{"doi":"10.1234/"+str(i),"title":"Capital investment","published":"2025"} for i in range(3)]}
        brief={"schema":1,"rows":[dict(BRIEF["rows"][0],id="trade-"+str(i)) for i in range(20)]}
        def fake(cards,endpoint):
            self.assertEqual(len(cards),12)
            self.assertEqual(sum(c["kind"]=="paper" for c in cards),3)
            self.assertEqual(cards[0]["id"],"signal-calibration-sensitivity")
            return answer(dict(ROW,ref=cards[0]["id"]))
        self.assertEqual(C.build(AGENTS,brief,STAMP,HASHES,True,C.ENDPOINT,requester=fake,literature=papers,calibration=report)["status"],"generated")
if __name__=="__main__":unittest.main()
