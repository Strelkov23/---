import unittest
import method_passports as m
class MethodTests(unittest.TestCase):
    def row(self,g,c,**kw):
        return dict(group=g,code=c,title="Показатель",source="https://example.org",note="",**kw)
    def test_known_and_unknown(self):
        a=m.describe(self.row("wdi","SL.UEM.TOTL.ZS"))
        self.assertEqual(a["method_level"],"explained")
        self.assertIn("рабочая сила",a["method_formula"])
        b=m.describe(self.row("wdi","UNKNOWN"))
        self.assertEqual(b["method_level"],"source")
        self.assertIn("не пересчитывает",b["method_formula"])
    def test_different_concepts(self):
        a=m.describe(self.row("capital","C.wear_pct"))
        b=m.describe(self.row("capacity","tractors.utilization_pct"))
        self.assertNotEqual(a["method_formula"],b["method_formula"])
        self.assertIn("не факт",m.describe(self.row("forecast","x"))["measurement_kind"])
        self.assertIn("не фактическое",m.describe(self.row("national","CPI_TARGET"))["measurement_kind"])
    def test_links(self):
        x=m.links("<h1>Тест</h1><p>Текст</p>","scenario.html")
        self.assertIn("global-plan-method",x)
        self.assertEqual(m.links("test","unknown.html"),"test")

    def test_source_policy(self):
        import source_policy as p
        r=dict(group="national",code="CPI_YOY",source="https://cbr.ru/statistics/",mode="auto",method_level="explained")
        self.assertTrue(p.describe(r)["official_reference"])
        self.assertEqual(p.describe(r)["source_class"],"official_ru")
        self.assertFalse(p.describe(dict(r,code="CPI_TARGET"))["official_reference"])
        self.assertEqual(p.describe(dict(r,group="forecast",mode="derived"))["value_class"],"calculated")
        self.assertFalse(p.describe(dict(r,mode="manual"))["official_reference"])
        w=p.describe(dict(r,group="wdi",source="https://api.worldbank.org/v2/country/RUS"))
        self.assertTrue(w["official_reference"])
        self.assertEqual(w["value_class"],"published_estimate_possible")
        self.assertFalse(p.describe(dict(r,source="https://cbr.ru.example.org/"))["official_reference"])
        self.assertFalse(p.describe(dict(r,source="https://cbr.ru@other.example/"))["official_reference"])
        self.assertEqual(p.describe(dict(r,group="energy",source="https://github.com/owid/energy-data"))["source_class"],"independent")

    def test_method_status(self):
        self.assertEqual(m.method_status("index-builder.html","composite-index-method")[0],"archived")
        self.assertEqual(m.method_status("prices.html","price-hours-import-method")[0],"archived")
        self.assertEqual(m.method_status("scenario.html","global-plan-method")[0],"conditional_or_mixed")
        self.assertEqual(m.method_status("labor.html","labor-data-method")[0],"local_description")
        self.assertIn("не являются официальной статистикой",m.links("<h1>Тест</h1>","scenario.html"))
