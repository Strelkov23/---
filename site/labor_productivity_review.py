"""Observed broad-sector value-added productivity references, not FTE per gross output."""
import json,math,html,statistics
from collections import Counter
import provenance
import reference_backtest as B
FILE="labor-productivity-review.json"
NOTE="Ориентиры изменения ВДС на занятого по трём укрупнённым секторам WDI в постоянных долларах 2015 года. Исторический темп не прогноз. Условное изменение потребности в занятых при неизменной реальной ВДС рассчитывается отдельно. Это не трудоёмкость валового выпуска, не часы труда и не коэффициенты 19 групп межотраслевого баланса. Автоматический перенос в структурную модель запрещён."
SECTORS=("agriculture","industry","services")
STATES=("missing","short_history","source_changed","stale","reference")
LABELS={"missing":"Нет положительной ВДС на занятого","short_history":"Нет шести последовательных лет","source_changed":"Несопоставимые источники","stale":"Устаревший период","reference":"Исторический ориентир"}
def positive(x):return type(x) in (int,float) and math.isfinite(x) and x>0
def collect(data,stamp,hashes):
    closed=int(stamp[:4])-1;groups={s:{} for s in SECTORS}
    for r in data["broad"]:
        sector=r["sector"];year=r["year"]
        if sector not in groups or type(year) is not int or not 1991<=year<=2100:raise ValueError("Invalid labor identity")
        if year>closed:continue
        if year in groups[sector]:raise ValueError("Duplicate sector year")
        groups[sector][year]=r
    rows=[]
    for sector,by in groups.items():
        end=max(by,default=closed)
        years=list(range(end-5,end+1));slots=[by.get(y) for y in years]
        last=by.get(end,{})
        values=[r["productivity_usd2015_per_worker"] if r and positive(r.get("productivity_usd2015_per_worker")) else None for r in slots]
        # Verify the exact published reciprocal where it is supplied.
        for r,v in zip(slots,values):
            if r and v is not None and r.get("workers_per_million_usd2015_va") is not None:
                w=r["workers_per_million_usd2015_va"]
                if not positive(w) or not math.isclose(w,1e6/v,rel_tol=1e-8,abs_tol=1e-8):raise ValueError("Labor reciprocal mismatch")
        compatible=all(r is not None and r.get("productivity_source") and r["productivity_source"]==last.get("productivity_source") and r.get("title")==last.get("title") for r in slots)
        state="missing" if values[-1] is None else "short_history" if any(v is None for v in values) else "source_changed" if not compatible else "stale" if closed-end>2 else "reference"
        changes=[];median=None;cagr=None;low=None;high=None;labor=None
        if state=="reference":
            changes=[100*(b/a-1) for a,b in zip(values,values[1:])]
            median=statistics.median(changes);low=min(changes);high=max(changes)
            cagr=100*((values[-1]/values[0])**(1/5)-1)
            labor=100*(1/(1+median/100)-1)
            if not all(math.isfinite(x) for x in changes+[median,cagr,low,high,labor]):raise ValueError("Invalid productivity arithmetic")
        compatible_values={y:r['productivity_usd2015_per_worker'] for y,r in by.items() if positive(r.get('productivity_usd2015_per_worker')) and r.get('productivity_source') and r.get('productivity_source')==last.get('productivity_source') and r.get('title')==last.get('title')}
        growth={y:100*(v/compatible_values[y-1]-1) for y,v in compatible_values.items() if y-1 in compatible_values}
        history=B.compare(growth,3)
        calibration=B.calibrate(growth) if state=="reference" else B.calibrate({})
        rows.append(dict(reference_test=history,window_calibration=calibration,sector=sector,title=last.get("title",sector),source=last.get("productivity_source"),source_checked=last.get("productivity_checked"),last_year=end if by else None,years=years,productivity=values,annual_changes_pct=changes,median_annual_growth_pct=median,cagr_pct=cagr,min_growth_pct=low,max_growth_pct=high,conditional_employment_change_pct=labor,state=state,model_admission="not_admitted"))
    counts=Counter(r["state"] for r in rows)
    return dict(schema=1,built=stamp,note=NOTE,closed_year=closed,hashes=hashes,counts={k:counts[k] for k in STATES},rows=rows)
def publish(out,stamp):
    name="labor-data.json";raw=(out/name).read_bytes()
    d=collect(json.loads(raw),stamp,{name:provenance.sha(raw)})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    fmt=lambda v:"—" if v is None else f"{v:.2f}"
    parts=['<section class="mast"><h1>Проверка ориентиров производительности труда</h1><p>'+e(NOTE)+'</p><p><a href="labor.html">Труд и производительность</a> · <a href="'+FILE+'">Данные JSON</a></p><div class="metrics">']
    for k in STATES:parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(LABELS[k])+'</span></div>')
    parts.append('</div></section><section><h2>Пятилетние исторические ориентиры</h2><p>Требуются шесть последовательных годовых наблюдений из одного источника. Условное изменение числа занятых = 100 × (1 / (1 + медианный темп / 100) − 1). Не включает изменение объёма ВДС, рабочего времени, структуры выпуска и занятости.</p><div class="table-scroll"><table><thead><tr><th>Сектор</th><th>Годы</th><th>ВДС на занятого, долл. 2015</th><th>Медианный темп, %</th><th>Среднегодовой темп, %</th><th>Мин. / макс. темп, %</th><th>Условное изменение занятых, %</th><th>Состояние</th></tr></thead><tbody>')
    for r in d["rows"]:
        values=(r["title"],str(r["years"][0])+"–"+str(r["years"][-1]),fmt(r["productivity"][-1]),fmt(r["median_annual_growth_pct"]),fmt(r["cagr_pct"]),fmt(r["min_growth_pct"])+" / "+fmt(r["max_growth_pct"]),fmt(r["conditional_employment_change_pct"]),LABELS[r["state"]])
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    parts.append('</tbody></table></div>')
    for r in d["rows"]:
        parts.append('<details><summary>'+e(r["title"])+' — исходные наблюдения</summary><p>Источник: '+e(r["source"])+'; проверка: '+e(r["source_checked"])+'</p><table><thead><tr><th>Год</th><th>ВДС на занятого</th></tr></thead><tbody>'+''.join('<tr><td>'+e(y)+'</td><td>'+e(fmt(v))+'</td></tr>' for y,v in zip(r["years"],r["productivity"]))+'</tbody></table></details>')
    parts.append('</section><section><h2>Историческая проверка темпов производительности</h2><p>Последний наблюдавшийся темп сравнивается с медианой трёх предыдущих темпов. Оценка ведётся только на последовательных наблюдениях одного источника. Ошибки в процентных пунктах; текущая редакция истории. Не менее пяти контрольных лет требуется для дальнейшего исследования; ни один метод не принимается автоматически.</p><div class="table-scroll"><table><thead><tr><th>Сектор</th><th>Контрольных лет</th><th>Ошибка последнего темпа</th><th>Ошибка медианы</th><th>Состояние</th></tr></thead><tbody>')
    states={"unavailable":"Нет проверки","small_sample":"Малая выборка","review_only":"Требуется исследование"}
    for r in d["rows"]:
        h=r.get("reference_test")
        if h:
            values=(r["title"],h["targets"],fmt(h["mae"].get("last")),fmt(h["mae"].get("median")),states[h["state"]])
            parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    parts.append('</tbody></table></div></section><section><h2>Подбор окна оценки производительности</h2><p>Кандидаты: последнее значение, медиана двух, трёх или пяти предыдущих годовых темпов. Окно выбирается по ранним контрольным годам; пять последних контрольных лет не участвуют в выборе. На каждом шаге используются только предшествующие наблюдения. Текущая редакция истории не является архивом публикаций в реальном времени. Кандидат не переносится в структурную модель.</p><div class="table-scroll"><table><thead><tr><th>Сектор</th><th>Метод-кандидат</th><th>Годов подбора / контроля</th><th>Ошибка кандидата, п.п.</th><th>Ошибка последнего значения, п.п.</th><th>Условная оценка следующего темпа, %</th></tr></thead><tbody>')
    methods={"last":"Последнее значение","median2":"Медиана 2 лет","median3":"Медиана 3 лет","median5":"Медиана 5 лет"}
    for r in d["rows"]:
        q=r.get("window_calibration",{})
        m=q.get("selected")
        values=(r["title"],methods.get(m,"Недостаточно данных"),str(len(q.get("development",[])))+" / "+str(len(q.get("holdout",[]))),fmt(q.get("holdout_mae",{}).get(m)),fmt(q.get("holdout_mae",{}).get("last")),fmt(q.get("candidate")))
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
