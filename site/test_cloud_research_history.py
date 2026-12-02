import json,unittest
from datetime import datetime,timedelta
from tempfile import TemporaryDirectory
from pathlib import Path
import cloud_research_history as H
import provenance
STAMP="2026-12-02T09:00:00+00:00"
def draft(i=0):
    return {"generated":(datetime.fromisoformat(STAMP)+timedelta(days=i)).isoformat(),"hashes":{"economic-ai-agents.json":"a"*64,"research-synthesis.json":"b"*64},"evidence":[{"id":"news-1","kind":"news","title":"Экономическая новость","url":"https://example.org/news"}],"rows":[{"ref":"news-1","question":"Как изменился состав спроса?","alternative":"Возможна смена состава продукции.","test":"Сопоставить наблюдения одинаковых периодов."}]}
def report(d):
    return {"schema":1,"draft":d}
class HistoryTests(unittest.TestCase):
    def test_retention_and_deduplication(self):
        h=H.advance(H.blank(),report(draft()),STAMP)
        H.advance(h,report(draft()),STAMP)
        H.advance(h,report(None),STAMP)
        self.assertEqual(len(h["entries"]),1)
        new=draft(1)
        H.advance(h,report(new),new["generated"])
        self.assertEqual(len(h["entries"]),2)
        self.assertEqual(h["entries"][0]["draft"],new)
        self.assertIn("Как изменился состав спроса?",H.render(h))
    def test_limit(self):
        h=H.blank()
        for i in range(H.LIMIT+3):
            d=draft(i);H.advance(h,report(d),d["generated"])
        self.assertEqual(len(h["entries"]),H.LIMIT)
        self.assertEqual(h["dropped"],3)
    def test_invalid_inputs(self):
        d=draft();d["evidence"][0]["url"]="javascript:alert(1)"
        with self.assertRaises(ValueError):H.advance(H.blank(),report(d),STAMP)
        with self.assertRaises(ValueError):H.advance(H.blank(),report(draft(1)),STAMP)
        h=H.advance(H.blank(),report(draft()),STAMP)
        h["entries"][0]["draft"]["rows"][0]["test"]="Изменённый план проверки."
        with self.assertRaises(ValueError):H.validate(h)
    def test_archive_manifest(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);old=root/"old";out=root/"out";old.mkdir();out.mkdir()
            d=H.publish(old,root,report(draft()),STAMP)
            (old/"data-manifest.json").write_text(json.dumps({"files":{H.FILE:provenance.file_info(old/H.FILE)}}))
            self.assertEqual(H.publish(out,old,report(None),STAMP),d)
            (old/H.FILE).write_text("{}")
            with self.assertRaises(ValueError):H.publish(out,old,report(None),STAMP)
if __name__=="__main__":unittest.main()
