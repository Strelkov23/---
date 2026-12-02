"""Deterministic research routes from diagnostics to planning tools.
No causal claims, no parameter changes, no automatic policy prescriptions.
"""
import json,math
from datetime import datetime
FILE="economic-ai-planning.json"
NOTE="Исследовательские маршруты, а не готовые управленческие решения. Сигнал не устанавливает причину. Параметры сценария задаёт пользователь; результаты условны."
RULES={
 "manufacturing":("Отраслевой выпуск и спрос","scenario.html#chain-stress","Сопоставить выпуск обработки, спрос и промежуточные закупки; проверить ограничения мощностей."),
 "industry-services":("Отраслевая структура","atlas.html#balance-matrix","Сопоставить структуру добавленной стоимости и промежуточные потоки; не смешивать темпы и уровни."),
 "manufacturing-share":("Структура промышленности","atlas.html#balance-matrix","Проверить структуру потоков и влияние текущих цен; доля не измеряет физический выпуск."),
 "trade":("Внешнеторговые ограничения","scenario.html#resource-plan","Проверить импортные ограничения и доступность промежуточных ресурсов; не отождествлять торговое сальдо с текущим счётом."),
 "export-cover":("Импортные ограничения","scenario.html#chain-stress","Проверить зависимость отраслей от импортных ресурсов; экспортное покрытие не доказывает доступность импорта."),
 "saving":("Инвестиционные ресурсы","scenario.html#reproduction-plan","Сопоставить сбережения, накопление и доступные инвестиционные ресурсы; не считать разрыв свободными бюджетными средствами."),
 "investment-growth":("Инвестиционная траектория","scenario.html#dynamic-plan","Проверить условные сценарии ввода мощностей, выбытия и инвестиционного лага."),
 "fixed-savings":("Финансирование накопления","scenario.html#reproduction-plan","Сопоставить ресурсы накопления и потребности капитала; не считать агрегат фактическим источником финансирования."),
 "productivity-ind":("Трудовые ресурсы промышленности","scenario.html#reproduction-plan","Сравнить сценарии производительности и потребности в труде с отраслевыми данными."),
 "productivity-agr":("Трудовые ресурсы сельского хозяйства","scenario.html#reproduction-plan","Проверить условные трудовые потребности и производительность; учитывать различия занятости и цен."),
 "employment-youth":("Рынок труда","labor.html","Проверить возрастную структуру и методику безработицы; не считать безработных готовым отраслевым резервом."),
 "age-dependency":("Доступность труда","scenario.html#reproduction-plan","Сопоставить демографическую структуру с фактической занятостью; задавать трудовые ограничения отдельно."),
 "price-gap":("Факторы цен","cost-decomposition.html","Разделить индексы с разными корзинами; исследовать затраты и цены без вывода об ошибке измерения.")
}
def finite(v):return type(v) in (int,float) and math.isfinite(v)
def build(diag,stamp):
    if diag["schema"]!=1 or datetime.fromisoformat(stamp).tzinfo is None:raise ValueError("Invalid diagnostics")
    rows=[];seen=set()
    for r in diag["rows"]:
        key=r["id"]
        if key not in RULES or key in seen:raise ValueError("Unknown or duplicate diagnostic")
        seen.add(key);title,href,action=RULES[key]
        status=r["status"]
        if status not in ("signal","ordinary","missing","short","constant","unavailable"):raise ValueError("Invalid diagnostic state")
        robustness=r.get("robustness")
        if robustness is not None:
            e=robustness["eligible"];n=robustness["signals"]
            if type(e)!=int or type(n)!=int or not 0<=n<=e<=9 or e not in (0,3,6,9):raise ValueError("Invalid sensitivity counts")
            expected="incomplete" if e!=9 else "stable_signal" if n==9 else "no_signal" if n==0 else "sensitive"
            if robustness["classification"]!=expected:raise ValueError("Invalid sensitivity classification")
            if expected=="stable_signal" and status!="signal" or expected=="no_signal" and status!="ordinary":raise ValueError("Inconsistent diagnostic sensitivity")
        age=r.get("age")
        if status=="missing" or not finite(r.get("value")):priority="data_required"
        elif not isinstance(age,int) or age<0:raise ValueError("Invalid age")
        elif age>1:priority="refresh_first"
        elif status=="signal":priority="investigate"
        elif status=="ordinary":priority="monitor"
        else:priority="history_required"
        rows.append(dict(id=key,title=title,diagnostic=r["title"],year=r["year"],status=status,priority=priority,href=href,action=action,limit=r["note"],inputs=r["codes"],robustness=robustness))
    if seen!=set(RULES):raise ValueError("Incomplete diagnostic coverage")
    order={"investigate":0,"refresh_first":1,"data_required":2,"history_required":3,"monitor":4}
    rows.sort(key=lambda r:(order[r["priority"]],r["id"]))
    return dict(schema=1,built=stamp,note=NOTE,rows=rows,counts={k:sum(r["priority"]==k for r in rows) for k in order})
# Typed research specifications, not automatically selected policy parameters.
MODELS={
 "balance":dict(title="Межотраслевой спрос и выпуск",href="atlas.html#aggregate-leontief",files=["sectors.json"],purpose="Оценка прямых и косвенных изменений выпуска при заданном конечном спросе.",
    assumptions=["Группа или вектор спроса, млрд ₽ 2021","Изменение технологического коэффициента при необходимости"],checks=["Сходимость и невязка системы","Сопоставимость базовой и изменённой технологии"],limit="Баланс 2021; валовой выпуск не ВВП, мощности не ограничены."),
 "feasibility":dict(title="Допустимость ресурсного плана",href="plan-feasibility.html",files=["sectors.json"],purpose="Проверка достижимости обязательных целей при ограниченных ресурсах.",
    assumptions=["Минимальный и максимальный спрос по группам, млрд ₽","Бюджет, импортный лимит, резерв мощности и приоритеты","Физические ресурсы и труд — при наличии коэффициентов"],checks=["Допустимость всех лимитов","Дефициты и единицы измерения","Проверка оптимальности альтернатив"],limit="Фиксированные коэффициенты; не оценка стоимости строительства мощностей."),
 "capital":dict(title="Воспроизводство капитала и труд",href="scenario.html#global-plan",files=["sectors.json","price-data.json"],purpose="Сравнение инвестиционных календарей и ограничений на горизонте.",
    assumptions=["Горизонт до 10 периодов и бюджет за период, млрд ₽","Капиталоёмкость, амортизация и рост спроса по группам","Трудоёмкость, производительность и импортный лимит при включении"],checks=["Баланс запасов капитала","Ресурсные ограничения","Двойственная оценка и стресс-тест"],limit="Условный запас капитала; не наблюдаемые основные фонды и не прогноз ВВП."),
 "substitution":dict(title="Замещение импортных ресурсов",href="technology.html#domestic-substitution",files=["price-data.json"],purpose="Пересчёт отечественных цепочек при заданном замещении промежуточного импорта.",
    assumptions=["Покупатель, отечественный поставщик, доля и коэффициент стоимости замены","Резерв выпуска, прирост спроса и лимит импорта"],checks=["Продуктивность новой матрицы","Невязка и лимиты выпуска","Отдельная проверка физической взаимозаменяемости"],limit="Условное замещение в ценах 2021; не учитывает стоимость перехода."),
 "price":dict(title="Распространение изменения затрат",href="prices.html#price-transmission",files=["price-data.json"],purpose="Разложение изменения условной корзины отечественного спроса.",
    assumptions=["Отраслевые шоки импортных и остаточных затрат, %","Степень переноса изменения затрат, %"],checks=["Тождество исходных цен","Разложение прямых и косвенных эффектов","Сумма вкладов в корзину"],limit="Не ИПЦ и не прогноз инфляции; доля переноса задана пользователем."),
 "labor":dict(title="Исследование рынка труда",href="labor.html",files=["compare.json"],purpose="Сначала сверить наблюдения занятости и безработицы; затем формулировать сценарий труда.",
    assumptions=["Год, возрастная группа и определения занятости","Независимые данные о доступных трудовых ресурсах"],checks=["Совместимость определений и единиц","Наличие фактов за один период"],limit="Не считать безработных готовым резервом труда."),
 "forecast":dict(title="Историческая проверка прогнозов",href="forecast.html#forecast-multivariate",files=["forecast.json"],purpose="Проверка многофакторной оценки роста ВВП на исторических данных.",
    assumptions=["Выбор горизонта 1–3 года"],checks=["Одинаковые контрольные даты для моделей","Отсутствие будущих целевых наблюдений в обучении","Сравнение с последним значением"],limit="Последние редакции статистики; описательный диапазон, не вероятность.")
}
MODEL_ROUTES={
 "manufacturing":["balance","feasibility"],"industry-services":["balance"],"manufacturing-share":["balance"],
 "trade":["substitution","feasibility"],"export-cover":["substitution","feasibility"],
 "saving":["capital"],"investment-growth":["capital","forecast"],"fixed-savings":["capital"],
 "productivity-ind":["capital","labor"],"productivity-agr":["capital","labor"],
 "employment-youth":["labor"],"age-dependency":["labor","capital"],"price-gap":["price"]
}
def model_passports(out,planning,stamp):
    import provenance
    if set(MODEL_ROUTES)!=set(RULES):raise ValueError("Incomplete model routes")
    data={};files={}
    for name in sorted({f for m in MODELS.values() for f in m["files"]}):
        try:
            v=json.loads((out/name).read_text(encoding="utf-8"))
            if not isinstance(v,dict):raise ValueError("Expected object")
            data[name]=v
            files[name]=dict(name=name,status="readable",**provenance.file_info(out/name))
        except (OSError,ValueError,TypeError):
            files[name]=dict(name=name,status="unavailable",sha256=None,bytes=None)
    def base_ok(v):
        return isinstance(v.get("names"),list) and len(v["names"])==19 and all(isinstance(n,str) and n for n in v["names"]) and len(set(v["names"]))==19 and isinstance(v.get("output"),list) and len(v["output"])==19 and all(finite(x) and x>0 for x in v["output"])
    def matrix_ok(v,k):
        a=v.get(k)
        return isinstance(a,list) and len(a)==19 and all(isinstance(r,list) and len(r)==19 and all(finite(x) for x in r) for r in a)
    sectors=data.get("sectors.json",{});prices=data.get("price-data.json",{});forecast=data.get("forecast.json",{})
    compatible=base_ok(sectors) and base_ok(prices) and sectors["names"]==prices["names"] and sectors["output"]==prices["output"]
    def vector(v,k):
        x=v.get(k)
        return isinstance(x,list) and len(x)==19 and all(finite(a) for a in x)
    sector_ok=base_ok(sectors) and matrix_ok(sectors,"flows") and matrix_ok(sectors,"effects") and vector(sectors,"demand")
    price_ok=base_ok(prices) and prices.get("year")==2021 and prices.get("compatible") is True and matrix_ok(prices,"A") and all(vector(prices,k) for k in ("imported","residual","demand"))
    multi=forecast.get("multivariate") or {}
    readiness={"balance":sector_ok,"feasibility":sector_ok,"capital":sector_ok and price_ok and compatible,
       "substitution":price_ok,"price":price_ok,"labor":bool(data.get("compare.json")),
       "forecast":isinstance(multi,dict) and bool(multi.get("results"))}
    models=[]
    for ident,m in MODELS.items():
        inputs=[files[k] for k in m["files"]]
        state="missing_inputs" if any(f["status"]!="readable" for f in inputs) else "review_inputs" if not readiness[ident] else "needs_assumptions"
        models.append(dict(id=ident,**m,state=state,inputs=inputs))
    lookup={r["id"]:r for r in models}
    tasks=[]
    for r in planning["rows"]:
        ids=MODEL_ROUTES[r["id"]]
        state="verify_diagnostic" if r["priority"] in ("refresh_first","data_required","history_required") else "verify_model_inputs" if any(lookup[k]["state"]!="needs_assumptions" for k in ids) else "prepare_assumptions"
        # A non-robust signal is a reason to investigate the statistic before
        # preparing model assumptions, never to hide the original signal.
        if r["priority"]=="investigate" and r.get("robustness") and r["robustness"]["classification"]!="stable_signal":
            state="verify_diagnostic"
        tasks.append(dict(id=r["id"],diagnostic=r["diagnostic"],year=r["year"],priority=r["priority"],state=state,models=ids,source_codes=r["inputs"],question=r["action"],limit=r["limit"],robustness=r.get("robustness")))
    return dict(schema=1,built=stamp,note="Паспорта расчёта — предварительная проверка входных файлов и постановка задачи. Читаемость и хеш не подтверждают достоверность статистики. Никакие численные допущения не выводятся из сигнала автоматически.",models=models,tasks=tasks)
def publish(out,stamp):
    data=build(json.loads((out/"economic-ai-diagnostics.json").read_text(encoding="utf-8")),stamp)
    data["model_passports"]=model_passports(out,data,stamp)
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
