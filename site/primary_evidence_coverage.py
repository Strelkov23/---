"""Coverage of original documentary sources; never joins incompatible series."""
import html,json
from collections import Counter
import provenance
import rosstat_workbooks as W
import economic_corporate_discovery as D
import economic_corporate_review as R
import corporate_production as P
import corporate_polyus_production as G
FILE="primary-evidence-coverage.json"
NOTE="Найденные документы не равны извлечённым наблюдениям. Импорт ячеек Росстата и согласование корпоративного извлечения с архивом не означают независимую проверку первоисточника или допуск коэффициентов модели."
GROUPS={"capital":"Основные фонды","capacity":"Производственные мощности","cost":"Затраты","debt":"Задолженность"}
def corporate_row(ident,title,report,adapter,closed):
    adapter.validate(report)
    records=[r for r in report["rows"] if 1991<=r["year"]<=closed]
    return dict(id=ident,title=title,kind="corporate_html",candidate_documents=1,
        attempted_documents=int(bool(report["checked"])),documents_with_rows=int(bool(records)),
        cached_documents=int(bool(records) and report["status"]!="extracted"),
        closed_observations=len(records),years=sorted({r["year"] for r in records}),
        metrics=dict(sorted(Counter(r["metric"] for r in records).items())),
        state="cached" if records and report["status"]!="extracted" else "observations" if records else "documents_only" if report["checked"] else "waiting",
        source_status=report["status"],admission="not_admitted")
def collect(workbooks,discovery,review,stamp,hashes,production=None,gold=None):
    W.quality(workbooks);D.validate(discovery);R.validate(review)
    closed=int(stamp[:4])-1
    rows=[]
    for group,title in GROUPS.items():
        catalogs=[c for c in workbooks["catalogs"] if c["group"]==group]
        if len(catalogs)>1:raise ValueError("Duplicate catalogue")
        candidates=W.candidates(group,catalogs[0]["files"]) if catalogs else []
        files=[f for f in workbooks["files"] if f["group"]==group]
        records=[r for f in files for r in f["rows"] if type(r["year"]) is int and 1991<=r["year"]<=closed]
        years=sorted({r["year"] for r in records})
        counts=Counter(r["metric"] for r in records)
        rows.append(dict(id=group,title=title,kind="rosstat",candidate_documents=len(candidates),attempted_documents=len(files),documents_with_rows=sum(bool(f["rows"]) for f in files),cached_documents=sum(bool(f["rows"]) and f["checked"]!=f["success"] for f in files),closed_observations=len(records),years=years,metrics=dict(sorted(counts.items())),state="observations" if records else "documents_only" if candidates or files else "waiting",admission="not_admitted"))
    for company,(title,url) in D.SPECS.items():
        candidates=[r for r in discovery["rows"].values() if r["company"]==company]
        rows.append(dict(id=company,title=title,kind="corporate_catalogue",candidate_documents=len(candidates),attempted_documents=None,documents_with_rows=None,cached_documents=None,closed_observations=None,years=[],metrics={},state="documents_only" if candidates else "waiting",admission="not_admitted"))
    active=[r for r in review["rows"].values() if r["active"] and r["year"]<=closed]
    counts=Counter(r["state"] for r in active)
    rows.append(dict(id="rosenergoatom",title="Росэнергоатом — выработка АЭС",kind="corporate_extraction",candidate_documents=None,attempted_documents=None,documents_with_rows=len({r["sha256"] for r in active}),cached_documents=None,closed_observations=len(active),years=sorted({r["year"] for r in active}),metrics=dict(sorted(counts.items())),state="observations" if active else "waiting",admission="not_admitted"))
    if production is not None:rows.append(corporate_row("phosagro","ФосАгро — выпуск удобрений",production,P,closed))
    if gold is not None:rows.append(corporate_row("polyus","Полюс — добыча и инвестиции",gold,G,closed))
    return dict(schema=1,built=stamp,closed_year=closed,note=NOTE,hashes=hashes,rows=rows)
def publish(out,stamp):
    names=("rosstat-workbooks.json",D.FILE,R.FILE,P.FILE,G.FILE)
    raw={n:(out/n).read_bytes() for n in names}
    d=collect(*(json.loads(raw[n]) for n in names[:3]),stamp,{n:provenance.sha(raw[n]) for n in names},production=json.loads(raw[P.FILE]),gold=json.loads(raw[G.FILE]))
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    links={"rosstat":"rosstat-workbooks.html","corporate_catalogue":"economic-corporate-discovery.json","corporate_extraction":"economic-corporate-review.json","corporate_html":"corporate-production.html"}
    labels={"observations":"Есть извлечённые записи","documents_only":"Есть документы или попытки","waiting":"Ожидает данных","cached":"Сохранённые записи после ошибки"}
    parts=['<section><h2>Покрытие первичных источников</h2><p>'+e(NOTE)+'</p><p><a href="'+FILE+'">Реестр JSON</a>. Число записей относится к отдельным документам; совпадения между документами не объединяются.</p><div class="table-scroll"><table><thead><tr><th>Направление</th><th>Ссылок-кандидатов</th><th>Файлов с записями</th><th>Записей за закрытые годы</th><th>Годы</th><th>Состояние</th></tr></thead><tbody>']
    for r in d["rows"]:
        parts.append('<tr><td><a href="'+links[r["kind"]]+'">'+e(r["title"])+'</a></td>'+''.join('<td>'+e(v)+'</td>' for v in (r["candidate_documents"],r["documents_with_rows"],r["closed_observations"],", ".join(map(str,r["years"])) or "—",labels[r["state"]]+(" · "+{"waiting":"нет попытки","extracted":"извлечено","error":"ошибка","blocked":"доступ ограничен"}[r["source_status"]] if r["kind"]=="corporate_html" else "")))+'</tr>')
    parts.append('</tbody></table></div><p>Для калибровки дополнительно нужны согласованные единицы, классификация, физические мощности, инвестиции и выпуск. Отсутствие записей не означает отсутствие деятельности.</p></section>')
    return ''.join(parts)
