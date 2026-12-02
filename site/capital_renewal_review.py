"""Documented fixed-asset renewal references, not estimates of investment-output elasticity."""
import json,html,math,statistics
from collections import Counter
import provenance
import reference_backtest as B
FILE="capital-renewal-review.json"
NOTE="Исторические ориентиры состояния основных фондов по видам деятельности. Коэффициенты обновления и выбытия имеют разные знаменатели; их разность не является чистым приростом мощности. Бухгалтерский износ не равен физическому выбытию. Стоимость фондов в текущей оценке не является капиталоёмкостью прироста выпуска. Автоматический перенос этих величин в межотраслевые модели запрещён."
STATES=("missing","short_history","source_changed","stale","reference")
LABELS={"missing":"Нет корректных наблюдений","short_history":"Нет трёх последовательных лет","source_changed":"Разные определения или источники","stale":"Устаревший период","reference":"Исторический ориентир"}
FIELDS=("wear_pct","renewal_pct","disposal_pct")
def percent(x):return type(x) in (float,int) and math.isfinite(x) and 0<=x<=100
def positive(x):return type(x) in (float,int) and math.isfinite(x) and x>0
def collect(data,stamp,hashes):
    closed=int(stamp[:4])-1;groups={}
    for r in data["assets"]:
        code=r["code"];year=r["year"]
        if not isinstance(code,str) or not code or type(year) is not int or not 1991<=year<=2100:raise ValueError("Invalid asset identity")
        if year>closed:continue
        by=groups.setdefault(code,{})
        if year in by:raise ValueError("Duplicate asset observation")
        by[year]=r
    rows=[]
    for code,by in sorted(groups.items()):
        end=max(by);years=list(range(end-2,end+1));slots=[by.get(y) for y in years];last=by[end]
        values={k:[r[k] if r and percent(r.get(k)) else None for r in slots] for k in FIELDS}
        comparable=all(r is not None and all(r.get(k) and r.get(k)==last.get(k) for k in ("title","source","tables")) for r in slots)
        state="missing" if any(v[-1] is None for v in values.values()) or not positive(last.get("stock_mrub")) else "short_history" if any(x is None for v in values.values() for x in v) else "source_changed" if not comparable else "stale" if closed-end>2 else "reference"
        medians={k:None for k in FIELDS};ranges={k:None for k in FIELDS};wear_change=None;renewal_amount=None
        if state=="reference":
            medians={k:statistics.median(v) for k,v in values.items()}
            ranges={k:[min(v),max(v)] for k,v in values.items()}
            wear_change=values["wear_pct"][-1]-values["wear_pct"][0]
            # Rosstat renewal rate: new fixed assets introduced / full accounting
            # value at year end. This is an implied accounting amount, not capex.
            renewal_amount=last["stock_mrub"]*last["renewal_pct"]/100
            if not math.isfinite(renewal_amount):raise ValueError("Invalid implied renewal amount")
        history={}
        for k in FIELDS:
            vals={y:r[k] for y,r in by.items() if percent(r.get(k)) and all(r.get(a) and r[a]==last.get(a) for a in ("title","source","tables"))}
            history[k]=B.compare(vals,2)
        rows.append(dict(reference_test=history,code=code,title=last["title"],years=years,source=last["source"],tables=last["tables"],values=values,state=state,medians=medians,ranges=ranges,wear_change_pp=wear_change,implied_new_assets_mrub=renewal_amount,stock_mrub=last["stock_mrub"] if positive(last.get("stock_mrub")) else None,model_admission="not_admitted",capital_ratio=None,capacity_depreciation=None))
    counts=Counter(r["state"] for r in rows)
    return dict(schema=1,built=stamp,note=NOTE,source_note=data.get("note",""),verification=data.get("verification",""),hashes=hashes,counts={k:counts[k] for k in STATES},rows=rows)
def publish(out,stamp):
    name="capital-data.json";raw=(out/name).read_bytes()
    d=collect(json.loads(raw),stamp,{name:provenance.sha(raw)})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    fmt=lambda v:"—" if v is None else f"{v:.2f}"
    parts=['<section class="mast"><h1>Проверка ориентиров обновления основных фондов</h1><p>'+e(NOTE)+'</p><p>'+e(d["source_note"])+'</p><p>'+e(d["verification"])+'</p><p><a href="capital.html">Основные фонды и мощности</a> · <a href="'+FILE+'">Данные JSON</a></p><div class="metrics">']
    for k in STATES:parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(LABELS[k])+'</span></div>')
    parts.append('</div></section><section><h2>Исторические ориентиры</h2><p>Расчётная стоимость ввода новых фондов = полная учётная стоимость фондов на конец года × опубликованный коэффициент обновления / 100. Из-за округления исходных долей это приближённая учётная величина, не объём инвестиций и не стоимость прироста выпуска. Для оценки капиталоёмкости нужны сопоставимые инвестиции, введённые мощности и выпуск в согласованной оценке.</p><div class="table-scroll"><table><thead><tr><th>Вид деятельности</th><th>Годы</th><th>Медиана износа, %</th><th>Медиана обновления, %</th><th>Медиана выбытия, %</th><th>Изменение износа, п.п.</th><th>Расчётный ввод, млн ₽</th><th>Состояние</th></tr></thead><tbody>')
    for r in d["rows"]:
        values=(r["title"]," / ".join(map(str,r["years"])),*[fmt(r["medians"][k]) for k in FIELDS],fmt(r["wear_change_pp"]),fmt(r["implied_new_assets_mrub"]),LABELS[r["state"]])
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    parts.append('</tbody></table></div></section><section><h2>Проверка исторических ориентиров</h2><p>Для каждого вида деятельности и каждого показателя отдельно: прогноз следующего наблюдения по последнему значению и медиане двух предыдущих лет; средняя абсолютная ошибка в процентных пунктах. Используется текущая редакция истории, а не архив прежних публикаций. Менее пяти контрольных лет — малая выборка, вывод о превосходстве метода не делается. Коэффициенты в модель не переносятся.</p><div class="table-scroll"><table><thead><tr><th>Вид деятельности</th><th>Показатель</th><th>Контрольных лет</th><th>Ошибка последнего значения, п.п.</th><th>Ошибка медианы, п.п.</th><th>Состояние</th></tr></thead><tbody>')
    names={"wear_pct":"Износ","renewal_pct":"Обновление","disposal_pct":"Выбытие"}
    states={"unavailable":"Нет проверки","small_sample":"Малая выборка","review_only":"Требуется исследование"}
    for r in d["rows"]:
        for k,h in r.get("reference_test",{}).items():
            values=(r["title"],names[k],h["targets"],fmt(h["mae"].get("last")),fmt(h["mae"].get("median")),states[h["state"]])
            parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
