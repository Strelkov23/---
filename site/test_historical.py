import csv
import io,csv,zipfile,unittest
from pathlib import Path
import openpyxl
import historical
class HistoricalTests(unittest.TestCase):
    def test_minfin_annual(self):
        book=openpyxl.Workbook();s=book.active;s.title="год"
        s.append(["Приложение 3.1"]);s.append(["Краткая информация об исполнении федерального бюджета (млрд руб.)"])
        s.append([None,None,2020,2021,2022,2023,2024])
        s.append([1,"Доходы, всего",100,101,102,103,104])
        s.append([2,"Расходы, всего",110,111,112,113,114])
        s.append([3,"Дефицит (-)/Профицит (+)",-10,-10,-10,-10,-10])
        def blob():
            b=io.BytesIO();book.save(b);return b.getvalue()
        rows=historical.parse_minfin_annual(blob())
        self.assertEqual(len(rows),15)
        self.assertEqual(rows[2]["value"],-10)
        self.assertEqual(rows[0]["unit"],"млрд руб.")
        s["C6"]=-9
        with self.assertRaises(ValueError):historical.parse_minfin_annual(blob())
        diagnostics=[]
        rows=historical.parse_minfin_annual(blob(),diagnostics)
        self.assertEqual(len(rows),12)
        self.assertEqual({r["year"] for r in rows},{2021,2022,2023,2024})
        self.assertEqual(len(diagnostics),1)
        self.assertIn("2020",diagnostics[0])
        self.assertIn("остаток",diagnostics[0])
        self.assertIn("сальдо",diagnostics[0])
    def test_minfin_discovery(self):
        base="https://minfin.gov.ru/ru/statistics/fedbud/execute/"
        links=historical.discover('<a href="/common/Prilozhenie_3_dannye_109-111_—_god.xlsx">Год</a><a href="/common/Prilozhenie_3_dannye_109-111_—_mes.xlsx">Месяц</a>',base)
        self.assertEqual(len(historical.minfin_annual_candidates(links)),1)
        self.assertEqual(historical.year(2024.0),2024)
    def test_discovery(self):
        links=historical.discover('<a href="/storage/mediabank/test.xlsx">ВРП</a><a href="https://evil.example/data.xlsx">Bad</a>',"https://rosstat.gov.ru/statistics/accounts")
        self.assertEqual(len(links),1)
        self.assertEqual(links[0]["url"],"https://rosstat.gov.ru/storage/mediabank/test.xlsx")

    def test_catalogue_card_titles(self):
        base="https://rosstat.gov.ru/statistics/accounts"
        html='<div><div class="card"><h3>Наличие основных фондов по полной учетной стоимости</h3><span><a href="/a.xlsx"> XLSX</a></span></div><div><h3>Инвестиции в основной капитал</h3><a href="/b.xlsx">XLSX</a></div></div><div>Несколько таблиц <a href="/c.xlsx">XLSX</a><a href="/d.xlsx">XLSX</a></div><a href="/e.xlsx" aria-label="Степень износа основных фондов">XLSX</a>'
        rows={r["url"].rsplit("/",1)[-1]:r for r in historical.discover(html,base)}
        self.assertEqual(rows["a.xlsx"]["title"],"Наличие основных фондов по полной учетной стоимости")
        self.assertEqual(rows["a.xlsx"]["title_origin"],"container")
        self.assertEqual(rows["b.xlsx"]["title"],"Инвестиции в основной капитал")
        self.assertEqual(rows["c.xlsx"]["title"],"c.xlsx")
        self.assertEqual(rows["d.xlsx"]["title"],"d.xlsx")
        self.assertEqual(rows["e.xlsx"]["title_origin"],"anchor")
        self.assertEqual(rows["e.xlsx"]["title"],"Степень износа основных фондов")
    def test_catalogue_preserves_best_label(self):
        base="https://rosstat.gov.ru/"
        html='<div><a href="/a.xlsx">XLSX</a></div><a href="/a.xlsx">Валовой региональный продукт</a><a href="/a.xlsx">XLSX</a>'
        rows=historical.discover(html,base)
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["title"],"Валовой региональный продукт")
        self.assertEqual(rows[0]["title_origin"],"anchor")
    def test_retry_policy(self):
        self.assertEqual(historical.due_date("2026-11-24","2026-11-24","2026-11-24",7,2),"2026-12-01")
        self.assertEqual(historical.due_date("2026-11-24","2026-11-23","2026-11-24",7,2),"2026-11-26")
        self.assertEqual(historical.due_date(None,None,"2026-11-24"),"2026-11-24")
    def test_queue(self):
        import sqlite3
        with sqlite3.connect(":memory:") as db:
            db.execute("create table hist_sources(code text primary key,checked text,success text,status text,files text)")
            first=historical.choose_sections(db,"2026-11-24")
            self.assertEqual(len(first),3)
            for s in first:
                code=historical.MIRROR_REVISIONS.get(s,"mirror_"+s)
                db.execute("insert into hist_sources values(?,?,null,?,?)",(code,"2026-11-24","Ошибка","[]"))
            second=historical.choose_sections(db,"2026-11-24")
            self.assertFalse(set(first)&set(second))

    def test_emiss_retry_rotation_and_migration(self):
        import sqlite3,emiss_archive
        with sqlite3.connect(":memory:") as db:
            db.execute("create table hist_sources(code text primary key,checked text,success text,status text,files text)")
            stamp="2026-11-25"
            for code in emiss_archive.SPECS:
                db.execute("insert into hist_sources values(?,?,null,?,?)",("emiss_"+code,"2026-11-24","Ошибка: "+code+".csv.gz: HTTP Error 404","[]"))
            picked=historical.choose_emiss_codes(db,stamp)
            self.assertEqual(len(picked),2)
            for code in picked:
                historical.import_status(db,"emiss_"+code,code,emiss_archive.primary(code),stamp,"Ошибка: API НЦСЭД: unavailable",False)
            second=historical.choose_emiss_codes(db,stamp)
            self.assertEqual(len(second),2)
            self.assertFalse(set(picked)&set(second))
            for code in second:
                historical.import_status(db,"emiss_"+code,code,emiss_archive.primary(code),stamp,"Ошибка: API НЦСЭД: unavailable",False)
            third=historical.choose_emiss_codes(db,stamp)
            self.assertEqual(len(third),2)
            self.assertFalse(set(picked+second)&set(third))
            for code in third:
                historical.import_status(db,"emiss_"+code,code,emiss_archive.primary(code),stamp,"Ошибка: API НЦСЭД: unavailable",False)
            self.assertEqual(historical.choose_emiss_codes(db,stamp),[])
            self.assertEqual(historical.choose_emiss_codes(db,"2026-12-02"),picked)
    def test_budget_queue_fairness(self):
        import sqlite3
        with sqlite3.connect(":memory:") as db:
            db.execute("create table hist_sources(code text primary key,checked text,success text,status text,files text)")
            files=[dict(url=f"https://roskazna.gov.ru/report-{i}.xlsx",title=str(i),format="xlsx") for i in range(6)]
            stamp="2026-11-24"
            first=historical.choose_budget_files(db,files+[files[0]],stamp)
            self.assertEqual(len(first),3)
            self.assertEqual(len({f["url"] for f in first}),3)
            for f in first:
                historical.import_status(db,historical.budget_import_code(f["url"]),f["title"],f["url"],stamp,"Ошибка",False)
            second=historical.choose_budget_files(db,files,stamp)
            self.assertEqual(len(second),3)
            self.assertFalse({f["url"] for f in first}&{f["url"] for f in second})
            for f in second:
                historical.import_status(db,historical.budget_import_code(f["url"]),f["title"],f["url"],stamp,"OK",True,[f])
            self.assertEqual(historical.choose_budget_files(db,files,"2026-11-25"),[])
            self.assertEqual(historical.choose_budget_files(db,files,"2026-11-26"),first)
            self.assertEqual(historical.choose_budget_files(db,files,"2026-11-26",limit=1),first[:1])
    def test_import_fallback(self):
        from unittest.mock import patch
        spec=historical.SPECS[1]
        url="https://rosstat.gov.ru/storage/mediabank/current.xlsx"
        sources=[dict(files=[dict(url=url,title="Инвестиции в основной капитал",format="xlsx")])]
        calls=[]
        def fetch(u,limit):
            calls.append(u)
            if u!=url:raise ValueError("404")
            return b"workbook",""
        with patch.object(historical,"parse_xlsx",return_value=[{"value":10}]):
            rows,used,errors=historical.import_candidates(spec[0],spec[2],spec[3],spec[4],sources,fetch)
        self.assertEqual(used,url)
        self.assertEqual(len(calls),2)
        self.assertEqual(len(errors),1)
    def test_regional_workbook_priority(self):
        spec=next(x for x in historical.SPECS if x[0]=="INV")
        def file(title,name):
            return dict(title=title,url="https://rosstat.gov.ru/storage/mediabank/"+name+".xlsx",format="xlsx",title_origin="anchor")
        rows=[file("Инвестиции в основной капитал муниципальных образований","municipal"),file("Инвестиции в основной капитал","general"),file("Инвестиции в основной капитал по субъектам Российской Федерации за 2000–2025 годы","regional"),file("Индекс инвестиций в основной капитал по субъектам","index")]
        ranked=historical.candidates_for(spec[0],spec[2],spec[4],[{"files":rows}])
        self.assertTrue(ranked[0]["url"].endswith("/regional.xlsx"))
        self.assertEqual(ranked[1]["url"],historical.DIRECT_FILES["INV"])
        self.assertFalse(any(x["url"].endswith("/index.xlsx") for x in ranked))
        self.assertTrue(ranked[-1]["url"].endswith("/municipal.xlsx"))

    def test_workbook_rotation_preserves_bounded_attempts(self):
        import sqlite3
        from unittest.mock import patch
        spec=historical.SPECS[1]
        stamp="2026-12-02T00:00:00+00:00"
        urls=["https://rosstat.gov.ru/storage/mediabank/current"+str(i)+".xlsx" for i in range(5)]
        sources=[dict(code="investment",success=stamp,files=[dict(url=u,title="Инвестиции в основной капитал",format="xlsx") for u in urls])]
        calls=[]
        def fetch(url,limit):
            calls.append(url)
            if url!=urls[3]:raise ValueError("404")
            return b"workbook",""
        with sqlite3.connect(":memory:") as db:
            args=(spec[0],spec[2],spec[3],spec[4],sources)
            with patch.object(historical,"parse_xlsx",return_value=[{"value":10}]):
                with self.assertRaises(ValueError):
                    historical.import_candidates(*args,fetch=fetch,db=db,stamp=stamp)
                self.assertEqual(calls,urls[:3])
                rows,used,errors=historical.import_candidates(*args,fetch=fetch,db=db,stamp="2026-12-04T00:00:00+00:00")
                self.assertEqual(used,urls[3])
                self.assertEqual(calls,urls[:4])
                self.assertEqual(db.execute("select state from hist_workbook_attempts where url=?",(used,)).fetchone()[0],"parsed")
                next_urls=[f["url"] for f in historical.workbook_options(db,spec[0],spec[2],spec[4],sources,"2026-12-04T00:00:00+00:00")]
                self.assertNotIn(used,next_urls)
                self.assertNotIn(urls[0],next_urls)
                self.assertIn(urls[4],next_urls)
                due_urls=[f["url"] for f in historical.workbook_options(db,spec[0],spec[2],spec[4],sources,"2026-12-11T00:00:00+00:00")]
                self.assertEqual(due_urls[0],used)

    def test_import_status_preserves_success(self):
        import sqlite3
        with sqlite3.connect(":memory:") as db:
            db.execute("create table hist_sources(code text primary key,checked text,success text,status text,files text)")
            f=dict(url="https://rosstat.gov.ru/a.xlsx",title="Таблица",format="xlsx")
            historical.import_status(db,"test","A",f["url"],"2026-11-23","ok",True,[f])
            r=historical.import_status(db,"test","A",f["url"],"2026-11-24","Ошибка",False)
            self.assertEqual(r["success"],"2026-11-23")
            self.assertEqual(r["files"],[f])
            self.assertEqual(r["checked"],"2026-11-24")
    def test_workbook(self):
        b=openpyxl.Workbook();s=b.active
        s.append(["Валовой региональный продукт в текущих основных ценах, млн руб."])
        s.append(["Территория",2019,2020,2021])
        for i in range(11):s.append(["Область "+str(i),100+i,None,120+i])
        f=io.BytesIO();b.save(f)
        spec=historical.SPECS[0]
        rows=historical.parse_xlsx(f.getvalue(),spec[0],spec[2],spec[3],spec[4])
        self.assertEqual(len(rows),22)
        self.assertEqual(rows[0]["unit"],"млн руб.")
        self.assertEqual(rows[0]["row"],3)
    def test_csv(self):
        f=io.BytesIO()
        with zipfile.ZipFile(f,"w") as z:z.writestr("data.csv","region;year;value;indicator;unit;comment\nМосква;2020;10,5;Тест;млн руб.;\nМосква;2021;—;Тест;млн руб.;\n")
        rows=historical.mirror_rows(f.getvalue(),"grp")
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["value"],10.5)
    def test_industrial_activity_selection(self):
        rows=[dict(indicator="A",title="Индексы промышленного производства: ОКВЭД2",unit="%"),dict(indicator="B",title="Индексы производства: производство текстильных изделий",unit="%"),dict(indicator="C",title="Объем отгруженных товаров: производство химических веществ",unit="млн руб.")]
        self.assertEqual({r["indicator"] for r in historical.select_mirror(rows,"industry")},{"A","B","C"})
    def test_specialized_sources(self):
        self.assertTrue(historical.mirror_url("farming").endswith("data_farming_102_v20260313.zip"))
        self.assertTrue(historical.mirror_url("manufacturing").endswith("data_industry_102_v20260313.zip"))
        rows=[dict(indicator="A",title="Индексы производства: производство текстильных изделий",unit="%"),dict(indicator="B",title="Производство химических веществ",unit="тонн")]
        self.assertEqual({r["indicator"] for r in historical.select_mirror(rows,"manufacturing")},{"A"})
    def test_new_sector_selection(self):
        rows=[dict(indicator="A",title="Оборот розничной торговли",unit="млн руб."),dict(indicator="B",title="Иной показатель",unit="человек")]
        self.assertEqual([r["indicator"] for r in historical.select_mirror(rows,"trade")],["A"])
        self.assertEqual(historical.select_mirror(rows,"transport"),[])
        self.assertEqual(historical.REGIONAL_ZIPS["agriculture"],"13")
        self.assertEqual(historical.REGIONAL_ZIPS["innovation"],"18")

    def test_new_regional_sections(self):
        examples=[
            ("living","03","Среднедушевые денежные доходы населения"),
            ("capital","09","Степень износа основных фондов"),
            ("ict","17","Удельный вес домашних хозяйств, имеющих доступ к интернету"),
            ("prices","20","Индекс потребительских цен"),
            ("foreign_trade","21","Экспорт товаров"),
        ]
        for section,number,title in examples:
            with self.subTest(section=section):
                self.assertEqual(historical.REGIONAL_ZIPS[section],number)
                self.assertTrue(historical.mirror_url(section).endswith("data_"+number+"_socio_economic_102_v20260313.zip"))
                f=io.BytesIO()
                with zipfile.ZipFile(f,"w") as z:
                    z.writestr("data.csv","region;year;value;indicator;unit;indicator_id\nМосква;2024;10;"+title+";%;X1\nМосква;2024;20;Иной показатель;%;X2\n")
                rows=historical.mirror_rows(f.getvalue(),section,selected=True)
                self.assertEqual([r["title"] for r in rows],[title])
                self.assertEqual(rows[0]["value"],10)
    def test_mirror_schema_diagnostics(self):
        def archive(name,body):
            f=io.BytesIO()
            with zipfile.ZipFile(f,"w") as z:z.writestr(name,body)
            return f.getvalue()
        with self.assertRaisesRegex(ValueError,"отсутствуют CSV"):
            historical.mirror_rows(archive("readme.txt","readme"),"agriculture",True)
        with self.assertRaisesRegex(ValueError,"mystery"):
            historical.mirror_rows(archive("bad.csv","mystery;field\n1;2\n"),"agriculture",True)
        with self.assertRaisesRegex(ValueError,"Повтор заголовка"):
            historical.mirror_rows(archive("bad.csv","region;year; year;value;indicator;unit\nМосква;2024;2024;1;Тест;руб.\n"),"agriculture",True)
        with self.assertRaisesRegex(ValueError,"число полей"):
            historical.mirror_rows(archive("bad.csv","region;year;value;indicator;unit\nМосква;2024;10;Тест;руб.;extra\n"),"grp",True)
        with self.assertRaisesRegex(ValueError,"нет наблюдений выбранных"):
            historical.mirror_rows(archive("data.csv","region;year;value;indicator;unit\nМосква;2024;1;Иной показатель;руб.\n"),"agriculture",True)
    def test_observed_vrp_layout(self):
        b=openpyxl.Workbook()
        for i,header in enumerate(("Валовой региональный продукт по субъектам Российской Федерации в 2016-2024 гг.1)2)\n(в текущих  ценах; миллионов рублей)","Валовой региональный продукт на душу населения по субъектам Российской Федерации в 2016-2024 гг.1)2)\n(рублей)","Индексы физического объема валового регионального продукта в 2017-2024 гг.\n(в постоянных ценах; в процентах к предыдущему году)")):
            s=b.active if i==0 else b.create_sheet()
            s.append(["К содержанию"]);s.append([header]);s.append([None,"20223)","20233)","20244)"])
            for n in range(11):s.append(["Область "+str(n),100+n,110+n,120+n])
        f=io.BytesIO();b.save(f)
        rows=historical.parse_vrp(f.getvalue())
        self.assertEqual(len(rows),99)
        self.assertEqual({x["indicator"] for x in rows},{"GRP","GRP_PC","GRP_VOLUME"})
        self.assertEqual({x["year"] for x in rows},{2022,2023,2024})
        self.assertTrue(any("20244)" in x["note"] for x in rows))
        self.assertEqual({r["unit"] for r in rows if r["indicator"]=="GRP_PC"},{"руб."})
    def test_observed_csv_layout(self):
        f=io.BytesIO()
        with zipfile.ZipFile(f,"w") as z:z.writestr("data.csv","section;indicator_code;indicator_name;subsection;object_name;object_level;object_oktmo;object_okato;year;indicator_value;indicator_unit;comment;source;version_date\nФинансы;Y1;Доходы консолидированных бюджетов субъектов РФ;CD;Москва;Регион;45000000;45000000;2020;10.5;млн руб.;По данным ведомства;Регионы России 2024;v20260313\n")
        rows=historical.mirror_rows(f.getvalue(),"finance",selected=True)
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["value"],10.5)
        self.assertEqual(rows[0]["region"],"Москва")
        self.assertIn("45000000",rows[0]["note"])
        self.assertIn("Регионы России 2024",rows[0]["note"])
    def test_budget_mixed_units(self):
        f=io.BytesIO()
        with zipfile.ZipFile(f,"w") as z:z.writestr("data.csv","indicator_code;indicator_name;object_name;object_level;year;indicator_value;indicator_unit\nB1;Доходы консолидированных бюджетов субъектов РФ;Российская Федерация;Страна;2020;100;Миллионов рублей; для значений в целом по России: млрд руб\n".replace("100;Миллионов рублей; для значений в целом по России: млрд руб","100;\"Миллионов рублей; для значений в целом по России: млрд руб\"")+"B1;Доходы консолидированных бюджетов субъектов РФ;Москва;Регион;2020;10;\"Миллионов рублей; для значений в целом по России: млрд руб\"\n")
        rows=historical.mirror_rows(f.getvalue(),"finance",selected=True)
        self.assertEqual({(r["region"],r["unit"],r["value"]) for r in rows},{("Российская Федерация","млрд руб.",100),("Москва","млн руб.",10)})
        self.assertEqual(len({r["indicator"] for r in rows}),2)
    def test_budget(self):
        b=openpyxl.Workbook();s=b.active
        s.append(["Отчет об исполнении федерального бюджета 0503117 на 01.01.2025, рубли"])
        s.append(["Наименование","Исполнено"])
        s.append(["Доходы бюджета - всего",100])
        s.append(["Расходы бюджета - всего",110])
        s.append(["Результат исполнения бюджета",-10])
        f=io.BytesIO();b.save(f)
        rows=historical.parse_budget(f.getvalue(),"0503117.xlsx")
        self.assertEqual(len(rows),3)
        self.assertEqual(rows[0]["year"],2024)
        self.assertEqual(rows[-1]["value"],-10)
    def test_budget_strict_dates_units_and_duplicates(self):
        def blob(header,duplicates=()):
            b=openpyxl.Workbook();s=b.active
            s.append([header]);s.append(["Наименование","Исполнено"])
            s.append(["Доходы бюджета - всего",100])
            for x in duplicates:s.append(["Доходы бюджета - всего",x])
            s.append(["Расходы бюджета - всего",110])
            s.append(["Результат исполнения бюджета",-10])
            f=io.BytesIO();b.save(f);return f.getvalue()
        base="Отчет об исполнении федерального бюджета 0503117 на "
        self.assertEqual(len(historical.parse_budget(blob(base+"2025-01-01, рубли"),"0503117.xlsx")),3)
        self.assertEqual(historical.parse_budget(blob(base+"01.02.2025, рубли"),"0503117_01.01.2025.xlsx"),[])
        self.assertEqual(historical.parse_budget(blob(base+"01.01.2025, млн рублей"),"0503117.xlsx"),[])
        self.assertEqual(historical.parse_budget(blob(base+"01.01.2025, миллионах рублей"),"0503117.xlsx"),[])
        self.assertEqual(historical.parse_budget(blob(base+"01.01.2025, рубли",(120,100)),"0503117.xlsx"),[])
        self.assertEqual(historical.parse_budget(blob(base+"01.01.2025 и 01.02.2025, рубли"),"0503117.xlsx"),[])

    def test_documented_treasury_two_sheet_form(self):
        b=openpyxl.Workbook();inc=b.active;inc.title="Доходы без АД"
        inc.append(["Отчет об исполнении федерального бюджета 0503117 на 1 января 2026 г."])
        inc.append(["Единица измерения: рубли; ОКЕИ 383"])
        for i in range(13):inc.append([None])
        inc.append(["Наименование","Код строки","Глава","КБК","Назначения","Исполнено","Неисполнено"])
        inc.append(["Доходы бюджета – всего в том числе:", "010", "000", "x", 150, 100, 50])
        inc.append(["Налоговые доходы", "010", "000", "10101010000000000", 60, 50, 10])
        exp=b.create_sheet("Расходы ФБ")
        exp.append(["1 января 2026 г."])
        for i in range(4):exp.append([None])
        exp.append(["Наименование","Код строки","Глава","Раздел","ЦСР","ВР","Назначения","Исполнено","Неисполнено"])
        exp.append(["Расходы бюджета – всего","200","x","x","x","x",140,110,30])
        exp.append(["Результат исполнения бюджета","450","x","x","x","x",10,-10,20])
        def blob():
            f=io.BytesIO();b.save(f);return f.getvalue()
        rows=historical.parse_budget(blob(),"ф. 0503117 на 01.01.2026.xlsx")
        self.assertEqual([(r["indicator"],r["value"],r["row"],r["column"]) for r in rows],[("BUD_REV",100,17,6),("BUD_EXP",110,7,8),("BUD_BAL",-10,8,8)])
        self.assertTrue(rows[0]["sheet"].endswith("Доходы без АД"))
        self.assertTrue(rows[1]["sheet"].endswith("Расходы ФБ"))
        self.assertEqual({r["year"] for r in rows},{2025})
        exp["A1"]="1 февраля 2026 г."
        self.assertEqual(historical.parse_budget(blob(),"0503117.xlsx"),[])
        exp["A1"]="1 января 2026 г."
        exp["H6"]="Назначения"
        self.assertEqual(historical.parse_budget(blob(),"0503117.xlsx"),[])
    def test_budget_candidate_year_labels(self):
        self.assertTrue(historical.budget_candidate(dict(format="zip",url="https://roskazna.gov.ru/a.zip",title="Отчет об исполнении ФБ на 1 января 2026")))
        self.assertTrue(historical.budget_candidate(dict(format="zip",url="https://roskazna.gov.ru/a.zip",title="Годовой отчет об исполнении за 2025 год")))
        self.assertFalse(historical.budget_candidate(dict(format="zip",url="https://roskazna.gov.ru/a.zip",title="Отчет об исполнении на 1 февраля 2026")))
    def test_emiss_catalogue_html_and_validation(self):
        import emiss_archive
        valid="https://storage.yandexcloud.net/example/61483.parquet"
        def get(url,limit):
            if "/api/" in url:raise ValueError("API unavailable")
            return ('<a href="'+valid+'">Data</a><a href="https://evil.example/61483.parquet">Bad</a><a href="https://storage.yandexcloud.net/example/12345.parquet">Wrong code</a><a href="https://user@storage.yandexcloud.net/example/61483.parquet">Credentials</a>').encode(),"utf-8"
        errors=[]
        urls=emiss_archive.resource_candidates("61483",get,errors)
        self.assertEqual(urls[0],valid)
        self.assertEqual(len(errors),1)
        self.assertTrue(all(emiss_archive.valid_resource("61483",u) for u in urls))
        self.assertIn("https://storage.yandexcloud.net/datalakeiepru-s3-storage-public/fedstatru/parquet/61483.parquet",urls)
    def test_emiss_reject_ambiguous_observations(self):
        import emiss_archive,gzip
        def parse(body):
            return emiss_archive.parse(gzip.compress(body.encode()),"61483",historical.numeric,historical.year)
        header="region;year;value;unit\n"
        row="Москва;2020;100;рубль\n"
        self.assertEqual(len(parse(header+row+row)),1)
        with self.assertRaises(ValueError):parse(header+row+"Москва;2020;101;рубль\n")
        with self.assertRaises(ValueError):parse("region;territory;year;value;unit\nМосква;Томск;2020;100;рубль\n")
        with self.assertRaises(ValueError):parse("region; year;year;value;unit\nМосква;2020;2020;100;рубль\n")
        with self.assertRaises(ValueError):parse(header+row+"Москва;2021;100;рубль;unexpected\n")
    def test_m2x(self):
        import national
        h='<table><tr><th>Дата</th><th>01.11.2026 трлн руб.</th><th>Темп прироста</th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th></tr><tr><td>Денежный агрегат М2Х (широкая денежная масса)</td><td>151,4</td><td>16</td><td>14,2</td><td>-0,1</td><td>0,1</td><td>7,8</td><td>7,9</td></tr></table>'
        self.assertEqual(national.parse_money(h)[("M2X","2026-11")],151.4)
    def test_emiss_archive(self):
        import emiss_archive,gzip
        raw=gzip.compress(("region;year;value;unit;ОКВЭД2\nМосква;2020;100;рубль;Всего\nМосква;2020;30;рубль;Обработка\nМосква;2021;—;рубль;Всего\n").encode())
        r=emiss_archive.parse(raw,"61483",historical.numeric,historical.year)
        self.assertEqual(len(r),2)
        self.assertEqual(len({x["indicator"] for x in r}),2)
        self.assertEqual({x["value"] for x in r},{100,30})
        self.assertTrue(all("fedstat.ru/indicator/61483" in x["note"] for x in r))
        with self.assertRaises(ValueError):
            emiss_archive.parse(gzip.compress(b"unknown;foo\n1;2\n"),"61483",historical.numeric,historical.year)
    def test_direct_files_and_emiss_fallback(self):
        import emiss_archive,gzip
        from unittest.mock import patch
        self.assertIn("VRP_s1998.xlsx",historical.candidates_for("GRP","grp","bad",[])[0]["url"])
        links=historical.discover('<a href="/storage/mediabank/VRP_s1998.xlsx"> XLSX</a>',"https://rosstat.gov.ru/statistics/accounts")
        self.assertEqual(links[0]["title"],"VRP_s1998.xlsx")
        self.assertTrue(historical.allowed("https://datalakeiepru-s3-storage-public.storage.yandexcloud.net/fedstatru/data/parquet/61483.parquet"))
        import pyarrow as pa, pyarrow.parquet as pq
        table=pa.table({"region":["Москва"],"year":[2020],"value":[100.0],"unit":["рубль"]})
        buf=io.BytesIO();pq.write_table(table,buf)
        def get(url,limit):
            if url.endswith(".parquet"):return buf.getvalue(),""
            raise ValueError("Unavailable")
        rows,url=emiss_archive.retrieve("61483",get,historical.numeric,historical.year)
        self.assertTrue(url.endswith(".parquet"))
        self.assertEqual(rows[0]["value"],100)
        self.assertEqual(rows[0]["sheet"],"61483.parquet")
    def test_enterprise_archive_exact_concepts(self):
        import zipfile
        buffer=io.BytesIO()
        header="region;year;value;indicator;unit;indicator_id;subsection\n"
        rows=[
            "Москва;2024;10;Число организаций;На конец года;Y1;A",
            "Москва;2024;11;Число организаций;На конец года;Y1;B",
            "Москва;2024;999;Число организаций;Тысяч;Y1;C",
            "Москва;2024;2;Итоги выборочных обследований: Численность фактически действующих индивидуальных предпринимателей;По данным выборочных обследований индивидуальных предпринимателей, тысяч;Y2;A",
            "Москва;2024;-77777777;Число организаций;На конец года;Y1;D",
            "Москва;2024;5;Оборот организаций;Миллиардов рублей;Y3;A",
            "Москва;2024;9;Итоги сплошных наблюдений: Число малых предприятий на 10000 человек населения;ND;Y4;A",
            "Москва;2024;-12;Сальдированный финансовый результат (прибыль минус убыток) деятельности организаций;Миллионов рублей;Y5;A"]
        with zipfile.ZipFile(buffer,"w") as z:z.writestr("data.csv",header+"\n".join(rows))
        result=historical.mirror_rows(buffer.getvalue(),"enterprises",selected=True)
        self.assertEqual(len(result),5)
        self.assertEqual(len({r["indicator"] for r in result}),5)
        self.assertEqual({r["value"] for r in result},{10,11,2,5,-12})
    def test_enterprise_revision_due(self):
        import sqlite3
        with sqlite3.connect(":memory:") as db:
            db.execute("create table hist_sources(code text primary key,checked text,success text,status text,files text)")
            for section in historical.REGIONAL_ZIPS:
                db.execute("insert into hist_sources values(?,?,?,?,?)",("mirror_"+section,"2026-11-25","2026-11-25","ok","[]"))
            for section,revision in historical.MIRROR_REVISIONS.items():
                if section!="enterprises":db.execute("insert into hist_sources values(?,?,?,?,?)",(revision,"2026-11-25","2026-11-25","ok","[]"))
            self.assertEqual(historical.choose_sections(db,"2026-11-25"),["enterprises"])
            db.execute("insert into hist_sources values(?,?,?,?,?)",("mirror_enterprises_expanded_v2","2026-11-25","2026-11-25","ok","[]"))
            self.assertEqual(historical.choose_sections(db,"2026-11-25"),[])
    def test_seed(self):
        import regional_seed
        rows=list(regional_seed.rows())
        self.assertEqual(len(rows),52)
        self.assertEqual(len({(r["indicator"],r["region"],r["year"]) for r in rows}),52)
        self.assertEqual({r["unit"] for r in rows},{"млрд руб.","тыс. руб."})
        self.assertEqual({r["year"] for r in rows},{2023,2024})
    def test_offline_publish(self):
        import tempfile,sqlite3,json
        with tempfile.TemporaryDirectory() as folder, sqlite3.connect(":memory:") as db:
            out=Path(folder)
            historical.publish(db,"2026-11-24T00:00:00+00:00",out,False)
            catalog=json.loads((out/"historical.json").read_text())
            self.assertEqual(sum(s["count"] for s in catalog["series"]),52)
            self.assertEqual(len(catalog["series"]),2)
            historical.publish(db,"2026-11-25T00:00:00+00:00",out,False)
            self.assertEqual(db.execute("select count(*) from hist_values").fetchone()[0],52)
    def test_failed_import_visible_offline(self):
        import tempfile,sqlite3,json
        with tempfile.TemporaryDirectory() as folder, sqlite3.connect(":memory:") as db:
            out=Path(folder)
            historical.publish(db,"2026-11-24T00:00:00+00:00",out,False)
            url="https://roskazna.gov.ru/old-report.xlsx"
            code=historical.budget_import_code(url)
            historical.import_status(db,code,"Годовой отчёт",url,"2026-11-24","Ошибка TLS",False)
            historical.publish(db,"2026-11-25T00:00:00+00:00",out,False)
            rows=json.loads((out/"historical.json").read_text())["sources"]
            report=next(s for s in rows if s["code"]==code)
            self.assertEqual(report["url"],url)
            self.assertEqual(report["status"],"Ошибка TLS")
            self.assertIsNone(report["success"])
            self.assertEqual(report["files"],[])
    def test_historical_series_separate_units(self):
        import tempfile,sqlite3,json
        with tempfile.TemporaryDirectory() as folder, sqlite3.connect(":memory:") as db:
            out=Path(folder);stamp="2026-11-24T00:00:00+00:00"
            historical.publish(db,stamp,out,False)
            url="https://rosstat.gov.ru/sample.xlsx"
            for y,unit,value in [(2023,"руб.",100),(2024,"млн руб.",2)]:
                row=dict(indicator="TEST",title="Test",region="Москва",year=y,unit=unit,value=value,seen=stamp,source=url,kind="test",sheet="test",row=1,column=2,note="")
                db.execute("insert into hist_values values(?,?,?,?,?,?,?,?)",("TEST","Москва",y,unit,value,stamp,url,json.dumps(row)))
            historical.publish(db,"2026-11-25T00:00:00+00:00",out,False)
            series=[s for s in json.loads((out/"historical.json").read_text())["series"] if s["code"].startswith("TEST_")]
            self.assertEqual(len(series),2)
            self.assertEqual({(s["unit"],s["count"]) for s in series},{("руб.",1),("млн руб.",1)})
    def test_industry_bulletin(self):
        import industry
        body="Индекс промышленного производства составил: – в январе-июле 2026 г. по сравнению с январем-июлем 2025 г. – 100,1%; – в июле 2026 г. по сравнению с июлем 2025 г. – 100,4%, по сравнению с июнем 2026 г. – 101,4%. Индексы промышленного производства"
        self.assertEqual(industry.parse_months(body),{"2026-07":100.4})

    def test_verified_regional_units_and_exact_titles(self):
        h=historical
        title="Валовой сбор зерна (в весе после доработки)"
        unit=h.REGIONAL_VERIFIED["agriculture"][title]
        self.assertEqual(h.regional_unit(unit,"Россия","страна"),"В хозяйствах всех категорий, млн тонн")
        self.assertEqual(h.regional_unit(unit,"Томская область","регион"),"В хозяйствах всех категорий, тысяч тонн")
        self.assertIsNone(h.regional_unit(unit,"Неизвестно",""))
        self.assertFalse(h.verified_regional_concept("agriculture",title,"руб."))
        for section in ("agriculture","ict","foreign_trade"):
            b=io.BytesIO()
            with zipfile.ZipFile(b,"w") as z:
                header="indicator_name;indicator_unit;object_name;object_level;year;indicator_value\n"
                stream=io.StringIO();writer=csv.writer(stream,delimiter=";");writer.writerows((title,unit,"Москва","регион",2021,1) for title,unit in h.REGIONAL_VERIFIED[section].items())
                z.writestr("a.csv",header+stream.getvalue())
            result=h.mirror_rows(b.getvalue(),section,selected=True)
            self.assertEqual(len(result),len(h.REGIONAL_VERIFIED[section]))
            self.assertTrue(all(r["verified_regional"] for r in result))

class RegionalAccessTests(unittest.TestCase):
    def test_archive_access_and_invalid_series(self):
        import json,tempfile
        import regional_statistics_access as A
        stamp="2026-12-02T00:00:00+00:00"
        spec=A.SPECS[1]
        ident,title,unit,code,kind,source,channel=spec
        data=dict(title=title,unit=unit,kind=kind,source=source,values=[
            dict(region="Москва",year=2023,value=1),
            dict(region="Москва",year=2024,value=2),
            dict(region="Алтайский край",year=2024,value=3)])
        meta=dict(title=title,unit=unit,kind=kind,source=source,code=code,file="regional-data/"+code+".json",count=3,regions=2,first=2023,last=2024)
        with tempfile.TemporaryDirectory() as t:
            out=Path(t);(out/"regional-data").mkdir()
            (out/"historical.json").write_text(json.dumps({"sources":[{"code":channel,"status":"Ошибка: 404","success":None}],"series":[meta]}))
            path=out/meta["file"];path.write_text(json.dumps(data))
            result=A.build(out,stamp)
            r=result["rows"][1]
            self.assertEqual(r["state"],"processed_archive")
            self.assertEqual(r["latest_territories"],2)
            self.assertEqual(r["primary_status"],"Ошибка: 404")
            self.assertEqual(result["rows"][0]["state"],"unavailable")
            self.assertEqual(set(result["hashes"]),{"historical.json",meta["file"]})
            self.assertIn("hist-series="+code,A.render(result))
            data["values"].append(dict(region="Москва",year=2024,value=2))
            path.write_text(json.dumps(data))
            self.assertEqual(A.build(out,stamp)["rows"][1]["state"],"unavailable")
            data["values"].pop()
            data["unit"]="руб."
            path.write_text(json.dumps(data))
            self.assertEqual(A.build(out,stamp)["rows"][1]["state"],"unavailable")
    def test_reject_future_and_mismatched_metadata(self):
        import regional_statistics_access as A
        spec=A.SPECS[0]
        ident,title,unit,code,kind,source,channel=spec
        data=dict(title=title,unit=unit,kind=kind,source=source,values=[dict(region="Москва",year=2026,value=1)])
        meta=dict(title=title,unit=unit,kind=kind,source=source,code=code,file="regional-data/"+code+".json",count=1,regions=1,first=2026,last=2026)
        with self.assertRaises(ValueError):A.verify_series(meta,data,spec,2025)
        data["values"][0]["year"]=2024
        with self.assertRaises(ValueError):A.verify_series(meta,data,spec,2025)

if __name__=="__main__":unittest.main()
