"""Unified calibration evidence register. It does not activate model coefficients."""
import json,html
from collections import Counter
import provenance
FILE="calibration-centre.json"
NOTE="Центр объединяет проверенные по структуре отчёты текущей сборки. Исторический ориентир и кандидат прогноза не равны допущенному коэффициенту. Все структурные параметры пока требуют отдельного обоснования; опубликованные модели не меняются."
SPECS=(
 ("forecast","Прогнозные методы","adaptive-forecast-review.json",("forecast.json","economic-ai-forecast-trials.json","economic-ai-forecast-tournament.json"),("review_candidate","already_selected"),"Проспективные испытания, сопоставимые текущие наблюдения и независимый контроль перед сменой метода."),
 ("capacity","Производственные мощности","capacity-calibration-review.json",("capital-data.json",),("reference",),"Документированное соответствие продуктов группам ОКПД2, доступная физическая мощность и сопоставимая оценка выпуска."),
 ("labor","Производительность труда","labor-productivity-review.json",("labor-data.json",),("reference",),"Часы труда или эквиваленты полной занятости по каждой продуктовой группе, валовой выпуск того же периода."),
 ("material","Материальные затраты","material-cost-review.json",("cost-structure.json",),("reference",),"Таблица использования отечественных и импортных продуктов, согласованные цены и группировка."),
 ("capital","Основные фонды и инвестиции","capital-renewal-review.json",("capital-data.json",),("reference",),"Согласованные инвестиции, введённые мощности и прирост выпуска; лаг и физическое выбытие."),
)
def collect(reports,stamp,hashes):
    result=[]
    for ident,title,file,sources,eligible,need in SPECS:
        d=reports.get(ident)
        r=dict(id=ident,title=title,state="unavailable",rows=None,reference_count=None,counts={},href=None,needs=need,admission="not_admitted")
        if d is not None:
            if d.get("schema")!=1 or not isinstance(d.get("rows"),list) or not isinstance(d.get("built"),str) or d["built"][:10]!=stamp[:10]:raise ValueError("Invalid current calibration report: "+ident)
            if set(d.get("hashes",{}))!=set(sources) or any(d["hashes"][n]!=hashes.get(n) for n in sources):raise ValueError("Calibration source changed: "+ident)
            counts=Counter(x["state"] for x in d["rows"])
            if not isinstance(d.get("counts"),dict) or any(type(v) is not int or v<0 or v!=counts[k] for k,v in d["counts"].items()) or set(counts)-set(d["counts"]):raise ValueError("Calibration counts mismatch: "+ident)
            if ident!="forecast" and any(x.get("model_admission")!="not_admitted" for x in d["rows"]):raise ValueError("Unexpected coefficient admission")
            n=sum(counts[s] for s in eligible)
            r.update(state="reference" if n else "needs_evidence",rows=len(d["rows"]),reference_count=n,counts=d["counts"],href=file.removesuffix(".json")+".html")
        result.append(r)
    return dict(schema=1,built=stamp,note=NOTE,hashes=hashes,rows=result,available=sum(r["state"]!="unavailable" for r in result),structural_admissions=0)
def publish(out,stamp,reports):
    hashes={}
    for ident,title,file,sources,eligible,need in SPECS:
        d=reports.get(ident)
        if d is None:continue
        raw=(out/file).read_bytes()
        if json.loads(raw)!=d or not (out/(file.removesuffix(".json")+".html")).is_file():raise ValueError("Calibration report not published: "+ident)
        for n in (file,)+sources:hashes[n]=provenance.sha((out/n).read_bytes())
    d=collect(reports,stamp,hashes)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    labels={"unavailable":"Отчёт ещё не подключён","needs_evidence":"Требуются данные или испытания","reference":"Есть исторические ориентиры / кандидаты"}
    parts=['<section class="mast"><p class="kicker">МАТЕМАТИЧЕСКОЕ ЯДРО · ДОКАЗАТЕЛЬНАЯ БАЗА</p><h1>Центр калибровки моделей</h1><p>'+e(NOTE)+'</p><p><a href="planning-centre.html">Математическое ядро</a> · <a href="'+FILE+'">Реестр JSON</a> · <a href="calibration-grid.json">Последняя автоматическая серия (JSON)</a></p><div class="metrics"><div class="metric"><b>'+e(d["available"])+' / '+e(len(SPECS))+'</b><span>Подключённых направлений</span></div><div class="metric"><b>0</b><span>Автоматически допущенных структурных коэффициентов</span></div></div></section><section class="hub-filter"><label for="hub-query">Найти направление или требуемые данные</label><input id="hub-query" type="search" placeholder="Например: труд, инвестиции, импорт"><p id="hub-status" role="status">Направлений: '+e(len(SPECS))+'</p></section><section class="portal-grid hub-grid" id="hub-tools">']
    for r in d["rows"]:
        parts.append('<article><h2>'+e(r["title"])+'</h2><p><strong>'+e(labels[r["state"]])+'</strong></p><p>Проверено позиций: '+e(r["rows"])+'; ориентиров или кандидатов: '+e(r["reference_count"])+'</p><p><b>Следующий барьер:</b> '+e(r["needs"])+'</p>')
        if r["href"]:parts.append('<p><a href="'+e(r["href"])+'">Открыть подробный отчёт</a></p>')
        parts.append('</article>')
    parts.append('</section><section class="ac-shell" id="calibration-experiment"><h2>Эксперимент с коэффициентами</h2><p>База: пять лет, рост спроса 3% в год, резерв 5%, инвестиции 1000 млрд ₽ и импорт 500 млрд ₽ в год, капиталоёмкость 3, выбытие 5%. Изменяются только два явно заданных условных параметра. Это не оценка фактических коэффициентов, не прогноз и не проверка трудовых, физических и финансовых ограничений.</p><form id="cal-exp-form"><label>Капиталоёмкость прироста мощности<input id="cal-exp-ratio" type="number" min=".1" max="20" step=".1" value="3" required></label><label>Выбытие дополнительных мощностей в год, %<input id="cal-exp-depreciation" type="number" min="0" max="100" step=".1" value="5" required></label><button id="cal-exp-run" type="submit" disabled>Сравнить с базой</button><button id="cal-exp-export" type="button" disabled>Выгрузить CSV</button></form><p id="cal-exp-status" role="status">Проверка баланса…</p><div id="cal-exp-result" class="table-scroll"></div><h3>Автоматическая серия экспериментов</h3><p>Условная сетка: капиталоёмкость 2, 3, 4; выбытие 2%, 5%, 8%. Все остальные параметры одинаковы. Сетка не является статистической оценкой.</p><button id="cal-exp-grid" type="button" disabled>Рассчитать девять комбинаций</button><p id="cal-exp-grid-status" role="status"></p><div id="cal-exp-grid-result" class="table-scroll"></div></section><script defer src="dynamic-plan.js"></script><script defer src="analyst-scenario.js"></script><script defer src="calibration-experiment.js"></script>')
    return ''.join(parts)
