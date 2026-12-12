import os
import json
import shutil
import sys
from collections import Counter
from html import escape
from pathlib import Path
import monitor as m
import industry
import indicators
import literature
import cbr_data
import national
import historical
import industrial_data
import sector_passports
import routes
import navigation
import regional_geo
import facility_data
import enterprise_sources
import amur_enterprises
import bank_registry
import company_sources
import company_import
import company_index
import industrial_parks
import park_certificates
import sme_regions
import district_geo
import programmes
import budget_diagnostics
import programme_evidence
import labor_data
import price_data
import forecast
import capital_data
import finance_data
import financial_state
import cost_structure
import food_balance
import electricity_balance
import data_registry
import method_passports
import wdi_metadata
import provenance
import search_discovery

out = Path("public")
out.mkdir(exist_ok=True)
shutil.copy("favicon.svg",out/"favicon.svg")
m.init()
import source_transport,source_journal,source_pipeline
transport_buffer=source_journal.BufferedJournal(m.DB)
source_transport.configure_journal(transport_buffer)
import_buffer=source_pipeline.Buffer(m.DB)
source_pipeline.configure(import_buffer)
if "--refresh" in sys.argv:
    m.collect_all()

def write(name, data):
    (out / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))

public_pages = set()
server_chat_meta = search_discovery.server_chat_meta(os.getenv("ECONOMIC_AI_SERVER_URL", "")) + search_discovery.server_search_meta(os.getenv("ECONOMIC_AI_SEARCH_URL", ""))

verification = search_discovery.verification_meta(os.getenv("YANDEX_VERIFICATION", ""), os.getenv("GOOGLE_SITE_VERIFICATION", ""))

def page(name, body):
    import re
    from html import unescape
    body=method_passports.links(body,name)
    body=navigation.section_index(name,navigation.atlas_tools(name,body))
    match=re.search(r"<h1[^>]*>(.*?)</h1>",body,re.S)
    title=unescape(re.sub(r"<[^>]+>","",match.group(1))) if match else "Экономический обзор России"
    shell=Path("shell.html").read_text()
    seo = search_discovery.metadata(name, title, body)
    public_pages.add(name)
    (out / name).write_text(shell.replace("<!--TITLE-->",seo["title"]).replace("<!--SEO-->",seo["head"]+server_chat_meta+(verification if name == "index.html" else "")).replace("<!--NAV-->",navigation.primary(name)).replace("<!--SECTION-NAV-->",navigation.secondary(name)).replace("<!--PAGE-GUIDE-->",navigation.guide(name)).replace("<!--BODY-->",body),encoding="utf-8")

with m.connect() as db:
    articles = [dict(r) for r in db.execute("""select a.title,a.url,a.published,a.seen,a.source,
        group_concat(t.topic,' · ') as topics from articles a left join topics t on t.article=a.id
        group by a.id order by a.published desc,a.id desc""")]
    for row in articles:
        if row["source"] == "Правительство РФ":
            row["source"] = "Правительство России"
    write("archive.json",articles)
    programmes.publish(page,out,articles,m.now())
    news = Counter(r["source"] for r in articles if r["source"] != m.legislation.SOURCE)
    checks = [dict(r) for r in db.execute("select * from checks order by url")]
    days = []
    if db.execute("select 1 from sqlite_master where name='legal_days'").fetchone():
        days = [dict(r) for r in db.execute("""select d.*, (select count(*) from legal l where l.day=d.day) stored
            from legal_days d order by day desc""")]
    coverage = "<h2>Сверка по дням</h2><p>Охват с 20 ноября 2026 года. Текущий день пополняется по мере публикации.</p><table><tr><th>Дата</th><th>Портал</th><th>Архив</th><th>Результат</th></tr>"
    for d in days:
        total = d["expected"] if d["expected"] is not None else "—"
        coverage += f"<tr><td>{d['day']}</td><td>{total}</td><td>{d['stored']}</td><td>{escape(d['error'] or 'Номера совпали')}</td></tr>"
    page("laws.html",m.legislation.journal(db).replace("/archive?", "index.html?").replace("<h2>История проверок",coverage+"</table><h2>История проверок"))
    sources = m.app({"PATH_INFO":"/sources"},lambda *args:None)[0].decode().split("<main>")[1].split("</main>")[0]
    table = "<h2>Охват новостного архива</h2><table><tr><th>Источник</th><th>Записей</th><th>Последняя публикация</th></tr>"
    for source,count in news.most_common():
        last = max(r["published"] or "" for r in articles if r["source"]==source)
        table += f"<tr><td>{escape(source)}</td><td>{count}</td><td>{escape(last)}</td></tr>"
    page("sources.html",'<p><a href="freshness.html">Календарь и контроль обновлений всех наборов</a></p>'+sources+table+"</table>")
    latest=[dict(r) for r in db.execute("""select code,year,value,seen from
        (select *,row_number() over(partition by code,year order by seen desc) rn from annual)
        where rn=1 order by year""")]
    comparison = {code: dict(title=meta[1], unit=meta[2], values={}) for code, meta in indicators.META.items()}
    for r in latest:
        if r["code"] in comparison and int(r["year"]) >= 1991 and r["value"] is not None:
            comparison[r["code"]]["values"][r["year"]] = r["value"]
    write("compare.json", comparison)
    indicators.publish(page,out,latest,checks)
    checks_by_url={r["url"]:r for r in checks}
    withdrawn={}
    for r in latest:
        if r["value"] is None and int(r["year"])>=1991:withdrawn.setdefault(r["code"],[]).append(int(r["year"]))
    catalog={}
    for code,meta in indicators.META.items():
        url=f"https://api.worldbank.org/v2/country/RUS/indicator/{code}?format=json&per_page=200"
        c=checks_by_url.get(url,{})
        catalog[code]={"theme":meta[0],"title":meta[1],"unit":meta[2],"agency":meta[3],"source":url,"checked":c.get("checked"),"success":c.get("success"),"status":c.get("status","Ожидается загрузка"),"withdrawn":withdrawn.get(code,[])}
    write("catalog.json",catalog)
    wdi_metadata.sync(db,set(catalog),m.now(),"--refresh" in sys.argv,out)
    import economic_ai_discovery
    economic_ai_discovery.publish(out,Path('../history/published'),set(catalog),m.now(),'--refresh' in sys.argv)
    import statistical_discovery_coverage
    statistical_discovery_coverage.publish(page,out,m.now())
    write("stats.json",{"series":m.SERIES,"values":[r for r in latest if r["code"] in m.SERIES and r["value"] is not None]})
    import independent_trade
    independent_trade.publish(db,out,m.now(),"--refresh" in sys.argv)
    import independent_ember
    independent_ember.publish(db,out,m.now(),"--refresh" in sys.argv)
    literature.sync(db,m.now(),"--refresh" in sys.argv)
    literature.reclassify(db)
    papers=[dict(r) for r in db.execute("select * from literature order by published desc,title,doi")]
    literature.enrich(db,papers)
    import economic_abstracts
    for paper in papers:
        if not economic_abstracts.eligible(paper,m.now()):paper.pop('licensed_abstract',None)
    import literature_quality
    literature_quality.decorate(papers,m.now())
    import openalex_access
    openalex_access.sync(db,papers,m.now(),"--refresh" in sys.argv)
    journal_counts=Counter(r["journal"] for r in papers)
    journal_checks=[dict(r,journal=literature.JOURNALS.get(r["issn"],r["issn"]),count=journal_counts[literature.JOURNALS.get(r["issn"],r["issn"])]) for r in db.execute("select * from journal_checks")]
    import literature_resume
    write("literature.json",dict(articles=papers,checks=journal_checks,registry=literature.registry(),queue=literature_resume.passport(db,literature.JOURNALS),service=literature.service_status(db,m.now()),links=literature.audit_links(db,m.now(),"--refresh" in sys.argv)))
    import journal_evidence
    journal_evidence.publish(page,out,db,m.now())
    literature_quality.publish(page,out,m.now())
    page("papers.html",Path("papers.html").read_text().replace("<h1>","<p><a href=\"journal-evidence.html\">Классификация журналов и история редакций</a> · <a href=\"open-research.html\">Открытые научные публикации DOAJ</a></p><h1>",1))
    active = {feed[2] for feed in m.FEEDS}
    failures=[r["url"] for r in checks if (r["url"] in active or "api.worldbank.org" in r["url"]) and r["status"].startswith("Ошибка")]
    failures.extend(r["journal"]+" · "+r["status"] for r in journal_checks if r["status"]!="Проверено")
    failures.extend("Правовой портал "+d["day"] for d in days if d["error"])
    failures.extend(industrial_data.publish(db,m.now(),out,"--refresh" in sys.argv))
    industrial=json.loads((out/"industrial.json").read_text())
    # Use the official systematic workbook ahead of obsolete bulletin URLs.
    primary=industrial_data.aggregate_months(industrial,[])
    industry_error = industry.collect(db,m.now()) if "--refresh" in sys.argv and not primary else ""
    if industry_error:
        failures.append("Месячная промышленность · " + industry_error)
    db.execute("create table if not exists industry_month(period text,value real,url text,seen text,primary key(period,value,url))")
    db.execute("create table if not exists industry_verified(period text,value real,url text,checked text,primary key(period,value,url))")
    months = [dict(r) for r in db.execute("""select m.period,m.value,m.url,v.checked as verified
        from (select *,row_number() over(partition by period order by seen desc,rowid desc) rn from industry_month) m
        left join industry_verified v on m.period=v.period and m.value=v.value and m.url=v.url
        where m.rn=1 order by m.period""")]
    if primary:
        months=industrial_data.aggregate_months(industrial,months)
    for row in months:
        alternative=industry.ALTERNATIVES.get(row["period"])
        if not row.get("sheet") and alternative and abs(alternative[0]-row["value"])<1e-8:
            row["alternative_url"]=alternative[1]
    write("industry.json", months)
    cbr_data.publish(db,m.now(),out,"--refresh" in sys.argv)
    for c in json.loads((out/"cbr.json").read_text()).values():
        if c["status"].startswith("Ошибка"):
            failures.append(c["title"]+" · "+c["status"])
    failures.extend(national.publish(db,m.now(),out,"--refresh" in sys.argv))
    import regional_manufacturing
    manufacturing=regional_manufacturing.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
    if manufacturing["status"].startswith("Ошибка"):failures.append("Отраслевая структура регионов · "+manufacturing["status"])
    import regional_industry_extra
    mining_energy=regional_industry_extra.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
    if mining_energy["status"].startswith("Ошибка"):failures.append("Добыча и энергетика регионов · "+mining_energy["status"])
    failures.extend(historical.publish(db,m.now(),out,"--refresh" in sys.argv))
    write("status.json",dict(built=m.now(),failures=failures,checks=checks,days=days,news=news))
regional_geo.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
facility_data.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
enterprise_sources.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
amur_enterprises.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
bank_directory=bank_registry.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import bank_archive_summary
bank_archive_data=bank_archive_summary.publish(out,Path('../history/published'),os.environ.get('BANK_ARCHIVE_SOURCE'))
import bank_disclosure
bank_disclosure.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv,bank_directory)
import bank_capital
import bank_form_queue
bank_coverage_priority=bank_form_queue.coverage(Path("../history/published"))
bank_capital_snapshot=bank_capital.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv,bank_directory,counts=bank_coverage_priority)
import bank_capital_history
bank_capital_history.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv,bank_directory,bank_capital_snapshot)
import bank_balance
bank_balance.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv,bank_directory,counts=bank_coverage_priority)
import bank_profit
bank_profit.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv,bank_directory,counts=bank_coverage_priority)
company_sources.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
company_import.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import company_names
company_names.publish(out,Path("../history/published"))
import group_passports
group_passports.publish(out)
import corporate_watch
corporate_watch.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import corporate_discovery
corporate_discovery.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
industrial_parks.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
park_certificates.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
sme_regions.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import sme_matrix
sme_matrix.publish(out,Path("../history/published"))
import sme_finance_public
sme_finance_public.publish(out,Path("../history/published"))
import sme_profile_public
sme_profile_public.publish(out,Path("../history/published"),os.environ.get("SME_PROFILE_SOURCE"))
district_geo.publish(out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
for name in ["iv-comparison.html","iv-lab.html","independent-statistics.html","banks.html","company-atlas.html","desk.html","research-projects.html","compare.html","statistics.html","diagnostics.html","diagnostic-backtest.html","scenario.html","plan-feasibility.html","horizon-feasibility.html","cost-decomposition.html","territorial-plan.html","planning-centre.html","plan-register.html","public-plan-fact.html","deviation-monitor.html","plan-comparison.html","plan-diagnostics.html","analyst-cockpit.html","plan-report.html","methodology.html","national.html","historical.html","economic-map.html","news-map.html","facility-map.html","industrial-parks.html","district-map.html","search.html","economic-search.html","glossary.html","industrial.html","sector-passports.html","regional-manufacturing.html","prices.html","technology.html","forecast.html","index-builder.html","report-builder.html"]:
    source=Path(name).read_text()
    if name=='historical.html':
        import regional_statistics_access
        report=regional_statistics_access.build(out,m.now())
        marker='<form id="hist-form">'
        if source.count(marker)!=1:raise ValueError('Historical access panel anchor missing or duplicated')
        source=source.replace(marker,regional_statistics_access.render(report)+marker)
    if name=='banks.html':source=source.replace('<!--BANK_ARCHIVE_SUMMARY-->',bank_archive_summary.render(bank_archive_data))
    if name=='company-atlas.html':source=source.replace('<!--SME_RECONCILIATION_SUMMARY-->',sme_matrix.render_reconciliation(json.loads((out/sme_matrix.FILE).read_text(encoding='utf-8'))))
    if name=='analyst-cockpit.html':
        marker='<section id="iv-evidence">'
        if source.count(marker)!=1: raise ValueError('Analyst scenario panel anchor missing or duplicated')
        source=source.replace(marker,Path('analyst-scenario-panel.html').read_text(encoding='utf-8')+marker)
    page(name,source)
for f in ["iv-lab-nav.js","iv-scenario-store.js","iv-energy-structure.js","iv-origin.js","iv-ember.js","iv-methods.js","iv-tech.js","iv-trajectory.js","iv-allocation.js","iv-workspaces.js","iv-physical-composite.js","iv-physical.js","independent-physical.json","iv-comparison.js","iv-evidence.js","iv-policy.js","iv-prices.js","independent-prices.json","iv-labour.js","independent-labour.json","iv-trade.js","iv-pulse.js","iv-lab.js","bank-profit.js","bank-balance.js","sme-finance.js","bank-capital-history.js","sme-matrix.js","bank-capital.js","group-passports.js","company-lookup.js","bank-directory.js","programmes.js","desk.js","research-projects.js","compare.js","papers.js","sectors.json","style.css","interface.js","workspace.js","layout.js","public.js","model-check.py","model-input.csv","research.js","macro-diagnostics.js","investment-diagnostics.js","dependency-diagnostics.js","diagnostic-backtest.js","chain-stress.js","reproduction-plan.js","resource-plan.js","plan-feasibility.js","horizon-feasibility.js","dynamic-plan.js","labor-data.js","labor-calibration.js","price-model.js","cost-decomposition.js","technology.js","forecast.js","capital-data.js","finance-data.js","financial-state.js","cost-structure.js","food-balance.js","data-registry.js","index-builder.js","composite-index.js","report-builder.js","provenance.js","reproducibility.js","global-plan.js","global-plan-worker.js","national.js","historical.js","enterprise-diagnostics.js","regional-disparities.js","regional-map.js","regional-dashboard.js","news-map.js","facility-map.js","industrial-parks.js","park-certificates.js","investment-projects.js","project-search.js","amur-projects.js","sme-map.js","district-map.js","freshness.js","stat-revisions.js","site-search.js","industrial.js","energy-output.js","electricity-balance.js","sector-passports.js","balance-matrix.js","aggregate-leontief.js","regional-manufacturing.js","territorial-plan.js","plan-register.js","public-plan-fact.js","deviation-monitor.js","plan-comparison.js","plan-diagnostics.js","analyst-cockpit.js","analyst-scenario.js","calibration-experiment.js","economic-ai.js","economic-ai-series.js","economic-ai-memory.js","economic-ai-discovery.js","economic-ai-forecast-memory.js","economic-ai-agents.js","economic-ai-retrieval.js","global-economic-assistant.js","economic-ai-page-context.js","economic-search.js","economic-vector-core.js","economic-ai-scenario.js","economic-model-evidence.js","plan-report.js"]:
    shutil.copy(f,out/f)
shutil.copy("analyst-research-queue.js",out/"analyst-research-queue.js")
shutil.copy("horizon-calendar.js",out/"horizon-calendar.js")
shutil.copy("horizon-requirements.js",out/"horizon-requirements.js")
shutil.copy("sector-momentum.js",out/"sector-momentum.js")
shutil.copy("sector-disparities.js",out/"sector-disparities.js")
shutil.copy("sector-potential.js",out/"sector-potential.js")
shutil.copy("sector-investment.js",out/"sector-investment.js")
shutil.copy("sector-policy.js",out/"sector-policy.js")
shutil.copy("sector-fiscal.js",out/"sector-fiscal.js")
shutil.copy("sector-credit.js",out/"sector-credit.js")
shutil.copy("labor-workforce.js",out/"labor-workforce.js")
shutil.copy("trade-exposure.js",out/"trade-exposure.js")
shutil.copy("sector-integrated.js",out/"sector-integrated.js")
shutil.copy("sector-workbench.js",out/"sector-workbench.js")
shutil.copy("sector-ai-evidence.js",out/"sector-ai-evidence.js")
shutil.copy("research-experiments.js",out/"research-experiments.js")
shutil.copy("research-synthesis-report.js",out/"research-synthesis-report.js")
shutil.copy("literature-evidence.js",out/"literature-evidence.js")
shutil.copy("experiment-replay.js",out/"experiment-replay.js")
shutil.copy("sector-portfolio.js",out/"sector-portfolio.js")
shutil.copy("sector-resilience.js",out/"sector-resilience.js")
shutil.copy("technology-appraisal.js",out/"technology-appraisal.js")
shutil.copy("territorial-placement.js",out/"territorial-placement.js")
shutil.copy("agent-verification.js",out/"agent-verification.js")
shutil.copy("modeling-agent.js",out/"modeling-agent.js")
shutil.copy("model-executor.js",out/"model-executor.js")
page("economics-course.html",Path("economics-course.html").read_text())
page("index.html",Path("home.html").read_text().replace("<!--DIRECTORY-->",navigation.cards()))
navigation.publish(page)
write('site-search.json',navigation.search_entries())
budget_diagnostics.publish(page,out)
import federal_budget
federal_budget.publish(page,out,m.now())
programme_evidence.publish(page,out,m.now())
labor_data.publish(page,out,m.now())
price_data.publish(out)
forecast.publish(out,m.now())
capital_data.publish(page,out)
import frp_snapshot
frp_snapshot.publish(page,out)
import investment_projects
investment_projects.publish(page,out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import amur_projects
amur_projects.publish(page,out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import krasnodar_projects
krasnodar_projects.publish(page,out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import nao_project_public
nao_project_public.publish(page,out,Path("../history/published"),m.now(),"--refresh" in sys.argv)
import project_coverage
project_coverage.publish(page,out,m.now(),Path('../history/published'),'--refresh' in sys.argv)
with m.connect() as finance_db:
    finance_check=finance_data.check_files(finance_db,m.now(),"--refresh" in sys.argv)
    finance_data.publish(page,out,finance_check)
    import finance_workbooks
    finance_workbooks.publish(page,out,finance_workbooks.sync(finance_db,m.now(),"--refresh" in sys.argv,finance_check["files"]))
sector_passports.publish(out)
import classification_coverage
classification_coverage.publish(page,out)
import sector_acquisition
sector_acquisition.publish(page,out,m.now())
financial_state.publish(page,out)
cost_structure.publish(page,out)
import rosstat_workbooks
with m.connect() as workbook_db:
    rosstat_workbooks.publish(page,out,rosstat_workbooks.sync(workbook_db,m.now(),"--refresh" in sys.argv,out))
with m.connect() as food_db:
    food_balance.publish(page,out,food_balance.sync(food_db,m.now(),"--refresh" in sys.argv))
with m.connect() as electricity_db:
    electricity_balance.publish(out,electricity_balance.sync(electricity_db,m.now(),"--refresh" in sys.argv))
data_registry.publish(page,out,m.now())
import automatic_signals
automatic_signals.publish(page,out,Path("../history/published"),m.now())

import atlas
atlas.publish(page, out)
import balance_audit
balance_audit.publish(page,out)
import product_sensitivity
product_sensitivity.publish(page,out)
import product_labor
product_labor.publish(page,out)
shutil.copy("product-labor.js",out/"product-labor.js")
import capacity_calibration_review
capacity_review=capacity_calibration_review.publish(out,m.now())
page('capacity-calibration-review.html',capacity_calibration_review.render(capacity_review))
import labor_productivity_review
labor_review=labor_productivity_review.publish(out,m.now())
page('labor-productivity-review.html',labor_productivity_review.render(labor_review))
import material_cost_review
material_review=material_cost_review.publish(out,m.now())
page('material-cost-review.html',material_cost_review.render(material_review))
import capital_renewal_review
capital_review=capital_renewal_review.publish(out,m.now())
page('capital-renewal-review.html',capital_renewal_review.render(capital_review))
page('machinery.html',Path('machinery.html').read_text())

import bulletin
bulletin.publish(page,out)
shutil.copy('chart-export.js',out)

method_passports.publish(page,out)
import freshness
freshness.publish(page,out,m.now())
import stat_revisions
stat_revisions.publish(page,out,Path('../history/published'),m.now())
import consistency
consistency.publish(page,out,m.now())
import observation_contract
observation_contract.publish(page,out,m.now())
import source_comparability
source_comparability.publish(page,out,m.now())
import economic_external_research
economic_external_research.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_doaj
doaj_report=economic_doaj.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
page('open-research.html',economic_doaj.render(doaj_report))
import health_economics
health_economics.publish(page,out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import literature_identity
literature_identity.publish(page,out)
import fasp_literature
fasp_literature.publish(page,out)
import economic_web_crawl
economic_web_crawl.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_eurostat_trade
economic_eurostat_trade.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_imf_reference
imf_reference=economic_imf_reference.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
page('imf-reference.html',economic_imf_reference.render(imf_reference))
import economic_corporate_monitor
economic_corporate_monitor.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_corporate_discovery
economic_corporate_discovery.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_corporate_pdf
economic_corporate_pdf.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
transport_buffer.flush()
import_buffer.flush()
source_journal.publish(page,out,m.DB,m.now())
source_pipeline.publish(page,out,m.DB,m.now())
import data_infrastructure
data_infrastructure.publish(page,out,m.now())
import economic_ai_forecast_memory
economic_ai_forecast_memory.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_ai_forecast_tournament
economic_ai_forecast_tournament.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_ai_forecast_trials
economic_ai_forecast_trials.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import adaptive_forecast_review
adaptive_review=adaptive_forecast_review.publish(out,m.now())
page('adaptive-forecast-review.html',adaptive_forecast_review.render(adaptive_review))
import economic_corporate_review
economic_corporate_review.publish(out,Path('../history/published'),m.now())
import corporate_production
corporate_production.publish(page,out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import economic_search
economic_search.publish(out,m.now())
import economic_vector_public
economic_vector_public.publish(out,Path('../history/published'),m.now(),os.environ.get("ECONOMIC_VECTOR_RUNTIME") if "--refresh" in sys.argv else None)
import economic_search_audit
economic_search_audit.publish(out,Path('../history/published'),m.now())
import subprocess
subprocess.run(['node','economic-ai-diagnostics.js',str(out),m.now()],check=True)
subprocess.run(['node','economic-ai-comparability.js',str(out),m.now()],check=True)
subprocess.run(['node','economic-ai-physical.js',str(out),m.now()],check=True)
import economic_ai_planning
economic_ai_planning.publish(out,m.now())
import economic_ai_memory
economic_ai_memory.publish(out,Path('../history/published'),m.now())
import economic_ai_agents
economic_ai_agents.publish(out,Path('../history/published'),m.now(),'--refresh' in sys.argv)
import agent_verification
agent_verification.publish(out,m.now())
import agent_coordination
agent_coordination.publish(out,m.now())
import research_synthesis
research_synthesis.publish(out,m.now())
import research_hypothesis_rechecks
hypothesis_rechecks=research_hypothesis_rechecks.publish(out,Path('../history/published'),m.now())
import automatic_scenario_page
subprocess.run(['node','automatic-scenario-screen.js',str(out),m.now()],check=True)
automatic_scenario_page.publish(page,out)
subprocess.run(['node','calibration-grid-publish.js',str(out),m.now()],check=True)
import calibration_centre
calibration_report=calibration_centre.publish(out,m.now(),dict(forecast=adaptive_review,capacity=capacity_review,labor=labor_review,material=material_review,capital=capital_review))
import calibration_history
calibration_memory=calibration_history.publish(out,Path('../history/published'),m.now())
import calibration_research
calibration_tasks=calibration_research.publish(out,m.now())
import calibration_acquisition
calibration_needs=calibration_acquisition.publish(out,m.now())
import primary_evidence_coverage
primary_coverage=primary_evidence_coverage.publish(out,m.now())
page('calibration-centre.html',calibration_centre.render(calibration_report)+calibration_history.render(calibration_memory)+calibration_research.render(calibration_tasks)+calibration_acquisition.render(calibration_needs)+primary_evidence_coverage.render(primary_coverage))
import cloud_research_drafts
cloud_mode=os.environ.get('ECONOMIC_AI_AUTONOMOUS','0')
cloud_previous=Path('../history/published')
cloud_stamp=m.now()
# A legacy failure lacks a diagnostic reason; allow one migration attempt.
# Once a classified outcome is archived, routine pushes do not repeat it.
cloud_enabled=cloud_research_drafts.cycle_enabled(cloud_mode,
    cloud_research_drafts.prior_cycle(cloud_previous,cloud_stamp),cloud_stamp)
cloud_report=cloud_research_drafts.publish(out,cloud_previous,cloud_stamp,'--refresh' in sys.argv and cloud_enabled,os.environ.get('ECONOMIC_AI_SERVER_URL',''))
import cloud_research_history
cloud_history=cloud_research_history.publish(out,Path('../history/published'),cloud_report,m.now())
import cloud_research_followup
cloud_followup=cloud_research_followup.publish(out,m.now())
page('cloud-research-followup.html',cloud_research_followup.render(cloud_followup))
page('cloud-research-history.html',cloud_research_history.render(cloud_history)+'<section><p><a href="cloud-research-followup.html">Открыть очередь проверки исследований</a></p></section>')
page('cloud-research-drafts.html',cloud_research_drafts.render(cloud_report)+'<section><p><a href="cloud-research-history.html">История облачных исследований</a></p></section>')
import project_data_contract
project_data_contract.publish(out)
economic_ai_memory.finalize_inventory(out,Path('../history/published'))
provenance.publish(page,out,m.now())
project_data_contract.verify(out,json.loads((out/"data-manifest.json").read_text(encoding="utf-8")))
print("Shared project data contract: verified")
economic_ai_memory.verify_final_inventory(json.loads((out/economic_ai_memory.FILE).read_text(encoding="utf-8")),json.loads((out/"data-manifest.json").read_text(encoding="utf-8")))
import agent_release
print('Research agent release gate: tasks',agent_release.validate(out))
import research_hypotheses
page('research-hypotheses.html',research_hypotheses.render(json.loads((out/'research-hypotheses.json').read_text(encoding='utf-8')))+research_hypothesis_rechecks.render(hypothesis_rechecks))
routes.publish(out)

import link_audit
(out/"quality.json").write_text("{}",encoding="utf-8")
link_audit.publish(page,out,m.connect,m.now(),"--refresh" in sys.argv)

# Publish the optional research archive at the URL used by the assistant.
research_archive = Path("data/public-research-knowledge.json")
if research_archive.is_file():
    (out / "data").mkdir(exist_ok=True)
    shutil.copyfile(research_archive, out / "data/public-research-knowledge.json")

search_discovery.publish(out, public_pages)

import quality_gate
quality_gate.publish(out, Path("../history/published"),m.now())
