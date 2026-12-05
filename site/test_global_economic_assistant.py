"""Browser smoke tests for the shared assistant on built canonical pages."""
import os,json,csv,io
from pathlib import Path
from playwright.sync_api import sync_playwright
def main():
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN") or None,headless=True,args=["--no-sandbox","--disable-gpu"])
        for width in (1280,390):
            page=browser.new_page(viewport={"width":width,"height":844})
            for path in ("index.html","historical.html","papers.html","analyst-cockpit.html"):
                page.goto("http://localhost:8765/"+path,wait_until="domcontentloaded")

                if path=="analyst-cockpit.html":
                    assert page.locator(".ac-command>a:visible").count()==4
                    assert not page.locator("#ac-all-tools").evaluate("e=>e.open")
                    assert set(page.locator(".ac-command>a").evaluate_all("els=>els.map(e=>e.hash)"))=={"#ac-research-queue","#analyst-scenario-console","#ac-control","#economic-ai"}
                    for target in ("ac-research-queue","analyst-scenario-console","ac-control","economic-ai"):
                        page.locator('.ac-command>a[href="#'+target+'"]').click()
                        assert page.url.endswith("#"+target)
                        assert page.locator("#"+target).is_visible()
                    page.locator("#ac-all-tools>summary").click()
                    assert page.locator("#ac-all-tools a:visible").count()==13
                    assert page.locator("#ac-all-tools a[href='plan-register.html']").is_visible()
                    assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
                    page.locator("#ac-all-tools>summary").click()
                    assert not page.locator("#ac-all-tools").evaluate("e=>e.open")

                page.locator("#gea-toggle").click()
                assert page.locator("#gea-panel").is_visible()
                assert page.locator("#gea-context").inner_text().startswith("Текущий раздел:")
                page.locator("#gea-question").fill("сравнение регионов")
                page.locator("#gea-panel").get_by_text("Инструменты архива",exact=True).click()
                page.locator("#gea-search").click()
                page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Поиск завершён')")
                assert page.locator("#gea-results").inner_text().find("Найдено:")>=0
                page.locator("#gea-close").click()
                assert not page.locator("#gea-panel").is_visible()
            page.goto("http://localhost:8765/analysis-centre.html?view=simple",wait_until="load")
            assert page.locator("#hub-tools article:visible").count()==3
            assert page.locator("#hub-quick").get_attribute("aria-pressed")=="true"
            page.locator("#hub-all").click()
            assert page.locator("#hub-tools article:visible").count()>20
            page.locator("#hub-quick").click()
            assert page.locator("#hub-tools article:visible").count()==3
            page.locator("#hub-query").fill("финансовая диагностика регионов")
            assert page.locator("#hub-tools article:visible").count()==1
            assert page.locator("#hub-tools article:visible a").get_attribute("href")=="historical.html#enterprise-diagnostics"
            page.locator("#hub-query").fill("no_such_tool")
            assert page.locator("#hub-tools article:visible").count()==0
            assert "Ничего не найдено" in page.locator("#hub-status").inner_text()
            page.locator("#hub-clear").click()
            assert page.locator("#hub-tools article:visible").count()>20
            assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
            # Compare actual archived observations, not synthetic figures.
            series=json.loads(Path("compare.json").read_text(encoding="utf-8"))
            manifest=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
            page.goto("http://localhost:8765/compare.html?begin=2010&finish=2020",wait_until="load")
            page.wait_for_function("document.querySelector('#pair-provenance').textContent.includes('SHA-256')")
            left=page.locator("#left").input_value()
            right=page.locator("#right").input_value()
            years=list(range(2010,2021))
            common=[y for y in years if all(isinstance(series[c]["values"].get(str(y)),(int,float)) for c in (left,right))]
            assert page.locator("#pair-table tbody tr").count()==len(years)
            assert page.locator("#pair-coverage dd").last.inner_text()==str(len(common))
            page.locator("#pair-common").check()
            assert page.locator("#pair-table tbody tr").count()==len(common)
            assert [int(v) for v in page.locator("#pair-table tbody tr td:first-child").all_text_contents()]==common
            page.locator("#pair-swap").click()
            assert page.locator("#left").input_value()==right and page.locator("#right").input_value()==left
            page.reload(wait_until="load")
            page.wait_for_function("!document.querySelector('#pair-swap').disabled")
            assert page.locator("#pair-common").is_checked()
            assert page.locator("#left").input_value()==right
            if common:
                with page.expect_download() as pair_download:
                    page.locator("#pair-csv").click()
                rows=list(csv.DictReader(io.StringIO(pair_download.value.path().read_text(encoding="utf-8-sig")),delimiter=";"))
                assert [int(row["Год"]) for row in rows]==common
                assert all(row["Отпечаток манифеста"]==manifest["data_fingerprint"] and row["SHA-256"]==manifest["files"]["compare.json"]["sha256"] for row in rows)
                assert all(row["Источник 1"].endswith(right+"?locations=RU") for row in rows)
            page.locator("#begin").fill("2020")
            page.locator("#finish").fill("2010")
            assert page.locator("#pair-csv").is_disabled()
            assert page.locator("#pair-table tbody tr").count()==0
            assert "Проверьте период" in page.locator("#pair-status").inner_text()
            page.locator("#pair-reset").click()
            assert page.locator("#begin").input_value()=="1991"
            assert not page.locator("#pair-common").is_checked()
            assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
            page.route("**/compare.json",lambda route:route.fulfill(status=200,content_type="application/json",body="{}"))
            page.reload(wait_until="load")
            page.wait_for_function("document.querySelector('#pair-status').textContent.includes('Контрольная сумма')")
            assert page.locator("#pair-csv").is_disabled()
            page.unroute("**/compare.json")
            page.goto("http://localhost:8765/index.html",wait_until="domcontentloaded")
            page.locator("#gea-toggle").click()
            page.locator("#gea-question").fill("сравнить предприятия: 123")
            page.locator("#gea-panel").get_by_text("Инструменты архива",exact=True).click()
            page.locator("#gea-search").click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Поиск завершён')")
            # Offline fixtures may not deploy the full company index.
            assert any(s in page.locator("#gea-results").inner_text() for s in ("Уточните запрос","Индекс предприятия недоступен"))
            page.locator("#gea-question").fill("сравнение регионов")
            page.locator("#gea-close").click()
            page.goto("http://localhost:8765/scenario.html",wait_until="domcontentloaded")
            page.locator("#gea-toggle").click()
            page.locator("#gea-context-details summary").click()
            page.locator("#gea-include-context").check()
            page.locator("#gea-preview-context").click()
            assert "Целевой реальный рост ВВП" in page.locator("#gea-parameters").inner_text()
            page.goto("http://localhost:8765/analyst-cockpit.html#economic-ai",wait_until="domcontentloaded")
            page.wait_for_function("document.querySelector('#eai-question').value === 'сравнение регионов'")
            page.locator("#gea-toggle").click()
            page.locator("#gea-question").fill("динамика ВВП")
            page.locator("#gea-panel").get_by_text("Инструменты архива",exact=True).click()
            page.locator("#gea-full").click()
            page.wait_for_function("document.querySelector('#eai-question').value === 'динамика ВВП'")
            page.goto("http://localhost:8765/economic-search.html",wait_until="domcontentloaded")
            page.locator("#es-query").fill("Сравнение показателей")
            page.locator("#es-kind").select_option("tool")
            page.locator("#es-form button[type=submit]").click()
            page.wait_for_function("document.querySelector('#es-status').textContent.includes('Найдено:')")
            assert page.locator("#es-results article h3 a").first.get_attribute("href").endswith("compare.html")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("document.querySelector('#es-status').textContent.includes('Найдено:')")
            assert page.locator("#es-kind").input_value()=="tool"
            page.locator("#es-ask").click()
            assert page.locator("#gea-question").input_value()=="Сравнение показателей"
            page.locator("#easc-details summary").click()
            page.locator("#easc-command").fill("рост=4; горизонт=5; бюджет=25")
            page.locator("#easc-second").fill("рост=3; горизонт=5; бюджет=20")
            page.locator("#easc-preview").click()
            page.wait_for_function("document.querySelector('#easc-status').textContent.includes('Предварительный расчёт готов')")
            assert "рост: 4" in page.locator("#easc-result").inner_text()
            assert "Б − А" in page.locator("#easc-result table").inner_text()
            assert page.locator("#easc-apply-second").is_enabled()
            assert page.locator("#easc-export").is_enabled()
            page.locator("#easc-apply").click()
            page.wait_for_function("document.querySelector('#repro-growth')?.value === '4' && document.querySelector('#repro-budget')?.value === '25'")
            # Simulated archive address, exact bytes from the real built fixture.
            # No assertion of a live remote revision is made by this offline test.
            revision="c"*40
            archive_base="https://raw.githubusercontent.com/Strelkov23/---/"+revision+"/history/published/"
            manifest=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
            archived_requests=[]
            def serve_archive(route):
                name=route.request.url[len(archive_base):].split("?")[0]
                if name=="data-manifest.json" or name in manifest["files"]:
                    file=Path(name)
                    if file.is_file():
                        archived_requests.append(name)
                        route.fulfill(status=200,body=file.read_bytes(),headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*"})
                        return
                route.fulfill(status=404,headers={"Access-Control-Allow-Origin":"*"})
            page.route(archive_base+"**",serve_archive)
            page.goto("http://localhost:8765/planning-centre.html?snapshot="+revision+"#pc-execute",wait_until="load")
            page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
            assert "Закреплённая версия" in page.locator("#snapshot-notice").inner_text()
            assert "data-manifest.json" in archived_requests and "sectors.json" in archived_requests
            assert "snapshot="+revision in page.locator(".fasp-data-links a").first.get_attribute("href")
            page.locator("#mx-example").click()
            page.locator("#mx-run").click()
            with page.expect_download() as historical_download:
                page.locator("#mx-export").click()
            protocol=json.loads(historical_download.value.path().read_text(encoding="utf-8"))
            assert protocol["archive_revision"]==revision
            assert protocol["fingerprint"]==manifest["data_fingerprint"]
            assert protocol["source"]["sha256"]==manifest["files"]["sectors.json"]["sha256"]
            page.locator("#model-executor details>summary").click()
            replay=page.locator("#mx-replay-file")
            replay.set_input_files({"name":"archived.json","mimeType":"application/json","buffer":json.dumps(protocol).encode()})
            page.wait_for_function("document.querySelector('#mx-replay-status').textContent.includes('Результат воспроизведён')")
            assert page.locator("#mx-replay-archive").is_hidden()
            mismatch={**protocol,"fingerprint":"0"*64,"archive_revision":"d"*40}
            replay.set_input_files({"name":"different.json","mimeType":"application/json","buffer":json.dumps(mismatch).encode()})
            page.wait_for_function("document.querySelector('#mx-replay-status').textContent.includes('Редакция данных отличается')")
            assert page.locator("#mx-replay-archive").is_visible()
            assert page.locator("#mx-replay-archive").get_attribute("href")=="planning-centre.html?snapshot="+"d"*40+"#pc-execute"
            assert page.locator("#mx-replay-apply").is_disabled()
            page.unroute(archive_base+"**")
            page.close()
        browser.close()
if __name__=="__main__":main()
