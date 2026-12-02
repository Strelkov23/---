"""Generate falsifiable research proposals from the verified diagnostic snapshot.
No causal inference or model training. The template catalogue is explicit and versioned.
"""
import json,html,math
from collections import Counter
import provenance
VERSION=1
NOTE="Автоматически сформированные исследовательские гипотезы по заданным методическим шаблонам. Это не доказанные причины, не нейросетевая генерация и не прогноз. Положительные и отрицательные результаты проверки не получены автоматически."
# Each tuple: research hypothesis, competing explanation, discriminating test, required evidence.
RULES={
 "manufacturing":("Изменение реального конечного спроса связано с изменением выпуска обработки.","Изменение запасов, состава продукции или ограничений предложения.","Сопоставить темпы физического выпуска и реального спроса с лагами; проверить, сохраняется ли связь после учёта запасов.","Индексы выпуска, реальный спрос, запасы, загрузка мощностей."),
 "industry-services":("Изменение относительной динамики отраслей связано с перераспределением реального спроса.","Различие дефляторов и пересмотр классификации.","Проверить отраслевой разрыв в сопоставимых ценах и при одинаковом охвате; отсутствие устойчивого разрыва ослабляет гипотезу.","ВДС, отраслевые дефляторы, конечный спрос."),
 "manufacturing-share":("Изменение доли обработки связано со структурным изменением реального выпуска.","Изменение относительных цен при стабильной физической структуре.","Разложить изменение номинальной доли на физическую и ценовую составляющие.","ВДС по отраслям, дефляторы, физические индексы."),
 "trade":("Изменение внешнеторговых показателей связано с изменением физического объёма импорта или экспорта.","Цены, курс и статистическая переоценка.","Сопоставить стоимость и физические объёмы по одинаковым товарным группам, отдельно проверить влияние цен.","Стоимость и объём торговли, цены, валютный курс."),
 "export-cover":("Изменение покрытия импорта экспортом сопровождается изменением доступности импортных ресурсов.","Изменение экспортных цен без изменения доступности ресурсов.","Проверить объёмы критического импорта независимо от стоимостного покрытия.","Товарные объёмы, цены, импортные коэффициенты."),
 "saving":("Изменение разрыва сбережений и накопления связано с изменением реальных инвестиционных ресурсов.","Изменение внешних финансовых потоков или статистических расхождений.","Сверить счета накопления и финансовые счета; проверить, подтверждает ли динамика реальных инвестиций предполагаемый механизм.","Национальные счета, финансовые счета, реальные инвестиции."),
 "investment-growth":("Рост реальных инвестиций связан с последующим расширением производственного потенциала.","Инвестиции замещают выбывающие фонды либо не вводятся в эксплуатацию в рассматриваемый период.","Сопоставить ввод, выбытие, реальные инвестиции и выпуск с заранее заданными лагами; сравнить с моделью без инвестиционного фактора.","Инвестиции, ввод и выбытие фондов, мощности и выпуск."),
 "fixed-savings":("Изменение структуры накопления сопровождается изменением финансирования основных фондов.","Изменение запасов и прочих компонентов накопления.","Разделить валовое накопление и накопление основного капитала; проверить источники финансирования.","Счета накопления, инвестиции по источникам."),
 "productivity-ind":("Изменение промышленной производительности связано с изменением реального выпуска на отработанный час.","Изменение состава отраслей или занятости без технологического эффекта.","Сравнить внутриотраслевые индексы выпуска на час и структурное разложение.","Выпуск, часы труда, структура занятости."),
 "productivity-agr":("Изменение производительности сельского хозяйства связано с реальным выпуском на час труда.","Погодные условия и изменение структуры продукции.","Сопоставить выпуск на час по продуктам и годам, контролируя сезонные и погодные факторы.","Физический выпуск, часы труда, урожайность, погода."),
 "employment-youth":("Изменение занятости молодёжи связано с изменением спроса на труд.","Демография, участие в образовании или изменение определения обследования.","Сопоставить занятость, участие и безработицу по возрастным группам и единой методике.","Возрастные обследования труда, вакансии, участие в образовании."),
 "age-dependency":("Изменение возрастной нагрузки сопровождается изменением фактического предложения труда.","Изменение участия в рабочей силе и миграция компенсируют демографическую динамику.","Сопоставить возрастную структуру с участием в рабочей силе, миграцией и часами труда.","Возрастные группы, участие, миграция, занятость."),
 "price-gap":("Расхождение ценовых индексов связано с различной динамикой компонент затрат и спроса.","Различие корзин, весов и методик без общего ценового эффекта.","Сверить корзины и веса, затем проверить совпадающие компоненты и вклад импортных затрат.","Методики индексов, веса корзин, цены и затраты.")
}
def build(brief,planning,stamp,hashes):
    if brief.get("schema")!=1 or planning.get("schema")!=1:raise ValueError("Invalid source schema")
    b={r["id"]:r for r in brief["rows"]};p={r["id"]:r for r in planning["rows"]}
    if len(b)!=len(brief["rows"]) or len(p)!=len(planning["rows"]) or b.keys()!=p.keys() or set(b)!=set(RULES):raise ValueError("Invalid research coverage")
    rows=[]
    for ident,r in p.items():
        if r["priority"]!="investigate":continue
        s=b[ident];o=s["observation"];v=o["value"]
        if o["year"]!=r["year"] or set(o["codes"])!=set(r["inputs"]):raise ValueError("Observation mismatch")
        if type(v) not in (int,float) or not math.isfinite(v) or o["status"]!="signal":raise ValueError("Invalid active signal")
        if s["state"] not in ("research_draft","verify_first") or (s["state"]=="verify_first")!=bool(s["blockers"]):raise ValueError("Invalid evidence gate")
        h,alt,test,need=RULES[ident]
        rows.append(dict(id=ident,title=s["title"],state="requires_verification" if s["blockers"] else "proposed",observation={k:o[k] for k in ("year","value","unit","formula","codes","limit")},hypothesis=h,alternative=alt,test=test,required_evidence=need,blockers=s["blockers"],models=[{k:m[k] for k in ("id","href","state","arithmetic","limit")} for m in s["models"]],test_result="not_run"))
    counts=Counter(r["state"] for r in rows)
    return dict(schema=1,template_version=VERSION,built=stamp,note=NOTE,hashes=hashes,rows=rows,counts={k:counts[k] for k in ("proposed","requires_verification")})
def publish(out,stamp):
    names=("research-synthesis.json","economic-ai-planning.json")
    raw={n:(out/n).read_bytes() for n in names}
    result=build(*(json.loads(raw[n]) for n in names),stamp,{n:provenance.sha(raw[n]) for n in names})
    (out/"research-hypotheses.json").write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return result
def render(data):
    e=lambda v:html.escape(str(v),quote=True)
    parts=['<section class="mast"><h1>Автоматические исследовательские гипотезы</h1><p>'+e(data["note"])+'</p><p>Сформировано: '+e(data["built"])+' · <a href="research-hypotheses.json">Исходный отчёт JSON</a> · <a href="diagnostics.html">Диагностика</a></p></section><section><h2>Очередь проверки</h2>']
    if not data["rows"]:parts.append('<p>Нет активных сигналов в данном контуре. Это не свидетельствует об отсутствии экономических проблем.</p>')
    for r in data["rows"]:
        o=r["observation"]
        parts.append('<article><h3>'+e(r["title"])+'</h3><p class="kicker">'+e("Сначала сверить данные" if r["state"]=="requires_verification" else "Гипотеза предложена; проверка не выполнена")+'</p><p>Наблюдение: '+e(o["year"])+' · '+e(o["value"])+' '+e(o["unit"])+' · '+e(o["limit"])+'</p><h4>Гипотеза</h4><p>'+e(r["hypothesis"])+'</p><h4>Альтернативное объяснение</h4><p>'+e(r["alternative"])+'</p><h4>Как различить объяснения</h4><p>'+e(r["test"])+'</p><p><b>Необходимые данные:</b> '+e(r["required_evidence"])+'</p><p>Проверка не запускалась; никаких выводов об истинности гипотезы нет.</p><details><summary>Источники и модельные маршруты</summary><p>'+e(", ".join(o["codes"]))+' · '+e(", ".join(r["blockers"]) or "Нет указанных блокировок")+'</p>')
        for m in r["models"]:
            import re
            if re.fullmatch(r"[a-z0-9-]+\.html(?:#[a-z0-9-]+)?",m["href"]):parts.append('<p><a href="'+e(m["href"])+'">'+e(m["id"])+'</a> · '+e(m["limit"])+'</p>')
        parts.append('</details></article>')
    parts.append('</section>')
    return ''.join(parts)
