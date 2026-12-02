"""Comparable cost composition references; never substitute for input-output coefficients."""
import json,html,math,statistics
from collections import Counter
import provenance
FILE="material-cost-review.json"
NOTE="Структура затрат по видам экономической деятельности Росстата: доли в совокупных затратах, не в валовом выпуске. Исторический диапазон не является прогнозом экономии ресурсов. Денежная доля меняется при изменении цен, ассортимента и охвата. Не переносить автоматически в матрицу прямых затрат ОКПД2."
PRIMARY=("materials","labor","insurance","depreciation","other")
STATES=("missing","short_history","source_changed","invalid_structure","stale","reference")
LABELS={"missing":"Нет корректной доли","short_history":"Нет трёх последовательных лет","source_changed":"Разные определения или источники","invalid_structure":"Нарушена структура затрат","stale":"Устаревший период","reference":"Исторический денежный ориентир"}
def share(x):return type(x) in (float,int) and math.isfinite(x) and 0<=x<=100
def valid(r):
    if not all(share(r.get(k)) for k in PRIMARY+("raw","fuel","energy")):return False
    return abs(sum(r[k] for k in PRIMARY)-100)<=.3000001 and sum(r[k] for k in ("raw","fuel","energy"))<=r["materials"]+.1000001
def collect(data,stamp,hashes):
    closed=int(stamp[:4])-1;groups={}
    for r in data["rows"]:
        code=r["code"];year=r["year"]
        if not isinstance(code,str) or not code or type(year) is not int or not 1991<=year<=2100:raise ValueError("Invalid cost identity")
        if year>closed:continue
        by=groups.setdefault(code,{})
        if year in by:raise ValueError("Duplicate cost observation")
        by[year]=r
    rows=[]
    for code,by in sorted(groups.items()):
        end=max(by);years=list(range(end-2,end+1));slots=[by.get(y) for y in years];last=by[end]
        shares=[r["materials"] if r and share(r.get("materials")) else None for r in slots]
        comparable=all(r is not None and all(r.get(k) and r.get(k)==last.get(k) for k in ("title","source","table")) for r in slots)
        state="missing" if shares[-1] is None else "short_history" if any(v is None for v in shares) else "source_changed" if not comparable else "invalid_structure" if not all(valid(r) for r in slots) else "stale" if closed-end>2 else "reference"
        minimum=maximum=median=delta=None;shock=None
        if state=="reference":
            minimum=min(shares);maximum=max(shares);median=statistics.median(shares);delta=shares[-1]-shares[0]
            # Pure arithmetic sensitivity, with normalized published weights.
            # A 10% input-price shock is an explicit scenario, not an estimate.
            total=sum(last[k] for k in PRIMARY)
            shock=10*last["materials"]/total
        rows.append(dict(code=code,title=last["title"],source=last["source"],table=last["table"],years=years,shares=shares,state=state,minimum_pct=minimum,maximum_pct=maximum,median_pct=median,change_pp=delta,conditional_cost_change_pct=shock,model_admission="not_admitted"))
    counts=Counter(r["state"] for r in rows)
    return dict(schema=1,built=stamp,note=NOTE,coverage=data.get("coverage",""),verification=data.get("verification",""),hashes=hashes,counts={k:counts[k] for k in STATES},rows=rows)
def publish(out,stamp):
    name="cost-structure.json";raw=(out/name).read_bytes()
    d=collect(json.loads(raw),stamp,{name:provenance.sha(raw)})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    fmt=lambda v:"—" if v is None else f"{v:.2f}"
    parts=['<section class="mast"><h1>Проверка ориентиров материальных затрат</h1><p>'+e(NOTE)+'</p><p>'+e(d["coverage"])+'</p><p>'+e(d["verification"])+'</p><p><a href="cost-structure.html">Структура затрат</a> · <a href="'+FILE+'">Данные JSON</a></p><div class="metrics">']
    for k in STATES:parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(LABELS[k])+'</span></div>')
    parts.append('</div></section><section><h2>Сопоставимые денежные ориентиры</h2><p>Условная чувствительность: изменение всех материальных затрат на 10% при прочих неизменных затратах; вес нормируется на сумму пяти опубликованных элементов. Это прямой эффект, не межотраслевой мультипликатор.</p><div class="table-scroll"><table><thead><tr><th>Вид деятельности</th><th>Годы</th><th>Доли материалов, %</th><th>Медиана, %</th><th>Мин. / макс., %</th><th>Изменение, п.п.</th><th>Условный рост затрат, %</th><th>Состояние</th></tr></thead><tbody>')
    for r in d["rows"]:
        values=(r["title"]," / ".join(map(str,r["years"]))," / ".join(fmt(v) for v in r["shares"]),fmt(r["median_pct"]),fmt(r["minimum_pct"])+" / "+fmt(r["maximum_pct"]),fmt(r["change_pp"]),fmt(r["conditional_cost_change_pct"]),LABELS[r["state"]])
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
