"""Acceptance checks on published data, browser interaction and reproducible model exports."""
import json
import os
import math
from pathlib import Path
from playwright.sync_api import sync_playwright

manifest=json.loads(Path("data-manifest.json").read_text())
capital=json.loads(Path("capital-data.json").read_text())["capacity"]
year=max(r["year"] for r in capital)
valid=[r for r in capital if r["year"]==year and isinstance(r["utilization_pct"],(int,float)) and 0<r["utilization_pct"]<=100
       and sum(q["year"]==year and q["code"]==r["code"] for q in capital)==1]
assert len(valid)>=3,"Insufficient unambiguous product observations"
product=valid[0]["code"]
models={
 "sp-potential":("sp-potential-export","capital-data.json"),
 "sp-investment":("sp-investment-export","capital-data.json"),
 "sp-policy":("sp-policy-export","capital-data.json"),
 "sp-fiscal":("sp-fiscal-export","capital-data.json"),
 "sp-credit":("sp-credit-export","capital-data.json"),
 "sp-portfolio":("sp-portfolio-export","capital-data.json"),
 "sp-resilience":("sp-resilience-export","price-data.json"),
 "sp-integrated":("sp-integrated-export","capital-data.json"),
}
def open_panel(page,selector):
    panel=page.locator("#"+selector)
    details=panel.locator(":scope > details")
    if details.count() and details.get_attribute("open") is None:
        details.locator("summary").click()
    return panel

def ready(page,button):
    page.wait_for_function("(id)=>{const e=document.getElementById(id);return e&&!e.disabled}",arg=button,timeout=30000)
def export(page,button,source):
    ready(page,button)
    with page.expect_download() as download:
        page.locator("#"+button).click()
    d=json.loads(Path(download.value.path()).read_text())
    assert d["schema"]==1 and d["fingerprint"]==manifest["data_fingerprint"],button
    sha=d.get("source_sha256") or d.get("hashes",{}).get(source)
    assert sha==manifest["files"][source]["sha256"],button
    assert isinstance(d["result"],dict) and d["result"],button
    return d


def preview_packet(page,button,data,source):
    # Observe the actual button event before the assistant opens; no network call.
    page.evaluate("""()=>{window.__sectorPacket=null;document.addEventListener('economic-model-evidence',e=>{window.__sectorPacket=e.detail;e.preventDefault();e.stopImmediatePropagation()},{capture:true,once:true});}""")
    page.locator("#"+button+"-ai").click()
    packet=page.evaluate("window.__sectorPacket")
    assert packet and packet["fingerprint"]==data["fingerprint"],button
    assert packet["total"]==packet["eligible"]==len(packet["cards"])==3,button
    assert [c["id"] for c in packet["cards"]]==["knowledge-1","knowledge-2","knowledge-3"]
    assert manifest["files"][source]["sha256"] in packet["cards"][0]["description"],button
    assert all(c["limit"] and len(c["description"])<=800 and len(c["limit"])<=300 for c in packet["cards"])
    assert page.locator("#gea-model-send").count()==1,button

def finite_result(x):
    if isinstance(x,float):assert math.isfinite(x)
    elif isinstance(x,list):
        for v in x:finite_result(v)
    elif isinstance(x,dict):
        for v in x.values():finite_result(v)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":1440,"height":900},accept_downloads=True)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    # Quick navigation and examples remain usable on mobile, without running a model.
    page.set_viewport_size({"width":390,"height":844})
    page.goto("http://localhost:8765/scenario.html",wait_until="load")
    nav=page.locator("#scenario-workspace-nav")
    assert nav.locator("a").count()==7
    for href in nav.locator("a").evaluate_all("(links)=>links.map(a=>a.getAttribute('href'))"):
        assert page.locator(href).count()==1,href
    nav.locator("a[href='#development-planner']").click()
    example=page.locator("#dev-plan-examples button").first
    query=example.get_attribute("data-query")
    example.click()
    assert page.locator("#dev-plan-question").input_value()==query
    assert page.locator("#dev-plan-download").is_disabled()
    assert page.locator("#dev-plan-question").evaluate("(e)=>document.activeElement===e")
    assert nav.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
    page.set_viewport_size({"width":1440,"height":900})
    # Ordinary-language planner must execute against real manifest-backed inputs.
    from urllib.parse import urlencode
    command="Сценарии развития России на 5 лет с ростом ВВП 4%"
    page.goto("http://localhost:8765/scenario.html?"+urlencode({"dev-plan":command})+"#development-planner",wait_until="load")
    assert page.locator("#dev-plan-question").input_value()==command
    ready(page,"dev-plan-download")
    assert page.locator("#dev-plan-result table").count()>=5
    assert "Отраслевой стресс-тест рассчитан" in page.locator("#dev-plan-status").inner_text()
    summary=page.locator("#dev-plan-overview")
    assert summary.locator("dl > div").count()==4
    assert "Условная макроальтернатива, не прогноз" in summary.inner_text()
    assert summary.locator("dd strong").first.inner_text()=="4"
    for width in (320,390):
        page.set_viewport_size({"width":width,"height":844})
        assert summary.evaluate("(e)=>e.scrollWidth<=e.clientWidth+3")
        assert summary.locator("dl > div").evaluate_all("(els)=>els.every(e=>e.getBoundingClientRect().right<=innerWidth+3)")
    page.set_viewport_size({"width":1440,"height":900})
    with page.expect_download() as scenario_download:
        page.locator("#dev-plan-download").click()
    scenario=json.loads(Path(scenario_download.value.path()).read_text())
    assert scenario["schema"]==21
    assert scenario["fingerprint"]==manifest["data_fingerprint"]
    assert scenario["source"]["sha256"]==manifest["files"]["compare.json"]["sha256"]
    assert scenario["sector"]["source"]["sha256"]==manifest["files"]["sectors.json"]["sha256"]
    assert len(scenario["variants"])==4
    target=scenario["variants"][-1]
    assert target["params"]["growth"]==4 and len(target["rows"])==5
    stress=scenario["sector"]["variants"][-1]
    assert stress["state"]=="calculated" and len(stress["rows"])==5
    assert all(0<=r["alpha"]<=1 and r["actualImport"]<=500+1e-6 for r in stress["rows"])
    cap=scenario["capacity"]
    assert cap["state"]=="calculated" and cap["products"]
    assert cap["source"]["sha256"]==manifest["files"]["capital-data.json"]["sha256"]
    assert len({r["code"] for r in cap["products"]})==len(cap["products"])
    for row in cap["products"]:
        assert 0<row["utilization"]<=100
        assert math.isclose(row["headroom"],100*(100/row["utilization"]-1),rel_tol=1e-8,abs_tol=1e-8)
    region=scenario["regional"]
    assert region["state"]=="calculated"
    primary=next(d for d in region["datasets"] if d["source"]["name"]=="regional-manufacturing.json")
    assert primary["source"]["sha256"]==manifest["files"]["regional-manufacturing.json"]["sha256"]
    manufacturing=next(g for g in primary["groups"] if g["id"]=="total")
    assert manufacturing["state"]=="calculated" and manufacturing["regions"]>0
    assert 0<manufacturing["coverage"]<=100.5
    target_region=next(v for v in manufacturing["variants"] if v["id"]=="target")
    assert target_region["state"]=="calculated"
    assert math.isclose(sum(r["balanced"] for r in target_region["regions"]),target_region["achieved"],rel_tol=1e-8,abs_tol=1e-5)
    assert all(0<=r["balanced"]<=r["base"]*.1+1e-5 for r in target_region["regions"])
    assert math.isclose(target_region["target"],target_region["achieved"]+target_region["shortfall"],rel_tol=1e-8,abs_tol=1e-5)
    fiscal=scenario["fiscal"]
    assert fiscal["state"]=="calculated"
    assert fiscal["source"]["sha256"]==manifest["files"]["federal-budget.json"]["sha256"]
    assert fiscal["programmes"]["state"]=="calculated"
    assert fiscal["programmes"]["source"]["sha256"]==manifest["files"]["programme-budget.json"]["sha256"]
    for variant in fiscal["variants"]:
        assert len(variant["rows"])==5
        for row in variant["rows"]:
            assert math.isclose(row["revenue"]-row["expenditure"],row["balance"],rel_tol=1e-8,abs_tol=1e-6)
        assert math.isclose(sum(row["deficit"] for row in variant["rows"]),variant["cumulativeDeficit"],rel_tol=1e-8,abs_tol=1e-6)
    assert all(0<=row["share"]<=1 for row in fiscal["programmes"]["programmes"])
    enterprises=scenario["enterprises"]
    assert enterprises["state"]=="calculated" and enterprises["rows"]
    assert enterprises["source"]["sha256"]==manifest["files"]["economic-ai-physical.json"]["sha256"]
    physical=json.loads(Path("economic-ai-physical.json").read_text())
    for row in enterprises["rows"]:
        observed=next(r for r in physical["rows"] if r["id"]==row["id"])
        assert observed["verification"]=="document_rechecked" and observed["origin"]!="external_compilation"
        assert observed["value"]==row["base"] and observed["unit"]==row["unit"]
        target=next(v for v in row["scenarios"] if v["id"]=="target")
        assert math.isclose(target["terminal"],row["base"]*1.04**5,rel_tol=1e-8,abs_tol=1e-8)
    review=scenario["review"]
    assert len(review["variants"])==len(scenario["variants"])
    assert "Сводка ограничений и дальнейших действий" in page.locator("#dev-plan-result").inner_text()
    for r in review["variants"]:
        assert r["jointFeasibility"]=="not_established"
        assert sum(r["counts"].values())==len(r["checks"])==8
        assert r["counts"]["unknown"]>=2
        assert r["actions"]
        assert set(c["state"] for c in r["checks"])<={"constraint","within","unknown"}
        assert next(c for c in r["checks"] if c["domain"]=="enterprises")["state"]=="unknown"
    alternatives=scenario["alternatives"]
    assert alternatives["state"]=="calculated" and alternatives["reference"]["id"]=="target"
    assert "Автоматический подбор альтернатив" in page.locator("#dev-plan-result").inner_text()
    assert alternatives["original"]["params"]["growth"]==4
    for kind in ("fixedResources","fixedTarget"):
        option=alternatives[kind]
        if option["state"]=="calculated":
            alt=option["alternative"]
            assert alt["within"] and alt["investmentOK"] and alt["laborOK"]
            assert len(alt["rows"])==5
            assert all(row["gap"]<=1e-9*max(1,row["required"],row["budget"]) for row in alt["rows"])
            assert all(row["laborGap"]<=1e-9*max(1,row["employmentNeed"],row["employmentAvailable"]) for row in alt["rows"])
    assert alternatives["fixedTarget"]["state"]=="calculated"
    assert alternatives["fixedTarget"]["alternative"]["params"]["growth"]==4
    resources=scenario["resources"]
    assert resources["state"]=="calculated" and resources["reference"]["rate"]==4
    assert "Альтернативы с учётом межотраслевых ограничений" in page.locator("#dev-plan-result").inner_text()
    assert len(resources["initial"]["rows"])==5
    for io in [resources["initial"],resources["fixedTarget"]["io"],(resources["fixedResources"]["alternative"] or {}).get("io")]:
        if io is None:continue
        assert io["minimumFraction"]==min(row["alpha"] for row in io["rows"])
        assert all(row["investment"]<=io["params"]["investment"]+1e-5 and row["actualImport"]<=io["params"]["importLimit"]+1e-5 for row in io["rows"])
    if resources["fixedResources"]["state"]=="calculated":
        fixed=resources["fixedResources"]["alternative"]
        assert fixed["growth"]<=alternatives["fixedResources"]["alternative"]["params"]["growth"]
        assert fixed["io"]["within"]
    if resources["fixedTarget"]["state"]=="calculated":
        assert resources["fixedTarget"]["io"]["within"] and resources["fixedTarget"]["macro"]["alternative"]["within"]
    logistics=page.locator("#dev-plan-regional-logistics")
    assert logistics.count()==1
    if scenario["regional"]["state"]=="calculated":
        logistics.locator("summary").click()
        logistics.get_by_role("button",name="Рассчитать межрегиональное снабжение").click()
        with page.expect_download() as logistics_download:
            page.locator("#dev-plan-download").click()
        data=json.loads(Path(logistics_download.value.path()).read_text())
        assert "regionalLogistics" in data, logistics.inner_text()
        log=data["regionalLogistics"]
        assert log["state"]=="calculated" and log["transportNetworkEstablished"] is False
        assert 0<len(log["network"]["rows"])<=6
        assert log["network"]["delivered"]>=log["local"]["delivered"]-1e-5*max(1,log["totalTarget"])
        assert abs(sum(x["production"] for x in log["network"]["rows"])-log["network"]["delivered"])<=1e-5*max(1,log["totalTarget"])
        assert log["source"]["sha256"]==manifest["files"][log["source"]["name"]]["sha256"]
        logistics.get_by_label("Сокращение мощности региона, %").fill("50")
        with page.expect_download() as logistics_reset:
            page.locator("#dev-plan-download").click()
        assert "regionalLogistics" not in json.loads(Path(logistics_reset.value.path()).read_text())
    resilience=page.locator("#dev-plan-regional-resilience")
    assert resilience.count()==1
    if scenario["regional"]["state"]=="calculated":
        resilience.locator("summary").click()
        resilience.get_by_role("button",name="Сравнить размещение прироста").click()
        with page.expect_download() as placement_download:
            page.locator("#dev-plan-download").click()
        data=json.loads(Path(placement_download.value.path()).read_text())
        assert "regionalResilience" in data, resilience.inner_text()
        r=data["regionalResilience"]
        assert r["state"]=="calculated" and r["capacityVerified"] is False
        assert r["source"]["sha256"]==manifest["files"][r["source"]["name"]]["sha256"]
        assert r["resilient"]["peak"]<=min(r["balanced"]["peak"],r["concentrated"]["peak"])+1e-5*max(1,r["achieved"])
        assert abs(sum(x["increment"] for x in r["resilient"]["rows"])-r["achieved"])<=1e-5*max(1,r["achieved"])
        resilience.get_by_label("Целевой прирост отгрузок, %").fill("8")
        with page.expect_download() as placement_reset:
            page.locator("#dev-plan-download").click()
        assert "regionalResilience" not in json.loads(Path(placement_reset.value.path()).read_text())
    adaptive=scenario["adaptiveForecast"]
    assert adaptive["adopted"] is False
    ah=page.locator("#dev-plan-adaptive-forecast")
    assert ah.count()==1
    if adaptive["state"]=="calculated":
        ah.locator("summary").click()
        assert "Адаптивный ансамбль" in ah.inner_text()
        for r in adaptive["results"]:
            if r["state"]!="calculated":
                continue
            assert r["count"]==len(r["evaluated"])>=5
            for e in r["evaluated"]+[r["current"]]:
                assert abs(sum(e["weights"])-1)<1e-8
                assert all(x["outcomeYear"]<=e["origin"] for x in e["training"])
            assert all(x>=0 for x in r["metrics"].values())
    health=scenario["forecastHealth"]
    assert health["adopted"] is False
    hh=page.locator("#dev-plan-forecast-health")
    assert hh.count()==1
    if health["state"]=="calculated":
        hh.locator("summary").click()
        assert "Медиана темпов" in hh.inner_text()
        assert health["regime"]["threshold"]>=2
        assert health["reviewRequired"]==bool(health["signals"])
        for r in health["metrics"]:
            if r["state"]!="calculated":
                continue
            for m in r["monitoring"]+[r["current"]]:
                assert len(m["recentOutcomes"])==3
                assert 5<=len(m["earlierOutcomes"])<=10
                assert max(m["earlierOutcomes"])<min(m["recentOutcomes"])
                assert max(m["recentOutcomes"])<=m["asOf"]
                assert m["review"]==(m["degraded"] or m["underperforms"])
    router=page.locator("#dev-plan-tool-router")
    assert router.count()==1
    question=router.get_by_label("Вопрос для подбора инструментов")
    question.fill("Инвестиции и кредит")
    router.get_by_role("button",name="Подобрать инструменты").click()
    assert "Инвестиции и производственные мощности" in router.inner_text()
    assert "Финансовая реализуемость" in router.inner_text()
    assert "Передать результаты ИИ" in router.inner_text()
    router.get_by_role("button",name="Открыть модуль").first.click()
    assert page.locator("#dev-plan-joint-investment").evaluate("(el)=>el.open")
    # Close details again: later tests intentionally open these sections.
    page.locator("#dev-plan-joint-investment").evaluate("(el)=>el.open=false")
    question.fill("Кредит и регионы")
    router.get_by_role("button",name="Подобрать инструменты").click()
    router.get_by_role("button",name="Выполнить выбранные задачи").click()
    with page.expect_download() as batch_unapproved:
        page.locator("#dev-plan-download").click()
    initial=json.loads(Path(batch_unapproved.value.path()).read_text())["taskBatch"]
    assert initial["completed"]==0
    approved=router.get_by_label("Подтвердить параметры: Территориальное размещение")
    if approved.count():
        approved.check()
        router.get_by_role("button",name="Выполнить выбранные задачи").click()
        with page.expect_download() as batch_download:
            page.locator("#dev-plan-download").click()
        data=json.loads(Path(batch_download.value.path()).read_text())
        assert data["taskBatch"]["completed"]==1, router.inner_text()
        assert data["taskBatch"]["jointFeasibility"]=="not_established"
        assert data["regionalResilience"]["state"]=="calculated"
        assert next(x for x in data["taskBatch"]["steps"] if x["id"]=="regional")["assumptions"]
    question.fill("Привет")
    with page.expect_download() as batch_reset:
        page.locator("#dev-plan-download").click()
    assert "taskBatch" not in json.loads(Path(batch_reset.value.path()).read_text())
    router.get_by_role("button",name="Подобрать инструменты").click()
    assert "Не найдена поддерживаемая тема" in router.inner_text()
    assert router.get_by_role("button",name="Передать результаты ИИ").count()==0
    question.fill("")
    bridge=scenario["agentBridge"]
    assert bridge["state"]=="calculated" and bridge["fingerprint"]==scenario["fingerprint"]
    assert bridge["jointFeasibility"]=="not_established"
    bh=page.locator("#dev-plan-agent-bridge")
    assert bh.count()==1
    bh.locator("summary").first.click()
    assert "Задач:" in bh.inner_text()
    reference=next(v for v in scenario["review"]["variants"] if v["id"]==bridge["reference"])
    assert bridge["counts"]["tasks"]==sum(c["state"]!="within" for c in reference["checks"])
    if bridge["agentSource"]:
        assert bridge["agentSource"]["sha256"]==manifest["files"]["economic-ai-agents.json"]["sha256"]
    for task in bridge["rows"]:
        assert task["taskResolved"] is False and task["planningEligible"] is False
        assert all(h["planningEligible"] is False for h in task["hints"])
        for item in task["inputs"]:
            if item["state"]!="missing":
                assert item["sha256"]==manifest["files"][item["name"]]["sha256"]
    admission=scenario["admission"]
    assert admission["state"]=="calculated" and admission["adopted"] is False
    assert admission["fingerprint"]==scenario["fingerprint"]
    assert len(admission["rows"])==4
    assert admission["admittedObservations"]==sum(len(r["added"]) for r in admission["rows"])
    assert all(int(y)<=admission["closedYear"] for r in admission["rows"] for y in r["added"])
    assert all(r["planningEligible"]==(r["state"]=="experimental_extension") for r in admission["rows"])
    if admission["experiment"]:
        assert admission["experiment"]["adopted"] is False
        assert admission["experiment"]["summary"]["year"]==scenario["base"]["year"]+scenario["years"]
    ah=page.locator("#dev-plan-admission")
    ah.locator("summary").click()
    assert "Допущено новых наблюдений" in ah.inner_text()
    rf=scenario["regionalFiscal"]
    assert rf["state"]=="calculated"
    assert "Территориальные и финансовые условия альтернатив" in page.locator("#dev-plan-result").inner_text()
    assert rf["groups"] and all(0<g["coverage"]<=100.5 for g in rf["groups"])
    if rf["fixedResources"]["state"]=="conditional":
        alt=rf["fixedResources"]["alternative"]
        assert alt["growth"]<=resources["fixedResources"]["alternative"]["growth"]+1e-8
        assert all(g["within"] for g in alt["regional"])
        assert all(r["alpha"]>=1-1e-8 for r in alt["ioRows"])
        assert all(r["gap"]<=1e-9*max(1,r["required"],r["budget"]) for r in alt["macroRows"])
    assert "Темп развития при ограниченных доходах бюджета" in page.locator("#dev-plan-result").inner_text()
    assert [x["revenueGrowth"] for x in rf["budgetScenarios"]]==[0,3,5,10]
    previous=-1
    for x in rf["budgetScenarios"]:
        if x["state"]!="conditional":
            assert x["alternative"] is None
            continue
        a=x["alternative"]
        assert a["growth"]>=previous-1e-8
        previous=a["growth"]
        assert a["growth"]<=rf["fixedResources"]["alternative"]["growth"]+1e-8
        assert a["financingEstablished"] is False
        assert a["minimumDemandFraction"]>=1-1e-8
        assert all(g["within"] for g in a["regional"])
        assert all(y["deficit"]<=a["deficitLimit"]+1e-8*max(1,y["expenditure"]) for y in a["rows"])
    ps=rf["productScreen"]
    assert ps["state"]=="calculated" and ps["observed"]==len(scenario["capacity"]["products"])
    assert "Пересчёт с наблюдаемыми мощностями продукции" in page.locator("#dev-plan-result").inner_text()
    assert [x["revenueGrowth"] for x in ps["scenarios"]]==[0,3,5,10]
    for x,original in zip(ps["scenarios"],rf["budgetScenarios"]):
        if x["state"]!="conditional":
            assert x["alternative"] is None
            continue
        a=x["alternative"]
        assert original["state"]=="conditional" and a["growth"]<=original["alternative"]["growth"]+1e-8
        assert a["growth"]<=ps["rateCeiling"]+1e-8
        assert a["product"]["within"] and not a["product"]["blockers"]
        assert all(y["deficit"]<=a["deficitLimit"]+1e-8*max(1,y["expenditure"]) for y in a["rows"])
        assert all(g["within"] for g in a["regional"])
        assert a["minimumDemandFraction"]>=1-1e-8
    for alt in [rf["fixedTarget"],rf["fixedResources"]["alternative"]]:
        if not alt:continue
        f=alt["fiscal"]
        assert f["state"]=="conditional" and f["financingEstablished"] is False
        assert all(r["deficit"]<=f["deficitLimit"]+1e-8*max(1,r["expenditure"]) for r in f["rows"])
        for g in alt["regional"]:
            if g.get("state")=="outside_model":continue
            assert g["within"] and math.isclose(g["target"],g["achieved"]+g["shortfall"],rel_tol=1e-8,abs_tol=1e-5)
    ip=scenario["investmentPolicy"]
    assert ip["state"]=="calculated" and len(ip["variants"])==3 and ip["preferred"]
    assert "Отраслевой выбор инвестиционной стратегии" in page.locator("#dev-plan-result").inner_text()
    for x in ip["variants"]:
        assert len(x["rows"])==scenario["years"]
        assert math.isclose(sum(g["investment"] for g in x["sectors"]),x["summary"]["investment"],rel_tol=1e-8,abs_tol=1e-5)
        assert all(r["investment"]<=x["params"]["investment"]+1e-5 for r in x["rows"])
        if x["id"] in ip["preferred"]:
            assert x["summary"]["cumulativeRealized"]>=max(y["summary"]["cumulativeRealized"] for y in ip["variants"])-1e-8*max(1,x["summary"]["cumulativeRealized"])
    mix=scenario["sectorMix"]
    assert mix["state"]=="calculated" and len(mix["variants"])==4 and mix["preferred"]
    assert "Дифференцированные отраслевые сценарии" in page.locator("#dev-plan-result").inner_text()
    for x in mix["variants"]:
        assert math.isclose(x["summary"]["terminalTarget"],mix["target"],rel_tol=1e-8,abs_tol=1e-5)
        assert all(0<=g<=20 for g in x["params"]["growth"])
        assert len(x["rows"])==scenario["years"]
        assert all(r["investment"]<=x["params"]["investment"]+1e-5 and r["actualImport"]<=x["params"]["importLimit"]+1e-5 for r in x["rows"])
        if x["id"] in mix["preferred"]:
            assert x["summary"]["terminalRealized"]>=max(y["summary"]["terminalRealized"] for y in mix["variants"])-1e-8*max(1,x["summary"]["terminalRealized"])
    calibration=scenario["calibration"]
    assert page.locator("#dev-plan-calibration").count()==1
    assert page.locator("#dev-plan-horizon-tournament").count()==1
    assert page.locator("#dev-plan-demand-link").count()==1
    assert page.locator("#dev-plan-resource-calendar").count()==1
    resource_calendar=scenario["resourceCalendar"]
    assert resource_calendar["jointFeasibility"]=="not_established"
    if resource_calendar["state"]=="calculated":
        assert len(resource_calendar["periods"])==scenario["years"]
        assert all(len(p["checks"])==4 for p in resource_calendar["periods"])
    demand_link=scenario["demandLink"]
    assert demand_link["empiricallyCalibrated"] is False and demand_link["jointFeasibility"]=="not_established"
    if demand_link["state"]=="calculated":
        assert len(demand_link["cases"])==3
    tournament=scenario["horizonTournament"]
    assert tournament["adopted"] is False
    if tournament["state"]=="calculated":
        assert max(tournament["training"])+5<min(tournament["holdout"])
        assert len(tournament["metrics"])==3
    assert calibration["state"] in ("calculated","unavailable")
    if calibration["state"]=="calculated":
        assert calibration["adopted"] is False
        assert len(calibration["holdoutYears"])==4 and max(calibration["trainingYears"])<min(calibration["holdoutYears"])
        assert calibration["experimental"]["summary"]["year"]==scenario["base"]["year"]+scenario["years"]
        for x in calibration["results"]:
            if not x["accepted"]:assert x["proposed"]==x["baseline"]
    sensitivity=scenario["investmentSensitivity"]
    assert sensitivity["state"]=="calculated" and len(sensitivity["results"])==36
    assert page.locator("#dev-plan-investment-sensitivity").count()==1
    assert len(sensitivity["thresholds"])==9
    for x in sensitivity["results"]:
        assert math.isclose(x["requiredBudget"],max(0,x["capitalRatio"]*(sensitivity["rate"]+x["depreciation"])),rel_tol=1e-8,abs_tol=1e-8)
        assert x["gap"]>=0
    if sensitivity["nominalReference"]:assert sensitivity["nominalReference"]["usedAsRealBudget"] is False
    robust=scenario["robustness"]
    assert robust["state"]=="calculated" and len(robust["cases"])==5 and len(robust["variants"])==4
    assert page.locator("#dev-plan-sector-robustness").count()==1
    assert robust["gainVsUniform"]>=0 and robust["preferred"]
    for x in robust["variants"]:
        assert len(x["results"])==5
        assert math.isclose(x["worstTerminal"],min(y["terminalRealized"] for y in x["results"]))
        assert all(0<=y["terminalFraction"]<=1 and y["terminalImport"]<=y["params"]["importLimit"]+1e-5 for y in x["results"])
    eh=scenario["enterpriseHistory"]
    assert eh["state"]=="calculated" and eh["rows"]
    assert page.locator("#dev-plan-enterprise-history").count()==1
    assert eh["endYear"]==scenario["base"]["year"]+scenario["years"]
    for x in eh["rows"]:
        assert x["endYear"]==eh["endYear"] and x["years"]==eh["endYear"]-x["baseYear"]
        assert x["capacityVerified"] is False and x["supplyLinksVerified"] is False
        assert x["points"][-1]["year"]==x["baseYear"]
        if x["median"] is not None:assert len(x["rates"])>=3
    ca=scenario["chainAllocation"]
    assert ca["state"]=="calculated" and 3<=len(ca["results"])<=6
    assert page.locator("#dev-plan-chain-allocation").count()==1
    assert page.locator("#dev-plan-annual-allocation").count()==1
    assert page.locator("#dev-plan-joint-investment").count()==1
    joint=scenario["jointInvestment"]
    assert joint["jointFeasibility"]=="not_established"
    if scenario["years"]<=10 and scenario["annualAllocation"]["state"]=="calculated":
        assert joint["state"]=="calculated"
    if joint["state"]=="calculated":
        assert len(joint["periods"])==scenario["years"]
        assert joint["total"]>=joint["baseline"]-1e-5*max(1,joint["baseline"])
        assert joint["periods"][-1]["investment"]==0
    efficiency=page.locator("#dev-plan-investment-efficiency")
    assert efficiency.count()==1
    if joint["state"]=="calculated" and len(joint["periods"][0]["sectors"])*(2*scenario["years"]-1)<=220:
        efficiency.locator("summary").click()
        efficiency.get_by_role("button",name="Минимизировать инвестиции").click()
        with page.expect_download() as efficiency_download:
            page.locator("#dev-plan-download").click()
        efficiency_report=json.loads(Path(efficiency_download.value.path()).read_text())
        assert "investmentEfficiency" in efficiency_report, efficiency.inner_text()
        efficient=efficiency_report["investmentEfficiency"]
        cert=efficient["efficiency"]
        assert cert["state"]=="calculated" and cert["minimumInvestment"]<=cert["initialInvestment"]+1e-5*max(1,cert["initialInvestment"])
        assert abs(efficient["total"]-joint["total"])<=1e-5*max(1,joint["total"])
        assert cert["objectiveLoss"]<=1.1e-7
    frontier=page.locator("#dev-plan-investment-frontier")
    assert frontier.count()==1
    if joint["state"]=="calculated" and len(joint["periods"][0]["sectors"])*(2*scenario["years"]-1)<=190:
        frontier.locator("summary").click()
        frontier.get_by_role("button",name="Сравнить инвестиционные лимиты").click()
        with page.expect_download() as frontier_download:
            page.locator("#dev-plan-download").click()
        envelope=json.loads(Path(frontier_download.value.path()).read_text())["investmentFrontier"]
        assert envelope["state"]=="calculated"
        assert len(envelope["rows"]) in (1,5)
        assert envelope["rows"][0]["budget"]==0
        assert all(r["volume"]["total"]>=r["minimum"]["total"]-1e-5*max(1,envelope["totalTarget"]) for r in envelope["rows"])
        frontier.get_by_label("Суммарный спрос, %").fill("90")
        with page.expect_download() as frontier_reset:
            page.locator("#dev-plan-download").click()
        assert "investmentFrontier" not in json.loads(Path(frontier_reset.value.path()).read_text())
    finance=page.locator("#dev-plan-investment-finance")
    assert finance.count()==1
    if joint["state"]=="calculated":
        finance.locator("summary").click()
        finance.get_by_role("button",name="Проверить финансирование").click()
        with page.expect_download() as finance_download:
            page.locator("#dev-plan-download").click()
        cash=json.loads(Path(finance_download.value.path()).read_text())["investmentFinance"]
        assert cash["state"]=="calculated" and cash["financingEstablished"] is False
        assert cash["priceBasis"]=="2021" and cash["calendar"]=="jointInvestment"
        assert abs(cash["totals"]["unfunded"]-joint["investment"])<=1e-5*max(1,joint["investment"])
        assert cash["totals"]["credit"]==0 and cash["rows"][-1]["closing"]==0
        finance.get_by_role("button",name="Построить план с финансовыми ограничениями").click()
        with page.expect_download() as integrated_download:
            page.locator("#dev-plan-download").click()
        integrated_report=json.loads(Path(integrated_download.value.path()).read_text())
        assert "financeConstrainedPlan" in integrated_report, finance.inner_text()
        integrated=integrated_report["financeConstrainedPlan"]
        assert integrated["financial"]["within"] is True and integrated["financingEstablished"] is False
        assert integrated["investment"]<=1e-6 and integrated["total"]<=joint["total"]+1e-5*max(1,joint["total"])
        finance.get_by_label("Собственные средства в год").fill("100")
        with page.expect_download() as finance_reset:
            page.locator("#dev-plan-download").click()
        reset=json.loads(Path(finance_reset.value.path()).read_text())
        assert "investmentFinance" not in reset and "financeConstrainedPlan" not in reset
    priority=page.locator("#dev-plan-investment-priorities")
    assert priority.count()==1
    if joint["state"]=="calculated":
        priority.locator("summary").click()
        priority.get_by_role("button",name="Рассчитать приоритетный вариант").click()
        with page.expect_download() as policy_download:
            page.locator("#dev-plan-download").click()
        policy_report=json.loads(Path(policy_download.value.path()).read_text())
        policy=policy_report["investmentPriorities"]
        assert policy["mode"]=="minimum" and policy["state"]=="calculated"
        assert 0<=policy["minimumAttainment"]<=1
        assert len(policy["sectors"])==len(joint["periods"][0]["sectors"])
        priority.locator("input").first.fill("2")
        with page.expect_download() as reset_download:
            page.locator("#dev-plan-download").click()
        assert "investmentPriorities" not in json.loads(Path(reset_download.value.path()).read_text())
    substitution=page.locator("#dev-plan-supply-substitution")
    assert substitution.count()==1
    if scenario["sectorMix"]["state"]=="calculated":
        substitution.locator("summary").click()
        substitution.get_by_role("button",name="Рассчитать нарушение и замещение").click()
        with page.expect_download() as substitution_download:
            page.locator("#dev-plan-download").click()
        data=json.loads(Path(substitution_download.value.path()).read_text())
        assert "supplySubstitution" in data, substitution.inner_text()
        sub=data["supplySubstitution"]
        assert sub["state"]=="calculated" and sub["technologyVerified"] is False
        assert sub["base"]["realized"]>=sub["shock"]["realized"]-1e-5*max(1,sub["target"])
        assert sub["recovery"]["realized"]>=sub["shock"]["realized"]-1e-5*max(1,sub["target"])
        assert sub["recovery"]["netImports"]<=sub["recovery"]["importLimit"]+1e-5*max(1,sub["recovery"]["importLimit"])
        substitution.get_by_label("Предельная доля замещения, %").fill("70")
        with page.expect_download() as substitution_reset:
            page.locator("#dev-plan-download").click()
        assert "supplySubstitution" not in json.loads(Path(substitution_reset.value.path()).read_text())
        substitution.get_by_role("button",name="Сравнить все группы поставщиков").click()
        with page.expect_download() as network_download:
            page.locator("#dev-plan-download").click()
        network_report=json.loads(Path(network_download.value.path()).read_text())
        assert "supplyNetwork" in network_report, substitution.inner_text()
        network=network_report["supplyNetwork"]
        assert network["technologyVerified"] is False and network["enterpriseNetworkEstablished"] is False
        assert len(network["outages"])==len(network["alternatives"])==len(network["names"])
        assert all(a["lost"]>=0 for a in network["outages"])
        assert all(a["gain"]>=0 for a in network["alternatives"])
        assert [a["lost"] for a in network["outages"]]==sorted((a["lost"] for a in network["outages"]),reverse=True)
        substitution.get_by_label("Снижение мощности, %").fill("40")
        with page.expect_download() as network_reset:
            page.locator("#dev-plan-download").click()
        assert "supplyNetwork" not in json.loads(Path(network_reset.value.path()).read_text())
        substitution.get_by_role("button",name="Приоритеты восстановления отраслей").click()
        with page.expect_download() as restoration_download:
            page.locator("#dev-plan-download").click()
        restored=json.loads(Path(restoration_download.value.path()).read_text())
        assert "supplyCriticality" in restored, substitution.inner_text()
        c=restored["supplyCriticality"]
        assert c["state"]=="calculated" and c["enterpriseLinksEstablished"] is False
        assert sorted(c["restorationOrder"])==list(range(len(c["rows"])))
        assert c["combined"]["total"]<=c["base"]["total"]+1e-5*max(1,c["target"])
        assert all(r["isolatedLoss"]>=0 and r["restorationGain"]>=0 for r in c["rows"])
        if c["laborLimit"] is not None:
            assert all(x["laborUsed"]<=c["laborLimit"]+1e-5*max(1,c["laborLimit"]) for x in [c["base"],c["combined"]]+[r[k] for r in c["rows"] for k in ["single","restore"]])
        substitution.get_by_label("Снижение мощности, %").fill("30")
        with page.expect_download() as restoration_reset:
            page.locator("#dev-plan-download").click()
        assert "supplyCriticality" not in json.loads(Path(restoration_reset.value.path()).read_text())
    allocation=scenario["annualAllocation"]
    assert allocation["jointFeasibility"]=="not_established"
    if allocation["state"]=="calculated":
        assert len(allocation["periods"])==scenario["years"]
        assert all(p["protected"]>=p["proportional"]-1e-5 for p in allocation["periods"])
    for x in ca["results"]:
        assert x["allocated"]>=x["proportional"]-1e-6*max(1,ca["target"])
        assert x["imports"]<=x["importLimit"]+1e-6*max(1,x["importLimit"])
        assert all(z["allocated"]<=z["target"]+1e-6*max(1,z["target"]) and z["output"]<=z["capacity"]+1e-6*max(1,z["capacity"]) for z in x["sectors"])
    ef=page.locator("#dev-plan-enterprise-finance")
    assert ef.count()==1
    context=scenario["enterpriseFinance"]
    assert context["financingEstablished"] is False and context["productMappingEstablished"] is False
    if context["state"]=="calculated":
        assert context["source"]["sha256"]==manifest["files"]["sme-finance.json"]["sha256"]
        assert sum(r["paired"] for r in context["rows"])==context["total"]["paired"]
        assert int(context["total"]["incomeCents"])-int(context["total"]["expenseCents"])==int(context["total"]["balanceCents"])
        ef.locator("summary").click()
        assert "Финансовый год" in ef.inner_text()
    bank=page.locator("#dev-plan-bank-evidence")
    assert bank.count()==1
    evidence=scenario["bankEvidence"]
    assert evidence["financingEstablished"] is False
    if evidence["state"]=="calculated":
        assert evidence["source"]["sha256"]==manifest["files"]["bank-profit.json"]["sha256"]
        assert 0<evidence["matched"]<=evidence["cohort"]
        for metric in evidence["totals"]:
            assert 0<=metric["paired"]<=evidence["matched"]
            if metric["paired"]:
                assert int(metric["current"])-int(metric["previous"])==int(metric["delta"])
        bank.locator("summary").click()
        assert "Охват когорты" in bank.inner_text()
    decisions=scenario["decisions"]
    assert decisions["state"]=="calculated" and decisions["rows"][0]["id"]=="requested"
    assert page.locator("#dev-plan-decisions").count()==1
    assert all(len(x["checks"])==7 and x["financingEstablished"] is False and x["integratedFeasibilityEstablished"] is False for x in decisions["rows"])
    for x in decisions["rows"]:
        if x["id"] in decisions["preferred"]:
            assert x["id"].startswith("product-") and all(c["state"]=="within" for c in x["checks"][:5])
    finite_result(scenario)
    page.locator("#dev-plan-watch-save").click()
    saved=page.evaluate("JSON.parse(localStorage.getItem('economic-development-watch-v1'))")
    assert saved["endYear"]==scenario["base"]["year"]+scenario["years"] and len(saved["versions"])==1
    assert "Цель сохранена" in page.locator("#dev-plan-watch-status").inner_text()
    journal=saved["versions"][0]["research"]
    assert journal["tasksState"]=="calculated" and journal["admissionState"]=="calculated"
    assert len(journal["tasks"])==scenario["agentBridge"]["counts"]["tasks"]
    assert journal["hashes"]["economic-ai-agents.json"]==manifest["files"]["economic-ai-agents.json"]["sha256"]
    assert page.locator("#dev-plan-research-history").count()==1

    if page.locator("#dev-plan-decision-recheck-run").is_enabled():
        page.locator("#dev-plan-decision-recheck").locator("summary").click()
        page.locator("#dev-plan-decision-recheck-run").click()
        assert "Исходная цель и история не изменены" in page.locator("#dev-plan-decision-recheck-result").inner_text()
    page.locator("#dev-plan-decision-ai").click()
    assert "Исходная цель и статус решения" in page.locator("#gea-model-preview").inner_text()
    assert "Альтернативы с продуктовыми мощностями" in page.locator("#gea-model-preview").inner_text()
    assert "Подготовлено к передаче: 5 из 5" in page.locator("#gea-model-preview").inner_text()
    page.locator("#gea-model-discard").click()
    assert not page.locator("#gea-panel").is_visible()
    page.locator("#dev-plan-download-ai").click()
    assert manifest["data_fingerprint"] in page.locator("#gea-model-preview").inner_text()
    assert "Сценарии развития России" in page.locator("#gea-model-preview").inner_text()
    assert "Территориальные и финансовые условия" in page.locator("#gea-model-preview").inner_text()
    assert "Подготовлено к передаче: 5 из 5" in page.locator("#gea-model-preview").inner_text()
    assert "Условные бюджетные варианты" in page.locator("#gea-model-preview").inner_text()
    assert page.locator("#gea-model-local-summary").is_visible()
    page.locator("#gea-model-local-summary").click()
    output=page.locator("#gea-model-output")
    assert "Локальная выборка из расчёта" in output.inner_text()
    assert "Сценарии развития России" in output.inner_text()
    assert "Условные бюджетные варианты" in output.inner_text()
    assert output.locator("article").count()==5
    assert output.locator("article a").count()==5
    assert page.locator("#gea-model-send").is_visible()
    page.locator("#dev-plan-question").fill("Сценарии развития России на 5 лет с приоритетом промышленности")
    assert page.locator("#dev-plan-download-ai").is_disabled()
    assert not page.locator("#gea-model-send").is_visible()
    assert not page.locator("#gea-panel").is_visible()
    assert page.locator("#dev-plan-download").is_disabled()
    page.locator("#dev-plan-run").click()
    page.wait_for_function("!document.querySelector('#dev-plan-run').disabled")
    assert page.locator("#dev-plan-download").is_disabled()
    assert "Другие цели пока не рассчитываются" in page.locator("#dev-plan-status").inner_text()
    # Simulate one previous input revision without changing real server data.
    page.evaluate("""()=>{const key='economic-development-watch-v1',w=JSON.parse(localStorage.getItem(key));w.versions[0].inputs.hashes['capital-data.json']='0'.repeat(64);w.versions[0].verified=w.versions[0].verified.filter(x=>x!=='capital-data.json');localStorage.setItem(key,JSON.stringify(w));}""")
    page.goto("http://localhost:8765/scenario.html#development-planner",wait_until="load")
    page.wait_for_function("document.querySelector('#dev-plan-watch-status').textContent.includes('новая версия сохранена')",timeout=60000)
    saved2=page.evaluate("JSON.parse(localStorage.getItem('economic-development-watch-v1'))")
    assert len(saved2["versions"])==2 and saved2["endYear"]==saved["endYear"]
    assert saved2["versions"][-1]["inputs"]["hashes"]["capital-data.json"]==manifest["files"]["capital-data.json"]["sha256"]
    assert "Последний пересмотр" in page.locator("#dev-plan-watch-history").inner_text()
    # A research-only revision must also trigger an update.
    page.evaluate("""()=>{const key='economic-development-watch-v1',w=JSON.parse(localStorage.getItem(key));w.versions.at(-1).research.hashes['economic-ai-agents.json']='0'.repeat(64);w.versions.at(-1).research.verified=w.versions.at(-1).research.verified.filter(x=>x!=='economic-ai-agents.json');localStorage.setItem(key,JSON.stringify(w));}""")
    page.goto("http://localhost:8765/scenario.html#development-planner",wait_until="load")
    page.wait_for_function("document.querySelector('#dev-plan-watch-status').textContent.includes('новая версия сохранена')",timeout=60000)
    saved3=page.evaluate("JSON.parse(localStorage.getItem('economic-development-watch-v1'))")
    assert len(saved3["versions"])==3 and saved3["endYear"]==saved["endYear"]
    assert saved3["versions"][-1]["research"]["hashes"]["economic-ai-agents.json"]==manifest["files"]["economic-ai-agents.json"]["sha256"]
    assert "Исследовательские источники изменились: 1" in page.locator("#dev-plan-watch-history").inner_text()
    page.locator("#dev-plan-watch-stop").click()
    assert page.evaluate("localStorage.getItem('economic-development-watch-v1')") is None
    from urllib.parse import urlencode
    params={}
    for prefix in ("sp-potential","sp-investment","sp-policy","sp-fiscal","sp-credit","sp-integrated"):
        params[prefix+"-year"]=year
        params[prefix+"-product"]=product
    page.goto("http://localhost:8765/sector-passports.html?"+urlencode(params)+"#sp-integrated",wait_until="load")
    page.wait_for_function("document.querySelector('#sp-integrated details').open")
    replay_samples={}
    for section,(button,source) in models.items():
        open_panel(page,section)
        data=export(page,button,source)
        finite_result(data["result"])
        if section in ('sp-investment','sp-policy','sp-fiscal','sp-credit'):
            replay_samples[section.removeprefix('sp-')]=data
        preview_packet(page,button,data,source)
        if section=="sp-integrated":
            page.locator("#"+button+"-ai").click()
            assert manifest["data_fingerprint"] in page.locator("#gea-model-preview").inner_text()
            assert page.locator("#gea-model-send").is_visible()
            # Local preview only; no cloud requests.
            for variant in ("A","B"):
                r=data["result"][variant]
                assert all(abs(row["residual"])<1e-6*max(1,abs(row["resource"])) for row in r["rows"])
                t=r["totals"]
                assert math.isclose(t["producerPV"]+t["publicPV"]+t["bankPV"],t["resourcePV"],rel_tol=1e-8,abs_tol=1e-6)
    # Changing input must invalidate the previous export until a fresh calculation.
    field=page.locator("#sp-integrated-form input[type=number]").first
    field.fill("3")
    assert page.locator("#sp-integrated-export").is_disabled()
    page.evaluate("""()=>{window.__staleSectorPacket=false;document.addEventListener("economic-model-evidence",()=>{window.__staleSectorPacket=true},{once:true,capture:true});}""")
    page.locator("#sp-integrated-export-ai").evaluate("(el)=>el.click()")
    assert not page.evaluate("window.__staleSectorPacket")
    page.locator("#sp-integrated-form button[type=submit]").click()
    d=export(page,"sp-integrated-export","capital-data.json")
    assert len(d["result"]["A"]["rows"])==3
    # Export another genuine experiment on the same base with changed policy, not changed horizon.
    page.locator("#sp-integrated-form input[type=number]").first.fill("8")
    page.locator("#sp-integrated-form button[type=submit]").click()
    first=export(page,"sp-integrated-export","capital-data.json")
    policy=page.locator("#sp-integrated-fields input[aria-label='Грант Б']")
    policy.fill("4")
    page.locator("#sp-integrated-form button[type=submit]").click()
    second=export(page,"sp-integrated-export","capital-data.json")
    page.goto("http://localhost:8765/research-projects.html",wait_until="load")
    page.locator("#rp-title").fill("Экономический эксперимент")
    page.locator("#rp-create").click()
    project=page.locator("#rp-select").input_value()
    for i,record in enumerate((first,second)):
        page.locator("#rp-exp-kind").select_option("integrated")
        page.locator("#rp-exp-title").fill("Опыт "+str(i+1))
        page.locator("#rp-exp-file").set_input_files({"name":"experiment.json","mimeType":"application/json","buffer":json.dumps(record).encode()})
        page.wait_for_function("(n)=>document.querySelectorAll('#rp-exp-a option').length===n",arg=i+1)
    page.locator("#rp-exp-compare").click()
    assert page.locator("#rp-exp-results tbody tr").count()==10
    with page.expect_download() as report:
        page.locator("#rp-exp-report").click()
    assert "Полный протокол второго эксперимента" in Path(report.value.path()).read_text()
    page.reload(wait_until="load")
    page.locator("#rp-select").select_option(project)
    assert page.locator("#rp-exp-a option").count()==2
    page.get_by_role("button",name="Перепроверить расчёт: Опыт 1",exact=True).click()
    page.wait_for_function("document.querySelector('#rp-exp-list').textContent.includes('Результат воспроизведён')",timeout=30000)
    with page.expect_download() as backup:
        page.locator("#rp-export").click()
    assert len(json.loads(Path(backup.value.path()).read_text())["projects"][0]["experiments"])==2
    broken=json.loads(json.dumps(first))
    broken["result"]["A"]["rows"][0]["producer"]+=5
    page.locator("#rp-exp-kind").select_option("integrated")
    page.locator("#rp-exp-title").fill("Изменённый протокол")
    page.locator("#rp-exp-file").set_input_files({"name":"changed.json","mimeType":"application/json","buffer":json.dumps(broken).encode()})
    page.wait_for_function("document.querySelectorAll('#rp-exp-a option').length===3")
    page.get_by_role("button",name="Перепроверить расчёт: Изменённый протокол",exact=True).click()
    page.wait_for_function("document.querySelector('#rp-exp-list').textContent.includes('Результат не воспроизведён')",timeout=30000)
    assert "result.A.rows.0.producer" in page.locator("#rp-exp-list").inner_text()
    for kind,record in replay_samples.items():
        page.locator('#rp-exp-kind').select_option(kind)
        page.locator('#rp-exp-title').fill('Проверка '+kind)
        page.locator('#rp-exp-file').set_input_files({'name':kind+'.json','mimeType':'application/json','buffer':json.dumps(record).encode()})
        check=page.get_by_role('button',name='Перепроверить расчёт: Проверка '+kind,exact=True)
        check.wait_for()
        check.click()
        page.wait_for_function("(kind)=>{const e=[...document.querySelectorAll('#rp-exp-list button')].find(x=>x.getAttribute('aria-label')==='Перепроверить расчёт: Проверка '+kind);return e?.nextElementSibling?.textContent.includes('Результат воспроизведён')}",arg=kind,timeout=30000)
    assert len(replay_samples)==4
    # Add an actual archive bibliography entry and produce a statistical report.
    page.goto("http://localhost:8765/papers.html",wait_until="load")
    page.wait_for_function("document.querySelectorAll('#paper-project option').length>1",timeout=30000)
    page.locator("#paper-project").select_option(project)
    page.locator("#papers .paper-project-add").first.click()
    assert "Сохранено в проекте: 1" in page.locator("#paper-project-status").inner_text()
    page.goto("http://localhost:8765/report-builder.html",wait_until="load")
    page.wait_for_function("document.querySelector('#report-count').textContent.includes('Найдено')")
    page.locator("#report-query").fill("NY.GDP.MKTP.KD")
    page.locator("#report-series").select_option("wdi:NY.GDP.MKTP.KD")
    page.locator("#report-add").click()
    page.locator("#report-confirm").check()
    page.locator("#report-run").click()
    page.wait_for_function("!document.querySelector('#report-json').disabled",timeout=30000)
    with page.expect_download() as stat:
        page.locator("#report-json").click()
    page.goto("http://localhost:8765/research-projects.html",wait_until="load")
    page.locator("#rp-select").select_option(project)
    page.locator("#rp-syn-file").set_input_files({"name":"economic-report.json","mimeType":"application/json","buffer":Path(stat.value.path()).read_bytes()})
    page.wait_for_function("!document.querySelector('#rp-syn-build').disabled")
    page.locator("#rp-syn-question").fill("Как связаны допущения и динамика выпуска?")
    page.locator("#rp-syn-build").click()
    assert page.locator("#rp-syn-preview article").count()==5
    page.wait_for_function("document.querySelector('#rp-syn-check-status').textContent.includes('Статистический ряд: совпадает с повторным расчётом')",timeout=30000)
    assert "Эксперимент: совпадает с повторным расчётом" in page.locator("#rp-syn-check-status").inner_text()
    assert not page.locator("#rp-syn-ai").is_disabled()
    with page.expect_download() as syn:
        page.locator("#rp-syn-save").click()
    assert "Статистические наблюдения" in Path(syn.value.path()).read_text()
    assert 'Сверка с опубликованными данными' in Path(syn.value.path()).read_text()
    page.locator("#rp-syn-ai").click()
    assert page.locator("#gea-model-send").is_visible()
    assert "Как связаны допущения" in page.locator("#gea-model-preview").inner_text()
    assert "Значения сверены с опубликованным снимком" in page.locator("#gea-model-preview").inner_text()
    assert "Повторный расчёт совпал" in page.locator("#gea-model-preview").inner_text()
    # Do not send the materials to the external provider.
    page.locator("#rp-syn-question").evaluate("(el)=>{el.value='Новый вопрос';el.dispatchEvent(new Event('input',{bubbles:true}))}")
    assert page.locator("#rp-syn-ai").is_disabled()
    assert not page.locator("#gea-model-evidence").is_visible()
    modified=json.loads(Path(stat.value.path()).read_text())
    row=next(r for r in modified["series"][0]["summary"]["rows"] if r["value"] is not None)
    row["value"]+=max(1,abs(row["value"])*.001)
    page.locator("#rp-syn-file").set_input_files({"name":"changed-report.json","mimeType":"application/json","buffer":json.dumps(modified).encode()})
    page.wait_for_function("!document.querySelector('#rp-syn-build').disabled")
    page.locator("#rp-syn-build").click()
    page.wait_for_function("document.querySelector('#rp-syn-check-status').textContent.includes('Статистический ряд: обнаружены расхождения')",timeout=30000)
    assert page.locator("#rp-syn-ai").is_disabled()
    assert not page.locator("#rp-syn-save").is_disabled()
    page.locator("#rp-syn-question").fill("Изменённый вопрос")
    page.locator("#rp-syn-build").click()
    page.wait_for_function("document.querySelector('#rp-syn-check-status').textContent.includes('Статистический ряд: обнаружены расхождения')",timeout=30000)
    assert page.locator("#rp-syn-ai").is_disabled()
    # User-supplied test passage is synthetic, not a quotation attributed to the actual article.
    page.locator("#rp-lit-location").evaluate("(el)=>{el.closest('details').open=true}")
    page.locator("#rp-lit-location").fill("Тестовый фрагмент, не цитата")
    page.locator("#rp-lit-quote").fill("Инвестиции и кредитование: синтетический текст для проверки поиска.")
    page.locator("#rp-lit-add").click()
    assert page.locator("#rp-lit-list details").count()==1
    page.locator("#rp-lit-query").fill("инвестиции")
    page.locator("#rp-lit-search").click()
    assert page.locator("#rp-lit-results article").count()==1
    with page.expect_download() as excerpts:
        page.locator("#rp-lit-export").click()
    assert "синтетический текст" in Path(excerpts.value.path()).read_text()
    page.locator("#rp-lit-ai").click()
    page.wait_for_function("document.querySelector('#gea-model-preview').textContent.includes('SHA-256 подборки фрагментов')")
    assert "синтетический текст" in page.locator("#gea-model-preview").inner_text()
    page.locator("#rp-lit-query").fill("Другой запрос")
    assert not page.locator("#gea-model-evidence").is_visible()
    page.reload(wait_until="load")
    page.locator("#rp-select").select_option(project)
    assert page.locator("#rp-lit-list details").count()==1
    assert not errors,errors

    for route,section,button,source in (
        ("technology.html","tech-appraisal","tech-appraisal-export","price-data.json"),
        ("labor.html","labor-workforce","workforce-export","labor-data.json"),
        ("prices.html","trade-exposure","trade-exposure-export","price-data.json"),
        ("territorial-plan.html","territorial-placement","placement-export","regional-manufacturing.json"),
    ):
        page.goto("http://localhost:8765/"+route,wait_until="load")
        panel=open_panel(page,section)
        if section=="territorial-placement":
            page.wait_for_function("document.querySelectorAll('#placement-fields input').length>0",timeout=30000)
            panel.locator("button[type=submit]").click()
        d=export(page,button,source)
        finite_result(d["result"])
        preview_packet(page,button,d,source)
        assert not errors,errors
    page.close()
    mobile=browser.new_page(viewport={"width":390,"height":844},accept_downloads=True)
    mobile.goto("http://localhost:8765/sector-passports.html?"+urlencode(params),wait_until="load")
    assert mobile.locator("#sp-investment details").get_attribute("open") is None
    mobile.locator(".rm-quick-nav a[href='#sp-investment']").click()
    assert mobile.locator("#sp-investment details").get_attribute("open") is not None
    ready(mobile,"sp-investment-export")
    assert mobile.locator("body").evaluate("(el)=>el.scrollWidth <= window.innerWidth+2")
    for width in (320,390,768,1440):
        mobile.set_viewport_size({"width":width,"height":844})
        mobile.goto("http://localhost:8765/research-projects.html",wait_until="load")
        nav=mobile.locator(".rp-quick-nav")
        assert nav.locator("a").count()==6
        for target in ("rp-project","rp-sources","rp-literature","rp-experiments","rp-synthesis","rp-backup"):
            link=nav.locator("a[href='#"+target+"']")
            link.click()
            assert mobile.evaluate("location.hash")=="#"+target
            assert mobile.locator("#"+target).is_visible()
        assert mobile.locator("#rp-csv").is_visible()
        assert mobile.locator("#rp-syn-ai").is_visible()
        assert mobile.locator("#rp-exp-file").is_visible()
        assert mobile.locator("#rp-export").is_visible()
        assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth+2"),width
        mobile.locator("#rp-lit-location").evaluate("(el)=>{el.closest('details').open=true}")
        assert mobile.locator("#rp-lit-quote").is_visible()
        assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth+2"),width
    for width in (320,390,768,1440):
        mobile.set_viewport_size({"width":width,"height":844})
        mobile.goto("http://localhost:8765/technology.html",wait_until="load")
        ready(mobile,"tech-appraisal-export")
        ready(mobile,"sub-run")
        for selector in ("#tech-appraisal-group","[id^='sub-share-']","[id^='sub-ratio-']"):
            controls=mobile.locator(selector)
            assert controls.count()>0,selector
            assert controls.evaluate_all("(els)=>els.every(e=>e.getAttribute('aria-label')||e.labels?.length)"),selector
        assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth+3"),width
        assert mobile.locator("#tech-appraisal-group").evaluate("(el)=>el.getBoundingClientRect().right <= innerWidth+3"),width
        # The table stays independently scrollable; the page must not clip its controls.
        assert mobile.locator("#domestic-substitution .table-scroll").first.evaluate("(el)=>getComputedStyle(el).overflowX==='auto'")
    # Measure deterministic request savings on a real published snapshot.
    mobile.goto("http://localhost:8765/research-projects.html",wait_until="load")
    cache_result=mobile.evaluate("""async()=>{
      const manifest=await Provenance.validateManifest(await load('data-manifest.json'));
      const reader=Provenance.createReader();
      const original=window.fetch;let count=0;
      window.fetch=(...args)=>{if(String(args[0]).endsWith('capital-data.json'))count++;return original(...args)};
      try{
       const a=await reader.get(manifest,'capital-data.json',root),b=await reader.get(manifest,'capital-data.json',root);
       const cached=count;
       const same=JSON.stringify(a.data)===JSON.stringify(b.data)&&a.data!==b.data;
       reader.clear();
       await reader.get(manifest,'capital-data.json',root);
       return {cached,afterClear:count,same};
      }finally{window.fetch=original}
    }""")
    assert cache_result=={"cached":1,"afterClear":2,"same":True},cache_result
    browser.close()
print("Sector model browser acceptance: 12 reproducible exports and AI evidence packets, input invalidation, mobile navigation")
