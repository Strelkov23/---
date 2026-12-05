"""Targeted browser regression for the worker, exports and parameter invalidation."""
import os
import csv
import io
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in (390,1440):
        page=browser.new_page(viewport={"width":width,"height":844},accept_downloads=True)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto("http://localhost:8765/index.html",wait_until="load")
        nav=page.locator("#primary-navigation")
        if width==390:
            page.locator("#mobile-nav-toggle").click()
        menu=nav.locator(".public-nav-more")
        assert menu.locator("a").count()==6
        if width==390:
            assert menu.locator("a:visible").count()==6
            assert menu.evaluate("e=>e.open")
            nav.locator("a").first.focus()
            page.keyboard.press("Escape")
            assert not nav.is_visible()
            assert not menu.evaluate("e=>e.open")
            assert page.locator("#mobile-nav-toggle").evaluate("e=>document.activeElement===e")
            page.locator("#mobile-nav-toggle").click()
            assert menu.locator("a:visible").count()==6
            menu.locator("summary").click()
            assert menu.locator("a:visible").count()==0
        else:
            assert menu.locator("a:visible").count()==0
        menu.locator("summary").click()
        assert menu.locator("a:visible").count()==6
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        menu.locator("a[href='data-centre.html']").click()
        assert page.url.endswith("/data-centre.html")
        assert page.locator("#primary-navigation>a[aria-current=page]").get_attribute("href")=="data-centre.html"
        page.goto("http://localhost:8765/index.html",wait_until="load")
        assert page.locator("h1").inner_text()=="Экономический обзор"
        page.locator(".public-project-link").click()
        assert page.url.endswith("/planning-centre.html")
        assert page.locator("h1").inner_text()=="Федеральное агентство стратегического планирования"
        assert "не государственный орган" in page.locator(".fasp-mast").inner_text()
        assert page.locator("#model-executor").count()==1
        assert page.locator(".fasp-task-grid>a:visible").count()==4
        assert not page.locator("#fasp-methods").evaluate("(e)=>e.open")
        page.locator("#v-section-index a[href='#pc-flow']").click()
        assert page.locator("#fasp-methods").evaluate("(e)=>e.open")
        assert page.locator("#pc-flow").is_visible()
        page.locator(".fasp-data-links a[href='index.html']").click()
        assert page.url.endswith("/index.html")
        assert page.locator("#home-directory .portal-card-main:visible").count()==6
        assert page.locator("#home-directory .portal-card-links a:visible").count()==12
        assert page.locator(".home-fold[open]").count()==0
        assert page.locator("#home-indicators summary").first.is_visible()
        page.locator("#home-indicators>summary").click()
        assert page.locator(".public-start-grid>a:visible").count()==3
        assert set(page.locator(".public-start-grid>a").evaluate_all("(els)=>els.map(e=>e.getAttribute('href'))"))=={"#pulse-title","economic-map.html","scenario.html#development-planner"}
        page.locator(".public-start-grid>a[href='#pulse-title']").click()
        assert page.url.endswith("#pulse-title")
        assert page.locator("#pulse-title").count()==1
        assert page.locator("#start-here").count()==1
        assert page.locator(".home-auto-links a").count()==5
        assert page.locator(".home-auto-main").get_attribute("href")=="analyst-cockpit.html"
        assert set(page.locator(".home-auto-links a").evaluate_all("(els)=>els.map(e=>e.getAttribute('href'))"))=={"statistical-discovery.html","open-research.html","automatic-scenarios.html","research-hypotheses.html","cloud-research-drafts.html"}
        assert page.locator("#health").count()==1
        assert page.locator("#overview").count()==1
        assert page.locator(".route-grid article").count()==3
        assert page.locator(".route-steps a").count()==12
        assert page.locator(".v-first-visit summary").count()==1
        page.locator("#home-tools>summary").click()
        page.locator(".v-first-visit summary").click()
        assert page.locator(".v-first-visit li:visible").count()==3
        page.locator(".v-first-visit summary").click()
        # Direct URL fragments must expand their containing dashboard on fresh navigation.
        page.goto("about:blank")
        page.goto("http://localhost:8765/index.html#archive",wait_until="load")
        assert page.locator("#home-archive").evaluate("(e)=>e.open")
        assert page.locator("#filters").is_visible()
        assert not page.locator("#home-indicators").evaluate("(e)=>e.open")
        page.goto("about:blank")
        page.goto("http://localhost:8765/index.html#stats",wait_until="load")
        assert page.locator("#home-statistics").evaluate("(e)=>e.open")
        assert page.locator("#first").is_visible()
        # Dynamic table enhancement is incremental and must remain idempotent.
        page.evaluate("""()=>{const root=document.createElement('section');root.id='layout-regression-fixture';root.innerHTML='<table id="layout-regression-table"><tbody><tr><td>Test</td></tr></tbody></table>';document.querySelector('main').append(root)}""")
        page.wait_for_function("document.querySelector('#layout-regression-table').parentElement.classList.contains('table-scroll')")
        assert page.locator("#layout-regression-fixture .table-scroll-hint").count()==1
        page.evaluate("""()=>{const table=document.querySelector('#layout-regression-table');table.style.minWidth='1200px';table.tBodies[0].insertRow().insertCell().textContent='wide';}""")
        if width==390:
            page.wait_for_function("document.querySelector('#layout-regression-fixture .table-scroll').dataset.wide==='true'")
        assert page.locator("#layout-regression-fixture .table-scroll-hint").count()==1
        page.evaluate("""()=>{const root=document.querySelector('#layout-regression-fixture');root.remove();document.querySelector('main').append(root)}""")
        assert page.locator("#layout-regression-fixture .table-scroll-hint").count()==1
        page.evaluate("document.querySelector('#layout-regression-fixture').remove()")
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        for route,target in (("company-atlas.html","company-lookup"),("banks.html","bank-capital"),("economic-map.html","regional-map"),("regional-manufacturing.html","rm-ranking"),("project-coverage.html","project-search")):
            page.goto("http://localhost:8765/"+route,wait_until="load")
            assert page.locator(".atlas-task-grid a").count()>=2
            page.locator(".atlas-task-grid a[href='#"+target+"']").click()
            assert page.url.endswith("#"+target)
            assert page.locator("#"+target).count()==1
            assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
            assert page.locator(".atlas-back").count()>0
        page.goto("http://localhost:8765/analysis-centre.html",wait_until="load")
        # Shared public catalogue surfaces must be readable in both preferences.
        for mode in ("light","dark"):
            page.locator("#theme-mode").select_option(mode)
            assert page.locator("html").get_attribute("data-theme")==mode
            contrast=page.locator("#hub-tools article").first.evaluate("""card=>{
                const rgb=x=>x.match(/[0-9.]+/g).slice(0,3).map(Number);
                const lum=x=>rgb(x).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
                const bg=lum(getComputedStyle(card).backgroundColor);
                return [...card.querySelectorAll('h2,a,p')].map(e=>{
                  const fg=lum(getComputedStyle(e).color);
                  return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);
                });
            }""")
            assert contrast and min(contrast)>=4.5,(mode,contrast)
            assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.locator("#theme-mode").select_option("light")
        page.locator("#hub-query").fill("финансовая диагностика регионов")
        assert page.locator("#hub-tools article:visible").count()==1
        assert page.locator("#hub-tools article:visible a").get_attribute("href")=="historical.html#enterprise-diagnostics"
        page.locator("#hub-query").fill("no_such_tool")
        assert page.locator("#hub-tools article:visible").count()==0
        page.locator("#hub-query").fill("")
        assert page.locator("#hub-tools article:visible").count()>20
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/desk.html#v-workspace",wait_until="load")
        assert page.locator("#v-section-index a").count()==5
        page.locator("#v-section-index a[href='#brief']").click()
        assert page.url.endswith("#brief")
        assert page.locator("#brief .v-index-back").count()==1
        page.locator("#brief .v-index-back").click()
        assert page.url.endswith("#v-section-index")
        assert not page.locator("#v-track-history").is_checked()
        page.locator("#v-track-history").check()
        page.goto("http://localhost:8765/iv-lab.html?view=simple",wait_until="load")
        page.locator("#v-bookmark-toggle").click()
        assert page.locator("#v-bookmark-toggle").get_attribute("aria-pressed")=="true"
        page.goto("http://localhost:8765/desk.html#v-workspace",wait_until="load")
        assert page.locator("#v-bookmarks a[href='iv-lab.html']").count()==1
        assert page.locator("#v-history a[href='iv-lab.html']").count()==1
        assert page.locator("#v-track-history").is_checked()
        page.locator("#v-track-history").uncheck()
        page.locator("#v-clear-history").click()
        assert page.locator("#v-history a").count()==0
        page.locator("#v-bookmarks button").click()
        assert page.locator("#v-bookmarks a").count()==0
        page.goto("http://localhost:8765/research-projects.html",wait_until="load")
        page.locator("#rp-title").fill("Тестовый проект")
        page.locator("#rp-note").fill("Проверка библиографии")
        page.locator("#rp-create").click()
        project_id=page.locator("#rp-select").input_value()
        assert project_id and page.locator("#rp-save").is_enabled()
        page.goto("http://localhost:8765/papers.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#paper-project option').length>1",timeout=30000)
        assert "Записей с заявленной лицензией:" in page.locator("#paper-access-summary").inner_text()
        assert page.locator("#paper-access option").count()==8
        assert "OpenAlex · получены сведения:" in page.locator("#paper-oa-summary").inner_text()
        assert page.locator("#papers details").count()>0
        page.locator("#paper-project").select_option(project_id)
        page.locator("#papers .paper-project-add").first.click()
        assert "Сохранено в проекте: 1" in page.locator("#paper-project-status").inner_text()
        page.locator("#papers .paper-project-add").first.click()
        assert "Сохранено в проекте: 1" in page.locator("#paper-project-status").inner_text()
        page.goto("http://localhost:8765/research-projects.html",wait_until="load")
        page.locator("#rp-select").select_option(project_id)
        assert page.locator("#rp-items tbody tr").count()==1
        assert page.locator("#rp-note").input_value()=="Проверка библиографии"
        for button,filename,signature in (("rp-bibtex","research-project.bib","@article"),("rp-ris","research-project.ris","TY  - JOUR"),("rp-csv","research-project-bibliography.csv","Название проекта")):
            with page.expect_download() as bib:
                page.locator("#"+button).click()
            assert bib.value.suggested_filename==filename
            assert signature in bib.value.path().read_text(encoding="utf-8-sig")
        with page.expect_download() as backup:
            page.locator("#rp-export").click()
        page.locator("#rp-import").set_input_files(str(backup.value.path()))
        page.wait_for_function("document.querySelectorAll('#rp-select option').length===3")
        assert page.locator("#rp-items tbody tr").count()==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/literature-quality.html",wait_until="load")
        assert page.locator("h1").inner_text()=="Качество научного каталога"
        assert page.locator("main table tbody tr").count()>=13
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/journal-evidence.html",wait_until="load")
        assert page.locator("main article").count()>=13
        page.goto("http://localhost:8765/diagnostics.html#diag-overview",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#diag-overview-cards article').length===6",timeout=45000)
        assert page.locator("#diag-overview-export").is_enabled()
        page.wait_for_function("document.querySelectorAll('#dep-diag-table tbody tr').length===19",timeout=45000)
        assert page.locator(".diag-jumps a").count()==9
        assert page.locator('.diag-jumps a[href="research-hypotheses.html"]').count()==1
        hypothesis_page=browser.new_page(viewport=page.viewport_size)
        try:
            hypothesis_page.goto("http://localhost:8765/research-hypotheses.html",wait_until="load")
            assert hypothesis_page.locator("h1").inner_text()=="Автоматические исследовательские гипотезы"
            assert hypothesis_page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        finally:
            hypothesis_page.close()
        assert page.locator("#dep-diag-detail tbody tr").count()==19
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2"), page.evaluate("Array.from(document.querySelectorAll('main *')).filter(e=>e.getBoundingClientRect().right>innerWidth+2&&!e.closest('.table-scroll')).slice(0,15).map(e=>[e.tagName,e.id,e.className,e.getBoundingClientRect().right])")
        page.locator("#dep-diag-self").uncheck()
        assert page.locator("#dep-diag-detail tbody tr").count()==18
        with page.expect_download() as dep_pairs:
            page.locator("#dep-diag-pair-export").click()
        with open(dep_pairs.value.path(),encoding="utf-8-sig",newline="") as f:
            pair_rows=list(csv.reader(f,delimiter=";"))
        assert len(pair_rows)==19 and len({len(r) for r in pair_rows})==1
        with page.expect_download() as dep_summary:
            page.locator("#dep-diag-export").click()
        with open(dep_summary.value.path(),encoding="utf-8-sig",newline="") as f:
            dep_rows=list(csv.reader(f,delimiter=";"))
        assert len(dep_rows)==20 and len({len(r) for r in dep_rows})==1
        page.wait_for_function("!document.querySelector('#asset-diag-status').textContent.includes('Проверка архива')",timeout=45000)
        assert page.locator("#asset-diag-table tbody tr").count()==19
        with page.expect_download() as inv_assets:
            page.locator("#asset-diag-export").click()
        with open(inv_assets.value.path(),encoding="utf-8-sig",newline="") as f:
            asset_rows=list(csv.reader(f,delimiter=";"))
        assert len(asset_rows)==20 and len({len(r) for r in asset_rows})==1
        page.wait_for_function("!document.querySelector('#inv-diag-status').textContent.includes('Проверка архива')",timeout=45000)
        if page.locator("#inv-diag-export").is_enabled():
            assert page.locator("#inv-diag-table tbody tr").count()>0
            with page.expect_download() as inv_data:
                page.locator("#inv-diag-export").click()
            with open(inv_data.value.path(),encoding="utf-8-sig",newline="") as f:
                investment_rows=list(csv.reader(f,delimiter=";"))
            assert len(investment_rows)>1 and len({len(r) for r in investment_rows})==1
            print("Investment acceptance:",page.locator("#inv-diag-status").inner_text(),flush=True)
            assert any(row[5] not in ("","—") for row in investment_rows[1:]), "Нет принятых отношений инвестиций к ВРП"
            page.locator("#inv-diag-query").fill("zzzz_no_region")
            assert page.locator("#inv-diag-export").is_disabled()
            page.locator("#inv-diag-query").fill("")
        else:
            assert "недоступны" in page.locator("#inv-diag-status").inner_text()
            print("Investment source limitation:",page.locator("#inv-diag-status").inner_text(),flush=True)
        with page.expect_download() as overview:
            page.locator("#diag-overview-export").click()
        assert overview.value.suggested_filename.startswith("economic-diagnostic-overview-")
        page.wait_for_function("document.querySelectorAll('#diag-signals-table tbody tr').length===13",timeout=30000)
        page.locator("#diag-signals-rule").select_option("manufacturing")
        assert page.locator("#diag-signals-table tbody tr").count()==1
        with page.expect_download() as signal:
            page.locator("#diag-signals-csv").click()
        assert signal.value.suggested_filename.startswith("economic-change-signals-")
        page.locator("#diag-signals-rule").select_option("")
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/diagnostic-backtest.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#db-configs tbody tr').length===9",timeout=30000)
        assert page.locator("#db-grid tbody tr").count()==26
        page.locator("#db-start").fill("2010")
        assert page.locator("#db-grid tbody tr").count()==16
        with page.expect_download() as backtest:
            page.locator("#db-export").click()
        assert backtest.value.suggested_filename=="diagnostic-sensitivity.csv"
        assert len(list(csv.reader(io.StringIO(backtest.value.path().read_text(encoding="utf-8-sig")))))==145
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/public-plan-fact.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#ppf-goals tbody tr').length>0",timeout=45000)
        page.locator("#ppf-year").select_option("2025")
        assert page.locator("#ppf-budget tbody tr").count()>0
        page.locator("#ppf-basis").select_option("initial_law")
        assert "Нет выбранного плана" in page.locator("#ppf-budget").inner_text()
        with page.expect_download() as public_plan:
            page.locator("#ppf-export").click()
        with open(public_plan.value.path(),encoding="utf-8-sig",newline="") as f:
            public_rows=list(csv.reader(f,delimiter=";"))
        assert len(public_rows)>1 and len({len(r) for r in public_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/plan-register.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#pr-series option').length>0",timeout=45000)
        page.locator("#pr-name").fill("Проверка плана")
        page.locator("#pr-note").fill("Сценарное допущение")
        year=int(page.locator("#pr-base").input_value())
        page.locator("#pr-end-year").fill(str(year+2))
        page.locator("#pr-end-value").fill("5")
        page.locator("#pr-save").click()
        assert page.locator("#pr-result tbody tr").count()==2
        page.locator("#pr-revise").click()
        page.locator("#pr-end-value").fill("6")
        page.locator("#pr-save").click()
        assert page.locator("#pr-pick option").count()==2
        with page.expect_download() as plan:
            page.locator("#pr-csv").click()
        with open(plan.value.path(),encoding="utf-8-sig",newline="") as f:
            plan_rows=list(csv.reader(f,delimiter=";"))
        assert len(plan_rows)==3 and len({len(r) for r in plan_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2"), page.evaluate("Array.from(document.querySelectorAll('main *')).filter(e=>e.getBoundingClientRect().right>innerWidth+2&&!e.closest('.table-scroll')).slice(0,12).map(e=>[e.tagName,e.id,e.className,e.getBoundingClientRect().right])")
        page.goto("http://localhost:8765/plan-report.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#pre-plan option').length===2",timeout=45000)
        page.locator("#pre-alt").select_option(index=1)
        page.locator("#pre-run").click()
        assert page.locator("#pre-json").is_enabled()
        with page.expect_download() as report:
            page.locator("#pre-json").click()
        page.locator("#pre-replay").set_input_files(str(report.value.path()))
        page.wait_for_function("document.querySelector('#pre-status').textContent.includes('повторный расчёт совпал')")
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/analyst-cockpit.html",wait_until="load")
        page.wait_for_function("document.querySelector('#ac-versions').textContent==='2'",timeout=45000)
        page.wait_for_function("!document.querySelector('#ac-quick-grid button').disabled",timeout=45000)
        for state in ("ready","review","waiting"):
            quick=page.locator("#ac-quick-grid button[data-ac-quick='"+state+"']")
            expected=int(quick.locator("strong").inner_text())
            quick.click()
            assert page.locator("#ac-autonomy-filter").input_value()==state
            assert page.locator("#ac-autonomy-cards article").count()==expected
            assert page.locator("#ac-autonomy-cards article[data-state='"+state+"']").count()==expected
        page.locator("#ac-autonomy-filter").select_option("all")
        assert page.locator("#ac-autonomy-cards article").count()==6
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.locator("#ac-year").select_option(str(year+1))
        assert page.locator("#ac-table tbody tr").count()==1
        assert page.locator("#analyst-cockpit .ac-route a").count()==5
        page.wait_for_function("document.querySelectorAll('#eaia-control .ac-route a').length===8",timeout=45000)
        page.locator("#eaia-control .ac-route a").first.click()
        assert page.locator("#eaia-agent-coverage").evaluate("(el)=>el.open")
        page.locator("#eaia-control-filter").select_option("blocked")
        page.locator("#eaia-control-owner").select_option("coverage")
        assert "Показано" in page.locator("#eaia-control-count").inner_text()
        page.locator("#eaia-control-reset").click()
        assert page.locator("#eaia-control-filter").input_value()=="all"
        assert page.locator("#eaia-control-owner").input_value()=="all"
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/plan-diagnostics.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#pd-result tbody tr').length===1",timeout=45000)
        with page.expect_download() as pd:
            page.locator("#pd-export").click()
        with open(pd.value.path(),encoding="utf-8-sig",newline="") as f:
            pd_rows=list(csv.reader(f,delimiter=";"))
        assert len(pd_rows)>1 and len({len(r) for r in pd_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/plan-comparison.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#pc-results tbody tr').length===2",timeout=45000)
        assert page.locator("#pc-summary tbody tr").count()==4
        assert page.locator("#pc-chart svg").count()==1
        assert page.locator("#pc-chart .chart-context-coverage li").count()==3
        chart_values=page.locator("#pc-chart .chart-readable-values")
        assert chart_values.count()==1
        chart_values.locator("summary").click()
        chart_values.locator("tbody tr").first.wait_for()
        assert "исследовательские цели" in chart_values.inner_text()
        assert chart_values.locator("thead th").count()==4
        assert chart_values.locator("tbody tr").count()<=20
        assert chart_values.locator("tbody tr").first.locator("th[scope='row']").count()==1
        chart_values.locator("summary").click()
        assert page.locator("#pc-chart svg path[stroke-dasharray='9 5']").count()==1
        original_a=page.locator("#pc-a").input_value()
        original_b=page.locator("#pc-b").input_value()
        page.locator("#pc-swap").click()
        assert page.locator("#pc-a").input_value()==original_b
        assert page.locator("#pc-b").input_value()==original_a
        page.locator("#pc-swap").click()
        assert page.locator("#pc-a").input_value()==original_a
        assert page.locator("#pc-b").input_value()==original_b
        full_summary=page.locator("#pc-summary").inner_text()
        known_count=page.locator("#pc-results tbody tr").evaluate_all("(rows)=>rows.filter(r=>r.cells[4].textContent!=='—').length")
        page.locator("#pc-filter").select_option("known")
        assert page.locator("#pc-results tbody tr").count()==known_count
        assert page.locator("#pc-summary").inner_text()==full_summary
        page.locator("#pc-filter").select_option("missing")
        assert page.locator("#pc-results tbody tr").count()==2-known_count
        assert page.locator("#pc-export").is_enabled()
        if 2-known_count:
            with page.expect_download() as filtered_comparison:
                page.locator("#pc-export-filtered").click()
            with open(filtered_comparison.value.path(),encoding="utf-8-sig",newline="") as f:
                filtered_rows=list(csv.reader(f,delimiter=";"))
            assert len(filtered_rows)==3-known_count
            scope_col=filtered_rows[0].index("Отбор строк")
            fact_col=filtered_rows[0].index("Факт")
            assert all(row[scope_col]=="missing" and row[fact_col]=="" for row in filtered_rows[1:])
        else:
            assert page.locator("#pc-export-filtered").is_disabled()
        page.locator("#pc-reset").click()
        assert page.locator("#pc-results tbody tr").count()==2
        assert page.locator("#pc-filter").input_value()=="all"
        with page.expect_download() as chart_svg:
            page.locator("#pc-chart button",has_text="Скачать SVG").click()
        assert "План А" in chart_svg.value.path().read_text(encoding="utf-8")
        with page.expect_download() as comparison:
            page.locator("#pc-export").click()
        with open(comparison.value.path(),encoding="utf-8-sig",newline="") as f:
            comparison_rows=list(csv.reader(f,delimiter=";"))
        assert len(comparison_rows)==3 and len({len(r) for r in comparison_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/deviation-monitor.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#dm-series option').length>=3",timeout=45000)
        page.locator("#dm-series").select_option("0")
        assert page.locator("#dm-results tbody tr").count()==2
        page.locator("#dm-asof").fill(str(year+2))
        page.locator("#dm-mode").select_option("relative")
        with page.expect_download() as deviation:
            page.locator("#dm-export").click()
        with open(deviation.value.path(),encoding="utf-8-sig",newline="") as f:
            deviation_rows=list(csv.reader(f,delimiter=";"))
        assert len(deviation_rows)==3 and len({len(r) for r in deviation_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/territorial-plan.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#tp-controls tbody input').length>0",timeout=45000)
        page.locator("#tp-target").fill("0")
        page.locator("#tp-run").click()
        assert "Цель допустима" in page.locator("#tp-status").inner_text()
        assert page.locator("#tp-summary tbody tr").count()==2
        with page.expect_download() as territorial:
            page.locator("#tp-export").click()
        with open(territorial.value.path(),encoding="utf-8-sig",newline="") as f:
            territorial_rows=list(csv.reader(f,delimiter=";"))
        assert len(territorial_rows)>1 and len({len(r) for r in territorial_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/cost-decomposition.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#cd-input tbody tr').length===19",timeout=45000)
        page.locator("#cd-run").click()
        assert page.locator("#cd-export").is_disabled()
        page.locator("#cd-share").fill("50")
        page.locator("#cd-apply").click()
        page.locator("#cd-source").fill("Условный тест")
        page.locator("#cd-import-price").fill("10")
        page.locator("#cd-run").click()
        assert page.locator("#cd-results tbody tr").count()==19
        assert page.locator("#cd-basket tbody tr").count()==1
        with page.expect_download() as cost:
            page.locator("#cd-export").click()
        with open(cost.value.path(),encoding="utf-8-sig",newline="") as f:
            cost_rows=list(csv.reader(f,delimiter=";"))
        assert len(cost_rows)==21 and len({len(r) for r in cost_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/horizon-feasibility.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#hf-results tbody tr').length===5",timeout=45000)
        assert page.locator("#hf-capital").get_attribute("aria-describedby")=="hf-capital-hint"
        assert "300 / 3 = 100" in page.locator("#hf-capital-hint").inner_text()
        worked=page.locator("#hf-worked-result")
        worked.locator("..").locator("summary").click()
        assert "реализуемого спроса" in worked.inner_text()
        assert "не статистика" in worked.inner_text()
        page.locator("#hf-years").fill("3")
        assert worked.inner_text()==""
        page.locator("#hf-lag").fill("2")
        assert page.locator("#hf-export").is_disabled()
        page.locator("#hf-run").click()
        assert page.locator("#hf-results tbody tr").count()==3
        page.locator("#hf-period").select_option("2")
        assert page.locator("#hf-detail tbody tr").count()==19
        with page.expect_download() as horizon:
            page.locator("#hf-export").click()
        with open(horizon.value.path(),encoding="utf-8-sig",newline="") as f:
            horizon_rows=list(csv.reader(f,delimiter=";"))
        assert len(horizon_rows)==58 and len({len(r) for r in horizon_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/plan-feasibility.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#pf-input tbody tr').length===19",timeout=45000)
        assert page.locator("#pf-budget").get_attribute("aria-describedby")=="pf-budget-hint"
        assert page.locator("#pf-budget-hint").is_visible()
        page.locator("#pf-budget").fill("0")
        worked=page.locator("#pf-worked-result")
        worked.locator("..").locator("summary").click()
        assert "max(0," in worked.inner_text()
        assert "Альтернатива не выполняет исходные минимумы" in worked.inner_text()
        assert "недопустим" in page.locator("#pf-status").inner_text()
        assert page.locator("#pf-checks tbody tr").count()==40
        with page.expect_download() as feasibility:
            page.locator("#pf-export").click()
        with open(feasibility.value.path(),encoding="utf-8-sig",newline="") as f:
            feasibility_rows=list(csv.reader(f,delimiter=";"))
        assert len(feasibility_rows)==60 and len({len(r) for r in feasibility_rows})==1
        assert "Общая гарантированная доля целей: 0%" in page.locator("#pf-recovery-status").inner_text()
        assert page.locator("#pf-recovery-allocation tbody tr").count()==19
        assert page.locator("#pf-recovery-relief tbody tr").count()>0
        with page.expect_download() as shortage:
            page.locator("#pf-recovery-export").click()
        assert shortage.value.suggested_filename=="plan-shortage-recovery-2021.csv"
        shortage_text=shortage.value.path().read_text(encoding="utf-8-sig")
        assert "Невязка оптимума" in shortage_text and "Манифест" in shortage_text
        page.locator("#pf-budget").fill("")
        assert page.locator("#pf-recovery-export").is_disabled()
        assert page.locator("#pf-recovery-allocation tbody tr").count()==0
        page.locator("#pf-budget").fill("0")

        page.locator("#pf-add-resource").click()
        assert "Заполните все поля" in page.locator("#pf-status").inner_text()
        assert page.locator("#pf-export").is_disabled()
        card=page.locator(".pf-resource-card")
        card.get_by_label("Название ресурса").fill("Электроэнергия")
        card.get_by_label("Единица ресурса").fill("МВт·ч")
        card.get_by_label("Источник или сценарное допущение").fill("Тестовое допущение")
        card.get_by_label("Доступный дополнительный ресурс").fill("0")
        for field in card.locator("tbody input").all(): field.fill("1")
        assert "недопустим" in page.locator("#pf-status").inner_text()
        assert "МВт·ч" in page.locator("#pf-recovery-relief").inner_text()
        assert page.locator("#pf-checks tbody tr").count()==41
        with page.expect_download() as package:
            page.locator("#pf-resource-package").click()
        package_path=package.value.path()
        assert "МВт·ч" in page.locator("#pf-checks tbody tr").last.inner_text()
        with page.expect_download() as natural:
            page.locator("#pf-export").click()
        with open(natural.value.path(),encoding="utf-8-sig",newline="") as f:
            natural_rows=list(csv.reader(f,delimiter=";"))
        assert len(natural_rows)==80 and len({len(r) for r in natural_rows})==1
        assert sum(row[1]=="коэффициент ресурса" for row in natural_rows)==19
        card.get_by_role("button",name="Удалить ресурс").click()
        assert page.locator("#pf-checks tbody tr").count()==40
        page.locator("#pf-labor-enabled").check()
        assert page.locator("#pf-export").is_disabled()
        page.locator("#pf-labor-file").set_input_files({"name":"invalid.csv","mimeType":"text/csv","buffer":b"invalid"})
        page.wait_for_function("document.querySelector('#pf-labor-status').textContent.includes('отклонён')")
        import io
        template=Path("labor-coefficients-template.csv").read_text(encoding="utf-8-sig")
        labor_rows=list(csv.reader(io.StringIO(template)))
        for row in labor_rows[1:]:
            row[4]="1000";row[5]="Эталон браузерной проверки"
        buffer=io.StringIO();csv.writer(buffer).writerows(labor_rows)
        page.locator("#pf-labor-file").set_input_files({"name":"labor.csv","mimeType":"text/csv","buffer":buffer.getvalue().encode()})
        page.wait_for_function("document.querySelector('#pf-labor-status').textContent.includes('Принято 19')")
        assert page.locator("#pf-checks tbody tr").count()==41
        assert page.locator("#pf-labor-summary tbody tr").count()==19
        assert "человеко-лет" in page.locator("#pf-checks tbody tr").last.inner_text()
        with page.expect_download() as labor_export:
            page.locator("#pf-export").click()
        with open(labor_export.value.path(),encoding="utf-8-sig",newline="") as f:
            labor_export_rows=list(csv.reader(f,delimiter=";"))
        assert len(labor_export_rows)==80 and len({len(r) for r in labor_export_rows})==1
        page.locator("#pf-labor-enabled").uncheck()
        assert page.locator("#pf-checks tbody tr").count()==40
        page.goto("http://localhost:8765/horizon-feasibility.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#hf-results tbody tr').length===5",timeout=45000)
        page.locator("#hf-resource-file").set_input_files(str(package_path))
        page.wait_for_function("document.querySelector('#hf-resource-status').textContent.includes('Подключено ограничений: 1')")
        resource_limits=page.locator("#hf-resource-input input[aria-label^='Лимит ']")
        original_limit=resource_limits.first.input_value()
        resource_limits.first.fill("123")
        page.locator("#hf-years").fill("6")
        assert resource_limits.count()==6
        assert resource_limits.first.input_value()=="123"
        assert resource_limits.last.input_value()==original_limit
        page.locator("#hf-years").fill("5")
        assert resource_limits.count()==5
        assert resource_limits.first.input_value()=="123"
        resource_limits.first.fill(original_limit)
        page.locator("#hf-run").click()
        assert page.locator("#hf-resource-results tbody tr").count()==5
        assert page.locator("#hf-resource-export").is_enabled()
        assert "0%" in page.locator("#hf-status").inner_text()
        page.locator("#hf-resource-remove").click()
        assert page.locator("#hf-resource-export").is_disabled()
        page.locator("#hf-run").click()
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/scenario.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#stress-controls tbody tr').length===19",timeout=30000)
        page.wait_for_function("document.querySelector('#stress-limit-chart svg')!==null",timeout=30000)
        assert page.locator("#stress-decomp-chart .stress-signed-row").count()==19
        page.locator("#stress-controls input[aria-label^='Изменение спроса:']").nth(8).fill("10")
        assert page.locator("#stress-decomp-csv").is_enabled()
        page.locator("#stress-decomp-group").select_option("0")
        with page.expect_download() as decomp:
            page.locator("#stress-decomp-csv").click()
        assert decomp.value.suggested_filename=="chain-group-contributions-1-2021.csv"

        # Explicit conditional budget sweep: verify the form, export and stale-result clearing.
        page.wait_for_function("document.querySelector('#opt-sweep-run') && !document.querySelector('#opt-sweep-run').disabled",timeout=45000)
        page.locator("#opt-sweep-budget").evaluate("(el)=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}")
        page.locator("#opt-reset").click()
        page.locator("#opt-choice").select_option("0")
        assert page.locator("#opt-sweep-export").is_disabled()
        page.locator("#opt-sweep-budget").fill("2000")
        page.locator("#opt-sweep-run").click()
        assert page.locator("#opt-budget-sensitivity tbody tr").count()==6
        assert "6 условных вариантов" in page.locator("#opt-sweep-status").inner_text()
        with page.expect_download() as budget_sweep:
            page.locator("#opt-sweep-export").click()
        assert budget_sweep.value.suggested_filename=="resource-budget-sensitivity-2021.csv"
        assert "Условный сценарий" in budget_sweep.value.path().read_text(encoding="utf-8-sig")

        resource_manifest=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
        resource_hash=resource_manifest["files"]["sectors.json"]["sha256"]
        sweep_text=budget_sweep.value.path().read_text(encoding="utf-8-sig")
        assert resource_manifest["data_fingerprint"] in sweep_text and resource_hash in sweep_text
        assert "SHA-256" in page.locator("#opt-status").inner_text()
        with page.expect_download() as constraints:
            page.locator("#opt-constraints-export").click()
        assert constraints.value.suggested_filename=="resource-constraints-2021.csv"
        constraints_text=constraints.value.path().read_text(encoding="utf-8-sig")
        assert resource_hash in constraints_text and "Двойственная оценка" in constraints_text
        with page.expect_download() as resource_allocation:
            page.locator("#opt-csv").click()
        resource_text=resource_allocation.value.path().read_text(encoding="utf-8-sig")
        assert "Условный сценарий" in resource_text and resource_hash in resource_text

        page.locator("#opt-choice").select_option("1")
        assert page.locator("#opt-sweep-export").is_disabled()
        assert page.locator("#opt-budget-sensitivity tbody tr").count()==0
        page.locator("#opt-sweep-run").click()
        assert page.locator("#opt-budget-sensitivity tbody tr").count()==6
        page.locator("#opt-import").fill("0")
        assert page.locator("#opt-sweep-export").is_disabled()
        page.locator("#opt-reset").click()
        page.locator("#opt-choice").select_option("0")

        page.locator("#stress-reset").click()
        page.locator("#global-run").wait_for()
        page.wait_for_function("!document.querySelector('#global-run').disabled")
        page.locator("#global-run").click()
        page.wait_for_function("document.querySelector('#global-status').textContent.includes('Оптимум проверен')",timeout=60000)
        assert page.locator("#global-results tbody tr").count()==5
        assert page.locator("#global-comparison tbody tr").count()==4
        assert page.locator("#global-detail tbody tr").count()==19
        assert page.locator("#global-timeline svg").count()==1
        assert page.locator("#global-investment-heat tbody tr").count()==21
        page.locator("#global-investment-focus").select_option("0")
        assert page.locator("#global-investment-heat tbody tr").count()==3
        with page.expect_download() as calendar:
            page.locator("#global-investment-csv").click()
        assert calendar.value.suggested_filename=="global-investment-calendar.csv"
        page.locator("#global-investment-focus").select_option("")
        page.locator("#global-sens-run").click()
        page.wait_for_function("document.querySelectorAll('#global-sens-table tbody tr').length===3",timeout=90000)
        assert page.locator("#global-results tbody tr").count()==5
        with page.expect_download() as sensitivity:
            page.locator("#global-sens-csv").click()
        assert sensitivity.value.suggested_filename=="global-plan-sensitivity.csv"
        page.locator("#global-joint-run").click()
        page.wait_for_function("document.querySelectorAll('#global-joint-table tbody tr').length===9",timeout=120000)
        assert page.locator("#global-joint-grid tbody td").count()==9
        assert page.locator("#global-robustness-table tbody tr").count()==9
        assert page.locator("#global-robustness .stress-decomp-summary > div").count()==3
        with page.expect_download() as joint:
            page.locator("#global-joint-csv").click()
        assert joint.value.suggested_filename=="global-joint-sensitivity.csv"
        assert page.locator("#global-robust-period-table tbody tr").count()==5
        with page.expect_download() as periods:
            page.locator("#global-robust-period-csv").click()
        assert periods.value.suggested_filename=="global-fixed-calendar-periods.csv"
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2"), page.evaluate("Array.from(document.querySelectorAll('main *')).filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+2&&!e.closest('.table-scroll,.atlas-table,.regional-figure-scroll')}).slice(0,20).map(e=>[e.tagName,e.id,e.className,e.getBoundingClientRect().right])")
        with page.expect_download() as download:
            page.locator("#global-csv").click()
        assert download.value.suggested_filename.endswith(".csv")
        page.locator("#global-objective").select_option("terminal")
        assert page.locator("#global-csv").is_disabled()
        assert page.locator("#global-investment-csv").is_disabled()
        assert page.locator("#global-sens-csv").is_disabled()
        assert page.locator("#global-joint-csv").is_disabled()
        assert page.locator("#global-robust-period-csv").is_disabled()
        assert page.locator("#global-robust-period-table tbody tr").count()==0
        assert page.locator("#global-joint-table tbody tr").count()==0
        assert page.locator("#global-robustness-table tbody tr").count()==0
        assert page.locator("#global-sens-table tbody tr").count()==0
        assert page.locator("#global-investment-heat tbody tr").count()==0
        page.locator("#global-run").click()
        page.wait_for_function("document.querySelector('#global-status').textContent.includes('Оптимум проверен')",timeout=60000)
        page.wait_for_function("!document.querySelector('#cr-export').disabled",timeout=45000)
        page.locator("#cr-years").fill("2")
        page.locator("#cr-budget").fill("0")
        assert page.locator("#cr-export").is_disabled()
        page.locator("#cr-run").click()
        assert page.locator("#cr-results tbody tr").count()==2
        assert page.locator("#cr-detail tbody tr").count()==19
        page.locator("#cr-strategy").select_option("maximin")
        assert page.locator("#cr-export").is_disabled()
        page.locator("#cr-run").click()
        assert page.locator("#cr-results tbody tr").count()==2
        assert "Локальный максимум" in page.locator("#cr-results").inner_text()
        assert "другая стратегия" in page.locator("#cr-status").inner_text()
        page.locator("#cr-period").select_option("1")
        assert "конечный дефицит капитала" in page.locator("#cr-status").inner_text()
        with page.expect_download() as capital:
            page.locator("#cr-export").click()
        assert capital.value.suggested_filename=="sector-capital-reproduction.csv"
        capital_csv=capital.value.path().read_text(encoding="utf-8-sig")
        assert "SHA-256" in capital_csv and "maximin" in capital_csv
        page.locator("#cr-ratio-0").fill("0")
        page.locator("#cr-run").click()
        assert page.locator("#cr-export").is_disabled()
        assert "Расчёт недоступен" in page.locator("#cr-status").inner_text()
        page.locator("#cr-ratio-0").fill("3")
        page.locator("#cr-run").click()
        page.locator("#cr-budget").fill("1000")
        page.locator("#cr-horizon-run").click()
        assert "Оптимум проверен" in page.locator("#cr-horizon-status").inner_text()
        assert page.locator("#cr-horizon-results tbody tr").count()==2
        with page.expect_download() as horizon:
            page.locator("#cr-horizon-export").click()
        assert horizon.value.suggested_filename=="capital-horizon-2021.csv"
        page.locator("#cr-horizon-export-ai").click()
        assert page.locator("#gea-model-evidence").is_visible()
        assert "Оптимизация инвестиционного горизонта" in page.locator("#gea-model-preview").inner_text()
        assert "SHA-256" in page.locator("#gea-model-preview").inner_text()
        assert page.locator("#gea-model-output").inner_text()==""
        page.locator("#gea-close").click()
        horizon_text=horizon.value.path().read_text(encoding="utf-8-sig")
        assert "Верхняя оценка" in horizon_text and "SHA-256" in horizon_text
        page.locator("#cr-horizon-objective").select_option("terminal")
        assert page.locator("#cr-horizon-export").is_disabled()
        page.locator("#cr-horizon-run").click()
        assert "Оптимум проверен" in page.locator("#cr-horizon-status").inner_text()
        page.locator("#cr-full-labor").check()
        assert page.locator("#cr-horizon-export").is_disabled()
        page.locator("#cr-horizon-run").click()
        assert "Заполните все трудовые" in page.locator("#cr-horizon-status").inner_text()
        page.locator("#cr-full-labor-cap").fill("0")
        for i in range(19):
            page.locator(f"#cr-labor-intensity-{i}").fill("1")
        page.locator("#cr-labor-productivity-0").fill("10")
        page.locator("#cr-horizon-run").click()
        assert "Оптимум проверен: 0" in page.locator("#cr-horizon-status").inner_text()
        assert page.locator("#cr-horizon-results tbody tr").count()==2
        with page.expect_download() as labor_horizon:
            page.locator("#cr-horizon-export").click()
        assert "Общий трудовой лимит" in labor_horizon.value.path().read_text(encoding="utf-8-sig")
        page.locator("#cr-full-labor").uncheck()
        assert page.locator("#cr-horizon-export").is_disabled()
        page.wait_for_function("!document.querySelector('#cr-full-import').disabled",timeout=30000)
        page.locator("#cr-full-import").check()
        page.locator("#cr-horizon-run").click()
        assert "Введите импортный лимит" in page.locator("#cr-horizon-status").inner_text()
        page.locator("#cr-full-import-cap").fill("0")
        page.locator("#cr-import-reduction-0").fill("10")
        page.locator("#cr-horizon-run").click()
        assert "Оптимум проверен: 0" in page.locator("#cr-horizon-status").inner_text()
        with page.expect_download() as import_horizon:
            page.locator("#cr-horizon-export").click()
        assert "SHA-256 импортных коэффициентов" in import_horizon.value.path().read_text(encoding="utf-8-sig")
        page.locator("#cr-full-import").uncheck()
        assert page.locator("#cr-horizon-export").is_disabled()
        page.locator("#cr-horizon-run").click()
        assert "Оптимум проверен" in page.locator("#cr-horizon-status").inner_text()
        page.locator("#cr-stress-run").click()
        assert "Проверено 4 случаев" in page.locator("#cr-stress-status").inner_text()
        assert page.locator("#cr-stress-results tbody tr").count()==4
        with page.expect_download() as stress:
            page.locator("#cr-stress-export").click()
        assert stress.value.suggested_filename=="capital-stress-2021.csv"
        assert "SHA-256" in stress.value.path().read_text(encoding="utf-8-sig")
        page.locator("#cr-stress-budget").fill("30")
        assert page.locator("#cr-stress-export").is_disabled()
        page.locator("#cr-budget").fill("900")
        page.locator("#cr-stress-run").click()
        assert "Сначала оптимизируйте" in page.locator("#cr-stress-status").inner_text()




        page.locator("#dyn-years").fill("3")
        assert page.locator("#global-csv").is_disabled()
        assert page.locator("#global-results tbody tr").count()==0
        page.locator("#dyn-laborEnabled").check()
        assert page.locator("#global-run").is_disabled()
        page.locator("#dyn-laborCap").fill("100000")
        for field in page.locator("#dyn-controls tbody input[aria-label^='Человеко-лет']").all():field.fill("100")
        assert not page.locator("#global-run").is_disabled()
        page.locator("#global-run").click()
        page.wait_for_function("document.querySelector('#global-status').textContent.includes('Оптимум проверен')",timeout=60000)
        assert page.locator("#global-results tbody tr").count()==3
        # Full scenario -> labor ledger -> bounded AI evidence -> research draft route.
        page.wait_for_function("document.querySelectorAll('#global-labor-accounting table').length===3",timeout=60000)
        assert page.locator("#global-labor-accounting table").nth(0).locator("tbody tr").count()==3
        assert page.locator("#global-labor-accounting table").nth(1).locator("tbody tr").count()==19
        with page.expect_download() as labor_csv:
            page.locator("#global-labor-export").click()
        assert labor_csv.value.suggested_filename=="global-labor-accounting.csv"
        assert "Дополнительные человеко-лет" in labor_csv.value.path().read_text(encoding="utf-8-sig")
        page.locator("#global-labor-export-ai").click()
        assert page.locator("#gea-model-evidence").is_visible()
        assert "Сводный трудовой баланс" in page.locator("#gea-model-preview").inner_text()
        assert "SHA-256" in page.locator("#gea-model-preview").inner_text()
        page.locator("#gea-model-local-summary").click()
        assert "без обращения к облачному ИИ" in page.locator("#gea-model-output").inner_text()
        page.locator("#gea-close").click()
        page.locator("#global-decision-run").click()
        page.wait_for_function("document.querySelectorAll('#global-decision-results tbody tr').length===9",timeout=120000)
        assert page.locator("#global-decision-research tbody tr").count()>=4
        with page.expect_download() as decision_csv:
            page.locator("#global-decision-export").click()
        assert decision_csv.value.suggested_filename=="global-decision-screen.csv"
        with page.expect_download() as research_json:
            page.locator("#global-decision-research-export").click()
        drafts=json.loads(research_json.value.path().read_text(encoding="utf-8-sig"))
        assert drafts["mode"]=="local_research_drafts"
        assert len(drafts["tasks"])>=4 and all(x["status"]=="research_needed" for x in drafts["tasks"])
        manifest=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
        assert drafts["fingerprint"]==manifest["data_fingerprint"]
        assert drafts["sourceSha256"]==manifest["files"]["sectors.json"]["sha256"]
        page.locator("#global-decision-export-ai").click()
        assert page.locator("#gea-model-evidence").is_visible()
        assert "Базовая постановка" in page.locator("#gea-model-preview").inner_text()
        page.locator("#gea-close").click()
        page.locator("#global-decision-productivity").fill("3")
        assert page.locator("#global-decision-export").is_disabled()
        assert page.locator("#global-decision-results tbody tr").count()==0
        assert page.locator("#global-decision-research tbody tr").count()==0
        assert page.locator("#gea-model-evidence").is_hidden()
        page.locator("#dyn-laborCap").fill("100001")
        assert page.locator("#global-labor-export").count()==0
        assert page.locator("#global-decision-run").count()==0
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        template=Path("labor-coefficients-template.csv").read_text(encoding="utf-8-sig")
        records=list(csv.reader(io.StringIO(template)))
        for row in records[1:]:
            row[4]=str(float(row[3])/1000*110)
            row[5]="Test fixture only: not official data"
        buf=io.StringIO();csv.writer(buf).writerows(records);payload=buf.getvalue().encode()
        file=page.locator("#dyn-calibration-file")
        file.set_input_files({"name":"coefficients.csv","mimeType":"text/csv","buffer":payload})
        page.wait_for_function("document.querySelector('#dyn-calibration-status').textContent.includes('Импортировано 19')")
        fields=page.locator("#dyn-controls tbody input[aria-label^='Человеко-лет']")
        assert all(abs(float(x.input_value())-110)<1e-8 for x in fields.all())
        assert page.locator("#dyn-calibration-multipliers tbody tr").count()==19
        file.set_input_files({"name":"invalid.csv","mimeType":"text/csv","buffer":payload.replace(b",2021,",b",2022,",1)})
        page.wait_for_function("document.querySelector('#dyn-calibration-status').textContent.includes('Файл не принят')")
        assert all(abs(float(x.input_value())-110)<1e-8 for x in fields.all())
        fields.first.fill("120")
        assert "привязка к файлу снята" in page.locator("#dyn-calibration-status").inner_text()
        page.goto("http://localhost:8765/labor.html",wait_until="load")
        page.wait_for_function("document.querySelector('#labor-status').textContent.includes('Наблюдений производительности:')")
        assert page.locator("#labor-broad tbody tr").count()>=1
        assert page.locator("#labor-regional tbody tr").count()>=1
        assert page.locator("#labor-decomp-start option").count()>1
        if page.locator("#labor-decomp-export").is_enabled():
            assert page.locator("#labor-decomp-table tbody tr").count()==3
            with page.expect_download() as labor_decomp:
                page.locator("#labor-decomp-export").click()
            with open(labor_decomp.value.path(),encoding="utf-8-sig",newline="") as f:
                labor_rows=list(csv.reader(f,delimiter=";"))
            assert len(labor_rows)==4 and len({len(r) for r in labor_rows})==1
        else:
            assert "Нет двух" in page.locator("#labor-decomp-status").inner_text()
        assert "Выборка:" in page.locator("#labor-gap-status").inner_text()
        page.locator("#labor-gap-query").fill("zzzz_no_region")
        assert page.locator("#labor-gap-export").is_disabled()
        page.locator("#labor-gap-query").fill("")
        if page.locator("#labor-gap-table tbody tr").count():
            with page.expect_download() as labor_gap:
                page.locator("#labor-gap-export").click()
            with open(labor_gap.value.path(),encoding="utf-8-sig",newline="") as f:
                gap_rows=list(csv.reader(f,delimiter=";"))
            assert len(gap_rows)>1 and len({len(r) for r in gap_rows})==1
        page.goto("http://localhost:8765/prices.html",wait_until="load")
        page.wait_for_function("document.querySelector('#pt-export') && !document.querySelector('#pt-export').disabled",timeout=45000)
        page.locator("#pt-importShock-0").fill("20")
        page.locator("#pt-passThrough-0").fill("50")
        assert page.locator("#pt-export").is_disabled()
        page.locator("#pt-run").click()
        assert "Индекс корзины" in page.locator("#pt-status").inner_text()
        assert page.locator("#pt-results tbody tr").count()==19
        with page.expect_download() as price_transmission:
            page.locator("#pt-export").click()
        assert price_transmission.value.suggested_filename=="sector-price-transmission.csv"
        page.locator("#pt-export-ai").click()
        assert page.locator("#gea-model-evidence").is_visible()
        assert "Отраслевой перенос затрат" in page.locator("#gea-model-preview").inner_text()
        assert "SHA-256" in page.locator("#gea-model-preview").inner_text()
        assert page.locator("#gea-model-output").inner_text()==""
        page.locator("#gea-close").click()
        assert "SHA-256" in price_transmission.value.path().read_text(encoding="utf-8-sig")
        page.locator("#pt-passThrough-0").fill("101")
        page.locator("#pt-run").click()
        assert "Расчёт недоступен" in page.locator("#pt-status").inner_text()
        assert page.locator("#pt-export").is_disabled()

        page.wait_for_function("document.querySelector('#price-status').textContent.includes('Баланс 2021 проверен')")
        assert page.locator("#price-results tbody tr").count()==19
        page.locator("#price-import").fill("0")
        assert all(row.locator("td").nth(1).inner_text()=="100" for row in page.locator("#price-results tbody tr").all())
        page.locator("#price-import").fill("25")
        with page.expect_download() as d:
            page.locator("#price-download").click()
        assert d.value.suggested_filename=="cost-price-scenario.csv"
        assert page.locator("#price-labor-download").count()==0
        assert page.locator("#kpe-production").count()==0
        assert "УСЛОВНЫЙ РАСЧЁТ" in d.value.path().read_text(encoding="utf-8-sig")
        page.goto("http://localhost:8765/technology.html",wait_until="load")
        page.wait_for_function("document.querySelector('#sub-export') && !document.querySelector('#sub-export').disabled",timeout=45000)
        page.locator("#sub-share-0").fill("10")
        page.locator("#sub-supplier-0").select_option("1")
        assert page.locator("#sub-export").is_disabled()
        page.locator("#sub-run").click()
        assert "Баланс пересчитан" in page.locator("#sub-status").inner_text()
        assert page.locator("#sub-results tbody tr").count()==19
        with page.expect_download() as substitution:
            page.locator("#sub-export").click()
        assert substitution.value.suggested_filename=="domestic-import-substitution.csv"
        page.locator("#sub-export-ai").click()
        assert page.locator("#gea-model-evidence").is_visible()
        assert "Замещение импортных промежуточных затрат" in page.locator("#gea-model-preview").inner_text()
        assert "SHA-256" in page.locator("#gea-model-preview").inner_text()
        assert page.locator("#gea-model-output").inner_text()==""
        page.locator("#gea-close").click()
        assert "SHA-256" in substitution.value.path().read_text(encoding="utf-8-sig")
        page.locator("#sub-share-0").fill("101")
        page.locator("#sub-run").click()
        assert page.locator("#sub-export").is_disabled()
        assert "Расчёт недоступен" in page.locator("#sub-status").inner_text()
        page.locator("#sub-share-0").fill("0")
        page.locator("#sub-run").click()

        page.wait_for_function("document.querySelector('#tech-status').textContent.includes('Параметры изменены')")
        page.locator("#tech-example").click()
        page.locator("#tech-run").click()
        page.wait_for_function("document.querySelector('#tech-status').textContent.includes('Рассчитано 19')")
        assert page.locator("#tech-detail tbody tr").count()==19
        assert page.locator("#tech-alloc tbody tr").count()==2
        assert page.locator("#tech-dual tbody tr").count()==21
        assert page.locator("#tech-frontier tbody tr").count()==6
        assert page.locator("#tech-frontier-chart svg").count()==1
        with page.expect_download() as d:
            page.locator("#tech-csv").click()
        assert d.value.suggested_filename=="technology-scenario.csv"
        page.locator("#tech-budget").fill("500")
        assert page.locator("#tech-csv").is_disabled()
        page.locator("#tech-axis").select_option("budget")
        page.locator("#tech-run").click()
        page.wait_for_function("document.querySelector('#tech-status').textContent.includes('Рассчитано 19')")
        assert page.locator("#tech-frontier tbody tr").count()==6

        page.goto("http://localhost:8765/planning-centre.html?task=unknown-task&model=balance",wait_until="load")
        page.wait_for_function("document.querySelector('#ma-task').value === 'unknown-task'",timeout=45000)
        page.locator("#ma-assumptions").fill("Условные допущения")
        assert page.locator("#ma-prepare").is_disabled() and page.locator("#ma-export").is_disabled()
        page.goto("http://localhost:8765/planning-centre.html?model=unknown-model",wait_until="load")
        page.wait_for_function("document.querySelector('#ma-model').value === 'unknown-model'",timeout=45000)
        page.locator("#ma-assumptions").fill("Условные допущения")
        assert page.locator("#ma-prepare").is_disabled() and page.locator("#ma-export").is_disabled()
        page.goto("http://localhost:8765/planning-centre.html",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#ma-model option').length === 7",timeout=45000)
        page.locator("#ma-model").select_option("balance")
        page.locator("#ma-assumptions").fill("Прирост конечного спроса на 10 млрд рублей в оценке 2021 года; группа определяется отдельно.")
        page.locator("#ma-prepare").click()
        page.wait_for_function("!document.querySelector('#ma-export').disabled",timeout=45000)
        assert "Постановка задачи готова" in page.locator("#ma-status").inner_text()
        with page.expect_download() as model_spec:
            page.locator("#ma-export").click()
        assert model_spec.value.suggested_filename=="model-research-specification.json"
        spec=json.loads(model_spec.value.path().read_text(encoding="utf-8"))
        assert spec["status"]=="draft_not_executed" and spec["model"]=="balance"
        assert len(spec["source_inputs"])==1 and len(spec["source_inputs"][0]["sha256"])==64
        assert page.locator("#ma-execute").is_enabled()
        page.locator("#mx-model").select_option("price")
        page.wait_for_function("!document.querySelector('#mx-run').disabled")
        page.locator("#mx-example").click()
        page.locator("#mx-run").click()
        assert page.locator("#mx-export").is_enabled()
        page.locator("#ma-execute").click()
        page.wait_for_function("document.querySelector('#mx-status').textContent.includes('Выбрана упрощённая модель')")
        assert page.locator("#mx-model").input_value()=="balance"
        assert page.locator("#mx-group").input_value()==""
        assert page.locator("#mx-amount").input_value()==""
        assert page.locator("#mx-export").is_disabled()
        assert page.locator("#mx-result tbody tr").count()==0
        page.locator("#ma-task").select_option("trade")
        assert page.locator("#ma-model option").count()==2
        assert page.locator("#ma-export").is_disabled()
        assert page.locator("#ma-assumptions").input_value()==""
        assert page.locator("#ma-execute").is_disabled()
        page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
        page.locator("#mx-run").click()
        assert "Проверьте поле: Группа" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-group").evaluate("e=>document.activeElement===e")
        page.locator("#mx-example").click()
        assert "условный учебный пример" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-group").input_value()=="0"
        assert page.locator("#mx-amount").input_value()=="10"
        assert page.locator("#mx-export").is_disabled()
        assert page.locator("#mx-result tbody tr").count()==0
        page.locator("#mx-run").click()
        assert "Расчёт выполнен" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-export-csv").is_enabled()
        page.locator("#mx-reset").click()
        assert page.locator("#mx-group").input_value()==""
        assert page.locator("#mx-amount").input_value()==""
        assert page.locator("#mx-export").is_disabled() and page.locator("#mx-export-csv").is_disabled()
        assert page.locator("#mx-result tbody tr").count()==0
        assert page.locator("#mx-export").is_disabled()
        page.locator("#mx-group").select_option("0")
        page.locator("#mx-amount").fill("10")
        page.locator("#mx-run").click()
        assert "Расчёт выполнен" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-result tbody tr").count()==19
        assert page.locator("#mx-result .mx-summary>div:visible").count()==4
        assert "Условный расчёт" in page.locator("#mx-result .mx-result-tag").inner_text()
        assert "sectors.json" in page.locator("#mx-result .mx-result-source").first.inner_text()
        assert page.locator("#mx-result .mx-result-table").get_attribute("tabindex")=="0"
        assert page.locator("#mx-result table caption").is_visible()
        assert page.locator("#mx-result .mx-summary").evaluate("e=>e.scrollWidth<=e.clientWidth+2")
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
        assert page.locator("#mx-export-csv").is_enabled()
        with page.expect_download() as model_table:
            page.locator("#mx-export-csv").click()
        assert model_table.value.suggested_filename=="executed-model-balance.csv"
        model_csv=model_table.value.path().read_text(encoding="utf-8-sig")
        snapshot=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
        assert "УСЛОВНЫЙ РАСЧЁТ" in model_csv and snapshot["data_fingerprint"] in model_csv
        assert snapshot["files"]["sectors.json"]["sha256"] in model_csv
        with page.expect_download() as executed:
            page.locator("#mx-export").click()
        result=json.loads(executed.value.path().read_text(encoding="utf-8"))
        assert result["kind"]=="executed_model" and result["model"]=="balance"
        assert result["parameters"]["amount"]==10 and len(result["source"]["sha256"])==64
        page.locator("#model-executor details").locator("summary").click()
        replay=page.locator("#mx-replay-file")
        replay.set_input_files({"name":"executed.json","mimeType":"application/json","buffer":json.dumps(result).encode()})
        page.wait_for_function("document.querySelector('#mx-replay-status').textContent.includes('Результат воспроизведён')",timeout=45000)
        assert page.locator("#mx-replay-apply").is_enabled()
        assert page.locator("#mx-replay-preview").is_visible()
        assert "Условные параметры" in page.locator("#mx-replay-preview").inner_text()
        assert "10" in page.locator("#mx-replay-preview dd").all_text_contents()
        page.locator("#mx-model").select_option("price")
        page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
        page.locator("#mx-replay-apply").click()
        page.wait_for_function("document.querySelector('#mx-status').textContent.includes('Проверенные условные параметры перенесены')")
        assert page.locator("#mx-model").input_value()=="balance"
        assert page.locator("#mx-amount").input_value()=="10"
        assert page.locator("#mx-group").input_value()==str(result["parameters"]["group"])
        assert page.locator("#mx-result tbody tr").count()==0
        assert page.locator("#mx-export").is_disabled() and page.locator("#mx-export-csv").is_disabled()
        page.locator("#mx-run").click()
        assert "Расчёт выполнен" in page.locator("#mx-status").inner_text()
        # Compare two actual executions, then reject a modified upload.
        page.locator("#mx-amount").fill("20")
        page.locator("#mx-run").click()
        with page.expect_download() as second_run:
            page.locator("#mx-export").click()
        second=json.loads(second_run.value.path().read_text(encoding="utf-8"))
        page.locator("#mx-comparison summary").click()
        upload_a=page.locator("#mx-compare-a")
        upload_b=page.locator("#mx-compare-b")
        upload_a.set_input_files({"name":"A.json","mimeType":"application/json","buffer":json.dumps(result).encode()})
        assert page.locator("#mx-compare-run").is_disabled()
        upload_b.set_input_files({"name":"B.json","mimeType":"application/json","buffer":json.dumps(second).encode()})
        page.locator("#mx-compare-run").click()
        page.wait_for_function("document.querySelector('#mx-compare-status').textContent.includes('Оба сценария воспроизведены')")
        assert page.locator("#mx-compare-result table").count()==3
        assert not page.locator("#mx-compare-detail").evaluate("e=>e.open")
        page.locator("#mx-compare-detail>summary").click()
        assert page.locator("#mx-compare-detail tbody tr:visible").count()==38
        assert page.locator("#mx-compare-detail tbody tr").first.locator("td").all_text_contents()[1:]==["Изменение спроса, млрд ₽","10","20","10"]
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
        assert page.locator("#mx-compare-result table").nth(1).locator("tbody tr").first.locator("td").all_text_contents()==["Изменение спроса, млрд ₽","10","20","10"]
        with page.expect_download() as compared:
            page.locator("#mx-compare-csv").click()
        assert compared.value.suggested_filename=="verified-scenario-comparison.csv"
        comparison_csv=compared.value.path().read_text(encoding="utf-8-sig")
        assert "УСЛОВНЫЕ СЦЕНАРИИ" in comparison_csv and snapshot["data_fingerprint"] in comparison_csv
        assert result["source"]["sha256"] in comparison_csv
        assert result["rows"][0][0] in comparison_csv and "Сопоставимость" in comparison_csv
        modified=json.loads(json.dumps(second));modified["summary"][0][1]+=100
        upload_b.set_input_files({"name":"bad.json","mimeType":"application/json","buffer":json.dumps(modified).encode()})
        assert page.locator("#mx-compare-csv").is_disabled()
        assert page.locator("#mx-compare-result table").count()==0
        page.locator("#mx-compare-run").click()
        page.wait_for_function("document.querySelector('#mx-compare-status').textContent.includes('результат не воспроизведён')")
        assert page.locator("#mx-compare-csv").is_disabled()
        assert page.locator("#mx-compare-result table").count()==0
        assert page.locator("#mx-amount").input_value()=="20"
        page.locator("#mx-amount").fill("10")
        page.locator("#mx-run").click()
        page.locator("#mx-comparison summary").click()
        changed=json.loads(json.dumps(result));changed["summary"][0][1]+=1
        replay.set_input_files({"name":"changed.json","mimeType":"application/json","buffer":json.dumps(changed).encode()})
        page.wait_for_function("document.querySelector('#mx-replay-status').textContent.includes('Результат не воспроизведён')",timeout=45000)
        assert page.locator("#mx-replay-apply").is_disabled()
        assert not page.locator("#mx-replay-preview").is_visible()
        changed["fingerprint"]="0"*64
        replay.set_input_files({"name":"other-snapshot.json","mimeType":"application/json","buffer":json.dumps(changed).encode()})
        page.wait_for_function("document.querySelector('#mx-replay-status').textContent.includes('Редакция данных отличается')",timeout=45000)
        assert page.locator("#mx-replay-apply").is_disabled()
        assert not page.locator("#mx-replay-preview").is_visible()
        assert page.locator("#mx-amount").input_value()=="10"

        page.locator("#mx-model").select_option("price")
        page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
        assert page.locator("#mx-export").is_disabled()
        page.locator("#mx-importShock").fill("10")
        page.locator("#mx-residualShock").fill("10")
        page.locator("#mx-passThrough").fill("100")
        page.locator("#mx-run").click()
        price_card=page.locator("#mx-result .mx-summary>div").filter(has=page.get_by_text("Индекс корзины",exact=True))
        assert price_card.count()==1
        assert price_card.locator("dd").inner_text()=="110"
        page.locator("#mx-passThrough").fill("101")
        assert page.locator("#mx-export").is_disabled() and page.locator("#mx-export-csv").is_disabled()
        page.locator("#mx-run").click()
        assert "Расчёт отклонён" in page.locator("#mx-status").inner_text()


        page.locator("#mx-model").select_option("resource")
        page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
        for key,value in {"budget":"10","importLimit":"100","spare":"10","maxDemand":"20"}.items():
            page.locator("#mx-"+key).fill(value)
        page.locator("#mx-run").click()
        assert "Расчёт выполнен" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-result tbody tr").count()==19
        with page.expect_download() as resource_download:
            page.locator("#mx-export").click()
        resource=json.loads(resource_download.value.path().read_text(encoding="utf-8"))
        assert resource["model"]=="resource" and resource["result"]["direct"]<=10+1e-6
        assert resource["result"]["imports"]<=100+1e-6 and resource["result"]["gap"]<=1e-5

        page.locator("#mx-model").select_option("capacity")
        page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
        page.locator("#mx-group").select_option("0")
        for key,value in {"amount":"10","spare":"100","budget":"5"}.items():
            page.locator("#mx-"+key).fill(value)
        page.locator("#mx-run").click()
        assert "Расчёт выполнен" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-result tbody tr").count()==19
        with page.expect_download() as capacity_download:
            page.locator("#mx-export").click()
        capacity=json.loads(capacity_download.value.path().read_text(encoding="utf-8"))
        assert capacity["model"]=="capacity"
        if capacity["result"]["feasible"]:
            assert capacity["result"]["realizedGross"]<=5000+1e-6

        page.locator("#mx-model").select_option("technology")
        page.wait_for_function("!document.querySelector('#mx-run').disabled",timeout=45000)
        for key,value in {"group":"0","supplier":"0","buyer":"0"}.items():
            page.locator("#mx-"+key).select_option(value)
        page.locator("#mx-amount").fill("10")
        page.locator("#mx-pct").fill("0")
        page.locator("#mx-run").click()
        assert "Расчёт выполнен" in page.locator("#mx-status").inner_text()
        assert page.locator("#mx-result tbody tr").count()==19
        with page.expect_download() as technology_download:
            page.locator("#mx-export").click()
        technology=json.loads(technology_download.value.path().read_text(encoding="utf-8"))
        assert technology["model"]=="technology"
        assert abs(technology["result"]["totalImpact"])<1e-7
        page.locator("#mx-pct").fill("101")
        assert page.locator("#mx-export").is_disabled()
        page.locator("#mx-run").click()
        assert "Расчёт отклонён" in page.locator("#mx-status").inner_text()


        page.goto("http://localhost:8765/forecast.html",wait_until="load")
        page.wait_for_function("document.querySelector('#fm-status').textContent!=='Загрузка…'",timeout=45000)
        multivariate=json.loads(Path("forecast.json").read_text(encoding="utf-8"))["multivariate"]
        if multivariate["results"]:
            assert not page.locator("#fm-export").is_disabled(),page.locator("#fm-status").inner_text()
            assert page.locator("#fm-folds tbody tr").count()==5
            assert page.locator("#fm-coefficients tbody tr").count()==4
            assert page.locator("#fm-result tbody tr").count()==2
            with page.expect_download() as multi_forecast:
                page.locator("#fm-export").click()
            assert multi_forecast.value.suggested_filename=="multivariate-gdp-forecast.csv"
            page.locator("#fm-export-ai").click()
            assert page.locator("#gea-model-evidence").is_visible()
            assert "Многофакторная оценка роста ВВП" in page.locator("#gea-model-preview").inner_text()
            assert "SHA-256" in page.locator("#gea-model-preview").inner_text()
            assert page.locator("#gea-model-output").inner_text()==""
            page.locator("#gea-close").click()
            assert "SHA-256" in multi_forecast.value.path().read_text(encoding="utf-8-sig")
        else:
            assert "Недостаточно совместных" in page.locator("#fm-status").inner_text()
            assert page.locator("#fm-export").is_disabled()

        page.wait_for_function("document.querySelector('#forecast-status').textContent.includes('Рассчитано')")
        assert page.locator("#forecast-methods tbody tr").count()==4
        assert page.locator("#forecast-holdout tbody tr").count()==5
        assert page.locator("#forecast-range-check tbody tr").count()==5
        assert page.locator("#forecast-board tbody tr").count()==12
        page.locator("#forecast-series").select_option("CPI_YOY")
        assert page.locator("#forecast-methods tbody tr").count()==5
        page.locator("#forecast-series").select_option("INDUSTRY_YOY")
        page.locator("#forecast-horizon").select_option("6")
        assert page.locator("#forecast-methods tbody tr").count()==5
        assert page.locator("#forecast-chart svg").count()>=1
        with page.expect_download() as d:
            page.locator("#forecast-export").click()
        assert d.value.suggested_filename=="forecast-selected.csv"
        page.locator("#forecast-board-period").select_option("monthly")
        assert page.locator("#forecast-board tbody tr").count()==5
        with page.expect_download() as d:
            page.locator("#forecast-board-export").click()
        assert d.value.suggested_filename=="forecast-overview.csv"
        page.goto("http://localhost:8765/capital.html",wait_until="load")
        page.wait_for_function("document.querySelector('#capital-status').textContent.includes('Разделов деятельности: 19')")
        assert page.locator("#capital-table tbody tr").count()==20
        assert page.locator("#capital-trend-chart tbody tr").count()==3
        assert page.locator("#capacity-trend-chart tbody tr").count()==3
        page.locator("#capital-trend").select_option("C")
        assert "54,4" in page.locator("#capital-trend-chart tbody tr").last.inner_text()
        page.locator("#capacity-trend").select_option("machine-tools")
        assert "40,5" in page.locator("#capacity-trend-chart tbody tr").last.inner_text()
        assert page.locator("#capacity-table tbody tr").count()==72
        assert page.locator("#cap-signal-table tbody tr").count()==72
        assert "71 из 72" in page.locator("#cap-signal-status").inner_text()
        page.locator("#cap-signal-filter").select_option("incomplete")
        assert page.locator("#cap-signal-table tbody tr").count()==1
        assert "Сгущённые" in page.locator("#cap-signal-table").inner_text()
        with page.expect_download() as cap_signal:
            page.locator("#cap-signal-export").click()
        with open(cap_signal.value.path(),encoding="utf-8-sig",newline="") as f:
            cap_signal_rows=list(csv.reader(f,delimiter=";"))
        assert len(cap_signal_rows)==4 and len({len(r) for r in cap_signal_rows})==1
        page.locator("#cap-signal-span").select_option("2")
        assert page.locator("#cap-signal-export").is_disabled()
        page.locator("#cap-signal-filter").select_option("")
        assert page.locator("#cap-signal-table tbody tr").count()==72
        assert page.locator("#capacity-distribution progress").count()==5
        page.locator("#capacity-sort").select_option("low")
        vals=page.locator("#capacity-table tbody tr td:nth-child(3)").all_text_contents()
        nums=[float(v.replace(",", ".")) for v in vals]
        assert nums==sorted(nums)
        page.locator("#capacity-trend").select_option("condensed")
        assert page.locator("#capacity-trend-chart svg").count()==0
        assert "изменилась формулировка" in page.locator("#capacity-trend-chart").inner_text()
        page.locator("#capacity-query").fill("тракторы")
        assert page.locator("#capacity-table tbody tr").count()==1
        assert page.locator("#capacity-table tbody tr").inner_text().find("42,3")>=0
        with page.expect_download() as cap:
            page.locator("#capacity-export").click()
        assert cap.value.suggested_filename=="capacity-selection.csv"
        page.locator("#capacity-query").fill("zzzz_no_such_product")
        assert page.locator("#capacity-export").is_disabled()
        assert page.locator("#capacity-distribution progress").count()==0
        page.locator("#capacity-query").fill("тракторы")
        page.locator("#capacity-year").select_option("2023")
        assert page.locator("#capacity-table tbody tr").inner_text().find("58,2")>=0
        page.goto("http://localhost:8765/automatic-signals.html",wait_until="load")
        automatic=json.loads(Path("automatic-signals.json").read_text(encoding="utf-8"))
        weekly=json.loads(Path("weekly-signals.json").read_text(encoding="utf-8"))
        assert automatic["builds"][0]["input_fingerprint"]==weekly["current_fingerprint"]
        assert page.locator("#automatic-signal-scope").count()==1
        assert sum(g["catalogue"] for g in automatic["builds"][0]["scope"].values())==len(json.loads(Path("data-registry.json").read_text())["rows"])
        assert sum(g["eligible"] for g in automatic["builds"][0]["scope"].values())==automatic["builds"][0]["scanned"]
        assert page.locator("#weekly-statistical-review").count()==1
        assert page.locator("details").filter(has_text="рядов ·").count()==len(automatic["builds"])
        assert page.locator('a[href="weekly-signals.json"]').count()>=1
        page.goto("http://localhost:8765/week.html",wait_until="load")
        assert page.locator("#weekly-statistical-review").count()==1
        page.goto("http://localhost:8765/data-registry.html",wait_until="load")
        page.wait_for_function("document.querySelector('#registry-status').textContent.includes('Найдено:')")
        assert page.locator("#registry-list article").count()==20
        page.locator("#registry-group").select_option("capital")
        page.locator("#registry-q").fill("износ")
        assert page.locator("#registry-list article").count()==20
        registry_card=page.locator("#registry-list article").first
        assert registry_card.locator(".registry-card-provenance").is_visible()
        assert "Тип значения не установлен" not in registry_card.locator(".registry-card-provenance").inner_text()
        source_details=registry_card.locator('details[data-registry-panel="source"]')
        assert not source_details.evaluate("(el)=>el.open")
        source_details.locator("summary").click()
        assert source_details.evaluate("(el)=>el.open")
        assert "Последняя попытка" in source_details.inner_text()
        source_details.locator("summary").click()
        page.locator('#registry-list article details[data-registry-panel="method"] summary').first.click()
        assert "Формула или способ получения" in page.locator('#registry-list article details[data-registry-panel="method"]').first.inner_text()
        page.locator("#registry-list article button").first.click()
        page.locator("#registry-selected").check()
        assert page.locator("#registry-list article").count()==1
        page.reload(wait_until="load")
        page.wait_for_function("document.querySelector('#registry-save-status').textContent.includes('Сохранено рядов: 1')")
        page.locator("#registry-selected").check()
        assert page.locator("#registry-list article").count()==1
        with page.expect_download() as d:
            page.locator("#registry-export-selected").click()
        assert d.value.suggested_filename=="data-registry-selection.csv"
        with page.expect_download() as d:
            page.locator("#registry-values").click()
        assert d.value.suggested_filename=="data-registry-observations.csv"
        content=d.value.path().read_text(encoding="utf-8-sig")
        assert "wear_pct" in content and "2024" in content and "Наблюдение" in content
        assert "method_formula" in content and "method_caution" in content
        assert "source_file_sha256" in content and "data_fingerprint" in content
        manifest=json.loads(Path("data-manifest.json").read_text())
        assert manifest["files"]["capital-data.json"]["sha256"] in content
        assert manifest["data_fingerprint"] in content
        # Same record count, different bytes: the browser must refuse the export.
        def corrupt(route):
            response=route.fetch()
            payload=response.json()
            payload["assets"][0]["stock_mrub"]+=1
            route.fulfill(response=response,json=payload)
        page.route("**/capital-data.json",corrupt)
        page.locator("#registry-values").click()
        page.wait_for_function("document.querySelector('#registry-values-status').textContent.includes('Контрольная сумма или размер не совпадают')")
        page.unroute("**/capital-data.json",corrupt)
        page.locator("#registry-clear").click()
        assert page.locator("#registry-list article").count()==0
        page.goto("http://localhost:8765/data-registry.html?id=wdi%3ASL.UEM.TOTL.ZS",wait_until="load")
        page.wait_for_function("document.querySelector('#registry-status').textContent.includes('Найдено: 1 из')")
        assert page.locator("#registry-list article").count()==1
        page.locator("#registry-list article button").first.click()
        page.locator("#registry-signal-run").click()
        page.wait_for_function("!document.querySelector('#registry-signal-export').disabled")
        assert page.locator("#registry-signal-results article").count()==1
        assert "Снимок" in page.locator("#registry-signal-status").inner_text()
        with page.expect_download() as evidence:
            page.locator("#registry-signal-report").click()
        assert evidence.value.suggested_filename=="economic-signal-evidence.json"
        evidence_json=json.loads(evidence.value.path().read_text(encoding="utf-8"))
        assert evidence_json["schema"]=="economic-signal-evidence-v1"
        assert evidence_json["snapshot"]["fingerprint"]==manifest["data_fingerprint"]
        assert evidence_json["signals"][0]["id"]=="wdi:SL.UEM.TOTL.ZS"
        assert evidence_json["coverage"]["selected"]==1 and evidence_json["limitations"]
        page.locator("#registry-signal-history summary").click()
        page.locator("#registry-history-save").click()
        assert "Сохранено проверок: 1" in page.locator("#registry-history-status").inner_text()
        page.locator("#registry-history-save").click()
        assert "Сохранено проверок: 1" in page.locator("#registry-history-status").inner_text()
        assert page.locator("#registry-history-compare").is_disabled()
        page.locator("#registry-signal-history summary").click()

        prepared=page.evaluate("(packet)=>DataRegistry.signalKnowledge(packet)",evidence_json)
        if prepared["cards"]:
            page.locator("#registry-signal-ai").click()
            assert page.locator("#gea-signal-evidence").is_visible()
            assert "1 из 1" in page.locator("#gea-signal-preview").inner_text()
            page.locator("#gea-close").click()
        else:
            page.locator("#registry-signal-ai").click()
            assert "Нет рассчитанных сигналов" in page.locator("#registry-signal-status").inner_text()
        # A controlled fixture exercises the preview even when the real archive has insufficient history.
        fixture={"cards":[{"id":"knowledge-1","title":"Тестовый статистический сигнал","description":"Период: 2025; годовая разность: 2; робастная оценка: 4","limit":"Не прогноз, не причинность.","href":"data-registry.html?id=wdi%3ASL.UEM.TOTL.ZS"}],"total":3,"eligible":1,"fingerprint":manifest["data_fingerprint"]}
        accepted=page.evaluate("(detail)=>!document.dispatchEvent(new CustomEvent('economic-signal-evidence',{detail,cancelable:true}))",fixture)
        assert accepted
        assert page.locator("#gea-signal-evidence").is_visible()
        assert "1 из 3" in page.locator("#gea-signal-preview").inner_text()
        assert "Тестовый статистический сигнал" in page.locator("#gea-signal-preview").inner_text()
        assert page.locator("#gea-signal-output").inner_text()==""
        page.locator("#gea-close").click()


        assert "Одновременные статистические сигналы" in page.locator("#registry-signal-clusters").inner_text()
        assert "Не включено в сравнение" in page.locator("#registry-signal-clusters").inner_text()
        assert "Отраслевые предупреждения" in page.locator("#registry-sector-signals").inner_text()
        assert "Отраслевой анализ недоступен" not in page.locator("#registry-sector-signals").inner_text()
        assert "Без точной отраслевой привязки" in page.locator("#registry-sector-signals").inner_text()
        assert page.locator("#registry-sector-export").is_disabled()

        if page.locator("#registry-cluster-export").is_enabled():
            with page.expect_download() as clusters:
                page.locator("#registry-cluster-export").click()
            assert clusters.value.suggested_filename=="statistical-signal-clusters.csv"
            cluster_content=clusters.value.path().read_text(encoding="utf-8-sig")
            assert "eligible" in cluster_content and manifest["data_fingerprint"] in cluster_content

        with page.expect_download() as signals:
            page.locator("#registry-signal-export").click()
        assert signals.value.suggested_filename=="statistical-signals.csv"
        signal_content=signals.value.path().read_text(encoding="utf-8-sig")
        assert "wdi:SL.UEM.TOTL.ZS" in signal_content and "source_sha256" in signal_content
        assert manifest["data_fingerprint"] in signal_content
        page.locator("#registry-clear").click()
        page.locator("#registry-signal-export").click()
        assert page.locator("#registry-signal-export").is_disabled()
        assert "Подборка изменилась" in page.locator("#registry-signal-status").inner_text()
        assert page.locator("#registry-signal-report").is_disabled()
        assert page.locator("#registry-signal-ai").is_disabled()
        page.goto("http://localhost:8765/data-registry.html?id=wdi%3ANV.AGR.TOTL.KD.ZG",wait_until="load")
        page.wait_for_function("document.querySelector('#registry-status').textContent.includes('Найдено: 1 из')")
        page.locator("#registry-list article button").first.click()
        page.locator("#registry-signal-run").click()
        page.wait_for_function("!document.querySelector('#registry-signal-export').disabled")
        assert "Сельское, лесное хозяйство и рыболовство" in page.locator("#registry-sector-signals").inner_text()
        if page.locator("#registry-sector-export").is_enabled():
            with page.expect_download() as sector_csv:
                page.locator("#registry-sector-export").click()
            assert sector_csv.value.suggested_filename=="sector-statistical-warnings.csv"
            sector_content=sector_csv.value.path().read_text(encoding="utf-8-sig")
            assert "agriculture" in sector_content and manifest["files"]["sector-passports.json"]["sha256"] in sector_content
        page.locator("#registry-signal-history summary").click()
        assert "Сохранено проверок: 1" in page.locator("#registry-history-status").inner_text()
        page.locator("#registry-history-save").click()
        assert "Сохранено проверок: 2" in page.locator("#registry-history-status").inner_text()
        page.locator("#registry-history-compare").click()
        assert "Добавлен в подборку" in page.locator("#registry-history-output").inner_text()
        assert "Не выбран в новом снимке" in page.locator("#registry-history-output").inner_text()
        page.locator("#registry-history-clear").click()
        assert "Сохранено проверок: 0" in page.locator("#registry-history-status").inner_text()
        page.locator("#registry-clear").click()
        historical=json.loads(Path("historical.json").read_text())
        debts=[s for s in historical["series"] if s["title"] in ("Кредиторская задолженность организаций: Всего","Кредиторская задолженность организаций: Просроченная") and s["source"].endswith("/data_11_socio_economic_102_v20260313.zip")]
        if len(debts)==2:
            page.goto("http://localhost:8765/historical.html#enterprise-diagnostics",wait_until="load")
            page.wait_for_function("document.querySelector('#ed-status').textContent.startsWith('Год:')",timeout=45000)
            assert page.locator("#ed-table tbody tr").count()>60
            assert page.locator("#ed-table tbody tr").filter(has_text="Сопоставимо").count()>0
            page.locator("#ed-region").select_option("москва")
            assert page.locator("#ed-trend-table tbody tr").count()>=20
            assert page.locator("#ed-trend svg").count()>=1
            with page.expect_download() as debt:
                page.locator("#ed-trend-export").click()
            assert debt.value.suggested_filename=="enterprise-debt-trend-payable.csv"
        page.goto("http://localhost:8765/company-atlas.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#company-source-status').textContent.startsWith('Проверка')",timeout=30000)
        assert page.locator("#company-source-table tbody tr").count()==2
        page.wait_for_function("!document.querySelector('#company-lookup-status').textContent.startsWith('Проверка')",timeout=30000)
        page.locator("#company-lookup-inn").fill("7707083894")
        page.locator("#company-lookup-submit").click()
        assert "корректный" in page.locator("#company-lookup-result").inner_text()
        page.wait_for_function("!document.querySelector('#company-rank-status').textContent.startsWith('Проверка')",timeout=30000)
        if page.locator("#company-rank-export").is_enabled():
            assert page.locator("#company-rank-table tbody tr").count()>0
            page.locator("#company-rank-kind").select_option("employment")
            with page.expect_download() as rankcsv:
                page.locator("#company-rank-export").click()
            assert rankcsv.value.suggested_filename.startswith("company-ranking-employment-")
        finance=json.loads(Path("sme-finance.json").read_text())
        if finance.get("status")=="diagnostic" and finance.get("paired_sums_version")==1:
            page.wait_for_function("!document.querySelector('#sme-pair-export').disabled",timeout=45000)
            page.locator("#sme-pair-metric").select_option("income_worker")
            assert page.locator("#sme-pair-table tbody tr").count()>0
            with page.expect_download() as pair_csv:
                page.locator("#sme-pair-export").click()
            with open(pair_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                pair_rows=list(csv.reader(f,delimiter=";"))
            assert len(pair_rows)>1 and len({len(r) for r in pair_rows})==1
        else:
            assert page.locator("#sme-pair-export").is_disabled()
        groups=json.loads(Path("group-passports.json").read_text())
        page.wait_for_function("document.querySelector('#group-observation-status').textContent.startsWith('Наблюдений:')",timeout=45000)
        obs_total=sum(len(m["observations"]) for g in groups["groups"] for m in g["metrics"])
        assert page.locator("#group-observation-table tbody tr").count()==min(40,obs_total)
        if obs_total>40:
            page.locator("#group-observation-more").click()
            assert page.locator("#group-observation-table tbody tr").count()==min(80,obs_total)
        page.locator("#group-observation-year").select_option("2025")
        page.locator("#group-observation-group").select_option("x5")
        expected_obs=sum(o["year"]==2025 for g in groups["groups"] if g["id"]=="x5" for m in g["metrics"] for o in m["observations"])
        assert page.locator("#group-observation-table tbody tr").count()==min(40,expected_obs)
        if expected_obs:
            with page.expect_download() as obs_csv:
                page.locator("#group-observation-export").click()
            with open(obs_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                obs_rows=list(csv.reader(f,delimiter=";"))
            assert len(obs_rows)==expected_obs+1 and len({len(r) for r in obs_rows})==1
        expected_pairs=sum(any(p["year"]==2024 for p in m["observations"]) and any(p["year"]==2025 for p in m["observations"]) for g in groups["groups"] if g["id"]=="x5" for m in g["metrics"])
        page.locator("#group-observation-paired").check()
        assert page.locator("#group-observation-table tbody tr").count()==min(40,expected_pairs)
        if expected_pairs:
            with page.expect_download() as pair_csv:
                page.locator("#group-observation-export").click()
            with open(pair_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                pair_rows=list(csv.reader(f,delimiter=";"))
            assert len(pair_rows)==expected_pairs+1 and len({len(r) for r in pair_rows})==1
            prior_col=pair_rows[0].index("Предыдущий год")
            assert all(r[prior_col]=="2024" for r in pair_rows[1:])
        page.locator("#group-observation-paired").uncheck()
        page.locator("#group-observation-query").fill("zzzz_no_observation")
        assert page.locator("#group-observation-export").is_disabled()
        page.locator("#group-observation-query").fill("")
        page.locator("#group-observation-group").select_option("")
        page.locator("#group-observation-year").select_option("")
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")

        page.wait_for_function("!document.querySelector('#group-coverage-export').disabled",timeout=45000)
        assert page.locator("#group-coverage-table tbody tr").count()==len(groups["groups"])
        assert page.locator("#group-cross-table tbody tr").count()==len(groups["groups"])
        assert page.locator("#group-coverage-summary .metric").count()==6
        with page.expect_download() as groups_csv:
            page.locator("#group-coverage-export").click()
        with open(groups_csv.value.path(),encoding="utf-8-sig",newline="") as f:
            coverage=list(csv.reader(f,delimiter=";"))
        assert len(coverage)==len(groups["groups"])+1
        assert len({len(r) for r in coverage})==1
        page.wait_for_function("!document.querySelector('#group-level-export').disabled",timeout=30000)
        page.locator("#group-level-metric").select_option("assets")
        assert page.locator("#group-level-table tbody tr").count()==len(groups["groups"])
        with page.expect_download() as level_csv:
            page.locator("#group-level-export").click()
        assert level_csv.value.suggested_filename.startswith("group-levels-assets-")
        with open(level_csv.value.path(),encoding="utf-8-sig",newline="") as f:
            level_rows=list(csv.reader(f,delimiter=";"))
        assert len(level_rows)==len(groups["groups"])+1 and len({len(r) for r in level_rows})==1
        page.locator("#group-cross-metric").select_option("equity_share")
        assert page.locator("#group-cross-table tbody tr").count()==len(groups["groups"])
        x5=next((g for g in groups["groups"] if g["id"]=="x5"),None)
        if x5 and any(m.get("source") for m in x5["metrics"]):
            page.locator("#group-pick").select_option("x5")
            metric=next(m for m in x5["metrics"] if m.get("source"))
            page.locator("#group-metric").select_option(metric["id"])
            assert page.locator("#group-chart a").get_attribute("href")==metric["source"]
            with page.expect_download() as x5csv:
                page.locator("#group-export").click()
            with open(x5csv.value.path(),encoding="utf-8-sig",newline="") as f:
                x5rows=list(csv.reader(f,delimiter=";"))
            source_col=x5rows[0].index("Источник")
            code_col=x5rows[0].index("Код")
            assert all(row[source_col]==metric["source"] for row in x5rows[1:] if row[code_col]==metric["id"])
        if any(g["id"]=="mmk" for g in groups["groups"]):
            page.locator("#group-pick").select_option("mmk")
            page.locator("#group-metric").select_option("profit")
            assert "14" in page.locator("#group-chart").inner_text()
            assert page.locator("#group-ratio-export").is_enabled()
            page.locator("#group-level-sector").select_option(label="Чёрная металлургия")
            page.locator("#group-level-metric").select_option("revenue")
            assert page.locator("#group-level-table tbody tr").count()==sum(g["sector"]=="Чёрная металлургия" for g in groups["groups"])
            page.locator("#group-level-sector").select_option("")
        if any(g["id"]=="nlmk" for g in groups["groups"]):
            page.locator("#group-pick").select_option("nlmk")
            assert "не полный комплект" in page.locator("#group-detail").inner_text()
            assert page.locator("#group-ratio-export").is_disabled()
        page.locator("#group-query").fill("zzzz_no_such_group")
        assert page.locator("#group-export").is_disabled()
        page.locator("#group-query").fill("")
        assert page.locator("#group-export").is_enabled()
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/banks.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#bank-source-status').textContent.startsWith('Проверка')",timeout=30000)
        assert page.locator("#bank-metrics .metric").count()==3
        if page.locator("#bank-export").is_enabled():
            assert page.locator("#bank-table tbody tr").count()>0
            page.locator("#bank-query").fill("zzzz_no_bank")
            assert page.locator("#bank-table tbody tr").count()==0
        page.wait_for_function("document.querySelectorAll('#bank-coverage-table tbody tr').length===3",timeout=45000)
        if page.locator("#bank-coverage-export").is_enabled():
            with page.expect_download() as bank_cov:
                page.locator("#bank-coverage-export").click()
            with open(bank_cov.value.path(),encoding="utf-8-sig",newline="") as f:
                coverage=list(csv.reader(f,delimiter=";"))
            assert len(coverage)==4 and len({len(r) for r in coverage})==1
        common=page.locator("#bank-common-distribution")
        assert common.count()==1
        cards=common.locator(".metric")
        assert cards.count() in (0,4)
        if page.locator("#bank-common-export").is_enabled():
            assert cards.count()==4
            with page.expect_download() as bank_common:
                page.locator("#bank-common-export").click()
            with open(bank_common.value.path(),encoding="utf-8-sig",newline="") as f:
                joint=list(csv.reader(f,delimiter=";"))
            assert len(joint)>1 and all(len(r)==11 for r in joint)
            assert joint[0][-2:]==["Версия данных","Выгружено UTC"]
            assert all(r[10] and (r[9]=="sha256:"+r[8] or (len(r[9])==40 and all(ch in "0123456789abcdef" for ch in r[9].lower()))) for r in joint[1:]), "Missing or invalid bank CSV dataset identity"
            assert len({r[0] for r in joint[1:]})==len(joint)-1
            counts=[0,0,0,0]
            for r in joint[1:]:
                assert all(v in ("0","1") for v in r[1:4])
                n=sum(map(int,r[1:4]))
                assert int(r[4])==n
                counts[n]+=1
                assert len(r[8])==64
            assert counts==[int(cards.nth(i).locator("b").inner_text().replace("\u00a0","").replace("\u202f","").replace(" ","")) for i in range(4)]
        elif cards.count()==4:
            assert all(cards.nth(i).locator("b").inner_text()=="0" for i in range(4))
        else:
            assert "Распределение недоступно" in common.inner_text()

        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.wait_for_function("document.querySelector('#bank-ratio-status').textContent.startsWith('Сопоставимых значений:')",timeout=45000)
        bank_balance=json.loads(Path("bank-balance.json").read_text())
        target=set(bank_balance["cohort"])
        expected=sum(r["registration_number"] in target for r in bank_balance["rows"])
        assert page.locator("#bank-ratio-table tbody tr").count()==expected
        page.locator("#bank-ratio-metric").select_option("retail_client")
        if expected:
            with page.expect_download() as ratios_csv:
                page.locator("#bank-ratio-export").click()
            with open(ratios_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                ratio_rows=list(csv.reader(f,delimiter=";"))
            assert len(ratio_rows)==expected+1 and len({len(r) for r in ratio_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.wait_for_function("document.querySelector('#bank-profit-ratio-status').textContent.startsWith('Сопоставимых отношений:')",timeout=45000)
        profit_data=json.loads(Path("bank-profit.json").read_text())
        profit_target=set(profit_data["cohort"])
        profit_expected=sum(r["registration_number"] in profit_target for r in profit_data["rows"])
        assert page.locator("#bank-profit-ratio-table tbody tr").count()==profit_expected
        page.locator("#bank-profit-ratio-metric").select_option("fee_cost")
        assert page.locator("#bank-profit-paired .metric").count()>=4
        if profit_expected:
            for selector in ("#bank-profit-ratio-export","#bank-profit-paired-export"):
                with page.expect_download() as profit_csv:
                    page.locator(selector).click()
                with open(profit_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                    profit_rows=list(csv.reader(f,delimiter=";"))
                assert len(profit_rows)==profit_expected+1 and len({len(r) for r in profit_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/facility-map.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#amur-ent-status').textContent.startsWith('Проверка')",timeout=30000)
        if page.locator("#amur-ent-export").is_enabled():
            assert page.locator("#amur-ent-table tbody tr").count()>=20
            assert page.locator("#amur-ent-metrics .metric").count()==3
            page.locator("#amur-ent-group").select_option("category")
            assert page.locator("#amur-ent-chart .rm-composition-row").count()>0
            page.locator("#amur-ent-query").fill("zzzz_no_such_company")
            assert page.locator("#amur-ent-table tbody tr").count()==0
            page.locator("#amur-ent-query").fill("")
        page.wait_for_function("!document.querySelector('#enterprise-source-status').textContent.startsWith('Загрузка')",timeout=30000)
        assert page.locator("#enterprise-source-status article").count()==2
        page.wait_for_function("!document.querySelector('#facility-status').textContent.startsWith('Загрузка')",timeout=30000)
        if page.locator("#facility-status").inner_text().startswith("Архивных записей:"):
            assert page.locator("#facility-map svg").count()==1
            assert page.locator("#facility-list article").count()>0
            page.locator("#facility-query").fill("zzzz_no_such_facility")
            assert page.locator("#facility-list article").count()==0
        page.wait_for_function("!document.querySelector('#sme-status').textContent.startsWith('Загрузка')",timeout=30000)
        if page.locator("#sme-status").inner_text().startswith("Срез:"):
            assert page.locator("#sme-map svg").count()==1
            page.locator("#sme-metric").select_option("workers")
            assert "Работники" in page.locator("#sme-map svg").text_content()
            page.locator("#sme-metric").select_option("ipShare")
            assert "Доля ИП" in page.locator("#sme-map svg").text_content()
            page.locator("#sme-map-section details summary").click()
            page.locator("#sme-query").fill("77")
            assert page.locator("#sme-table tbody tr").count()==1
            with page.expect_download() as sme_export:
                page.locator("#sme-selection-export").click()
            assert sme_export.value.suggested_filename.startswith("sme-selection-")
            page.locator("#sme-query").fill("no_such_region")
            assert page.locator("#sme-selection-export").is_disabled()
            assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/glossary.html",wait_until="load")
        assert page.locator("#glossary-list article").count()>=20
        page.locator("#glossary-query").fill("ВРП")
        assert page.locator("#glossary-list article:visible").count()>=1
        assert page.locator("#glossary-list article:visible").count()<20
        page.locator("#view-mode").select_option("professional")
        page.goto("http://localhost:8765/scenario.html",wait_until="load")
        assert page.locator("#view-mode").input_value()=="professional"
        assert page.locator(".section-more").evaluate("(e)=>e.open")
        assert page.locator(".page-guide[aria-label='Подсказка'] a[href='methodology.html#global-plan-method']").count()==1
        calculation_guide=page.locator(".page-guide[aria-label='Объяснение расчёта']")
        assert calculation_guide.count()==1
        calculation_guide.locator("summary").click()
        assert calculation_guide.locator("a[href='methodology.html#global-plan-method']").is_visible()
        assert "Условный пример" in calculation_guide.inner_text()
        calculation_guide.locator("summary").click()
        page.locator("#view-mode").select_option("analytical")
        assert page.locator("html").get_attribute("data-view")=="analytical"
        assert not page.locator(".section-more").evaluate("(e)=>e.open")
        page.goto("http://localhost:8765/index.html",wait_until="load")
        assert page.locator("#view-mode").input_value()=="analytical"
        assert page.locator("#iv-workspace-grid .section-more[open]").count()==5
        page.locator("#home-workspaces>summary").click()
        page.locator("#iv-workspace-query").fill("воспроизводимость")
        assert page.locator("#iv-workspace-grid article:visible").count()==1
        page.locator("#view-mode").select_option("simple")
        assert page.locator("#iv-workspace-grid article:visible .section-more[open]").count()==1
        page.locator("#iv-workspace-query").fill("")
        assert page.locator("#iv-workspace-grid .section-more[open]").count()==0
        page.goto("http://localhost:8765/iv-lab.html",wait_until="load")
        assert page.locator(".v-task-guide details").evaluate("e=>e.open")
        page.locator("#view-mode").select_option("professional")
        assert not page.locator(".v-task-guide details").evaluate("e=>e.open")
        page.locator(".v-task-guide summary").click()
        assert page.locator(".v-task-guide details").evaluate("e=>e.open")
        assert page.locator(".v-task-guide dt").count()==4
        page.locator("#view-mode").select_option("simple")
        page.goto("http://localhost:8765/search.html?q=инвестиции",wait_until="load")
        page.wait_for_function("document.querySelector('#site-search-status').textContent.startsWith('Найдено записей:')",timeout=30000)
        assert page.locator("#site-search-results section").count()==4
        assert "недоступных наборов" not in page.locator("#site-search-status").inner_text()
        page.locator("#site-search-scope").select_option("tools")
        page.wait_for_function("document.querySelector('#site-search-status').textContent.startsWith('Найдено записей:') && document.querySelectorAll('#site-search-results section').length===1")
        assert page.locator("#site-search-results article a").count()>0
        assert page.locator("#site-search-results section[data-search-group=tools]").get_attribute("aria-busy")=="false"
        more=page.locator("#site-search-results section button")
        if more.count() and more.is_visible():
            first_result=page.locator("#site-search-results article").first.element_handle()
            initial_count=page.locator("#site-search-results article").count()
            more.click()
            assert page.locator("#site-search-results article").count()>initial_count
            assert first_result.evaluate("(el)=>el.isConnected")
        # Real search index, not just synthetic unit fixtures: six representative tasks.
        from urllib.parse import urlparse
        tasks=[["Как изменилось производство?","industrial.html"],["Как сравнить регионы?","economic-map.html#geo-dashboard"],["Найти предприятие по ИНН","company-atlas.html"],["Как проверить данные Росстата?","iv-comparison.html"],["Что будет если увеличить выпуск?","iv-lab.html"],["Найти научную статью","papers.html"]]
        for query,expected in tasks:
            page.locator("#site-search-q").fill(query)
            page.locator("#site-search-form button[type=submit]").click()
            page.wait_for_function("document.querySelector('#site-search-status').textContent.startsWith('Найдено записей:')",timeout=30000)
            top=page.locator("#site-search-results article").first
            href=urlparse(top.locator("a").get_attribute("href"))
            actual=href.path.rsplit("/",1)[-1]+("#"+href.fragment if href.fragment else "")
            assert actual==expected,(query,actual,expected)
            assert top.locator(".v-search-match").count()==1
        page.locator("#site-search-q").fill("неизвестныйвопросxyz")
        page.locator("#site-search-form button[type=submit]").click()
        page.wait_for_function("document.querySelector('#site-search-status').textContent.startsWith('Найдено записей: 0')",timeout=30000)
        assert page.locator("#site-search-results article").count()==0
        assert "Нет подходящих инструментов" in page.locator("#site-search-results").inner_text()
        # Compare actual saved observations in a matched regional endpoint sample.
        page.goto("http://localhost:8765/historical.html",wait_until="load")
        page.wait_for_function("document.querySelector('#rd-status').textContent.startsWith('Территорий с данными')",timeout=45000)
        page.locator("#rd-span").evaluate("(el)=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}")
        page.locator("#rd-span").select_option("5")
        years=page.locator("#rd-year option").evaluate_all("(els)=>els.map(e=>e.value)")
        for year in years:
            page.locator("#rd-year").select_option(year)
            if page.locator("#rd-paired-csv").count():
                break
        assert page.locator("#rd-paired-csv").count()==1
        with page.expect_download() as paired:
            page.locator("#rd-paired-csv").click()
        assert paired.value.suggested_filename.startswith("regional-paired-")
        content=paired.value.path().read_text(encoding="utf-8-sig")
        dialect=csv.Sniffer().sniff(content[:4096],delimiters=";,")
        matched=list(csv.DictReader(io.StringIO(content),dialect=dialect))
        assert matched and len({r["Ключ территории"] for r in matched})==len(matched)

        assert "SHA-256" in page.locator("#rd-status").inner_text()
        manifest=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
        for r in matched:
            assert r["Отпечаток манифеста"]==manifest["data_fingerprint"]
            assert r["SHA-256 файла"]==manifest["files"][r["Файл наблюдений"]]["sha256"]

        for r in matched:
            assert int(r["Конечный год"])-int(r["Начальный год"])==4
            assert r["Источник в начале"] and r["Источник в конце"]
            start=float(r["Начальное значение"].replace(",","."))
            end=float(r["Конечное значение"].replace(",","."))
            delta=float(r["Разность"].replace(",","."))
            assert abs(end-start-delta)<=1e-8*max(1,abs(start),abs(end))
        page.goto("http://localhost:8765/economic-map.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#geo-status').textContent.startsWith('Загрузка')")
        if page.locator("#geo-series option").count():
            page.locator("#geo-theme").select_option("industry")
            page.wait_for_function("document.querySelector('#geo-status').textContent.startsWith('Год:')")
            assert page.locator("#geo-map svg").count()==1
            assert page.locator("#geo-coverage-current progress").count()==1
            theme_values=page.locator("#geo-theme option").evaluate_all("(options) => options.map(o => o.value)")
            assert set(("living","capital","ict","prices","foreign_trade")).issubset(theme_values)
            assert page.locator("#geo-coverage-list button").count()==len(set(theme_values)-{"all"})
            page.locator("#geo-coverage summary").click()
            assert page.locator("#geo-coverage-list button").first.is_visible()
            page.locator("#geo-coverage summary").click()
            page.locator("#geo-comparison summary").click()
            page.locator("#geo-compare-a").select_option("RU-MOW")
            page.locator("#geo-compare-b").select_option("RU-SPE")
            assert page.locator("#geo-compare-result tbody tr").count()==2
            with page.expect_download() as comparison:
                page.locator("#geo-compare-export").click()
            assert comparison.value.suggested_filename.startswith("regional-comparison-")
            page.locator("#geo-comparison summary").click()
            page.locator("#geo-dashboard > summary").click()
            page.wait_for_function("document.querySelector('#gd-status').textContent.startsWith('Год:')",timeout=45000)
            assert page.locator("#gd-table tbody tr").count()>70
            page.locator("#gd-signals summary").click()
            page.wait_for_function("document.querySelectorAll('#gd-sig-table tbody tr').length>70",timeout=30000)
            page.wait_for_function("document.querySelectorAll('#gd-sig-map path[data-signal-category]').length>70",timeout=30000)
            assert page.locator("#gd-sig-map path[data-signal-category=unmatched]").count()>0
            with page.expect_download() as signalmap:
                page.locator("#gd-sig-map-export").click()
            assert signalmap.value.suggested_filename.endswith(".svg")
            page.locator("#gd-sig-query").fill("RU-MOW")
            assert page.locator("#gd-sig-table tbody tr").count()==1
            with page.expect_download() as regional_signal:
                page.locator("#gd-sig-csv").click()
            assert regional_signal.value.suggested_filename.startswith("regional-change-signals-")
            page.locator("#gd-sig-query").fill("")
            page.locator("#gd-signals summary").click()
            page.locator("#gd-query").fill("RU-MOW")
            assert page.locator("#gd-table tbody tr").count()==1
            page.locator("#gd-query").fill("")
            page.locator("#gd-sort").select_option("0")
            page.locator("#gd-view").select_option("rank")
            page.locator("#gd-view").select_option("percentile")
            assert page.locator("#gd-table td[data-gd-band]").count()>0
            page.locator("#gd-heat").uncheck()
            assert page.locator("#gd-table td[data-gd-band]").count()==0
            page.locator("#gd-heat").check()
            page.locator("#gd-pair-a").select_option("3")
            page.locator("#gd-pair-b").select_option("5")
            if page.locator("#gd-pair-export").is_enabled():
                assert page.locator("#gd-pair-chart svg").count()==1
                with page.expect_download() as pair:
                    page.locator("#gd-pair-export").click()
                assert pair.value.suggested_filename.startswith("regional-pairs-")
            with page.expect_download() as wide:
                page.locator("#gd-wide-export").click()
            assert wide.value.suggested_filename.startswith("regional-multivariate-matrix-")
            page.locator("#gd-mode").select_option("selected")
            assert page.locator("#gd-table tbody tr").count()==8
            page.locator("#gd-scope").check()
            assert "общая выборка" in page.locator("#gd-status").inner_text()
            with page.expect_download() as gd:
                page.locator("#gd-export").click()
            assert gd.value.suggested_filename.startswith("regional-multivariate-")
            page.locator("#geo-dashboard > summary").click()
            page.locator("#geo-scale").select_option("growth")
            page.locator("#geo-markers").select_option("top")
            assert page.locator("#geo-map g[role=button]").count()>0
            assert page.locator("#geo-map g[role=button]").count()<=8
            page.locator("#geo-scale").select_option("quantile")
            page.locator("#geo-palette").select_option("contrast")
            assert page.locator("#geo-map svg").count()==1
            page.locator("#geo-region").select_option("RU-MOW")
            from urllib.parse import urlparse,parse_qs
            y=page.locator("#geo-year").input_value()
            transfer=page.locator("#geo-detail a").filter(has_text="Отраслевая структура отгрузки региона")
            q=parse_qs(urlparse(transfer.get_attribute("href")).query)
            assert q["rm-region"]==["RU-MOW"] and q["rm-year"]==[y] and q["v-context-year"]==[y]
            history=page.locator("#geo-detail a").filter(has_text="Открыть динамику территории")
            if history.count():
                q=parse_qs(urlparse(history.get_attribute("href")).query)
                assert q["hist-rank-year"]==[y] and q["hist-to"]==[y] and q["v-context-region"]==["RU-MOW"]
            page.wait_for_function("document.querySelector('.geo-brief [role=status]').textContent.startsWith('Доступно')",timeout=30000)
            assert page.locator(".geo-brief-item").count()==10
            assert page.locator(".geo-brief-item .geo-trend").count()>0
            assert page.locator(".geo-brief-item a").count()>0
            page.wait_for_function("!document.querySelector('.geo-business p').textContent.startsWith('Проверка')")
            sme=json.loads(Path("sme-regions.json").read_text())
            if any(r["code"]=="77" for r in sme["rows"]):
                assert page.locator(".geo-business dd").count()==4
            page.locator("#geo-detail .geo-profile summary").click()
            page.wait_for_function("document.querySelector('#geo-detail .geo-profile [role=status]').textContent.startsWith('Доступно:')",timeout=30000)
            assert page.locator("#geo-detail .geo-profile-observations tbody tr").count()==43
            assert page.locator("#geo-detail .geo-profile select option").count()==13
            assert "ошибок загрузки" not in page.locator("#geo-detail .geo-profile [role=status]").inner_text()
            with page.expect_download() as profile:
                page.get_by_role("button",name="Скачать досье CSV",exact=True).click()
            assert profile.value.suggested_filename.startswith("regional-profile-")
            with open(profile.value.path(),encoding="utf-8-sig",newline="") as f:
                profile_rows=list(csv.reader(f,delimiter=";"))
            assert len(profile_rows)==44
            assert len({len(r) for r in profile_rows})==1
            assert "SHA-256 JSON" in profile_rows[0]
            page.locator("#geo-detail .geo-profile select").select_option("Инвестиции и фонды")
            assert page.locator("#geo-detail .geo-profile-observations tbody tr").count()==4
            page.locator("#geo-detail .geo-profile input[type=checkbox]").check()
            assert page.locator("#geo-detail .geo-profile-observations tbody tr").count()<=4
            with page.expect_download() as filtered:
                page.get_by_role("button",name="Скачать досье CSV",exact=True).click()
            with open(filtered.value.path(),encoding="utf-8-sig",newline="") as f:
                filtered_rows=list(csv.reader(f,delimiter=";"))
            assert all(r[3]=="Инвестиции и фонды" for r in filtered_rows[1:])
            assert len(filtered_rows)==page.locator("#geo-detail .geo-profile-observations tbody tr").count()+1
            assert page.locator("#geo-detail .geo-derived tbody tr").count()==4
            with page.expect_download() as calculated:
                page.get_by_role("button",name="Скачать расчётные показатели CSV",exact=True).click()
            with open(calculated.value.path(),encoding="utf-8-sig",newline="") as f:
                calc_rows=list(csv.reader(f,delimiter=";"))
            assert len(calc_rows)==5
            assert len({len(r) for r in calc_rows})==1
            assert "Первый SHA-256 JSON" in calc_rows[0]
            page.locator("#geo-theme").select_option("agriculture")
            page.wait_for_function("document.querySelector('#geo-status').textContent.startsWith('Год:') || document.querySelector('#geo-status').textContent.includes('нет загруженных рядов')")
        page.goto("http://localhost:8765/district-map.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#district-status').textContent.startsWith('Загрузка')",timeout=45000)
        if page.locator("#district-status").inner_text().startswith("2017 год"):
            assert page.locator("#district-map svg path").count()==2327
        # An offline build is not an archived deployment. Exercise its explicit
        # failure state, then supply a test-only publication revision over HTTP.
        page.route("**/version.txt",lambda route:route.fulfill(status=404,body=""))
        page.goto("http://localhost:8765/news-map.html",wait_until="load")
        page.wait_for_function("document.querySelector('#news-geo-status').textContent.includes('Версия сайта недоступна')",timeout=30000)
        assert page.locator("#news-geo-map svg").count()==0
        assert page.locator("#news-geo-export").is_disabled()
        page.unroute("**/version.txt")
        fixture_revision="a"*40
        page.route("**/version.txt",lambda route:route.fulfill(status=200,content_type="text/plain",body=fixture_revision))
        page.reload(wait_until="load")
        page.wait_for_function("!document.querySelector('#news-geo-status').textContent.startsWith('Загрузка')",timeout=30000)
        assert page.locator("#news-geo-status").inner_text().startswith("Период до"), page.locator("#news-geo-status").inner_text()
        assert page.locator("#news-geo-map svg").count()==1
        assert "Сборка архива:" in page.locator("#news-geo-freshness").inner_text()
        page.locator("#news-geo-update").click()
        page.wait_for_function("document.querySelector('#news-geo-freshness').textContent.includes('новых сборок нет')")
        assert page.locator("#news-geo-map svg").count()==1
        page.route("**/data-manifest.json",lambda route:route.abort())
        page.locator("#news-geo-update").click()
        page.wait_for_function("document.querySelector('#news-geo-freshness').textContent.includes('сохранена предыдущая версия')")
        assert page.locator("#news-geo-map svg").count()==1
        page.unroute("**/data-manifest.json")
        page.locator("#news-geo-map .map-controls button").nth(1).click()
        assert "150%" in page.locator("#news-geo-map .map-controls").inner_text()
        viewport=page.locator("#news-geo-map .map-viewport")
        viewport.focus()
        viewport.press("+")
        assert "200%" in page.locator("#news-geo-map .map-controls").inner_text()
        viewport.press("-")
        assert "150%" in page.locator("#news-geo-map .map-controls").inner_text()

        page.locator("#news-geo-map .map-controls button").nth(2).click()
        assert "100%" in page.locator("#news-geo-map .map-controls").inner_text()
        page.locator("#news-geo-days").select_option("1")
        assert "1 дней" in page.locator("#news-geo-map svg").text_content()
        page.locator("#news-geo-rule").select_option("region")
        assert "только города: 0" in page.locator("#news-geo-status").inner_text()
        page.locator("#news-geo-rule").select_option("all")
        page.locator("#news-geo-days").select_option("90")
        if page.locator("#news-geo-region option").count()>1:
            page.locator("#news-geo-region").select_option(index=1)
            assert page.locator("#news-geo-list article a[href^='http']").count()>0
        # Keep the same test-only publication identity for the embedded map.
        page.goto("http://localhost:8765/monitoring.html",wait_until="load")
        page.wait_for_function("document.querySelector('#news-geo-map svg')!==null",timeout=30000)
        assert page.locator("#news-geo-map svg").count()==1
        assert page.locator("#hub-tools").is_visible()
        assert page.locator("#primary-navigation a[href='monitoring.html']").count()==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.unroute("**/version.txt")
        page.goto("http://localhost:8765/method-passports.html",wait_until="load")
        methods=json.loads(Path("method-passports.json").read_text())
        assert len(methods)>=33
        assert page.locator("main .portal-grid article").count()==len(methods)
        assert page.locator("main .portal-grid a[href=\"methodology.html#metallurgy-output-method\"]").count()==1
        for route,title in (("data-infrastructure.html","Инфраструктура экономических данных"),("normalized-data.html","Единый формат наблюдений"),("source-journal.html","Журнал загрузок и редакций"),("source-pipeline.html","Реестр загрузчиков и карантин")):
            page.goto("http://localhost:8765/"+route,wait_until="load")
            assert page.locator("h1").inner_text()==title
            assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
            assert page.locator("main table").count()>=1
        page.goto("http://localhost:8765/reproducibility.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#repro-verify').disabled",timeout=30000)
        page.locator("#repro-file").select_option("federal-budget.csv")
        page.locator("#repro-verify").click()
        page.wait_for_function("document.querySelector('#repro-result').textContent.includes('Совпадает: federal-budget.csv')",timeout=30000)
        page.wait_for_function("document.querySelector('#repro-status').textContent.includes('отпечаток проверен')")
        page.locator("#repro-verify").click()
        page.wait_for_function("document.querySelector('#repro-result').textContent.includes('Совпадает:')")
        page.goto("http://localhost:8765/index-builder.html?id=wdi%3ANY.GDP.MKTP.KD",wait_until="load")
        page.wait_for_function("!document.querySelector('#builder-run').disabled")
        page.locator("#builder-run").click()
        assert "Подтвердите" in page.locator("#builder-status").inner_text()
        page.locator("#builder-confirm").check()
        page.locator("#builder-method").select_option("base")
        page.locator("#builder-run").click()
        assert "Рассчитано" in page.locator("#builder-status").inner_text()
        with page.expect_download() as d:
            page.locator("#builder-json").click()
        report=json.loads(d.value.path().read_text())
        assert report["method"]=="base" and report["data_fingerprint"]==manifest["data_fingerprint"]
        assert any(x["period"]==report["parameters"]["base"] and x["value"]==100 for x in report["rows"])
        full_rows=report["rows"]
        assert len(full_rows)>2
        start,end=full_rows[1]["period"],full_rows[-2]["period"]
        page.locator("#builder-start").select_option(start)
        page.locator("#builder-end").select_option(end)
        assert page.locator("#builder-json").is_disabled()
        page.locator("#builder-run").click()
        with page.expect_download() as d:
            page.locator("#builder-json").click()
        sliced=json.loads(d.value.path().read_text())
        assert sliced["rows"]==full_rows[1:-1]
        assert sliced["output_interval"]=={"start":start,"end":end,"reference_policy":"full_observed_calendar"}
        assert page.locator("#builder-table tbody tr").count()==len(full_rows)-2
        page.locator("#builder-start").select_option(full_rows[-1]["period"])
        page.locator("#builder-run").click()
        assert "границы периода" in page.locator("#builder-status").inner_text()
        assert page.locator("#builder-json").is_disabled()
        page.locator("#builder-all-periods").click()
        assert page.locator("#builder-start").input_value()==full_rows[0]["period"]
        assert page.locator("#builder-end").input_value()==full_rows[-1]["period"]
        page.locator("#builder-method").select_option("mean")
        assert page.locator("#builder-json").is_disabled()
        assert page.locator("#composite-form").count()==0
        assert "отключён" in page.locator("#composite").inner_text()
        page.goto("http://localhost:8765/report-builder.html",wait_until="load")
        page.wait_for_function("document.querySelector('#report-count').textContent.includes('Найдено')")
        page.locator("#report-query").fill("NY.GDP.MKTP.KD")
        page.locator("#report-series").select_option("wdi:NY.GDP.MKTP.KD")
        page.locator("#report-add").click()
        page.locator("#report-confirm").check()
        page.locator("#report-run").click()
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Доклад сформирован')")
        assert page.locator("#report-preview .report-series").count()==1
        assert page.locator("#report-preview .report-series tbody tr").count()==5
        assert page.locator("#report-coverage tbody tr").count()==1
        assert page.locator("#report-preview svg").count()==1
        assert "Происхождение / тип значения" in page.locator("#report-preview .report-series").inner_text()
        with page.expect_download() as observations_csv:
            page.locator("#report-csv").click()
        with open(observations_csv.value.path(),encoding="utf-8-sig",newline="") as f:
            report_observations=list(csv.DictReader(f,delimiter=";"))
        assert len(report_observations)==5
        assert all("Источник наблюдения" in row and "Тип значения" in row for row in report_observations)
        assert all(not row["Источник наблюдения"] for row in report_observations if row["Состояние наблюдения"]=="Нет наблюдения")
        with page.expect_download() as d:
            page.locator("#report-json").click()
        report=json.loads(d.value.path().read_text())
        assert report["series"][0]["summary"]["expected"]==5
        assert report["series"][0]["summary"]["rows"][0]["change"] is None
        assert report["data_fingerprint"]==manifest["data_fingerprint"]
        with page.expect_download() as d:
            page.locator("#report-html").click()
        html=d.value.path().read_text()
        assert "<svg" in html and "<script" not in html and "SHA-256" in html
        page.locator("#report-drafts>summary").click()
        with page.expect_download() as settings_download:
            page.locator("#report-draft-save").click()
        settings=json.loads(settings_download.value.path().read_text(encoding="utf-8"))
        assert settings["kind"]=="report_settings" and settings["ids"]==["wdi:NY.GDP.MKTP.KD"]
        assert settings["data_fingerprint"]==manifest["data_fingerprint"]
        assert "series" not in settings and "confirmed" not in settings
        page.locator("#report-end").fill("2023")
        assert page.locator("#report-json").is_disabled()
        page.locator("#report-title").fill("Изменённый заголовок")
        bad_settings={**settings,"data_fingerprint":"0"*64}
        draft_file=page.locator("#report-draft-file")
        draft_file.set_input_files({"name":"other-snapshot.json","mimeType":"application/json","buffer":json.dumps(bad_settings).encode()})
        page.wait_for_function("document.querySelector('#report-draft-status').textContent.includes('Редакция данных отличается')")
        assert page.locator("#report-end").input_value()=="2023"
        assert page.locator("#report-title").input_value()=="Изменённый заголовок"
        draft_file.set_input_files({"name":"settings.json","mimeType":"application/json","buffer":json.dumps(settings).encode()})
        page.wait_for_function("document.querySelector('#report-draft-status').textContent.includes('Настройки восстановлены')")
        assert page.locator("#report-end").input_value()==settings["end"]
        assert page.locator("#report-title").input_value()==settings["title"]
        assert not page.locator("#report-confirm").is_checked()
        assert page.locator("#report-preview .report-series").count()==0
        assert page.locator("#report-json").is_disabled()
        page.locator("#report-confirm").check()
        page.locator("#report-run").click()
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Доклад сформирован')")
        assert page.locator("#report-preview .report-series tbody tr").count()==5
        assert page.locator("#report-json").is_enabled()
        page.locator("#report-end").fill("2023")
        assert page.locator("#report-json").is_disabled()
        page.goto("http://localhost:8765/finance.html",wait_until="load")
        page.wait_for_function("document.querySelector('#finance-status').textContent.includes('Видов деятельности')")
        assert page.locator("#finance-table tbody tr").count()==61
        assert page.locator("#finance-chart svg").count()==1
        assert "Проверка списка файлов ФНС" in page.locator("#finance-source-check").inner_text()
        page.locator("#finance-query").fill("Добыча угля")
        assert page.locator("#finance-table tbody tr").count()==1
        assert "Отр" in page.locator("#finance-table tbody tr").inner_text()
        page.locator("#finance-year").select_option("2024")
        assert "4,8" in page.locator("#finance-table tbody tr").inner_text()
        page.goto("http://localhost:8765/financial-state.html",wait_until="load")
        page.wait_for_function("document.querySelector('#state-status').textContent.includes('Выборочных строк')")
        assert page.locator("#debt-table tbody tr").count()==8
        assert page.locator("#debt-ratios tbody tr").count()==4
        assert page.locator("#results-table tbody tr").count()==14
        page.locator("#results-query").fill("Добыча угля")
        assert page.locator("#results-table tbody tr").count()==1
        assert "178,6" in page.locator("#results-table tbody tr").inner_text()
        page.goto("http://localhost:8765/data-registry.html?id=debt%3Apayable",wait_until="load")
        page.wait_for_function("document.querySelector('#registry-status').textContent.includes('Найдено: 1 из')")
        assert page.locator("#registry-list article").count()==1
        assert "Кредиторская" in page.locator("#registry-list article").inner_text()
        # Explicit cross-section transfer: verified identifiers, not a local storage dependency.
        page.goto("http://localhost:8765/data-registry.html?id=wdi%3ANY.GDP.MKTP.KD",wait_until="load")
        page.wait_for_function("document.querySelector('#registry-status').textContent.includes('Найдено: 1 из')")
        row_link=page.locator("#registry-list article").get_by_role("link",name="Подготовить доклад",exact=True)
        assert row_link.is_visible()
        assert manifest["data_fingerprint"] in row_link.get_attribute("href")
        row_link.click()
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Передано рядов из каталога: 1')")
        assert page.locator("#report-selection button").count()==1
        assert not page.locator("#report-confirm").is_checked()
        assert page.locator("#report-json").is_disabled()
        assert page.locator("#report-preview .report-series").count()==0
        # A saved collection of two real indicators is transferred together.
        page.goto("http://localhost:8765/data-registry.html?id=wdi%3ANY.GDP.MKTP.KD",wait_until="load")
        page.evaluate("localStorage.setItem('economic-registry-selection-v1',JSON.stringify(['wdi:NY.GDP.MKTP.KD','wdi:NY.GDP.MKTP.KD.ZG']))")
        page.reload(wait_until="load")
        page.wait_for_function("document.querySelector('#registry-report-link') && !document.querySelector('#registry-report-link').hidden")
        selected_link=page.locator("#registry-report-link")
        assert "series=wdi%3ANY.GDP.MKTP.KD" in selected_link.get_attribute("href")
        selected_link.click()
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Передано рядов из каталога: 2')")
        assert page.locator("#report-selection button").count()==2
        assert not page.locator("#report-confirm").is_checked()
        assert page.locator("#report-json").is_disabled()
        page.goto("http://localhost:8765/report-builder.html?series=wdi%3ANY.GDP.MKTP.KD&fingerprint="+"0"*64,wait_until="load")
        page.wait_for_function("document.querySelector('#report-status').textContent.includes('Редакция данных отличается')")
        assert page.locator("#report-selection button").count()==0
        assert page.locator("#report-run").is_disabled()
        page.evaluate("localStorage.removeItem('economic-registry-selection-v1')")
        page.goto("http://localhost:8765/cost-structure.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#cost-run').disabled")
        assert page.locator("#cost-table tbody tr").count()==16
        assert page.locator("#cost-chart svg").count()==1
        page.locator("#cost-shocks input").first.fill("10")
        page.locator("#cost-run").click()
        assert "107,52" in page.locator("#cost-result").inner_text()
        with page.expect_download() as d:
            page.locator("#cost-export").click()
        assert d.value.suggested_filename=="cost-scenario.csv"
        page.locator("#cost-mode").select_option("detailed")
        assert page.locator("#cost-export").is_disabled()
        assert page.locator("#cost-shocks input").count()==8
        page.locator("#cost-shocks input").nth(1).fill("10")
        page.locator("#cost-run").click()
        assert "100,16" in page.locator("#cost-result").inner_text()
        page.locator("#cost-year").select_option("2023")
        assert page.locator("#cost-export").is_disabled()
        page.goto("http://localhost:8765/food-balance.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#fbs-run').disabled")
        page.locator("#fbs-run").click()
        assert "сальдо: 0" in page.locator("#fbs-result").inner_text()
        with page.expect_download() as d:
            page.locator("#fbs-export").click()
        assert d.value.suggested_filename=="food-scenario.csv"
        page.goto("http://localhost:8765/industrial.html#energy-output",wait_until="load")
        page.wait_for_function("document.querySelector(\'#energy-status\').textContent!==\'Загрузка…\'")
        assert "Набор не подтверждён" not in page.locator("#energy-status").inner_text()
        if page.locator("#energy-period option").count():
            assert page.locator("#energy-table tbody tr").count()>0
            with page.expect_download() as energy:
                page.locator("#energy-export").click()
            assert energy.value.suggested_filename.startswith("energy-output-")
        page.wait_for_function("document.querySelector('#electricity-status').textContent!=='Загрузка…'")
        energy_data=json.loads(Path("electricity-balance.json").read_text())
        assert "Набор не подтверждён" not in page.locator("#electricity-status").inner_text()
        if energy_data["rows"]:
            assert page.locator("#electricity-table tbody tr").count()>0
            assert page.locator("#electricity-charts svg").count()>0
        if any(any(k in r["values"] for k in energy_data["fuels"]) for r in energy_data["rows"]):
            assert page.locator("#fuel-table tbody tr").count()>0
            assert page.locator("#fuel-charts svg").count()==1
        page.wait_for_function("document.querySelector('#metal-status').textContent!=='Загрузка…'")
        assert "Набор не подтверждён" not in page.locator("#metal-status").inner_text()
        if page.locator("#metal-period option").count():
            assert page.locator("#metal-table tbody tr").count()>0
            with page.expect_download() as metal:
                page.locator("#metal-export").click()
            assert metal.value.suggested_filename.startswith("metal-output-")
        page.goto("http://localhost:8765/atlas.html#balance-matrix",wait_until="load")
        page.wait_for_function("document.querySelectorAll('#bm-network path[data-bm-edge]').length>0",timeout=30000)
        assert page.locator("#bm-network path[data-bm-edge]").count()==20
        page.locator("#bm-network-limit").select_option("10")
        assert page.locator("#bm-network path[data-bm-edge]").count()==10
        with page.expect_download() as network:
            page.locator("#bm-network-export").click()
        assert network.value.suggested_filename=="domestic-intermediate-network-2021.csv"
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.wait_for_function("document.querySelector('#bm-status').textContent.startsWith('19 × 19')",timeout=30000)
        page.wait_for_function("!document.querySelector('#al-export').disabled",timeout=30000)
        assert page.locator("#al-results tbody tr").count()==19
        assert "мультипликатор выпуска" in page.locator("#al-status").inner_text()
        page.locator("#al-amount").fill("0")
        assert "мультипликатор выпуска: —" in page.locator("#al-status").inner_text()
        page.locator("#al-amount").fill("100")
        page.locator("#al-group").select_option("1")
        with page.expect_download() as aggregate:
            page.locator("#al-export").click()
        assert aggregate.value.suggested_filename=="aggregate-leontief.csv"
        assert manifest["data_fingerprint"] in aggregate.value.path().read_text(encoding="utf-8-sig")
        page.locator("#al-multi-0").fill("100")
        page.locator("#al-multi-1").fill("-25")
        page.locator("#al-tech-pct").fill("-5")
        page.locator("#al-multi-run").click()
        assert page.locator("#al-multi-results tbody tr").count()==19
        assert "Чистое изменение спроса" in page.locator("#al-multi-status").inner_text()
        with page.expect_download() as multi:
            page.locator("#al-multi-export").click()
        assert multi.value.suggested_filename=="multisector-leontief.csv"
        multi_content=multi.value.path().read_text(encoding="utf-8-sig")
        assert manifest["data_fingerprint"] in multi_content and "Изменённый коэффициент" in multi_content
        page.locator("#al-multi-0").fill("200")
        assert page.locator("#al-multi-export").is_disabled()
        assert page.locator("#al-multi-results tbody tr").count()==0
        page.locator("#al-tech-pct").fill("101")
        page.locator("#al-multi-run").click()
        assert "Расчёт недоступен" in page.locator("#al-multi-status").inner_text()
        page.locator("#al-multi-0").fill("100")
        page.locator("#al-multi-1").fill("0")
        page.locator("#al-cap-budget").fill("1")
        page.locator("#al-cap-run").click()
        assert page.locator("#al-cap-results tbody tr").count()==19
        assert ("Допустимый масштаб" in page.locator("#al-cap-status").inner_text() or "Нет допустимого масштаба" in page.locator("#al-cap-status").inner_text())
        with page.expect_download() as capacity:
            page.locator("#al-cap-export").click()
        assert capacity.value.suggested_filename=="leontief-capacity.csv"
        assert manifest["data_fingerprint"] in capacity.value.path().read_text(encoding="utf-8-sig")
        page.locator("#al-cap-0").fill("101")
        assert page.locator("#al-cap-export").is_disabled()
        page.locator("#al-cap-run").click()
        assert "Расчёт недоступен" in page.locator("#al-cap-status").inner_text()



        assert page.locator("#bm-table td button").count()==361
        page.locator("#bm-metric").select_option("inputs")
        assert page.locator("#bm-log").is_disabled()
        page.locator("#bm-self").uncheck()
        assert page.locator("#bm-table button[data-band=missing]").count()>=19
        page.locator("#bm-focus").select_option("0")
        assert page.locator("#bm-table button[data-dim=true]").count()==324
        page.locator("#bm-table td button").nth(1).click()
        assert page.locator("#bm-detail .metric").count()==3
        with page.expect_download() as matrix:
            page.locator("#bm-export").click()
        assert matrix.value.suggested_filename=="domestic-intermediate-matrix-2021.csv"
        with open(matrix.value.path(),encoding="utf-8-sig",newline="") as f:
            matrix_rows=list(csv.reader(f,delimiter=";"))
        assert len(matrix_rows)==362 and len({len(r) for r in matrix_rows})==1
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/sector-passports.html?sp-sector=chemical",wait_until="load")
        page.wait_for_function("document.querySelector('#sp-status').textContent.startsWith('Показателей в выборке:')",timeout=30000)
        assert page.locator("#sp-sector").input_value()=="chemical"
        assert page.locator("#sp-sector option").count()==20
        assert "Химическая промышленность" in page.locator("#sp-scope").inner_text()
        assert page.locator("#sp-chain-table tbody tr").count()==19
        assert page.locator("#sp-chain-diagram .sp-flow-side").count()==2
        assert page.locator("#sp-chain-diagram .sp-flow-center").count()==1
        assert page.locator("#sp-chain-diagram .sp-flow-item").count()>0
        page.locator("#sp-chain-limit").select_option("3")
        assert page.locator("#sp-chain-diagram .sp-flow-item").count()<=8
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.locator("#sp-chain-direction").select_option("outputs")
        page.locator("#sp-chain-self").select_option("no")
        assert page.locator("#sp-chain-table tbody tr").count()==18
        with page.expect_download() as chain:
            page.locator("#sp-chain-export").click()
        assert chain.value.suggested_filename.endswith("-outputs-2021.csv")
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        passports=json.loads(Path("sector-passports.json").read_text())["profiles"]
        chemical=next(p for p in passports if p["id"]=="chemical")
        if chemical["finance"]:
            assert page.locator("#sp-finance-year option").count()>0
            year=int(page.locator("#sp-finance-year").input_value())
            assert page.locator("#sp-finance-table tbody tr").count()==sum(x["year"]==year for x in chemical["finance"])
            assert all(x["local_code"]=="20" for x in chemical["finance"])
            with page.expect_download() as download:
                page.locator("#sp-finance-export").click()
            assert download.value.suggested_filename=="sector-finance-chemical-"+str(year)+".csv"
        else:
            assert page.locator("#sp-finance-export").is_disabled()
        page.wait_for_function("document.querySelector('#sp-capital-status').textContent.includes('продуктов:')",timeout=30000)
        assert page.locator("#sp-capacity-table tbody tr").count()==6
        assert page.locator("#sp-capital-assets tbody tr").count()==0
        with page.expect_download() as cexp:
            page.locator("#sp-capital-export").click()
        assert cexp.value.suggested_filename.startswith("sector-capital-chemical-")
        page.locator("#sp-sector").select_option("pharma")
        assert page.locator("#sp-capital-export").is_disabled()
        page.locator("#sp-sector").select_option("light")
        assert page.locator("#sp-capacity-table tbody tr").count()==6
        page.locator("#sp-capital-year").select_option("2022")
        assert page.locator("#sp-capital-status").inner_text().startswith("2022")

        assert "Лёгкая промышленность" in page.locator("#sp-scope").inner_text()
        page.goto("http://localhost:8765/investment-projects.html",wait_until="load")
        projects=json.loads(Path("investment-projects.json").read_text())
        assert page.locator("#project-rows tr").count()==len(projects["rows"])
        assert "из "+str(len(projects["rows"])) in page.locator("#project-count").inner_text()
        page.locator("#project-query").fill("несуществующий-запрос-987654321")
        assert "Записей в выборке: 0 из " in page.locator("#project-count").inner_text()
        assert page.locator("#project-rows tr:visible").count()==0
        page.locator("#project-query").fill("")
        assert page.locator("#project-rows tr:visible").count()==len(projects["rows"])
        if projects["rows"]:
            status=projects["rows"][0]["status"]
            page.locator("#project-status").select_option(status)
            assert page.locator("#project-rows tr:visible").count()==sum(r["status"]==status for r in projects["rows"])
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/amur-projects.html",wait_until="load")
        amur=json.loads(Path("amur-projects.json").read_text())
        assert page.locator("#amur-rows tr").count()==len(amur["rows"])
        page.locator("#amur-query").fill("несуществующий-запрос-987654321")
        assert page.locator("#amur-rows tr:visible").count()==0
        page.locator("#amur-query").fill("")
        assert page.locator("#amur-rows tr:visible").count()==len(amur["rows"])
        if amur["rows"]:
            sector=amur["rows"][0]["sector"]
            page.locator("#amur-sector").select_option(sector)
            assert page.locator("#amur-rows tr:visible").count()==sum(r["sector"]==sector for r in amur["rows"])
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/krasnodar-projects.html",wait_until="load")
        kd=json.loads(Path("krasnodar-projects.json").read_text())
        assert page.locator("#amur-rows tr").count()==len(kd["rows"])
        page.locator("#amur-query").fill("несуществующий-запрос-987654321")
        assert page.locator("#amur-rows tr:visible").count()==0
        page.locator("#amur-query").fill("")
        assert page.locator("#amur-rows tr:visible").count()==len(kd["rows"])
        if kd["rows"]:
            sector=kd["rows"][0]["sector"]
            page.locator("#amur-sector").select_option(sector)
            assert page.locator("#amur-rows tr:visible").count()==sum(r["sector"]==sector for r in kd["rows"])
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/project-coverage.html",wait_until="load")
        coverage=json.loads(Path("project-coverage.json").read_text())
        sources=coverage["rows"]+coverage.get("nao_registers",[])
        assert len(coverage["rows"])==3
        assert len(coverage.get("nao_registers",[])) in (0,3)
        assert page.locator("#project-coverage-cards article").count()==len(sources)
        assert page.locator("#project-coverage-rows tr").count()==len(sources)
        assert page.locator("[data-project-breakdown]").count()==len(coverage["breakdown"])
        page.wait_for_function("document.querySelector('#project-search-status').textContent.startsWith('Записи источников:')",timeout=45000)
        count=sum(r["records"] or 0 for r in sources)
        assert page.locator("#project-search-table tbody tr").count()==min(count,40)
        if coverage.get("nao_registers"):
            page.locator("#project-search-region").select_option("RU-NEN")
            assert page.locator("#project-search-table tbody tr").count()==min(40,sum(r["records"] or 0 for r in coverage["nao_registers"]))
            assert page.locator("#project-search-totals-export").is_disabled()
            for ref in coverage["nao_registers"]:
                page.locator("#project-search-region").select_option(ref["key"])
                assert page.locator("#project-search-table tbody tr").count()==min(40,ref["records"] or 0)
                if ref["records"]:
                    assert page.locator("#project-search-totals-export").is_enabled()
                else:
                    assert page.locator("#project-search-totals-export").is_disabled()
        page.locator("#project-search-region").select_option("RU-BU")
        page.locator("#project-search-numeric").select_option("both")
        if page.locator("#project-search-export").is_enabled():
            with page.expect_download() as project_csv:
                page.locator("#project-search-export").click()
            with open(project_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                project_rows=list(csv.reader(f,delimiter=";"))
            assert len(project_rows)>1 and len({len(r) for r in project_rows})==1
            assert all(r[0]=="RU-BU" for r in project_rows[1:])
        if page.locator("#project-search-totals-export").is_enabled():
            assert page.locator("#project-search-totals .metric").count()==6
            with page.expect_download() as totals_csv:
                page.locator("#project-search-totals-export").click()
            with open(totals_csv.value.path(),encoding="utf-8-sig",newline="") as f:
                totals=list(csv.reader(f,delimiter=";"))
            assert len(totals)==2 and len(totals[0])==len(totals[1])
            assert totals[1][0]=="RU-BU"
        page.locator("#project-search-query").fill("zzzz_no_project_987654")
        assert page.locator("#project-search-table tbody tr").count()==0
        assert page.locator("#project-search-export").is_disabled()
        page.locator("#project-search-query").fill("")
        if coverage["breakdown"]:
            group=page.locator("details").filter(has=page.locator("[data-project-breakdown]")).first
            group.locator("summary").click()
            assert group.locator("[data-project-breakdown]:visible").count()>0
            assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
        page.goto("http://localhost:8765/literature-quality.html",wait_until="load")
        literature_quality=json.loads(Path("literature-quality.json").read_text())
        coverage_links=page.locator('#literature-period-coverage a[href*="catalogue-view=coverage"]')
        if literature_quality["coverage"]["rows"]:
            assert coverage_links.count()>0
            from urllib.parse import urlencode
            first=next((r for r in literature_quality["coverage"]["rows"] if r["year"]!="unknown"),None)
            if first:
                query=urlencode({"catalogue-view":"coverage","journal":first["journal"],"from":first["year"],"to":first["year"]})
                page.goto("http://localhost:8765/papers.html?"+query,wait_until="load")
                page.wait_for_function("document.querySelector('#found').textContent.startsWith('Найдено статей:')",timeout=30000)
                assert page.locator("#journal").input_value()==first["journal"]
                assert page.locator("#from").input_value()==first["year"]
                assert page.locator("#to").input_value()==first["year"]
                assert int(''.join(c for c in page.locator("#found").inner_text() if c.isdigit()))==first["records"]
                assert "catalogue-view=" not in page.url
                # A reader can refine a journal's original selection and share
                # it. The same query must survive a fresh navigation.
                reference=page.locator('#papers h3 a[href^="https://doi.org/"]').first.get_attribute("href")
                page.locator("#term").fill(reference)
                assert page.locator("#papers article").count()==1
                page.locator("#order").select_option("title")
                page.locator("#paper-access").select_option("license")
                selected_count=page.locator("#papers article").count()
                shared=page.url
                for target in (shared,shared+"&catalogue-view=coverage"):
                    page.goto(target,wait_until="load")
                    page.wait_for_function("document.querySelector('#found').textContent.startsWith('Найдено статей:')",timeout=30000)
                    assert page.locator("#papers article").count()==selected_count
                    assert page.locator("#term").input_value()==reference
                    assert page.locator("#order").input_value()=="title"
                    assert page.locator("#paper-access").input_value()=="license"
                    assert page.locator("#journal").input_value()==first["journal"]
                    assert page.locator("#from").input_value()==first["year"]
                    assert page.locator("#to").input_value()==first["year"]
                    assert "catalogue-view=" not in page.url
        page.goto("http://localhost:8765/industrial-parks.html?park-iso=RU-MOS",wait_until="load")
        parks=json.loads(Path("industrial-parks.json").read_text())
        if parks["rows"]:
            page.wait_for_function("document.querySelector('#park-status').textContent.startsWith('Каталог:')",timeout=30000)
            assert page.locator("#park-map svg").count()==1
            assert page.locator("#park-region").input_value()=="Московская область"
            assert page.locator("#park-regional-table tbody tr").count()==len({r["region"] for r in parks["rows"]})
            page.locator("#park-region").select_option("")
            page.locator("#park-type").select_option("Гринфилд")
            count=sum(r["type"]=="Гринфилд" for r in parks["rows"])
            assert "выборка: "+str(count) in page.locator("#park-status").inner_text()
            if count:
                with page.expect_download() as park:
                    page.locator("#park-export").click()
                assert park.value.suggested_filename=="industrial-park-catalogue.csv"
            page.locator("#park-query").fill("unlikely name 123456789")
            assert page.locator("#park-export").is_disabled()
        else:
            page.wait_for_function("document.querySelector('#park-status').textContent.startsWith('Каталог ещё не загружен')",timeout=30000)
            assert page.locator("#park-export").is_disabled()
        certs=json.loads(Path("park-certificates.json").read_text())
        if certs["rows"]:
            page.wait_for_function("document.querySelector('#cert-status').textContent.startsWith('Документы:')",timeout=30000)
            assert page.locator("#cert-table tbody tr").count()==len(certs["rows"])
            page.locator("#cert-query").fill(certs["rows"][0]["number"])
            assert page.locator("#cert-table tbody tr").count()>=1
            with page.expect_download() as cd:
                page.locator("#cert-export").click()
            assert cd.value.suggested_filename=="industrial-park-certificates.csv"
            page.locator("#cert-query").fill("unlikely certificate 999999999")
            assert page.locator("#cert-export").is_disabled()
        else:
            page.wait_for_function("document.querySelector('#cert-status').textContent.startsWith('Список документов не загружен')",timeout=30000)
            assert page.locator("#cert-export").is_disabled()
        page.goto("http://localhost:8765/regional-manufacturing.html?rm-group=light&rm-year=2024&rm-region=RU-MOS",wait_until="load")
        manufacturing=json.loads(Path("regional-manufacturing.json").read_text())
        if manufacturing["rows"]:
            page.wait_for_function("document.querySelector('#rm-status').textContent.startsWith('Отрасль:')",timeout=30000)
            assert page.locator("#rm-group option").count()==14
            assert page.locator("#rm-group").input_value()=="light"
            assert page.locator("#rm-year").input_value()=="2024"
            assert page.locator("#rm-map svg path[data-region]").count()>70
            assert page.locator("#rm-table tbody tr").count()>65
            assert page.locator(".rm-quick-nav a").count()==7
            assert page.locator("#rm-conc-table tbody tr").count()>65
            assert page.locator("#rm-shift-table tbody tr").count()>65
            assert page.locator("#rm-geoconc-table tbody tr").count()==14
            page.locator("#rm-geoconc-group").select_option("light")
            with page.expect_download() as geoconc:
                page.locator("#rm-geoconc-export").click()
            assert geoconc.value.suggested_filename.startswith("industry-geographic-concentration-")
            with page.expect_download() as shift:
                page.locator("#rm-shift-export").click()
            assert shift.value.suggested_filename.startswith("regional-structural-shift-")
            assert page.locator("#rm-conc-region").input_value()=="RU-MOS"
            with page.expect_download() as concentration:
                page.locator("#rm-conc-export").click()
            assert concentration.value.suggested_filename=="regional-concentration-C-2024.csv"
            with open(concentration.value.path(),encoding="utf-8-sig",newline="") as f:
                concentration_rows=list(csv.reader(f,delimiter=";"))
            assert len(concentration_rows)>65 and len({len(r) for r in concentration_rows})==1
            assert page.locator(".rm-formula-diagram > div").count()==3
            assert "Московская" in page.locator("#rm-detail").inner_text()
            page.locator("#rm-all-profile summary").click()
            extra_profile=json.loads(Path("regional-mining-energy.json").read_text())
            expected_groups=len(manufacturing["groups"])+len(extra_profile["groups"])
            assert page.locator("#rm-profile-table tbody tr").count()==expected_groups
            page.locator("#rm-profile-section").select_option("C")
            assert page.locator("#rm-profile-table tbody tr").count()==14
            page.locator("#rm-profile-mode").select_option("specialized")
            for tr in page.locator("#rm-profile-table tbody tr").all():
                assert float(tr.locator("td").nth(4).inner_text().replace(",","."))>=1
            page.locator("#rm-profile-mode").select_option("all")
            with page.expect_download() as profile_export:
                page.locator("#rm-profile-export").click()
            assert profile_export.value.suggested_filename=="regional-industry-profile-RU-MOS-2024.csv"
            with open(profile_export.value.path(),encoding="utf-8-sig",newline="") as f:
                profile_csv=list(csv.reader(f,delimiter=";"))
            assert len(profile_csv)==15 and len({len(r) for r in profile_csv})==1
            assert "SHA-256 ZIP" in profile_csv[0]
            assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
            if len({r["year"] for r in manufacturing["rows"]})>=2:
                assert page.locator("#rm-delta-table tbody tr").count()>65
                page.locator("#rm-delta-query").fill("RU-MOS")
                assert page.locator("#rm-delta-table tbody tr").count()==1
                assert page.locator("#rm-shift-share tbody tr").count()==1
                page.locator("#rm-shift-share summary").click()
                with page.expect_download() as ss_export:
                    page.locator("#rm-shift-share-export").click()
                with open(ss_export.value.path(),encoding="utf-8-sig",newline="") as f:
                    ss_rows=list(csv.reader(f,delimiter=";"))
                assert len(ss_rows)==2 and len(ss_rows[0])==len(ss_rows[1])
                assert page.locator("#rm-signal-map svg path[data-region]").count()>65
                page.locator("#rm-signal-threshold").select_option("20")
                page.locator("#rm-signal-map path[data-region='RU-MOS']").evaluate("(el)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))")
                assert "Московская" in page.locator("#rm-signal-detail").inner_text()
                with page.expect_download() as sig_export:
                    page.locator("#rm-signal-export").click()
                with open(sig_export.value.path(),encoding="utf-8-sig",newline="") as f:
                    sig_rows=list(csv.reader(f,delimiter=";"))
                assert len(sig_rows)>65 and len({len(r) for r in sig_rows})==1
                assert page.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
                page.locator("#rm-delta-metric").select_option("localizationDelta")
                with page.expect_download() as regional_delta:
                    page.locator("#rm-delta-export").click()
                assert regional_delta.value.suggested_filename=="regional-structure-all-light-2022-2024.csv"
                with open(regional_delta.value.path(),encoding="utf-8-sig",newline="") as f:
                    all_delta=list(csv.reader(f,delimiter=";"))
                assert len(all_delta)==2 and len(all_delta[0])==len(all_delta[1])
                page.locator("#rm-delta-query").fill("")
                page.locator("#rm-delta-start").select_option("2024")
                assert page.locator("#rm-delta-export").is_disabled()
                page.locator("#rm-delta-start").select_option("2022")
                assert page.locator("#rm-delta-export").is_enabled()
                assert page.locator("#rm-change-table tbody tr").count()==14
                assert "Изменение доли" in page.locator("#rm-change-table").inner_text()
                with page.expect_download() as delta:
                    page.locator("#rm-change-export").click()
                assert delta.value.suggested_filename=="regional-industry-change-RU-MOS-C-2022-2024.csv"
                with open(delta.value.path(),encoding="utf-8-sig",newline="") as f:
                    rows=list(csv.reader(f,delimiter=";"))
                assert len(rows)==15
                assert len({len(r) for r in rows})==1
                assert "SHA-256 ZIP" in rows[0]
            page.locator("#rm-group").select_option("chemical")
            assert "фармацевтика" in page.locator("#rm-status").inner_text()
            with page.expect_download() as rm:
                page.locator("#rm-export").click()
            assert rm.value.suggested_filename=="regional-manufacturing-chemical-2024.csv"
        extra=json.loads(Path("regional-mining-energy.json").read_text())
        if extra["rows"]:
            page.goto("http://localhost:8765/regional-manufacturing.html?rm-group=coal&rm-year=2024&rm-region=RU-MOS",wait_until="load")
            page.wait_for_function("document.querySelector('#rm-status').textContent.startsWith('Отрасль:')",timeout=30000)
            assert page.locator("#rm-section").input_value()=="B"
            assert page.locator("#rm-group").input_value()=="coal"
            assert page.locator("#rm-group option").count()==6
            assert "раздел B" in page.locator("#rm-status").inner_text()
            assert "Итог раздела B" in page.locator("#rm-table").inner_text()
            assert page.locator("#rm-detail > .table-scroll").first.locator("tbody tr").count()==6
            with page.expect_download() as rm:
                page.locator("#rm-export").click()
            assert rm.value.suggested_filename=="regional-manufacturing-coal-2024.csv"
            page.locator("#rm-section").select_option("D")
            assert page.locator("#rm-group option").count()==4
            page.locator("#rm-group").select_option("heat")
            assert "раздел D" in page.locator("#rm-status").inner_text()
            assert "Итог раздела D" in page.locator("#rm-table").inner_text()
            assert page.locator("#rm-detail > .table-scroll").first.locator("tbody tr").count()==4
        elif not manufacturing["rows"]:
            page.wait_for_function("document.querySelector('#rm-status').textContent.startsWith('Нет загруженных наблюдений')",timeout=30000)
            assert page.locator("#rm-export").is_disabled()
        page.goto("http://localhost:8765/stat-revisions.html",wait_until="load")
        page.wait_for_function("document.querySelector('#rev-status').textContent.startsWith('Снимок')",timeout=30000)
        assert page.locator("#rev-build option").count()>0
        page.locator("#rev-kind").select_option("revised")
        assert "найдено" in page.locator("#rev-status").inner_text()
        page.goto("http://localhost:8765/freshness.html",wait_until="load")
        page.wait_for_function("document.querySelector('#fresh-status').textContent.startsWith('Срез контроля:')",timeout=30000)
        assert page.locator("#fresh-table tbody tr").count()>0
        page.locator("#fresh-group").select_option("Всемирный банк")
        assert page.locator("#fresh-table tbody tr").count()>0
        with page.expect_download() as fresh:
            page.locator("#fresh-export").click()
        assert fresh.value.suggested_filename=="source-freshness.csv"
        ledger=json.loads(Path("freshness.json").read_text(encoding="utf-8"))
        fresh_manifest=json.loads(Path("data-manifest.json").read_text(encoding="utf-8"))
        fresh_csv=fresh.value.path().read_text(encoding="utf-8-sig")
        assert fresh_manifest["data_fingerprint"] in fresh_csv
        assert fresh_manifest["files"]["freshness.json"]["sha256"] in fresh_csv
        scoped=[r for r in ledger["rows"] if r["group"]=="Всемирный банк"]
        for key in ("ok","cached","partial","overdue","waiting","unavailable","archive"):
            assert int(page.locator(f'#fresh-summary [data-fresh-state="{key}"] b').inner_text())==sum(r["state"]==key for r in scoped)
        page.locator("#fresh-attention").click()
        assert page.locator("#fresh-state").input_value()=="attention"
        attention_rows=[r for r in scoped if r["state"] not in ("ok","archive")]
        assert page.locator("#fresh-table tbody tr").count()==min(30,len(attention_rows))
        page.reload(wait_until="load")
        page.wait_for_function("document.querySelector('#fresh-status').textContent.startsWith('Срез контроля:')")
        assert page.locator("#fresh-state").input_value()=="attention"
        page.locator("#fresh-reset").click()
        assert page.locator("#fresh-state").input_value()=="" and page.locator("#fresh-group").input_value()==""
        if len(ledger["rows"])>30:
            page.locator("#fresh-table tbody tr").first.evaluate("e=>e.dataset.regressionKeep='yes'")
            page.locator("#fresh-more").click()
            assert page.locator("#fresh-table tbody tr").count()==min(60,len(ledger["rows"]))
            assert page.locator("#fresh-table tbody tr").first.get_attribute("data-regression-keep")=="yes"
        page.locator("#fresh-summary [data-fresh-state=archive]").click()
        assert page.locator("#fresh-state").input_value()=="archive"
        page.locator("#fresh-query").fill("zz_no_such_source_998_zz")
        assert page.locator("#fresh-table tbody tr").count()==0
        assert page.locator("#fresh-export").is_disabled()
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth+2")
        page.goto("http://localhost:8765/food-balance.html",wait_until="load")
        page.wait_for_function("!document.querySelector('#fbs-run').disabled")
        assert not errors,errors
        overflow=page.evaluate("""() => ({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll("main *")].filter(e=>!e.closest(".table-scroll")&&e.getBoundingClientRect().right>document.documentElement.clientWidth+3).slice(0,20).map(e=>[e.tagName,e.id,e.className?.baseVal||e.className,Math.round(e.getBoundingClientRect().right)])})""")
        assert overflow["scroll"]<=overflow["width"]+3,overflow
        page.close()
        print("Global worker/browser regression passed:",width,flush=True)
    browser.close()
