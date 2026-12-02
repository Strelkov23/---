"""Translate explicit calibration evidence gaps into bounded acquisition hints.
A national reference series cannot establish a structural model coefficient.
"""
from datetime import datetime,timedelta
import json
import provenance
from development_research_execution import CODES

FILE="calibration-acquisition.json"
SPECS=(
 ("capital","Основные фонды и инвестиции","capital-renewal-review.json",("capital-data.json",),"Нужны согласованные инвестиции, ввод и физическое выбытие по отрасли.",CODES["scenario-investment"]+CODES["scenario-capacity"]),
 ("labor","Трудовые ресурсы","labor-productivity-review.json",("labor-data.json",),"Нужны часы труда и валовой выпуск в согласованной отраслевой классификации.",CODES["scenario-labor"]),
 ("capacity","Производственные мощности","capacity-calibration-review.json",("capital-data.json",),"Нужны ввод и выбытие физических мощностей по продуктам и связь с ОКПД2.",CODES["scenario-capacity"]+CODES["scenario-sector"]),
 ("material","Материальные затраты","material-cost-review.json",("cost-structure.json",),"Нужны согласованные таблицы использования отечественных и импортных ресурсов.",CODES["scenario-sector"]),
)
NOTE="Приоритеты сбора справочных рядов, а не допуск структурных коэффициентов. Национальная статистика не заменяет отраслевую и продуктовую."

def collect(reports,stamp,hashes):
    rows=[]
    for ident,title,file,sources,need,codes in SPECS:
        report=reports[ident]
        if report.get("schema")!=1 or report.get("built","")[:10]!=stamp[:10] or set(report.get("hashes",{}))!=set(sources) or any(report["hashes"][n]!=hashes.get(n) for n in sources):
            raise ValueError("Invalid calibration source: "+ident)
        data=report["rows"]
        if any(r.get("model_admission")!="not_admitted" for r in data):
            raise ValueError("Unexpected structural admission")
        references=sum(r.get("state")=="reference" for r in data)
        tests=[]
        for r in data:
            t=r.get("reference_test",{})
            tests.extend([t] if "targets" in t else list(t.values()))
        review=sum(t.get("state")=="review_only" for t in tests)
        rows.append(dict(id=ident,title=title,source=file,observations=len(data),references=references,historical_tests=len(tests),review_tests=review,state="needs_structural_data",required=need,codes=list(dict.fromkeys(codes)),admission="not_admitted"))
    return dict(schema=1,built=stamp,note=NOTE,hashes=hashes,rows=rows)

def publish(out,stamp):
    reports={};hashes={}
    for ident,title,file,sources,need,codes in SPECS:
        for name in (file,)+sources:
            raw=(out/name).read_bytes()
            hashes[name]=provenance.sha(raw)
            if name==file:reports[ident]=json.loads(raw)
    result=collect(reports,stamp,hashes)
    (out/FILE).write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return result

def priorities(previous,excluded,stamp):
    try:
        p=previous/FILE
        if not p.is_file() or p.stat().st_size>100000:return ()
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if manifest.get("schema")!=provenance.SCHEMA or provenance.fingerprint(manifest["files"])!=manifest["data_fingerprint"]:return ()
        if provenance.file_info(p)!=manifest["files"].get(FILE):return ()
        d=json.loads(p.read_bytes())
        age=datetime.fromisoformat(stamp)-datetime.fromisoformat(d["built"])
        if not timedelta(0)<=age<=timedelta(days=14) or d.get("schema")!=1:return ()
        reports={};hashes={}
        for ident,title,file,sources,need,codes in SPECS:
            for n in (file,)+sources:
                info=manifest["files"][n]
                if not 0<info["bytes"]<=16000000 or (previous/n).stat().st_size!=info["bytes"]:return ()
                raw=(previous/n).read_bytes()
                if provenance.sha(raw)!=info["sha256"]:return ()
                hashes[n]=info["sha256"]
                if n==file:reports[ident]=json.loads(raw)
        if d!=collect(reports,d["built"],hashes):return ()
        # Prioritize the least supported domains; interleave rather than allow one domain to exhaust slots.
        ordered=sorted(d["rows"],key=lambda r:(r["references"]>0,r["review_tests"]>0,r["id"]))
        groups=[r["codes"] for r in ordered]
        return tuple(dict.fromkeys(g[i] for i in range(max(map(len,groups),default=0)) for g in groups if i<len(g) and g[i] not in excluded))
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,OverflowError):
        return ()

def render(d):
    import html
    e=lambda v:html.escape(str(v),quote=True)
    parts=['<section><h2>Потребности моделей в новых данных</h2><p>'+e(NOTE)+'</p><p><a href="'+FILE+'">Задания сбора JSON</a> · <a href="statistical-discovery.html">Очередь автономного сбора</a></p><div class="table-scroll"><table><thead><tr><th>Направление</th><th>Исторические ориентиры</th><th>Проверки истории</th><th>Недостающие данные</th><th>Справочные ряды для поиска</th></tr></thead><tbody>']
    for r in d["rows"]:
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (r["title"],r["references"],r["historical_tests"],r["required"],", ".join(r["codes"])))+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
