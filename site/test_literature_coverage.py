import tempfile,unittest
from pathlib import Path
import literature_coverage as p
class Coverage(unittest.TestCase):
    def test_multilabel_and_missing(self):
        lit=dict(registry={"Журнал":{"issn":"1234-5678"}},articles=[dict(doi="10.1234/a",journal="Журнал",published="2025",topics="Модели и методы · Стратегическое планирование",authors="А",volume="1",issue="2",pages="3"),dict(doi="10.1234/b",journal="Журнал",published="2025",topics="Модели и методы"),dict(doi="10.1234/c",journal="Журнал",published="",topics="")])
        d=p.collect(lit,"2026-11-26")
        self.assertEqual(d["records"],3)
        self.assertEqual(d["years"],{"2025":2,"unknown":1})
        self.assertEqual(sum(r["records"] for r in d["topics"]),4)
        self.assertEqual(d["rows"][0]["complete_bibliography"],1)
        with tempfile.TemporaryDirectory() as t:
            path=Path(t)/"rows.csv";p.save_csv(path,p.FIELDS,d["rows"]);p.verify_csv(path,p.FIELDS,d["rows"])
            self.assertIn("literature-years.csv",p.render(d))
        lit["articles"].append(lit["articles"][0])
        with self.assertRaises(ValueError):p.collect(lit,"2026-11-26")

    def test_search_links_and_topic_rows(self):
        from urllib.parse import urlsplit,parse_qs
        url=p.search_link("2025",journal="Журнал & экономика",metadata="complete")
        q=parse_qs(urlsplit(url).query)
        self.assertEqual(q["journal"],["Журнал & экономика"])
        self.assertEqual(q["from"],["2025"])
        self.assertEqual(q["paper-meta"],["complete"])
        self.assertIsNone(p.search_link("unknown"))
        d=p.collect(dict(registry={"Ж":{"issn":"1234-5678"}},articles=[dict(doi="10.1234/a",journal="Ж",published="2025",topics="Стратегическое планирование")]),"2026-11-26")
        html=p.render(d)
        self.assertIn("Тематические разрезы",html)
        self.assertIn("100,0 %",html)
        self.assertIn("catalogue-view=coverage",html)

    def test_empty_registered_journal_visible(self):
        lit=dict(registry={"Есть":{"issn":"1234-5678"},"Нет":{"issn":"9876-5432"}},articles=[dict(doi="10.1234/a",journal="Есть",published="2025")])
        d=p.collect(lit,"2026-11-26")
        self.assertEqual({j["journal"]:j["records"] for j in d["registry_journals"]},{"Есть":1,"Нет":0})
        self.assertIn("Нет · 9876-5432 — 0 записей в локальном каталоге",p.render(d))
        self.assertEqual(len(d["rows"]),1)
        empty=p.collect(dict(registry=lit["registry"],articles=[]),"2026-11-26")
        self.assertEqual(empty["records"],0)
        self.assertEqual(len(empty["registry_journals"]),2)
        self.assertIn("Нет · 9876-5432",p.render(empty))

    def test_registry_csv_zero_and_tamper(self):
        lit=dict(registry={"Ж":{"issn":"1234-5678"}},articles=[])
        d=p.collect(lit,"2026-11-26")
        with tempfile.TemporaryDirectory() as t:
            path=Path(t)/"registry.csv"
            p.save_csv(path,p.REGISTRY_FIELDS,d["registry_journals"])
            p.verify_csv(path,p.REGISTRY_FIELDS,d["registry_journals"])
            path.write_text("journal,issn,records\nЖ,1234-5678,1\n",encoding="utf-8")
            with self.assertRaises(ValueError):p.verify_csv(path,p.REGISTRY_FIELDS,d["registry_journals"])
        self.assertIn("literature-journals.csv",p.render(d))

    def test_exact_doi_inventory(self):
        import literature_identity as I
        main={"articles":[dict(doi="10.1234/abc",title="Economic growth",published="2025-01",journal="J")]}
        doaj={"rows":{"a":dict(doi="10.1234/ABC",title="Economic Growth",year=2025,journal="J"),"b":dict(doi="https://doi.org/10.1234/abc",title="Other title",year=2024,journal="J"),"c":dict(doi="",title="Economic growth",year=2025,journal="J"),"d":dict(doi="",title="Economic growth",year=2025,journal="J")}}
        d=I.inventory(main,doaj)
        self.assertEqual(d["counts"],dict(crossref=1,doaj=4,known_doi=1,without_doi=2,shared_doi=1,repeated_doi_records=2,metadata_review=1))
        self.assertEqual(len(d["records"][0]["refs"]),3)
        self.assertTrue(d["records"][0]["year_variation"])
        self.assertIn("10.1234/abc",I.render(d))
        self.assertEqual(I.inventory({"articles":[]},{"rows":{}})["counts"]["known_doi"],0)
