import unittest
from economic_corporate_review import *
STAMP="2026-11-27T15:00:00+00:00"
NEXT="2026-12-28T15:00:00+00:00"
def sample(sha="a",value=100,status="extracted"):
    d=pdf.blank();d.update(status=status,sha256=sha*64,checked=STAMP,success=STAMP,rows=[dict(year=y,value=value) for y in pdf.YEARS])
    d["comparison"]=[dict(year=y,value=value,archived=100,residual=value-100,status="match" if value==100 else "review") for y in pdf.YEARS]
    return d
class ReviewTests(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(advance(empty(),pdf.blank(),STAMP)["rows"],{})
    def test_idempotent(self):
        d=advance(empty(),sample(),STAMP);ids=set(d["rows"])
        d=advance(d,sample(),NEXT)
        self.assertEqual(set(d["rows"]),ids);self.assertEqual(d["counts"]["matched_archive"],4)
        self.assertTrue(all(r["first_seen"]==STAMP for r in d["rows"].values()))
    def test_revision(self):
        d=advance(empty(),sample(),STAMP);d=advance(d,sample("b",101),NEXT)
        self.assertEqual(d["counts"]["superseded"],4);self.assertEqual(d["counts"]["review_difference"],4)
    def test_cache(self):
        d=advance(empty(),sample(),STAMP);d=advance(d,sample(status="error"),NEXT)
        self.assertEqual(d["counts"]["cached"],4);self.assertEqual(len(d["rows"]),4)
    def test_wrong_comparison(self):
        s=sample();s["comparison"][0]["status"]="review"
        with self.assertRaises(ValueError):advance(empty(),s,STAMP)
    def test_missing(self):
        s=sample();s["comparison"][0].update(archived=None,residual=None,status="missing")
        self.assertEqual(advance(empty(),s,STAMP)["counts"]["missing_archive"],1)
class PrimaryEvidenceTests(unittest.TestCase):
    def test_separate_candidate_and_numeric_counts(self):
        import primary_evidence_coverage as C
        import economic_corporate_discovery as D
        w=dict(schema=1,catalogs=[],files=[])
        d=D.blank()
        v=D.candidate("novatek","https://www.novatek.ru/ru/press/releases/archive/index.php?id_4=123","Производственные показатели за 2024 год",STAMP)
        self.assertIsNotNone(v)
        d["rows"][v["url"]]=dict(v,first_seen=STAMP,last_seen=STAMP,initial=True)
        review=advance(empty(),sample(),STAMP)
        result=C.collect(w,d,review,STAMP,{})
        rows={r["id"]:r for r in result["rows"]}
        self.assertEqual(len(rows),7)
        self.assertEqual(rows["novatek"]["candidate_documents"],1)
        self.assertIsNone(rows["novatek"]["closed_observations"])
        self.assertEqual(rows["rosenergoatom"]["closed_observations"],4)
        self.assertEqual(rows["rosenergoatom"]["metrics"]["matched_archive"],4)
        self.assertTrue(all(r["admission"]=="not_admitted" for r in rows.values()))
        self.assertIn("Покрытие первичных источников",C.render(result))
        review=advance(review,sample("b",101),NEXT)
        r=C.collect(w,d,review,NEXT,{})["rows"][-1]
        self.assertEqual(r["closed_observations"],4)
        self.assertEqual(r["metrics"],{"review_difference":4})
    def test_workbook_cells_and_cached_status(self):
        import primary_evidence_coverage as C
        import economic_corporate_discovery as D
        u="https://rosstat.gov.ru/storage/mediabank/funds.xlsx"
        rows=[dict(metric="stock",title="Россия",year=y,value=100,unit="млн руб.",source=u) for y in (2024,2026)]
        w=dict(schema=1,catalogs=[],files=[dict(url=u,group="capital",checked=NEXT,success=STAMP,sha256="a"*64,rows=rows)])
        r=C.collect(w,D.blank(),empty(),NEXT,{})["rows"][0]
        self.assertEqual(r["closed_observations"],1)
        self.assertEqual(r["documents_with_rows"],1)
        self.assertEqual(r["cached_documents"],1)
        self.assertEqual(r["years"],[2024])
if __name__=="__main__":unittest.main()
