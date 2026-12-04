"""Bounded Europe PMC metadata acquisition for health economics.
No abstracts, full texts, access or peer-review assertions.
"""
import json,re
from datetime import datetime,timedelta
from html import escape
from urllib.parse import urlencode
from urllib.error import HTTPError
from source_transport import download
from openalex_access import normalize
import provenance
FILE="health-economics.json"
TOPICS=(("health","Экономика здравоохранения",'TITLE:"health economics"'),
        ("expenditure","Расходы на здравоохранение",'TITLE:"health expenditure"'),
        ("evaluation","Экономическая оценка медицинских технологий",'TITLE:"cost effectiveness"'),
        ("insurance","Медицинское страхование",'TITLE:"health insurance"'))
KEYS={t[0] for t in TOPICS}
LIMIT=50
MAX=4000
NOTE="Метаданные MED из Europe PMC по выбранным поисковым фразам. Не полная библиография экономики здравоохранения, не подтверждение рецензирования, доступа к тексту или применимости выводов к России."
def dt(s):
    v=datetime.fromisoformat(s)
    if v.tzinfo is None:raise ValueError("Missing timezone")
    return v
def text(s,n):return " ".join(s.split())[:n] if isinstance(s,str) else ""
def url(topic,cursor):
    query=next(q for k,_,q in TOPICS if k==topic)
    if not isinstance(cursor,str) or not 1<=len(cursor)<=512 or any(ord(c)<32 for c in cursor):raise ValueError("Invalid cursor")
    return "https://www.ebi.ac.uk/europepmc/webservices/rest/search?"+urlencode(dict(query="SRC:MED AND ("+query+")",format="json",resultType="lite",pageSize=LIMIT,cursorMark=cursor))
def fetch(topic,cursor):
    return download(url(topic,cursor),hosts=("www.ebi.ac.uk",),path_check=lambda p:p=="/europepmc/webservices/rest/search",max_bytes=2000000,timeout=20).raw
def parse(raw,topic,cursor,stamp):
    if topic not in KEYS or not isinstance(raw,bytes) or len(raw)>2000000:raise ValueError("Invalid response")
    d=json.loads(raw);rows=d["resultList"]["result"];hits=d["hitCount"]
    if type(hits) is not int or hits<0 or not isinstance(rows,list) or len(rows)>LIMIT or len(rows)>hits or (cursor=="*" and hits and not rows):raise ValueError("Incomplete response")
    nxt=d.get("nextCursorMark")
    if nxt is not None and (not isinstance(nxt,str) or not 1<=len(nxt)<=512 or any(ord(c)<32 for c in nxt)):raise ValueError("Invalid cursor")
    result={}
    for r in rows:
        key=r.get("id","");year=str(r.get("pubYear",""));title=text(r.get("title"),350)
        if r.get("source")!="MED" or not re.fullmatch(r"[1-9][0-9]{0,11}",key) or key in result or not title or not re.fullmatch(r"[0-9]{4}",year) or not 1900<=int(year)<=dt(stamp).year+1:raise ValueError("Invalid record")
        result[key]=dict(title=title,year=int(year),journal=text(r.get("journalTitle"),180),authors=text(r.get("authorString"),500),doi=normalize(r.get("doi")),url="https://europepmc.org/article/MED/"+key,topics=[topic],seen=stamp)
    return result,nxt if rows and nxt and nxt!=cursor else "*",hits
def blank():
    return dict(schema=1,note=NOTE,built=None,checked=None,next_topic=0,cursors={k:"*" for k in KEYS},checks={},rows={})
def validate(d):
    if d.get("schema")!=1 or d.get("note")!=NOTE or type(d["next_topic"]) is not int or not 0<=d["next_topic"]<len(TOPICS) or set(d["cursors"])!=KEYS or not set(d["checks"])<=KEYS or len(d["rows"])>MAX:raise ValueError("Invalid ledger")
    if d["checked"]:dt(d["checked"])
    for k,c in d["cursors"].items():url(k,c)
    for k,r in d["rows"].items():
        if not re.fullmatch(r"[1-9][0-9]{0,11}",k) or r["url"]!="https://europepmc.org/article/MED/"+k or not r["title"] or type(r["year"]) is not int or not 1900<=r["year"]<=2100 or r["doi"] and normalize(r["doi"])!=r["doi"] or not r["topics"] or not set(r["topics"])<=KEYS:raise ValueError("Invalid record")
        dt(r["seen"])
    return d
def advance(d,stamp,refresh,request=fetch):
    validate(d);dt(stamp);d["built"]=stamp
    if not refresh or len(d["rows"])>=MAX or d["checked"] and dt(stamp)-dt(d["checked"])<timedelta(days=1):return d
    topic=TOPICS[d["next_topic"]][0];cursor=d["cursors"][topic];d["checked"]=stamp
    d["next_topic"]=(d["next_topic"]+1)%len(TOPICS)
    prev=d["checks"].get(topic,{})
    try:
        batch,nxt,hits=parse(request(topic,cursor),topic,cursor,stamp)
        for k,r in batch.items():
            prior=d["rows"].get(k)
            if prior:r["topics"]=sorted(set(prior["topics"]+r["topics"]))
            elif len(d["rows"])>=MAX:continue
            d["rows"][k]=r
        d["cursors"][topic]=nxt
        d["checks"][topic]=dict(status="ok",checked=stamp,success=stamp,returned=len(batch),hits=hits)
    except HTTPError as e:
        d["checks"][topic]=dict(status="deferred" if e.code in (401,403,429,503) else "error",checked=stamp,success=prev.get("success"))
    except Exception:
        d["checks"][topic]=dict(status="error",checked=stamp,success=prev.get("success"))
    return validate(d)
def render(d):
    e=lambda v:escape(str(v),quote=True)
    parts=['<section class="mast"><h1>Экономика здравоохранения</h1><p>'+e(NOTE)+'</p><p><a href="https://europepmc.org/">Europe PMC</a> · <a href="papers.html">Научная библиотека</a> · <a href="'+FILE+'">JSON</a></p><p>Записей: '+e(len(d["rows"]))+' · Не более одного запроса в сутки, до 50 записей за запрос.</p></section><section><h2>Состояние поиска</h2>']
    labels={"ok":"Получено","deferred":"Ограничение доступа","error":"Ошибка","waiting":"Ожидает проверки"}
    for k,title,_ in TOPICS:
        c=d["checks"].get(k,{})
        parts.append('<p>'+e(title)+' · '+e(labels[c.get("status","waiting")])+' · '+e(c.get("checked") or "—")+'</p>')
    parts.append('</section><section><h2>Последние записи</h2>')
    for r in sorted(d["rows"].values(),key=lambda x:(x["seen"],x["year"],x["title"]),reverse=True)[:100]:
        parts.append('<article><h3><a href="'+e(r["url"])+'">'+e(r["title"])+'</a></h3><p>'+e(str(r["year"])+" · "+r["journal"]+" · "+r["authors"])+'</p></article>')
    return ''.join(parts)+'</section>'
def publish(page,out,previous,stamp,refresh):
    p=previous/FILE;d=blank()
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("Europe PMC archive checksum mismatch")
        d=json.loads(p.read_bytes())
    d=advance(d,stamp,refresh)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("health-economics.html",render(d))
    return d
