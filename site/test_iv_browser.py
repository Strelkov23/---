import csv
"""Exercise real IV controls against the offline archive."""
import os,json,io
from pathlib import Path
from playwright.sync_api import sync_playwright
readiness=[]
def sample(page,width,route,condition):
    values=page.evaluate("""()=>{const n=performance.getEntriesByType('navigation')[0],r=performance.getEntriesByType('resource');return {ready_ms:Math.round(performance.now()),dom_ms:Math.round(n.domContentLoadedEventEnd),load_ms:Math.round(n.loadEventEnd),requests:r.length,transfer_bytes:r.reduce((a,x)=>a+x.transferSize,0)+n.transferSize,decoded_bytes:r.reduce((a,x)=>a+x.decodedBodySize,0)+n.decodedBodySize,dom_nodes:document.querySelectorAll('*').length}}""")
    assert all(v>=0 for v in values.values()),values
    result=dict(width=width,route=route,condition=condition,**values)
    readiness.append(result)
    print('V_READINESS '+json.dumps(result,ensure_ascii=False),flush=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in (390,1440):
        page=browser.new_page(viewport={"width":width,"height":900})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.route("**/version.txt",lambda route:route.fulfill(status=404,body="No published revision"))
        page.goto("http://localhost:8765/index.html?q=инвестиции",wait_until="load")
        assert page.locator("#home-archive").evaluate("e=>e.open")
        assert page.locator("#q").is_visible()
        page.wait_for_function("document.querySelector('#q').value==='инвестиции' && document.querySelector('#count').textContent.includes('Найдено материалов:')")
        assert not page.locator("#home-indicators").evaluate("e=>e.open")
        assert "Архивная версия не определена" in page.locator("#health").locator("..").inner_text()
        page.unroute("**/version.txt")
        assert not page.locator("#archive-extra").evaluate("e=>e.open")
        assert "Запрос: инвестиции" in page.locator("#archive-active").inner_text()
        archive_rows=json.loads(Path("archive.json").read_text(encoding="utf-8"))
        page.locator("#q").fill("")
        page.wait_for_function("document.querySelector('#archive-active').textContent==='Все материалы архива'")
        assert page.locator("#list article").count()==min(20,len(archive_rows))
        if len(archive_rows)>20:
            page.locator("#list article").first.evaluate("e=>e.dataset.regressionKeep='yes'")
            page.locator("#more").click()
            assert page.locator("#list article").count()==min(60,len(archive_rows))
            assert page.locator("#list article").first.get_attribute("data-regression-keep")=="yes"
        page.locator("#archive-extra>summary").click()
        publisher=next((r["source"] for r in archive_rows if r.get("source")),None)
        if publisher:
            page.locator("#publisher").select_option(publisher)
            expected=[r for r in archive_rows if r.get("source")==publisher]
            assert page.locator("#list article h3").all_text_contents()==[r["title"] for r in expected[:20]]
            assert publisher in page.locator("#archive-active").inner_text()
            assert "выбрано 1" in page.locator("#archive-filter-count").inner_text()
            assert page.locator("#newscsv").is_enabled()
            with page.expect_download() as archive_download:
                page.locator("#newscsv").click()
            exported=list(csv.reader(io.StringIO(archive_download.value.path().read_text(encoding="utf-8-sig")),delimiter=";"))
            assert len(exported)==len(expected)+1
            assert all(row[2]==publisher for row in exported[1:])
            page.reload(wait_until="load")
            page.wait_for_function("document.querySelector('#count').textContent.startsWith('Найдено материалов:')")
            assert page.locator("#archive-extra").evaluate("e=>e.open")
            assert page.locator("#publisher").input_value()==publisher
        page.locator("#start").fill("2025-01-02")
        page.locator("#end").fill("2025-01-01")
        assert "Начальная дата позже конечной" in page.locator("#count").inner_text()
        assert page.locator("#newscsv").is_disabled()
        assert page.locator("#list article").count()==0
        page.locator("#filters button[type=reset]").click()
        page.wait_for_function("document.querySelector('#archive-active').textContent==='Все материалы архива'")
        assert not page.locator("#archive-extra").evaluate("e=>e.open")
        page.locator("#q").fill("zz_no_such_archive_material_287_zz")
        assert page.locator("#archive-empty").is_visible()
        assert page.locator("#newscsv").is_disabled()
        assert page.locator("#list article").count()==0
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
        page.goto("about:blank")
        page.goto("http://localhost:8765/index.html?q=инвестиции#pulse-title",wait_until="load")
        assert page.locator("#home-indicators").evaluate("e=>e.open")
        assert not page.locator("#home-archive").evaluate("e=>e.open")
        page.goto("http://localhost:8765/index.html")
        assert "Выберите направление работы" in page.locator("#home-directory").inner_text()
        assert page.locator("#home-directory .portal-card-main:visible").count()==6
        assert page.locator(".home-fold[open]").count()==0
        page.locator("#home-tools>summary").click()
        assert page.locator("#v-entry-grid a").count()==6
        assert page.locator("#start-here").evaluate("e=>Boolean(e.compareDocumentPosition(document.querySelector('#iv-workspaces')) & Node.DOCUMENT_POSITION_FOLLOWING)")
        expected={"overview":"#pulse-title","regions":"economic-map.html#regional-map","production":"sectors.html","evidence":"iv-comparison.html","planning":"iv-lab.html","research":"research-centre.html"}
        for key,href in expected.items():
            link=page.locator("#v-entry-grid a[data-task='"+key+"']")
            assert link.is_visible() and link.get_attribute("href")==href,(width,key)
        assert page.locator("#start-here form").get_attribute("action")=="search.html"
        page.locator("#home-workspaces>summary").click()
        page.wait_for_function("!document.getElementById('iv-workspace-tools').hidden")
        assert page.locator("#iv-workspace-grid article:visible").count()==5
        page.locator("#iv-workspace-query").fill("воспроизводимость")
        assert page.locator("#iv-workspace-grid article:visible").count()==1
        page.locator("#iv-workspace-query").fill("")
        page.locator("[data-pin='science']").click()
        assert page.locator("#iv-workspace-grid article").first.get_attribute("data-workspace")=="science"
        page.reload()
        page.locator("#home-workspaces>summary").click()
        page.wait_for_function("document.querySelector('#iv-workspace-grid article').dataset.workspace==='science'")
        page.locator("#iv-workspace-reset").click()
        assert page.locator("#iv-workspace-grid article").first.get_attribute("data-workspace")=="overview"
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2"),width
        page.wait_for_function("document.querySelectorAll('#pulse-cards article').length===5")
        sample(page,width,"index.html","five annual observation cards rendered")
        page.locator("#home-indicators>summary").click()
        slider=page.locator("#pulse-year")
        maximum=int(slider.get_attribute("max"))
        minimum=int(slider.get_attribute("min"))
        assert maximum>minimum
        slider.fill(str(minimum))
        assert page.locator("#pulse-year-label").inner_text()==str(minimum)
        slider.fill(str(maximum))
        page.locator("#pulse-indicator").select_option("FP.CPI.TOTL.ZG")
        assert "Индекс" in page.locator("#pulse-meaning").inner_text() or "индекс" in page.locator("#pulse-meaning").inner_text()
        page.locator("#pulse-play").click()
        page.locator("#pulse-play").click()
        assert page.locator("#pulse-play").get_attribute("aria-pressed")=="false"
        assert page.locator("#pulse-cards .v-observation-stamp").count()==5
        assert page.locator("#pulse-cards .pulse-card[data-selected=true]").count()==1
        button=page.locator("#pulse-cards button").first
        button.click()
        assert page.locator("#pulse-cards button").first.evaluate("e=>document.activeElement===e")
        assert page.locator("#pulse-cards button").first.get_attribute("aria-pressed")=="true"
        page.wait_for_function("document.querySelectorAll('#iv-evidence-cards article').length===3")
        page.locator("#home-evidence>summary").click()
        page.locator("#iv-evidence-month").fill("2024-05")
        page.locator("#iv-evidence-exact").check()
        assert "Точно за выбранный месяц:" in page.locator("#iv-evidence-status").inner_text()
        assert "предварительные" in page.locator("#iv-evidence-status").inner_text()
        page.locator("#iv-evidence-draft").check()
        page.locator("#iv-evidence-draft").uncheck()
        page.goto("http://localhost:8765/iv-lab.html")
        assert page.locator(".v-lab-guide").count()==5
        sample(page,width,"iv-lab.html","five guided laboratory sections rendered")
        assert page.locator(".v-lab-guide button:visible").count()==15
        page.locator("#basic-lab [data-v-jump='iv-mode']").click()
        assert page.locator("#iv-mode").evaluate("e=>document.activeElement===e")
        page.locator("#iv-output").fill("10")
        page.locator("#iv-productivity").fill("10")
        assert page.locator("#iv-results strong").first.inner_text()=="0%"
        page.locator("#basic-lab [data-v-jump='iv-results']").click()
        assert page.locator("#iv-results").evaluate("e=>document.activeElement===e")
        assert page.locator("#iv-output").input_value()=="10"
        with page.expect_download() as basic:
            page.locator("#iv-export").click()
        with open(basic.value.path(),encoding="utf-8-sig") as stream:
            rows=list(csv.reader(stream,delimiter=";"))
        assert any(row[0]=="Условный результат" and row[1]=="Изменение необходимых человеко-часов" and float(row[2].replace(",","."))==0 for row in rows)
        assert any(row[0]=="Методика" for row in rows)
        page.locator("#iv-save").click()
        page.locator("#iv-output").fill("20")
        assert "Отличие" in page.locator("#iv-compare").inner_text()
        assert page.locator("#iv-results .v-result-axis").count()==2
        assert page.locator("#iv-results .v-result-marker").count()==2
        assert "Сохранённый вариант:" in page.locator("#iv-results .v-result-note").first.inner_text()
        page.locator("#iv-mode").select_option("budget")
        assert "дефицит" in page.locator("#iv-explain").inner_text()
        page.locator("#policy-save").click()
        page.locator("#policy-investment").fill("20")
        assert "Разница" in page.locator("#policy-compare").inner_text()
        assert page.locator("#policy-rows tr").count()==5
        page.locator("#policy-horizon").fill("10")
        assert page.locator("#policy-rows tr").count()==10
        assert "общий горизонт (5 лет)" in page.locator("#policy-compare").inner_text()
        page.wait_for_function("!document.getElementById('allocation-budget').disabled")
        page.locator("#allocation-budget").fill("0")
        assert "0 млрд" in page.locator("#allocation-result strong").first.inner_text()
        assert page.locator("#allocation-rows tr").count()==19
        page.locator("#allocation-budget").fill("1000")
        assert "opt-budget=1000" in page.locator("#allocation-deep").get_attribute("href")
        page.wait_for_function("!document.getElementById('trajectory-run').disabled")
        page.locator("#trajectory-years").fill("2")
        page.locator("#trajectory-run").click()
        page.wait_for_function("document.querySelectorAll('#trajectory-rows tr').length===2",timeout=60000)
        assert "Оба решения" in page.locator("#trajectory-status").inner_text()
        page.locator("#trajectory-growth").fill("4")
        assert page.locator("#trajectory-export").is_disabled()
        page.locator("#trajectory-lab summary").filter(has_text="Дополнительные трудовые ограничения").click()
        page.locator("#trajectory-laborEnabled").check()
        page.locator("#trajectory-laborCap").fill("0")
        page.locator("#trajectory-run").click()
        page.wait_for_function("document.querySelectorAll('#trajectory-rows tr').length===2",timeout=60000)
        assert "лимит дополнительных человеко-лет: 0" in page.locator("#trajectory-status").inner_text()
        table_details=page.locator("#trajectory-lab details").filter(has=page.locator("#trajectory-rows"))
        if table_details.get_attribute("open") is None:
            table_details.locator("summary").click()
        assert page.locator("#trajectory-rows").is_visible()
        for row in page.locator("#trajectory-rows tr").all():
            for attr,col in (("data-labor-a",8),("data-labor-b",9)):
                raw=row.get_attribute(attr)
                shown=row.locator("td").nth(col).inner_text()
                assert raw is not None and abs(float(raw))<=1e-7,(attr,raw,shown,row.inner_text())
                assert shown.strip() in ("0","-0","−0"),(attr,raw,shown,row.inner_text())
        page.locator("#trajectory-laborEnabled").uncheck()
        assert page.locator("#trajectory-export").is_disabled()
        page.wait_for_function("!document.getElementById('iv-tech-group').disabled")
        assert page.locator("#iv-tech-rows tr").count()==19
        page.locator("#iv-tech-material").fill("20")
        assert "Баланс пересчитан" in page.locator("#iv-tech-status").inner_text()
        assert not page.locator("#iv-tech-csv").is_disabled()
        page.locator("#iv-tech-reset").click()
        page.locator("[data-lab=policy-lab]").click()
        assert page.locator("#policy-lab").is_visible()
        assert not page.locator("#allocation-lab").is_visible()
        assert page.locator("#policy-horizon").input_value()=="10"
        page.locator("[data-lab=allocation-lab]").click()
        assert page.locator("#allocation-lab").is_visible()
        assert page.locator("#allocation-budget").input_value()=="1000"
        page.locator("[data-lab=all]").click()
        assert page.locator("#policy-lab").is_visible()
        assert page.locator("#iv-technology-lab").is_visible()
        page.locator("#policy-stored-save").click()
        page.locator("#trajectory-stored-save").click()
        page.reload()
        page.wait_for_function("!document.getElementById('trajectory-stored-restore').disabled")
        page.locator("#policy-stored-restore").click()
        assert page.locator("#policy-horizon").input_value()=="10"
        assert page.locator("#policy-investment").input_value()=="20"
        page.locator("#trajectory-stored-restore").click()
        assert page.locator("#trajectory-growth").input_value()=="4"
        assert page.locator("#trajectory-export").is_disabled()
        page.locator("#policy-stored-delete").click()
        assert page.locator("#policy-stored-restore").is_disabled()
        page.locator("#trajectory-stored-delete").click()
        assert page.locator("#trajectory-stored-restore").is_disabled()
        for theme in ("light","dark"):
            page.locator("#theme-mode").select_option(theme)
            assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2"),(width,theme,page.evaluate("() => [...document.querySelectorAll('main *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2 && !e.closest('.table-scroll')).slice(0,12).map(e=>[e.tagName,e.id,e.className,e.getBoundingClientRect().right])"))
        page.goto("http://localhost:8765/independent-statistics.html")
        page.wait_for_function("!document.getElementById('iv-origin-category').disabled")
        assert page.locator("#iv-origin-rows tr").count()==10
        page.locator("#iv-origin-category").select_option("official")
        assert page.locator("#iv-origin-rows tr").count()==1
        assert "27" in page.locator("#iv-origin-rows").inner_text()
        page.locator("#iv-origin-category").select_option("")
        page.wait_for_function("!document.getElementById('iv-price-period').disabled")
        page.locator("#iv-price-period").select_option("2024-05")
        page.locator("#iv-price-share").fill("100")
        assert page.locator("#iv-price-custom").inner_text()=="1,53%"
        assert "округлённого" in page.locator("#iv-price-explain").inner_text()
        page.locator("#iv-price-basis").select_option("yoy")
        assert page.locator("#iv-price-custom").inner_text()=="8,55%"
        page.wait_for_function("!document.getElementById('physical-company').disabled")
        page.locator("#physical-metric").select_option("nickel")
        assert "198" in page.locator("#physical-value").inner_text()
        page.locator("#physical-year").fill("0")
        assert page.locator("#physical-index").inner_text()=="100"
        assert page.locator("#physical-yoy").inner_text()=="Нет данных"
        page.locator("#physical-company").select_option("rzd")
        assert "1" in page.locator("#physical-value").inner_text()
        assert "rspp.ru" in page.locator("#physical-source").get_attribute("href")
        page.locator("#physical-year").fill("0")
        assert "finolive.ru" in page.locator("#physical-source").get_attribute("href")
        page.locator("#physical-company").select_option("rosenergoatom")
        assert "218,35" in page.locator("#physical-value").inner_text()
        page.locator("#physical-company").select_option("novatek")
        assert "84,57" in page.locator("#physical-value").inner_text()
        assert page.locator("#physical-index-result").inner_text()=="Нет расчёта"
        assert page.locator("#physical-index-export").is_disabled()
        page.locator("#physical-index-verified").click()
        assert page.locator("#physical-index-weight-4").input_value()=="0"
        assert page.locator("#physical-index-export").is_enabled()
        page.locator("#physical-index-sensitivity-rows").locator("xpath=ancestor::details").locator("summary").click()
        assert page.locator("#physical-index-sensitivity-rows tr").count()==4
        page.locator("#physical-index-reset").click()
        page.locator("#physical-index-year").select_option("2024")
        assert page.locator("#physical-index-export").is_enabled()
        assert page.locator("#physical-index-sensitivity-rows tr").count()==5
        page.locator("#physical-index-year").select_option("2025")
        assert page.locator("#physical-index-export").is_disabled()
        page.locator("#physical-index-draft").check()
        page.locator("#physical-index-base").select_option("2023")
        page.locator("#physical-index-year").select_option("2023")
        assert page.locator("#physical-index-result").inner_text()=="100"
        page.locator("#physical-index-year").select_option("2020")
        assert page.locator("#physical-index-result").inner_text()=="Нет расчёта"
        page.wait_for_function("document.getElementById('energy-structure-status').textContent!=='Загрузка…'")
        if page.locator("#energy-structure-year").is_disabled():
            assert "Нет подтверждённого ряда" in page.locator("#energy-structure-status").inner_text()
            assert page.locator("#energy-structure-export").is_disabled()
        else:
            assert page.locator("#energy-structure-cards article").count()==7
            assert page.locator("#energy-structure-rows tr").count()==9
        page.locator("#iv-method-mode").select_option("industry")
        assert page.locator("#iv-method-result").inner_text()=="1%"
        page.locator("#iv-method-weight").fill("100")
        assert page.locator("#iv-method-result").inner_text()=="10%"
        page.locator("#iv-method-mode").select_option("reweight")
        assert page.locator("#iv-method-result").inner_text()=="3 п.п."
        assert "Структура 1: 1%; структура 2: 4%" in page.locator("#iv-method-detail").inner_text()
        page.locator("#iv-method-weightNew").fill("40")
        assert page.locator("#iv-method-result").inner_text()=="0 п.п."
        page.locator("#iv-method-mode").select_option("poverty")
        assert page.locator("#iv-method-result").inner_text()=="30%"
        page.goto("http://localhost:8765/iv-comparison.html")
        page.locator("#iv-audit-pair").select_option("labour")
        assert "Разные измерения" in page.locator("#iv-audit-verdict").inner_text()
        page.locator("#iv-audit-basis").select_option("yoy")
        page.locator("#iv-audit-threshold").fill("20")
        assert "Отмечено 0" in page.locator("#iv-audit-gap-status").inner_text()
        page.locator("#iv-power-period").select_option("2024-03")
        page.locator("#iv-power-wage").fill("10")
        assert page.locator("#iv-power-official").inner_text()=="2,12%"
        assert page.locator("#iv-power-panel").inner_text()=="-7,72%"
        assert page.locator("#iv-power-delta").inner_text()=="-9,83 п.п."
        assert "не оценка реальной зарплаты России" in page.locator("#iv-power-status").inner_text()
        with page.expect_download() as power:
            page.locator("#iv-power-export").click()
        with open(power.value.path(),encoding="utf-8-sig",newline="") as f:
            power_rows=list(csv.reader(f,delimiter=";"))
        assert len(power_rows)==2 and len(power_rows[0])==len(power_rows[1])
        assert power_rows[1][:3]==["2024-03","yoy","10"]
        page.locator("#iv-audit-basis").select_option("mom")
        assert page.locator("#iv-power-period").input_value()=="2024-03"
        assert page.locator("#iv-power-official").inner_text()=="9,57%"
        page.goto("http://localhost:8765/economic-map.html")
        page.wait_for_function("!document.getElementById('geo-time').disabled",timeout=45000)
        sample(page,width,"economic-map.html","historical map time control ready")
        page.locator("#geo-scale").select_option("history")
        page.locator("#geo-time").fill("0")
        assert page.locator("#geo-time-label").inner_text()==page.locator("#geo-year").input_value()
        assert page.locator("#geo-scale").input_value()=="history"
        legend=page.locator("#geo-map .technical-map-intervals").inner_text()
        page.locator("#geo-time-next").click()
        assert page.locator("#geo-scale").input_value()=="history"
        assert page.locator("#geo-map .technical-map-intervals").inner_text()==legend
        assert page.locator("#geo-time-label").inner_text()==page.locator("#geo-year").input_value()
        page.locator("#geo-time").fill(page.locator("#geo-time").get_attribute("max"))
        page.locator("#geo-region").select_option(index=1)
        assert page.locator("#geo-insight").is_visible()
        page.locator("#geo-scale").select_option("difference")
        assert page.locator("#geo-diff-panel").is_visible()
        assert "Шкала изменения" in page.locator("#geo-map .technical-map-legend").inner_text()
        page.locator("#geo-diff-base").select_option(page.locator("#geo-year").input_value())
        assert "Сопоставлено" in page.locator("#geo-diff-status").inner_text()
        assert page.locator("#geo-diff-rows tr").count()>0
        assert page.locator("#geo-diff-dispersion article").count()==5
        assert "Одинаковая выборка" in page.locator("#geo-diff-dispersion-status").inner_text()
        assert not page.locator("#geo-diff-dispersion-export").is_disabled()
        assert "выбранный показатель" in page.locator("#geo-insight").inner_text()
        # Compare-to-report scope uses the real published annual archive.
        page.goto("http://localhost:8765/compare.html?begin=2010&finish=2020&paired=1",wait_until="load")
        page.wait_for_function("!document.querySelector('#pair-swap').disabled")
        left=page.locator("#left").input_value()
        right=page.locator("#right").input_value()
        assert page.locator("#pair-common").is_checked()
        assert page.locator("#pair-report-link").is_visible()
        assert "не только совместные наблюдения" in page.locator("#pair-report-note").inner_text()
        page.locator("#pair-report-link").click()
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Передано два ряда из сравнения')")
        assert page.locator("#report-start").input_value()=="2010"
        assert page.locator("#report-end").input_value()=="2020"
        assert page.locator("#report-territory").input_value()=="Россия"
        assert page.locator("#report-selection button").count()==2
        assert not page.locator("#report-confirm").is_checked()
        assert page.locator("#report-json").is_disabled()
        page.locator("#report-confirm").check()
        page.locator("#report-run").click()
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Доклад сформирован')")
        with page.expect_download() as downloaded:
            page.locator("#report-json").click()
        report=json.loads(downloaded.value.path().read_text(encoding="utf-8"))
        assert [x["passport"]["id"] for x in report["series"]]==["wdi:"+left,"wdi:"+right]
        assert all(x["summary"]["expected"]==11 for x in report["series"])
        assert report["start"]=="2010" and report["end"]=="2020"
        page.goto("http://localhost:8765/compare.html?begin=2010&finish=2020",wait_until="load")
        page.wait_for_function("!document.querySelector('#pair-swap').disabled")
        page.locator("#right").select_option(page.locator("#left").input_value())
        assert page.locator("#pair-report-link").is_hidden()
        page.locator("#right").select_option(right)
        page.locator("#begin").fill("2020")
        page.locator("#finish").fill("2010")
        assert page.locator("#pair-report-link").is_hidden()
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
        assert not errors,errors
        page.close()
    # Guard the two selectors that blocked production's 320/390px audit.
    # Wait for actual data before measuring the document, not just its shell.
    for width in (320,390):
        page=browser.new_page(viewport={"width":width,"height":900})
        for route,control,ready in (
            ("index.html","#pulse-indicator","document.querySelectorAll('#pulse-cards article').length===5"),
            ("iv-comparison.html","#iv-audit-pair","!document.getElementById('iv-audit-basis').disabled"),
        ):
            page.goto("http://localhost:8765/"+route,wait_until="load")
            page.wait_for_function(ready)
            if route=="index.html":
                page.locator("#home-indicators>summary").click()
            field=page.locator(control)
            assert field.is_visible() and field.is_enabled(),(route,width)
            longest=field.evaluate("e=>Array.from(e.options).reduce((a,b)=>a.text.length>=b.text.length?a:b).value")
            field.select_option(longest)
            for theme in ("light","dark"):
                page.locator("#theme-mode").select_option(theme)
                page.wait_for_function("theme=>document.documentElement.dataset.theme===theme",arg=theme)
                page.evaluate("document.fonts.ready")
                assert field.evaluate("e=>e.getBoundingClientRect().right<=document.documentElement.clientWidth+2"),(route,width,theme,control)
                assert page.evaluate("document.documentElement.scrollWidth<=document.documentElement.clientWidth+2"),(route,width,theme)
        page.close()
    browser.close()
assert len(readiness)==6,readiness
Path("../v-browser-readiness.json").write_text(json.dumps({"environment":"GitHub Actions localhost, functional test checkpoints; no network or CPU throttling, not comparative benchmarks","records":readiness},ensure_ascii=False,indent=2),encoding="utf-8")
print("IV browser interaction checks passed")
