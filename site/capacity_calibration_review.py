"""Product-level capacity references; do not infer structural sector capacity coefficients."""
import json,math,html
from collections import Counter
import provenance
FILE="capacity-calibration-review.json"
NOTE="Исторические ориентиры загрузки отдельных продуктов по данным Росстата. Условный прирост вычисляется при неизменной среднегодовой мощности и сопоставимом охвате. Не гарантия доступных мощностей, не прогноз и не коэффициент для 19 групп межотраслевого баланса. Без документированной таблицы соответствия и проверки мощности автоматическая калибровка запрещена."
STATES=("missing","short_history","definition_changed","stale","zero_base","reference")
LABELS={"missing":"Нет корректной загрузки","short_history":"Недостаточно последовательных лет","definition_changed":"Разрыв сопоставимости","stale":"Устаревший период","zero_base":"Нулевая база","reference":"Исторический ориентир"}
def number(v):return type(v) in (float,int) and math.isfinite(v) and 0<=v<=100
def collect(data,stamp,hashes):
    closed=int(stamp[:4])-1
    groups={}
    for r in data["capacity"]:
        if type(r["year"]) is not int or not 1991<=r["year"]<=2100 or not isinstance(r["code"],str) or not r["code"]:raise ValueError("Invalid product identity")
        if r["year"]>closed:continue
        g=groups.setdefault(r["code"],{})
        if r["year"] in g:raise ValueError("Duplicate product year")
        g[r["year"]]=r
    rows=[]
    for code,by in sorted(groups.items()):
        end=max(by);years=list(range(end-2,end+1));last=by[end]
        slots=[by.get(y) for y in years]
        values=[r["utilization_pct"] if r and number(r["utilization_pct"]) else None for r in slots]
        # Never bridge a missing year or a published change in definition.
        compatible=all(r is not None and all(r.get(k) and r.get(k)==last.get(k) for k in ("title","group","coverage","source","table")) for r in slots)
        comparable=compatible and all(r["comparison_status"]=="same_published_label" for r in slots[1:])
        u=values[-1];previous_max=max(values[:2]) if all(v is not None for v in values[:2]) else None
        state="missing" if u is None else "short_history" if any(v is None for v in values) else "definition_changed" if not comparable else "stale" if closed-end>2 else "zero_base" if u==0 else "reference"
        extra=None;reference=None;ceiling=None
        if state=="reference":
            reference=max(u,previous_max)
            extra=100*(reference/u-1)
            ceiling=100*(100/u-1)
            if not all(math.isfinite(v) for v in (extra,ceiling)) or not 0<=extra<=ceiling+1e-8:raise ValueError("Invalid capacity arithmetic")
        rows.append(dict(code=code,title=last["title"],group=last["group"],coverage=last["coverage"],source=last["source"],table=last["table"],years=years,utilization=values,state=state,last_year=end,historical_reference_pct=reference,conditional_extra_pct=extra,arithmetic_full_utilization_pct=ceiling,model_admission="not_admitted"))
    counts=Counter(r["state"] for r in rows)
    return dict(schema=1,built=stamp,note=NOTE,closed_year=closed,hashes=hashes,counts={k:counts[k] for k in STATES},rows=rows)
def publish(out,stamp):
    name="capital-data.json";raw=(out/name).read_bytes()
    d=collect(json.loads(raw),stamp,{name:provenance.sha(raw)})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    fmt=lambda v:"—" if v is None else f"{v:.2f}"
    parts=['<section class="mast"><h1>Проверка ориентиров производственных мощностей</h1><p>'+e(NOTE)+'</p><p><a href="capital.html">Основные фонды и мощности</a> · <a href="'+FILE+'">Данные JSON</a></p><div class="metrics">']
    for k in STATES:parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(LABELS[k])+'</span></div>')
    parts.append('</div></section><section><h2>Продуктовые ориентиры</h2><p>Исторический ориентир — максимум загрузки за три сопоставимых года. Условный прирост = ориентир / последняя загрузка − 1. Полная загрузка 100% показана только как арифметическая граница.</p><div class="table-scroll"><table><thead><tr><th>Продукт</th><th>Годы</th><th>Загрузка, %</th><th>Ориентир, %</th><th>Условный прирост, %</th><th>Граница при 100%, %</th><th>Состояние</th></tr></thead><tbody>')
    for r in d["rows"]:
        values=(r["title"]," / ".join(map(str,r["years"]))," / ".join(fmt(v) for v in r["utilization"]),fmt(r["historical_reference_pct"]),fmt(r["conditional_extra_pct"]),fmt(r["arithmetic_full_utilization_pct"]),LABELS[r["state"]])
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
