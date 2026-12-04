"""Daily discovery of additional economics articles through DOAJ's public search API.
Metadata only; no abstract copying or full-text fetching. Preserve explicit provenance.
"""
import json,re,html
from datetime import datetime,timedelta
from urllib.parse import quote,urlencode
from urllib.error import HTTPError
from email.utils import parsedate_to_datetime
import provenance
from source_transport import download
from openalex_access import normalize

FILE="economic-doaj-discovery.json"
NOTE="Дополнительный каталог статей DOAJ. Метаданные получены от каталога открытых журналов; это не подтверждение научной достоверности, текущего доступа к полному тексту или лицензии конкретной версии статьи."
TOPICS=(
 ("macro","Макроэкономика и рост",'"economic growth" OR "macroeconomics" OR "экономический рост"'),
 ("planning","Планирование и межотраслевые модели",'"input-output" OR "economic planning" OR "межотраслевой баланс"'),
 ("finance","Финансы и денежное обращение",'"monetary policy" OR "financial stability" OR "денежно-кредитная политика"'),
 ("industry","Промышленность и технологии",'"industrial policy" OR "manufacturing productivity" OR "промышленная политика"'),
 ("labor","Труд и производительность",'"labour productivity" OR "labor productivity" OR "производительность труда"'),
 ("regions","Региональное развитие",'"regional economics" OR "regional development" OR "региональная экономика"'),
 ("agriculture","Аграрная экономика",'"agricultural economics" OR "food security" OR "аграрная экономика"'),
 ("forecast","Прогнозирование",'"economic forecasting" OR "macroeconomic forecasting" OR "экономическое прогнозирование"'),
)
LEGACY_IDS={r[0] for r in TOPICS}
TOPICS+=(
 ("value","Стоимость, цены и затраты",'"labor theory of value" OR "cost accounting" OR "price formation" OR "трудовая стоимость"'),
 ("optimization","Оптимизация и исследование операций",'"economic optimization" OR "operations research" OR "linear programming"'),
 ("investment","Инвестиции и основные фонды",'"capital accumulation" OR "fixed capital" OR "investment efficiency"'),
 ("energy","Энергетическая экономика",'"energy economics" OR "energy efficiency" OR "энергетическая экономика"'),
 ("trade","Международная торговля",'"international trade" OR "trade policy" OR "внешняя торговля"'),
 ("public","Государственные финансы",'"public finance" OR "fiscal policy" OR "бюджетная политика"'),
 ("innovation","Инновации и научная политика",'"innovation economics" OR "research and development" OR "инновационная экономика"'),
 ("logistics","Логистика и производственные цепочки",'"supply chain" OR "industrial logistics" OR "цепочки поставок"'),
 ("social","Социальная экономика и неравенство",'"income inequality" OR "social policy" OR "экономическое неравенство"'),
 ("enterprise","Экономика предприятий",'"firm productivity" OR "enterprise economics" OR "экономика предприятия"'),
 ("demography","Демография и рынок труда",'"labor market" OR "population economics" OR "рынок труда"'),
 ("econometrics","Эконометрика и эмпирические методы",'"econometric analysis" OR "causal inference" OR "эконометрический анализ"'),
)
TOPIC_IDS={r[0] for r in TOPICS}
LIMIT=30
MAX=12000
PAGES=20
DAILY_REQUESTS=3
def time(s):
    v=datetime.fromisoformat(s.replace("Z","+00:00"))
    if v.tzinfo is None:raise ValueError("No timezone")
    return v
def text(s,n):
    return " ".join(s.split())[:n] if isinstance(s,str) else ""
def url(topic,page):
    q=next(r[2] for r in TOPICS if r[0]==topic)
    if type(page)!=int or not 1<=page<=PAGES:raise ValueError("Invalid page")
    return "https://doaj.org/api/search/articles/"+quote("bibjson.title:("+q+")",safe="")+"?"+urlencode({"page":page,"pageSize":LIMIT,"sort":"last_updated:desc"})
def fetch(topic,page):
    return download(url(topic,page),hosts=("doaj.org",),path_check=lambda p:p.startswith("/api/search/articles/"),max_bytes=2000000,timeout=20).raw
def parse(raw,topic,page,stamp):
    if topic not in TOPIC_IDS or not isinstance(raw,bytes) or len(raw)>2000000:raise ValueError("Invalid response")
    data=json.loads(raw)
    total=data["total"];results=data["results"]
    if type(total)!=int or total<0 or data.get("page")!=page or not isinstance(results,list) or len(results)>LIMIT or not results and (page-1)*LIMIT<total:raise ValueError("Incomplete result")
    rows={};skipped=0
    for r in results:
        try:
            k=r["id"];b=r["bibjson"]
            if not isinstance(k,str) or not re.fullmatch(r"[a-f0-9]{32}",k):raise ValueError("Invalid id")
            title=text(b.get("title"),350)
            year=int(b.get("year",""))
            if not title or not 1900<=year<=time(stamp).year:raise ValueError("Invalid bibliography")
            dois={normalize(x.get("id")) for x in b.get("identifier",[]) if isinstance(x,dict) and str(x.get("type","")).lower()=="doi"}
            dois.discard("")
            if len(dois)>1:raise ValueError("Conflicting DOI")
            journal=b.get("journal") or {}
            name=text(journal.get("title"),180)
            authors=[text(a.get("name"),160) for a in b.get("author",[]) if isinstance(a,dict)][:20]
            updated=r["last_updated"]
            if time(updated)>time(stamp)+timedelta(days=1):raise ValueError("Future update")
            if k in rows:raise ValueError("Duplicate record")
            rows[k]=dict(title=title,year=year,journal=name,authors=[a for a in authors if a],doi=next(iter(dois),""),url="https://doaj.org/article/"+k,updated=updated,seen=stamp,topics=[topic])
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
            skipped+=1
    if results and not rows:raise ValueError("No valid metadata")
    return rows,total,skipped
def blank():
    return dict(schema=1,note=NOTE,built=None,checked=None,next_topic=0,cursors={k:1 for k in TOPIC_IDS},checks={},rows={},dropped=0)
def validate(d):
    ids=set(d["cursors"])
    if d.get("schema")!=1 or d.get("note")!=NOTE or ids not in (LEGACY_IDS,TOPIC_IDS) or type(d["next_topic"])!=int or not 0<=d["next_topic"]<len(ids) or any(type(p)!=int or not 1<=p<=PAGES for p in d["cursors"].values()) or len(d["rows"])>MAX:raise ValueError("Invalid catalogue")
    if d["checked"]:time(d["checked"])
    if d.get("retry_at"):time(d["retry_at"])
    if not set(d["checks"])<=ids:raise ValueError("Invalid checks")
    for k,r in d["rows"].items():
        if not re.fullmatch(r"[a-f0-9]{32}",k) or r["url"]!="https://doaj.org/article/"+k or not isinstance(r["title"],str) or not r["title"] or type(r["year"])!=int or not 1900<=r["year"]<=2100 or r["doi"] and normalize(r["doi"])!=r["doi"] or not r["topics"] or not set(r["topics"])<=ids:raise ValueError("Invalid article")
        time(r["updated"]);time(r["seen"])
    return d
def retry_deadline(stamp,header):
    # Respect longer provider cooldowns; never retry inside the daily window.
    now=time(stamp);deadline=now+timedelta(days=1)
    if header:
        try:
            candidate=now+timedelta(seconds=int(header)) if header.strip().isdigit() else parsedate_to_datetime(header)
            if candidate.tzinfo is not None:deadline=max(deadline,candidate)
        except (ValueError,TypeError,OverflowError,AttributeError):pass
    return deadline.isoformat()

def advance(d,stamp,refresh,request=fetch):
    validate(d);time(stamp);d["built"]=stamp
    # Append new topics without resetting historic rows, checks or old cursors.
    for key in TOPIC_IDS:d["cursors"].setdefault(key,1)
    if not refresh or d["checked"] and time(stamp)-time(d["checked"])<timedelta(hours=24):return validate(d)
    if d.get("retry_at") and time(stamp)<time(d["retry_at"]):return validate(d)
    d.pop("retry_at",None)
    d["checked"]=stamp
    for _ in range(DAILY_REQUESTS):
        topic=TOPICS[d["next_topic"]][0];page=d["cursors"][topic]
        d["next_topic"]=(d["next_topic"]+1)%len(TOPICS)
        prev=d["checks"].get(topic,{})
        try:
            batch,total,skipped=parse(request(topic,page),topic,page,stamp)
            for k,r in batch.items():
                prior=d["rows"].get(k)
                if prior:
                    merged=sorted(set(prior["topics"]+r["topics"]))
                    if time(prior["updated"])>time(r["updated"]):r=dict(prior)
                    r["topics"]=merged
                d["rows"][k]=r
            d["cursors"][topic]=1 if page>=PAGES or page*LIMIT>=total else page+1
            d["checks"][topic]=dict(status="ok",checked=stamp,success=stamp,page=page,returned=len(batch),skipped=skipped,total_reported=total)
        except HTTPError as exc:
            deferred=exc.code in (401,403,429,503)
            d["checks"][topic]=dict(status="deferred" if deferred else "error",checked=stamp,success=prev.get("success"),page=page)
            if deferred:
                d["retry_at"]=retry_deadline(stamp,exc.headers.get("Retry-After") if exc.headers else None)
                break
        except Exception:
            d["checks"][topic]=dict(status="error",checked=stamp,success=prev.get("success"),page=page)
            break
    order=sorted(d["rows"].items(),key=lambda x:(x[1]["updated"],x[0]),reverse=True)
    d["dropped"]+=max(0,len(order)-MAX);d["rows"]=dict(order[:MAX]);return validate(d)
def publish(out,previous,stamp,refresh):
    p=previous/FILE;d=blank()
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("DOAJ archive checksum mismatch")
        d=json.loads(p.read_bytes())
    d=advance(d,stamp,refresh)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v),quote=True)
    parts=['<section class="mast"><h1>Открытые научные публикации</h1><p>'+e(NOTE)+'</p><p><a href="https://doaj.org/">Directory of Open Access Journals</a> · <a href="papers.html">Основной научный каталог</a> · <a href="'+FILE+'">Метаданные JSON</a></p><p>Записей DOAJ в дополнительном архиве: '+e(len(d["rows"]))+' · Уникальных известных DOI: '+e(len({r["doi"] for r in d["rows"].values() if r["doi"]}))+'</p><p>Тем: '+e(len(TOPICS))+' · До '+e(DAILY_REQUESTS)+' страниц по '+e(LIMIT)+' записей за суточный цикл. Это лимит запросов, не гарантированный прирост. Следующая разрешённая попытка после ограничения: '+e(d.get("retry_at") or "по расписанию")+'.</p></section><section><h2>Покрытие тем и история запросов</h2><div class="table-scroll"><table><thead><tr><th>Тема</th><th>Записей</th><th>Последняя проверка</th><th>Последний успех</th><th>Состояние</th></tr></thead><tbody>']
    labels={"ok":"Получено","deferred":"Ограничение доступа","error":"Недоступно","waiting":"Ожидает проверки"}
    for k,title,_ in TOPICS:
        c=d["checks"].get(k,{})
        cells=[title,sum(k in r["topics"] for r in d["rows"].values()),c.get("checked") or "—",c.get("success") or "—",labels[c.get("status","waiting")]]
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in cells)+'</tr>')
    parts.append('</tbody></table></div></section><section><h2>Последние записи</h2><p>До ста записей; полный каталог доступен в JSON и в экономическом поиске.</p>')
    if not d["rows"]:parts.append('<p>Доступные записи пока не получены.</p>')
    for r in list(d["rows"].values())[:100]:
        parts.append('<article><h3><a href="'+e(r["url"])+'">'+e(r["title"])+'</a></h3><p>'+e(r["journal"])+' · '+e(r["year"])+' · '+e(", ".join(r["authors"]))+'</p><p>'+e(r["doi"] or "DOI не указан")+'</p></article>')
    return ''.join(parts)+'</section>'
