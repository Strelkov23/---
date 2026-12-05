"""Browser smoke tests for the shared assistant on built canonical pages."""
import os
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
            page.close()
        browser.close()
if __name__=="__main__":main()
