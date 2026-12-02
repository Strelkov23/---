"""Coverage inventory for the autonomous WDI discovery catalogue.
Keep source freshness, observation periods and research readiness distinct.
"""
import json,html
from collections import Counter
import economic_ai_discovery as D

FILE="statistical-discovery-coverage.json"
NOTE="Охват только дополнительного каталога WDI по России. Готовность ряда означает достаточную длину и недавнее наблюдение для предварительного исследования, но не пригодность для конкретной модели. Показатели не смешиваются с основным каталогом."
def collect(data,stamp):
    D.validate(data)
    closed=int(stamp[:4])-1
    rows=[]
    for code,r in sorted(data["rows"].items()):
        years=sorted(int(y) for y in r["values"] if int(y)<=closed)
        prefix=next(p for p in D.PREFIXES if code.startswith(p))
        last=years[-1] if years else None
        span=last-years[0]+1 if years else 0
        count=len(years)
        state="metadata_missing" if r["status"]=="metadata_missing" else "no_observations" if not count else "short_history" if count<5 else "old_observation" if last<closed-2 else "gaps" if count<span else "review_candidate"
        rows.append(dict(code=code,prefix=prefix,title=r["title"],unit=r["unit"],url=r["url"],status=r["status"],checked=r["checked"],success=r["success"],first=years[0] if years else None,last=last,count=count,gaps=span-count,state=state))
    states=("metadata_missing","no_observations","short_history","old_observation","gaps","review_candidate")
    def counts(group):
        c=Counter(r["state"] for r in group)
        return dict(total=len(group),observations=sum(r["count"] for r in group),**{s:c[s] for s in states},cached_after_error=sum(r["status"]=="error" and r["count"]>0 for r in group))
    priority=data.get("planning_priority",{"requested":[],"attempted":[],"populated":[]})
    requested=priority["requested"]
    next_batch=D.refresh_queue(data["rows"],stamp,requested)
    eligible={code for code,_ in D.eligible_rows(data["rows"],stamp,requested)}
    selected={code for code,_ in next_batch}
    def earliest(code):
        r=data["rows"].get(code)
        value=D.next_check(code,r,requested) if r else None
        return value.isoformat() if value else None
    queue=dict(catalog_status=data["catalog_status"],catalog_success=data["catalog_success"],
        pending=len(eligible),next_batch=[code for code,_ in next_batch],
        priority=[dict(code=code,title=data["rows"].get(code,{}).get("title",code),
            status=data["rows"].get(code,{}).get("status","not_registered"),
            attempted=code in priority["attempted"],populated=code in priority["populated"],
            pending=code in eligible,selected=code in selected,earliest_check=earliest(code)) for code in requested])
    return dict(schema=1,built=stamp,closed_year=closed,note=NOTE,queue=queue,limits=dict(general=D.GENERAL_LIMIT,planning=D.PLANNING_SLOTS,max_requests=D.MAX_BATCH,expansion_step=D.EXPANSION_STEP),counts=counts(rows),groups=[dict(prefix=p,**counts([r for r in rows if r["prefix"]==p])) for p in D.PREFIXES],rows=rows)
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    names={"metadata_missing":"Нет актуальной методики","no_observations":"Нет наблюдений","short_history":"Менее пяти наблюдений","old_observation":"Последнее наблюдение старше двух лет","gaps":"Пропуски внутри ряда","review_candidate":"Кандидат для проверки в модели"}
    parts=['<section class="mast"><h1>Расширение статистической базы</h1><p>'+e(NOTE)+'</p><p><a href="statistics.html">Основная статистика</a> · <a href="economic-search.html">Поиск по архиву</a> · <a href="'+FILE+'">Покрытие JSON</a></p><p>Срез: '+e(d["built"])+' · Последний закрытый год: '+e(d["closed_year"])+'</p></section><section><h2>Покрытие</h2><div class="metrics">']
    for k,label in (("total","Дополнительные показатели"),("observations","Годовые наблюдения"),("review_candidate","Кандидаты для проверки"),("cached_after_error","Сохранённые после ошибки обновления")):
        parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(label)+'</span></div>')
    q=d["queue"]
    catalog_labels={"waiting":"Ожидает загрузки","ok":"Обновлён","error":"Ошибка обновления"}
    status_labels={"waiting":"Ожидает загрузки","ok":"Есть наблюдения","empty":"Нет наблюдений","error":"Ошибка обновления","metadata_missing":"Нет методики","not_registered":"Не включён в каталог"}
    parts.append('</div></section><section><h2>Работа автономного сбора</h2><p>Каталог: '+e(catalog_labels[q["catalog_status"]])+' · Последний успех: '+e(q["catalog_success"])+'</p><div class="metrics">')
    for value,label in ((q["pending"],"Рядов готово к запросу"),(len(q["priority"]),"Запрошено для моделей"),(sum(r["attempted"] for r in q["priority"]),"Проверено в этом цикле"),(sum(r["populated"] for r in q["priority"]),"Получены наблюдения в этом цикле")):
        parts.append('<div class="metric"><b>'+e(value)+'</b><span>'+e(label)+'</span></div>')
    parts.append('</div><p>Получение наблюдений не означает их допуск в модель. Очередь рассчитана на момент среза; состав следующего запуска может измениться.</p>')
    if q["priority"]:
        parts.append('<details open><summary>Показатели, необходимые для планирования</summary><div class="table-scroll"><table><thead><tr><th>Показатель</th><th>Состояние</th><th>Запрос в этом цикле</th><th>Следующая проверка</th></tr></thead><tbody>')
        for r in q["priority"]:
            attempt="Получены наблюдения" if r["populated"] else "Ошибка или нет наблюдений" if r["attempted"] else "Не выполнялся"
            pending="В предварительной очереди" if r["selected"] else "Готов, ожидает свободного места" if r["pending"] else "Ожидает включения" if r["status"]=="not_registered" else "Нет методики" if r["status"]=="metadata_missing" else "Не ранее "+str(r["earliest_check"] or "следующего цикла")
            parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (r["code"]+" · "+r["title"],status_labels[r["status"]],attempt,pending))+'</tr>')
        parts.append('</tbody></table></div></details>')
    else:parts.append('<p>На момент среза нет активных приоритетов планирования.</p>')
    parts.append('<details><summary>Предварительная очередь запросов ('+e(len(q["next_batch"]))+')</summary><p>'+e(", ".join(q["next_batch"]) or "Нет запросов, готовых сейчас")+'</p></details></section><section><h2>Охват по группам</h2><p>Лимит общего каталога: '+e(d["limits"]["general"])+'; дополнительные места для задач планирования: '+e(d["limits"]["planning"])+'; запросов за цикл: не более '+e(d["limits"]["max_requests"])+'. Расширение постепенное.</p><div class="table-scroll"><table><thead><tr><th>Группа WDI</th><th>Рядов</th><th>Наблюдений</th><th>Кандидаты для проверки</th><th>Пропуски внутри ряда</th></tr></thead><tbody>')
    for g in d["groups"]:
        parts.append('<tr>'+''.join('<td>'+e(g[k])+'</td>' for k in ("prefix","total","observations","review_candidate","gaps"))+'</tr>')
    parts.append('</tbody></table></div></section><section><h2>Паспорта рядов</h2><p>Раскройте группу; единицы, периоды, пропуски и состояние обновления показаны отдельно.</p>')
    for g in d["groups"]:
        group=[r for r in d["rows"] if r["prefix"]==g["prefix"]]
        if not group:continue
        parts.append('<details><summary>'+e(g["prefix"])+' · '+e(len(group))+'</summary><div class="table-scroll"><table><thead><tr><th>Показатель</th><th>Единица</th><th>Первый год</th><th>Последний год</th><th>Наблюдений</th><th>Пропусков</th><th>Последний успех</th><th>Статус</th></tr></thead><tbody>')
        for r in group:
            cells=['<a href="'+e(r["url"])+'">'+e(r["code"])+'</a> · '+e(r["title"]),e(r["unit"] or "См. методику"),e(r["first"]),e(r["last"]),e(r["count"]),e(r["gaps"]),e(r["success"]),e(names[r["state"]]+(" · архив после ошибки" if r["status"]=="error" else ""))]
            parts.append('<tr>'+''.join('<td>'+v+'</td>' for v in cells)+'</tr>')
        parts.append('</tbody></table></div></details>')
    return ''.join(parts)+'</section>'
def publish(page,out,stamp):
    data=json.loads((out/D.FILE).read_bytes())
    d=collect(data,stamp)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("statistical-discovery.html",render(d))
    return d
