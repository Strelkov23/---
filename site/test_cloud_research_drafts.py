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

    def test_scientific_evidence_requires_license_and_preserves_attribution(self):
        import economic_abstracts as A
        # Construct an eligible record using the same license contract as the importer.
        from unittest.mock import patch
        p={"doi":"10.1234/eligible","title":"Research on productivity","authors":"A. Author","journal":"Journal","published":"2025-01-01","licensed_abstract":{"text":"A published abstract about sector productivity. "*40}}
        q=dict(p,doi="10.1234/denied")
        with patch.object(A,"eligible",side_effect=lambda row,stamp:row["doi"]==p["doi"]):
            cards=C.evidence(AGENTS,BRIEF,{"articles":[p,q]},STAMP)
        science=[r for r in cards if r["kind"]=="paper"]
        self.assertEqual(len(science),1)
        self.assertEqual(science[0]["doi"],p["doi"])
        self.assertEqual(science[0]["authors"],p["authors"])
        self.assertEqual(science[0]["license"],A.LICENSE)
        self.assertLessEqual(len(science[0]["abstract_excerpt"]),900)
        self.assertIn("не полный текст",science[0]["scope"])
        self.assertIn("signal-trade",[r["id"] for r in cards])
        row=dict(ROW,ref="paper-1")
        with patch.object(A,"eligible",return_value=True):
            result=C.build(AGENTS,BRIEF,STAMP,HASHES,True,C.ENDPOINT,requester=lambda *_:answer(row),literature={"articles":[p]})
        self.assertEqual(result["status"],"generated")
        self.assertIn("CC BY 4.0",C.render(result))
        self.assertIn("A. Author",C.render(result))
    def test_scientific_evidence_is_bounded(self):
        from unittest.mock import patch
        papers=[{"doi":"10.1234/p"+str(i),"title":"Paper "+str(i),"authors":"A. Author","licensed_abstract":{"text":"Sample abstract."}} for i in range(10)]
        with patch.object(C.economic_abstracts,"eligible",return_value=True):
            cards=C.evidence(AGENTS,BRIEF,{"articles":papers},STAMP)
        self.assertEqual(sum(r["kind"]=="paper" for r in cards),3)
        self.assertLessEqual(len(cards),12)
if __name__=="__main__":unittest.main()
