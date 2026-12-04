"""Deterministic acquisition worklist derived from the classified coverage inventory.
Source entry points are candidates, not verified tables or automatic imports.
"""
import json
from html import escape
from datetime import datetime,timedelta
import provenance
from classification_coverage import SECTIONS,FILE as INPUT

FILE="sector-acquisition.json"
# Use a small, explicit source directory. No generated network endpoints.
ROSSTAT="https://rosstat.gov.ru/"
INDUSTRY="https://www.rosstat.gov.ru/enterprise_industrial"
SPEC={
 "A":("Выпуск, занятость, ВДС сельского и лесного хозяйства и рыболовства","https://mcx.gov.ru/"),
 "B":("Физический выпуск, запасы и мощности по видам добычи",INDUSTRY),
 "C":("Выпуск продукции, загрузка мощностей и материальные затраты",INDUSTRY),
 "D":("Производство и потребление энергии, мощности",INDUSTRY),
 "E":("Водоснабжение, очистка и обращение с отходами",INDUSTRY),
 "F":("Объём строительных работ, занятость и ВДС",ROSSTAT),
 "G":("Оптовый и розничный оборот, ВДС и занятость",ROSSTAT),
 "H":("Грузооборот, пассажирооборот и ВДС","https://mintrans.gov.ru/"),
 "I":("Оборот гостиниц и общественного питания, ВДС",ROSSTAT),
 "J":("Выпуск услуг связи и ИТ, ВДС и труд",ROSSTAT),
 "K":("Выпуск финансовых услуг и ВДС; отдельно банковская статистика","https://www.cbr.ru/statistics/"),
 "L":("Выпуск услуг недвижимости, ВДС и труд",ROSSTAT),
 "M":("Выпуск профессиональных услуг, НИОКР и занятость",ROSSTAT),
 "N":("ВДС и занятость административных услуг",ROSSTAT),
 "O":("ВДС и занятость государственного управления",ROSSTAT),
 "P":("ВДС, занятость и выпуск услуг образования",ROSSTAT),
 "Q":("ВДС, занятость и выпуск медицинских и социальных услуг",ROSSTAT),
 "R":("ВДС и занятость культуры, спорта и досуга",ROSSTAT),
 "S":("ВДС, оборот и занятость прочих услуг",ROSSTAT),
 "T":("Измеряемые виды деятельности домашних хозяйств; границы учёта",ROSSTAT),
 "U":("Границы статистического учёта экстерриториальных организаций",ROSSTAT),
}
NOTE="Очередь автоматически пересчитывается по архиву. Отсутствие наблюдений относится к проверенным в каталоге наборам, а не ко всей экономике. Ссылки ведут к разделам поиска источников; они не подтверждают наличие нужной таблицы. Задания не являются сетевыми запросами или импортированными данными."

# Exact WDI identities checked against the provider catalogue. National
# value added is a reference, never a physical-output or structural coefficient.
REFERENCE_CODES={"A":("NV.AGR.TOTL.KD",),"C":("NV.IND.MANF.KD",)}
REFERENCE_ALLOWLIST=frozenset(c for codes in REFERENCE_CODES.values() for c in codes)

def priorities(previous,excluded,stamp):
    """Use only the previous verified, reproducible worklist; fail closed."""
    try:
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if manifest.get("schema")!=provenance.SCHEMA or provenance.fingerprint(manifest["files"])!=manifest["data_fingerprint"]:return ()
        raw={}
        for name in (FILE,INPUT):
            path=previous/name
            info=manifest["files"][name]
            if not 0<info["bytes"]<=8*1024*1024 or path.stat().st_size!=info["bytes"]:return ()
            raw[name]=path.read_bytes()
            if provenance.sha(raw[name])!=info["sha256"]:return ()
        queue=json.loads(raw[FILE])
        age=datetime.fromisoformat(stamp)-datetime.fromisoformat(queue["built"])
        if not timedelta(0)<=age<=timedelta(days=14):return ()
        if queue!=create(json.loads(raw[INPUT]),queue["built"],provenance.sha(raw[INPUT])):return ()
        return tuple(dict.fromkeys(code for task in queue["tasks"] for code in REFERENCE_CODES.get(task["section"],()) if code not in excluded))
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,OverflowError):
        return ()

def create(coverage,stamp,source_sha):
    if coverage.get("schema")!=2:raise ValueError("Unsupported classifier coverage")
    expected={k:t for k,t,_,_ in SECTIONS}
    indexed={r["section"]:r for r in coverage["sections"]}
    if len(coverage["sections"])!=len(expected) or set(indexed)!=set(expected):
        raise ValueError("Invalid section inventory")
    tasks=[]
    for key,r in indexed.items():
        industrial=r["numeric_series"]>0
        finance=any(x["numeric"]>0 for x in r["finance"])
        regional=any(x["numeric"]>0 for x in r["regional"])
        if bool(industrial or finance or regional)!=r["has_numeric_evidence"]:
            raise ValueError("Coverage evidence mismatch")
        if not (industrial or finance or regional):
            state="no_numeric_evidence";priority=1
        elif not (industrial or regional):
            state="finance_only";priority=2
        else:
            state="partial_evidence";priority=3
        need,source=SPEC[key]
        tasks.append(dict(id="okved-"+key,section=key,title=expected[key],priority=priority,
            state=state,required=need,evidence={"industrial":industrial,"finance":finance,"regional":regional},
            candidates=list(dict.fromkeys([source,ROSSTAT])),
            action="Проверить существование таблицы, классификацию, территорию, периоды, единицы и методику; затем подготовить проверяемый импорт.",
            model_admission="not_admitted"))
    return dict(schema=1,built=stamp,input=INPUT,input_sha256=source_sha,note=NOTE,
                tasks=sorted(tasks,key=lambda x:(x["priority"],x["section"])))

def render(data):
    e=lambda x:escape(str(x),quote=True)
    names={"no_numeric_evidence":"Нет чисел в учтённых наборах","finance_only":"Только финансовые записи","partial_evidence":"Частичные отраслевые данные"}
    parts=['<section class="mast"><h1>Очередь расширения отраслевых данных</h1><p>'+e(NOTE)+'</p><p><a href="classification-coverage.html">Охват ОКВЭД2 и ОКПД2</a> · <a href="statistical-discovery.html">Работающий сбор WDI</a> · <a href="'+FILE+'">Очередь JSON</a></p></section><section><h2>Приоритеты поиска</h2><div class="metrics">']
    for state,title in names.items():
        parts.append('<div class="metric"><b>'+str(sum(r["state"]==state for r in data["tasks"]))+'</b><span>'+e(title)+'</span></div>')
    parts.append('</div><div class="table-scroll"><table><thead><tr><th>Приоритет</th><th>Раздел</th><th>Состояние</th><th>Что найти</th><th>Кандидаты источников</th></tr></thead><tbody>')
    for r in data["tasks"]:
        links=' · '.join('<a href="'+e(url)+'">'+e(url.split("/")[2])+'</a>' for url in r["candidates"])
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (r["priority"],r["section"]+" · "+r["title"],names[r["state"]],r["required"]))+'<td>'+links+'</td></tr>')
    parts.append('</tbody></table></div><p>До допуска к модели необходима отдельная проверка исходных наблюдений и методики.</p></section>')
    parts.append('<section><h2>Пилот подключения к автономному сбору</h2><p>Следующий плановый цикл может использовать подтверждённую очередь как подсказку для существующего сборщика WDI. На первом этапе поддержаны два справочных ряда ВДС: сельское хозяйство и обработка. Остальные задания пока требуют отдельного подключения источников. Результат запроса и его состояние проверяйте в отчёте <a href="statistical-discovery.html">автоматического сбора</a>.</p><ul>')
    for code in sorted(REFERENCE_ALLOWLIST):
        parts.append('<li><a href="https://data.worldbank.org/indicator/'+e(code)+'">'+e(code)+'</a> · национальная ВДС в постоянных долларах 2015 года, не коэффициент модели</li>')
    return ''.join(parts)+'</ul></section>'

def publish(page,out,stamp):
    raw=(out/INPUT).read_bytes()
    data=create(json.loads(raw),stamp,provenance.sha(raw))
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("sector-acquisition.html",render(data))
    return data
