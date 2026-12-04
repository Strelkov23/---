"""Deterministic title-based research leads. Never evidence of a paper's conclusions."""
import json,re
from html import escape
from urllib.parse import quote
import provenance
FILE="fasp-literature.json"
INPUT="literature-identity.json"
NOTE="Подборка по названиям публикаций в трёх каталогах, а не семантический анализ полного текста. Совпадение DOI или ключевых слов не подтверждает гипотезу, формулу, качество или пригодность данных. Перед использованием исследователь читает статью и проверяет методику."
TASKS=(
 ("balance","Межотраслевые балансы",r"межотрасл|input[ -–—]output|leontief|леонтьев","balance-audit.html"),
 ("labor","Труд и производительность",r"трудов|производительност|labou?r productivity|labou?r value","labor.html"),
 ("prices","Цены, стоимость и затраты",r"ценообразован|трудов.{0,15}стоимост|себестоимост|price formation|theory of value|cost accounting","prices.html"),
 ("investment","Инвестиции и основные фонды",r"инвестици|основн.{0,10}фонд|capital accumulation|fixed capital|investment efficiency","horizon-feasibility.html"),
 ("optimization","Математическая оптимизация",r"оптимизац|линейн.{0,15}программ|operations research|linear programming|economic optimization","scenario.html#global-plan"),
 ("health","Социальная экономика и здравоохранение",r"здравоохранен|health economics|health expenditure|cost effectiveness|health insurance","sector-passports.html"),
)
LIMIT=20
def collect(identity):
    if identity.get("schema")!=2:raise ValueError("Invalid identity schema")
    tasks=[]
    for key,title,pattern,href in TASKS:
        matches=[]
        for r in identity["records"]:
            matched=[x for x in r["refs"] if re.search(pattern,x["title"],re.I)]
            if not matched:continue
            ref=sorted(matched,key=lambda x:(x["year"] if re.fullmatch(r"[0-9]{4}",x["year"]) else "",x["source"],x["key"]),reverse=True)[0]
            matches.append(dict(doi=r["doi"],title=ref["title"],year=ref["year"],sources=r["sources"],matched_source=ref["source"],metadata_review=r["title_variation"] or r["year_variation"],state="title_match_not_reviewed"))
        matches.sort(key=lambda r:(r["year"] if re.fullmatch(r"[0-9]{4}",r["year"]) else "",r["doi"]),reverse=True)
        tasks.append(dict(id=key,title=title,href=href,matched_doi=len(matches),candidates=matches[:LIMIT],required_review=["Проверить постановку и методику","Извлечь исходные данные и единицы","Проверить ограничения и воспроизводимость"],model_admission="not_admitted"))
    return dict(schema=1,note=NOTE,tasks=tasks)
def render(d):
    e=lambda x:escape(str(x),quote=True)
    parts=['<section class="mast"><h1>Научные ориентиры ФАСП</h1><p>'+e(NOTE)+'</p><p><a href="planning-centre.html">Лаборатория ФАСП</a> · <a href="literature-identity.html">Единая библиотека</a> · <a href="'+FILE+'">Подборки JSON</a></p></section>']
    for task in d["tasks"]:
        parts.append('<section><h2>'+e(task["title"])+'</h2><p>Различных DOI по названиям: '+e(task["matched_doi"])+' · <a href="'+e(task["href"])+'">Открыть расчётный раздел</a></p><p>До '+str(LIMIT)+' последних кандидатов. Проверка содержания ещё не проведена.</p><ul>')
        for r in task["candidates"]:
            parts.append('<li><a href="https://doi.org/'+e(quote(r["doi"],safe="/"))+'">'+e(r["title"])+'</a> · '+e(r["year"])+' · '+e(", ".join(r["sources"]))+(' · сверить метаданные' if r["metadata_review"] else '')+'</li>')
        parts.append('</ul><p>Перед допуском: '+e("; ".join(task["required_review"]))+'.</p></section>')
    return ''.join(parts)
def publish(page,out):
    raw=(out/INPUT).read_bytes()
    d=collect(json.loads(raw));d["input_sha256"]=provenance.sha(raw)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("fasp-literature.html",render(d))
    return d
