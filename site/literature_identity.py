"""Exact DOI identity inventory across three bibliographic catalogues.
Records without a valid DOI remain separate; no title-based identity inference.
"""
import json,re,unicodedata
from html import escape
from urllib.parse import quote
from openalex_access import normalize
import provenance

FILE="literature-identity.json"
NOTE="Совпадение нормализованного DOI объединяет записи, но не подтверждает качество исследования. Записи без DOI учитываются отдельно и могут дублировать известные работы. Препринты arXiv и рабочие документы не входят в этот подсчёт."

def title_key(s):
    return " ".join(re.findall(r"\w+",unicodedata.normalize("NFKC",s or "").casefold()))

def inventory(literature,doaj,health=None):
    health=health if health is not None else {"rows":{}}
    groups={};unknown=[];seen=set()
    def add(source,key,row,year):
        ident=(source,key)
        if ident in seen:raise ValueError("Duplicate source record")
        seen.add(ident)
        doi=normalize(row.get("doi"))
        title=str(row.get("title") or "")
        ref=dict(source=source,key=key,title=title,year=year,
                 journal=str(row.get("journal") or ""))
        if doi:groups.setdefault(doi,[]).append(ref)
        else:unknown.append(ref)
    for r in literature["articles"]:
        add("crossref",r["doi"],r,str(r.get("published") or "")[:4])
    for key,r in sorted(doaj["rows"].items()):
        add("doaj",key,r,str(r.get("year") or ""))
    for key,r in sorted(health["rows"].items()):
        add("europepmc",key,r,str(r.get("year") or ""))
    records=[]
    for doi,refs in sorted(groups.items()):
        titles={title_key(r["title"]) for r in refs if title_key(r["title"])}
        years={r["year"] for r in refs if re.fullmatch(r"[0-9]{4}",r["year"])}
        records.append(dict(doi=doi,refs=refs,sources=sorted({r["source"] for r in refs}),
            title_variation=len(titles)>1,year_variation=len(years)>1))
    counts=dict(crossref=len(literature["articles"]),doaj=len(doaj["rows"]),europepmc=len(health["rows"]),
        known_doi=len(records),without_doi=len(unknown),
        shared_doi=sum(len(r["sources"])>1 for r in records),
        repeated_doi_records=sum(len(r["refs"])-1 for r in records),
        metadata_review=sum(r["title_variation"] or r["year_variation"] for r in records))
    if counts["crossref"]+counts["doaj"]+counts["europepmc"]!=counts["known_doi"]+counts["without_doi"]+counts["repeated_doi_records"]:raise ValueError("Identity count mismatch")
    return dict(schema=2,note=NOTE,counts=counts,records=records,without_doi=unknown)

def render(d):
    e=lambda v:escape(str(v),quote=True)
    labels={"crossref":"Записи Crossref","doaj":"Записи DOAJ","europepmc":"Записи Europe PMC","known_doi":"Различных DOI","without_doi":"Записи без подтверждённого DOI","shared_doi":"DOI в нескольких каталогах","repeated_doi_records":"Повторные записи DOI","metadata_review":"DOI с вариациями метаданных"}
    parts=['<section class="mast"><h1>Единый учёт научной библиотеки</h1><p>'+e(NOTE)+'</p><p><a href="papers.html">Основной каталог</a> · <a href="open-research.html">DOAJ</a> · <a href="health-economics.html">Europe PMC</a> · <a href="'+FILE+'">Полный реестр JSON</a></p></section><section><h2>Фактический объём и пересечения</h2><div class="metrics">']
    for k,label in labels.items():parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(label)+'</span></div>')
    parts.append('</div><p>Ориентир развития — 10 000 различных DOI. Записи без DOI не засчитываются в этот показатель. Вариация заголовка или года может отражать перевод или разные даты публикации; она не означает ошибку автоматически.</p></section><section><h2>Метаданные для сверки</h2><p>До 100 групп; полный список в JSON.</p>')
    for r in [x for x in d["records"] if x["title_variation"] or x["year_variation"]][:100]:
        parts.append('<details><summary><a href="https://doi.org/'+e(quote(r["doi"],safe="/"))+'">'+e(r["doi"])+'</a></summary><ul>')
        for v in r["refs"]:parts.append('<li>'+e(v["source"]+" · "+v["title"]+" · "+v["year"])+'</li>')
        parts.append('</ul></details>')
    return ''.join(parts)+'</section>'

def publish(page,out):
    names=("literature.json","economic-doaj-discovery.json","health-economics.json")
    inputs={n:(out/n).read_bytes() for n in names}
    d=inventory(*(json.loads(inputs[n]) for n in names))
    d["inputs"]={n:provenance.sha(raw) for n,raw in inputs.items()}
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("literature-identity.html",render(d))
    return d
