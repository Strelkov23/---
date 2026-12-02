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

    def test_scientific_evidence_uses_only_eligible_abstracts(self):
        def paper(i):
            return {"doi":"10.1234/p"+str(i),"title":"Научное исследование","authors":"Автор","journal":"Журнал","published":"2025-01-01","access":{"licenses":[{"version":"vor","start":"2025-01-01","url":C.economic_abstracts.LICENSE}]},"licensed_abstract":{"license":C.economic_abstracts.LICENSE,"text":"Проверяемая аннотация "*100}}
        p=[paper(i) for i in range(7)]
        p[0]["access"]["licenses"]=[]
        p[1]["access"]["licenses"][0]["start"]="2027-01-01"
        p[2]["licensed_abstract"]["license"]="https://example.org/restricted"
        cards=C.scientific_cards({"articles":p+[p[-1]]},STAMP)
        self.assertEqual(len(cards),3)
        self.assertTrue(all(c["doi"] in {"10.1234/p"+str(i) for i in range(3,7)} for c in cards))
        self.assertTrue(all(c["excerpt_truncated"] and len(c["abstract_excerpt"])==1200 and len(c["abstract_sha256"])==64 for c in cards))
        self.assertEqual(len({c["doi"] for c in cards}),3)
        refs=C.evidence(AGENTS,BRIEF,{"articles":p},STAMP)
        self.assertEqual(len([c for c in refs if c["kind"]=="paper"]),3)
        result=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=lambda *_:answer(dict(ROW,ref="paper-1")),literature={"articles":p})
        self.assertEqual(result["status"],"generated")
        self.assertIn("CC BY 4.0",C.render(result))
        self.assertIn("Посмотреть исходный фрагмент",C.render(result))
        self.assertEqual(C.scientific_cards({"articles":p[:3]},STAMP),[])
if __name__=="__main__":unittest.main()
