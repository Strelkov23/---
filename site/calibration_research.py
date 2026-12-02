"""Deterministic research priorities from sensitivity results; no coefficient selection."""
import json,html
import calibration_history as H
import provenance
FILE="calibration-research.json"
def build(grid,memory,built,hashes):
    H.validate_grid(grid);H.validate(memory)
    if not any(e["id"]==H.key(grid) for e in memory["entries"]):raise ValueError("Missing current experiment")
    rows=[]
    for strategy in ("output","gap","maximin"):
        vals=[next(r for r in c["rows"] if r["id"]==strategy) for c in grid["cases"]]
        lo=min(r["deltaPP"] for r in vals);hi=max(r["deltaPP"] for r in vals)
        dl=min(r["deltaDemand"] for r in vals);dh=max(r["deltaDemand"] for r in vals)
        rows.append(dict(id=strategy,share_range_pp=[lo,hi],demand_range_billion=[dl,dh],sensitivity_span_pp=hi-lo,state="assumption_sensitive" if hi-lo>1e-8 or dh-dl>1e-8 else "no_variation_in_grid",next_step="Проверить сопоставимость прироста выпуска, инвестиций и выбытия мощностей по отраслям; оценить коэффициенты на независимых наблюдениях.",admission="not_admitted"))
    return dict(schema=1,built=built,hashes=hashes,experiment=H.key(grid),history_count=len(memory["entries"]),rows=rows,note="Размах условных результатов, не доверительный интервал и не оценка эффективности реальной политики.")
def publish(out,built):
    names=("calibration-grid.json",H.FILE)
    raw={n:(out/n).read_bytes() for n in names}
    report=build(*(json.loads(raw[n]) for n in names),built,{n:provenance.sha(raw[n]) for n in names})
    (out/FILE).write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return report
def render(d):
    e=lambda v:html.escape(str(v))
    labels={"output":"По выпуску","gap":"По дефицитам","maximin":"Максимизация доли"}
    parts=['<section><h2>Исследовательские приоритеты</h2><p>'+e(d["note"])+'</p><p><a href="'+FILE+'">Выгрузить задания и диапазоны</a></p><div class="table-scroll"><table><thead><tr><th>Стратегия</th><th>Размах изменения доли, п.п.</th><th>Следующая проверка</th></tr></thead><tbody>']
    for r in d["rows"]:parts.append('<tr><td>'+e(labels[r["id"]])+'</td><td>'+e(round(r["sensitivity_span_pp"],3))+'</td><td>'+e(r["next_step"])+'</td></tr>')
    return ''.join(parts)+'</tbody></table></div></section>'

def evidence_card(report):
    if report.get("schema")!=1 or len(report.get("rows",[]))!=3:raise ValueError("Invalid calibration research")
    sensitive=[r for r in report["rows"] if r["state"]=="assumption_sensitive"]
    if not sensitive:return None
    if any(r["admission"]!="not_admitted" for r in report["rows"]):raise ValueError("Unexpected admission")
    return dict(id="signal-calibration-sensitivity",kind="signal",title="Чувствительность условных сценариев к капиталоёмкости и выбытию мощностей",question="Какие независимые статистические наблюдения нужны для оценки капиталоёмкости и выбытия?",limit="Условная сетка параметров, не эмпирическая оценка. Изменение результата не доказывает реалистичность предпосылок.",url="diagnostics.html")
