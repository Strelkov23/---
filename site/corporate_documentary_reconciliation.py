"""Reconcile corporate HTML extraction against existing issuer documentary snapshots."""
import json,html
from decimal import Decimal
import provenance
import group_passports as G
import corporate_polyus_production as P

FILE="corporate-documentary-reconciliation.json"
NOTE="Сверка двух представлений раскрытия одного эмитента (HTML и документальный паспорт). Не независимые источники, не оценка всей отрасли, не допуск в модели."
REFERENCE="https://www.polyus.com/upload/iblock/191/2026_03_16_press_reliz-2025-_tu_mda_rus.pdf"
SPECS={"gold_output":("gold_output","Производство золота","тыс. тройских унций"),"capex":("capex","Капитальные затраты","млн долл. США"),"overburden":("stripping_volume","Объём вскрыши","тыс. м³")}
def collect(extracted,groups,stamp,hashes):
    P.validate(extracted);G.quality(groups)
    if extracted["built"][:10]!=stamp[:10]:raise ValueError("Extraction date mismatch")
    group=next((g for g in groups["groups"] if g["id"]=="polyus"),None)
    if not group or group["source"]!=REFERENCE or group.get("source_kind")!="issuer_statement":raise ValueError("Unexpected documentary reference")
    metrics={m["id"]:m for m in group["metrics"]}
    observed={r["metric"]:r for r in extracted["rows"]}
    rows=[]
    for metric,(reference_metric,title,unit) in SPECS.items():
        m=metrics.get(reference_metric)
        if not m or m["unit"]!=unit or m.get("source",REFERENCE)!=REFERENCE:raise ValueError("Reference scope mismatch")
        ref=next((Decimal(r["value"]) for r in m["observations"] if r["year"]==2025),None)
        r=observed.get(metric);value=Decimal(str(r["value"])) if r else None
        state="missing" if ref is None or value is None else "cached" if extracted["status"]!="extracted" else "matched_documentary" if value==ref else "review_difference"
        rows.append(dict(metric=metric,reference_metric=reference_metric,title=title,year=2025,unit=unit,extracted=float(value) if value is not None else None,reference=float(ref) if ref is not None else None,delta=float(value-ref) if value is not None and ref is not None else None,state=state,admission="not_admitted"))
    return dict(schema=1,built=stamp,note=NOTE,hashes=hashes,source=P.URL,reference=REFERENCE,rows=rows)
def publish(out,stamp):
    names=(P.FILE,G.FILE)
    raw={n:(out/n).read_bytes() for n in names}
    report=collect(*(json.loads(raw[n]) for n in names),stamp,{n:provenance.sha(b) for n,b in raw.items()})
    (out/FILE).write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return report
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"))
    labels={"missing":"Нет пары","cached":"Сохранённое извлечение; требуется повторная проверка","matched_documentary":"Совпадение","review_difference":"Расхождение"}
    parts=['<section><h2>Сверка отчётности Полюса</h2><p>'+e(NOTE)+'</p><p><a href="'+P.URL+'">HTML-релиз</a> · <a href="'+REFERENCE+'">Документ эмитента</a> · <a href="'+FILE+'">Протокол JSON</a></p><div class="table-scroll"><table><thead><tr><th>Показатель</th><th>Год</th><th>Единица</th><th>Извлечение</th><th>Паспорт</th><th>Разница</th><th>Состояние</th></tr></thead><tbody>']
    for r in d["rows"]:
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (r["title"],r["year"],r["unit"],r["extracted"],r["reference"],r["delta"],labels[r["state"]]))+'</tr>')
    return ''.join(parts)+'</tbody></table></div><p>Для золота раскрытие в тысячах унций сопоставлено с тысячами тройских унций в паспорте того же годового релиза.</p></section>'
