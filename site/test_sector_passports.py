import unittest
import sector_passports as p
import indicators

class SectorTests(unittest.TestCase):
    def inputs(self):
        compare={k:dict(title=m[1],unit=m[2],values={}) for k,m in indicators.META.items()}
        catalog={k:dict(source="https://api.worldbank.org/v2/country/RUS/indicator/"+k,status="Нет данных",success=None) for k in compare}
        def s(code,cl,ident):return dict(id=ident,code=code,classification=cl,title="Тест",kind="Отгрузка",unit="млн руб.",frequency="годовая",source="https://rosstat.gov.ru/example.xlsx",values=[dict(period="2024",value=0)])
        industrial={"series":[s("C","ОКВЭД2","c"),s("26","ОКВЭД2","electronics"),s("26.1","ОКВЭД2","subclass"),s("C","ОКВЭД ред. 1.1","old")],"sources":[]}
        return compare,catalog,industrial,{}
    def test_scope(self):
        profiles={r["id"]:r for r in p.create(*self.inputs())}
        self.assertEqual(len(profiles),20)
        ids={r["id"] for r in profiles["manufacturing"]["rows"]}
        self.assertIn("c",ids);self.assertIn("electronics",ids)
        self.assertNotIn("old",ids);self.assertNotIn("subclass",ids)
        self.assertNotIn("NV.IND.EMPL.KD",ids)
        self.assertIn("NV.IND.EMPL.KD",{r["id"] for r in profiles["construction"]["rows"]})

    def test_manufacturing_profiles_and_fns_scope(self):
        import finance_workbooks as f
        c,m,i,n=self.inputs()
        def obs(code,metric,value,year=2025,alias=0):
            return dict(code=f.CROSSWALK[code][alias],metric=metric,year=year,title="Оригинал "+code,value=value,sign="negative_unspecified" if value is None else "numeric",raw="отр" if value is None else str(value),source="https://data.nalog.ru/a.xlsx",sheet="Лист",row=3,column=2)
        workbook=dict(years=[dict(year=2025,rows=[obs("13","sales",0),obs("14","assets",None),obs("20","sales",25.9),obs("21","sales",38.8),obs("27","assets",12.1,alias=1),obs("72","assets",1.9)],checked="2026-11-25",success="2026-11-25",status="Импортировано",sha256="a"*64)])
        profiles={x["id"]:x for x in p.create(c,m,i,n,workbook)}
        self.assertEqual({x["local_code"] for x in profiles["light"]["finance"]},{"13","14"})
        self.assertEqual({x["local_code"] for x in profiles["chemical"]["finance"]},{"20"})
        self.assertEqual({x["local_code"] for x in profiles["pharma"]["finance"]},{"21"})
        self.assertEqual({x["local_code"] for x in profiles["machinery"]["finance"]},{"27"})
        self.assertEqual({x["local_code"] for x in profiles["technology"]["finance"]},{"72"})
        self.assertEqual(profiles["finance"]["finance"],[])
        self.assertEqual(profiles["light"]["finance"][0]["value"],0)
        self.assertIsNone(profiles["light"]["finance"][1]["value"])
        self.assertEqual(profiles["light"]["finance"][1]["sign"],"negative_unspecified")
        self.assertEqual(profiles["chemical"]["finance"][0]["sha256"],"a"*64)
        self.assertEqual({x["id"] for x in profiles["machinery"]["rows"]},{"electronics"})
        workbook["years"][0]["rows"].append(obs("27","assets",12.1))
        with self.assertRaisesRegex(ValueError,"Неоднозначное"):p.finance_rows("machinery",workbook)
    def test_baseline_comparison(self):
        r=p.baseline_pair({"2021":0,"2022":3,"2024":-2,"2025":None,"2026":5,"2025-01":8},2025)
        self.assertEqual(r,dict(state="paired",base_year=2021,base_value=0,latest_year=2024,latest_value=-2,closed_year=2025))
        self.assertEqual(p.baseline_pair({"2024":2},2025)["state"],"no_baseline")
        self.assertEqual(p.baseline_pair({"2021":2,"2025":True,"2024":float("nan")},2025)["state"],"no_later")
        c,m,i,n=self.inputs()
        c["NV.AGR.EMPL.KD"]["values"]={"2021":100,"2025":120,"2026":140}
        profiles={x["id"]:x for x in p.create(c,m,i,n,closed_year=2025)}
        row=next(x for x in profiles["agriculture"]["rows"] if x["id"]=="NV.AGR.EMPL.KD")
        self.assertEqual(row["baseline_comparison"]["latest_value"],120)
        industrial=next(x for x in profiles["manufacturing"]["rows"] if x["id"]=="c")
        self.assertEqual(industrial["baseline_comparison"]["state"],"no_baseline")
    def test_missing_and_zero(self):
        c,m,i,n=self.inputs()
        c["NV.AGR.EMPL.KD"]["values"]={"2020":10,"2022":0}
        profiles={r["id"]:r for r in p.create(c,m,i,n)}
        rows={r["id"]:r for r in profiles["agriculture"]["rows"]}
        self.assertEqual(rows["NV.AGR.EMPL.KD"]["value"],0)
        self.assertEqual(rows["NV.AGR.EMPL.KD"]["last"],"2022")
        self.assertEqual(rows["NV.AGR.EMPL.KD"]["count"],2)
        self.assertIsNone(rows["AG.LND.ARBL.ZS"]["value"])
        self.assertEqual(rows["AG.LND.ARBL.ZS"]["count"],0)
class ClassificationCoverageTests(unittest.TestCase):
    def test_explicit_codes_and_missing(self):
        import classification_coverage as c
        def row(id,code,cl,values):
            return dict(id=id,code=code,classification=cl,title=id,unit="т",frequency="годовая",source="https://rosstat.gov.ru/",values=[dict(period=str(2020+i),value=v) for i,v in enumerate(values)])
        result=c.create({"series":[row("zero","26.1","ОКВЭД2",[0,None]),row("empty","A","ОКВЭД2",[]),row("old","A","ОКВЭД ред. 1.1",[1]),row("product","26.1","ОКПД2 (код источника)",[4]),row("unknown","04","ОКВЭД2",[1])]})
        sections={r["section"]:r for r in result["sections"]}
        self.assertEqual(len(sections),21)
        self.assertEqual(sections["C"]["observations"],1)
        self.assertEqual(sections["C"]["numeric_series"],1)
        self.assertEqual(sections["A"]["state"],"empty_series")
        self.assertEqual(sections["B"]["state"],"not_indexed")
        self.assertEqual([x["id"] for x in result["products"]],["product"])
        self.assertEqual([x["id"] for x in result["unmapped_activity"]],["unknown"])
        self.assertIn("industrial.html?ind-series=zero",c.render(result))
        self.assertNotIn("ind-series=old",c.render(result))
    def test_supplemental_sources_keep_scopes(self):
        import classification_coverage as c
        from finance_workbooks import CROSSWALK
        def fin(code,sign,value):
            return dict(code=CROSSWALK[code][0],metric="sales",title="Тест",year=2025,source="https://data.nalog.ru/a.xlsx",sign=sign,value=value)
        finance={"years":[{"rows":[fin("P","numeric",0),fin("Q","negative_unspecified",None),fin("total","numeric",1)]}]}
        regional={"rows":[dict(group="light",level="Регион",region="Тест",okato="1",oktmo="1",year=2024,value=0),dict(group="light",level="Страна",region="Россия",okato="",oktmo="",year=2024,value=5)]}
        profiles={"profiles":[dict(id="social",title="Социальная сфера",note="Не выпуск отрасли",rows=[{"count":3}])]}
        data=c.create({"series":[]},finance,regional,profiles)
        sections={r["section"]:r for r in data["sections"]}
        self.assertEqual(data["schema"],2)
        self.assertTrue(sections["P"]["has_numeric_evidence"])
        self.assertFalse(sections["Q"]["has_numeric_evidence"])
        self.assertEqual(sections["Q"]["finance"][0]["missing"],1)
        self.assertEqual(sections["Q"]["context"][0]["numeric_series"],1)
        self.assertEqual(sections["C"]["regional"][0]["code"],"13–15")
        self.assertEqual(sections["C"]["regional"][0]["numeric"],1)
        self.assertEqual(sections["C"]["regional"][0]["regions"],1)
        self.assertEqual(sections["C"]["observations"],0)
        self.assertIn("finance-workbooks.html",c.render(data))
    def test_acquisition_queue_priority_and_limits(self):
        import classification_coverage as c
        import sector_acquisition as a
        data=c.create({"series":[]})
        by={r["section"]:r for r in data["sections"]}
        by["C"]["numeric_series"]=1
        by["C"]["has_numeric_evidence"]=True
        by["P"]["finance"]=[{"numeric":1}]
        by["P"]["has_numeric_evidence"]=True
        queue=a.create(data,"2026-12-04","a"*64)
        self.assertEqual(len(queue["tasks"]),21)
        self.assertEqual(len({r["id"] for r in queue["tasks"]}),21)
        self.assertEqual([r["priority"] for r in queue["tasks"]],[1]*19+[2,3])
        self.assertEqual(queue["tasks"][-2]["section"],"P")
        self.assertTrue(all(r["model_admission"]=="not_admitted" for r in queue["tasks"]))
        self.assertIn("statistical-discovery.html",a.render(queue))
        by["P"]["has_numeric_evidence"]=False
        with self.assertRaises(ValueError):a.create(data,"2026-12-04","a"*64)
if __name__=="__main__":unittest.main()
