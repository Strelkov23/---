"""Bounded external research discovery via arXiv's public Atom API.
Metadata only. No PDFs, abstracts, or arbitrary URL traversal.
"""
import json,re
import xml.etree.ElementTree as ET
from datetime import datetime,timedelta
from urllib.parse import urlencode
import provenance
from source_transport import download
FILE="economic-external-research.json"
NOTE="Метаданные препринтов arXiv; не подтверждение рецензирования, достоверности или полноты покрытия."
CATS=("econ.GN","econ.EM","econ.TH","q-fin.EC")
MAX=3000
PER_CATEGORY=50
TOPICS={
    "Макроэкономика и рост":r"macroeconom|economic growth|inflation|monetary|gross domestic|макроэконом|инфляц|экономическ.{1,5}рост",
    "Деньги и финансы":r"banking|\bbank\b|financ|credit|debt|денежн|финанс|кредит",
    "Труд и доходы":r"labou?r|employment|wage|income|inequality|труд|занятост|доход",
    "Планирование и прогнозирование":r"forecast|planning|input.output|прогноз|планирован|межотрасл",
    "Промышленность и технологии":r"industr|manufactur|innovation|technolog|productivity|промышлен|технолог|производительност",
    "Модели и методы":r"econometric|causal inference|regression|estimation|эконометр|регресси",
    "Региональная и международная экономика":r"regional|spatial|international trade|global trade|регион|международ",
}

def topics(title):
    return [label for label,pattern in TOPICS.items() if re.search(pattern,title,re.I)]

NS="{http://www.w3.org/2005/Atom}"
ID=re.compile(r"https?://arxiv\.org/abs/(\d{4}\.\d{4,5})(?:v([1-9]\d*))?")
def time(s):
    d=datetime.fromisoformat(s)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def url(cat):
    if cat not in CATS:raise ValueError("Unknown category")
    return "https://export.arxiv.org/api/query?"+urlencode({"search_query":"cat:"+cat,"start":0,"max_results":50,"sortBy":"submittedDate","sortOrder":"descending"})
def request(cat):
    return download(url(cat),hosts=("export.arxiv.org",),path_check=lambda p:p=="/api/query",max_bytes=2000000,timeout=20).raw
def parse(raw,cat,stamp):
    if not isinstance(raw,bytes) or len(raw)>2000000 or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)",raw,re.I):raise ValueError("Unsafe feed")
    root=ET.fromstring(raw)
    if root.tag!=NS+"feed":raise ValueError("Not Atom")
    total=root.findtext("{http://a9.com/-/spec/opensearch/1.1/}totalResults")
    start=root.findtext("{http://a9.com/-/spec/opensearch/1.1/}startIndex")
    entries=root.findall(NS+"entry")
    if total is None or not total.isdigit() or start!="0" or len(entries)!=min(50,int(total)):raise ValueError("Incomplete result")
    rows={}
    for e in entries:
        match=ID.fullmatch(e.findtext(NS+"id") or "")
        title=" ".join((e.findtext(NS+"title") or "").split())
        published=e.findtext(NS+"published")
        updated=e.findtext(NS+"updated")
        categories=sorted({x.get("term","") for x in e.findall(NS+"category")})
        if not match or not title or cat not in categories or not published or not updated or time(published)>time(updated) or time(updated)>time(stamp)+timedelta(days=1):raise ValueError("Invalid entry")
        key=match.group(1)
        if key in rows:raise ValueError("Duplicate preprint")
        authors=[" ".join((a.findtext(NS+"name") or "").split())[:160] for a in e.findall(NS+"author")][:30]
        rows[key]=dict(title=title[:350],url="https://arxiv.org/abs/"+key,published=published,updated=updated,version=int(match.group(2) or 1),categories=categories,authors=authors,seen=stamp)
    return rows
def blank():
    return dict(schema=1,note=NOTE,built=None,next_category=0,checked=None,success=None,status="waiting",rows={},dropped=0,category_checks={})
def validate(d):
    if d["schema"]!=1 or d["note"]!=NOTE or type(d["next_category"]) is not int or not 0<=d["next_category"]<len(CATS) or d["status"] not in ("waiting","ok","error") or len(d["rows"])>MAX:raise ValueError("Invalid external index")
    checks=d.get("category_checks",{})
    if not isinstance(checks,dict) or not set(checks)<=set(CATS):raise ValueError("Invalid category ledger")
    for cat,c in checks.items():
        if not isinstance(c,dict) or set(c)!={"checked","success","status","count"} or c["status"] not in ("ok","error") or type(c["count"]) is not int or not 0<=c["count"]<=PER_CATEGORY:raise ValueError("Invalid category check")
        checked=time(c["checked"])
        if c["success"] is not None and time(c["success"])>checked:raise ValueError("Invalid success timestamp")
        if c["status"]=="ok" and c["success"]!=c["checked"]:raise ValueError("Missing successful check")
    for key,r in d["rows"].items():
        if not re.fullmatch(r"\d{4}\.\d{4,5}",key) or r["url"]!="https://arxiv.org/abs/"+key or not r["title"] or not set(CATS)&set(r["categories"]) or type(r["version"]) is not int or r["version"]<1 or time(r["published"])>time(r["updated"]):raise ValueError("Invalid preprint")
        time(r["seen"])
        if "topics" in r and r["topics"]!=topics(r["title"]):raise ValueError("Invalid topical labels")
    return len(d["rows"])
def advance(d,stamp,refresh,fetch=request):
    validate(d);time(stamp);d["built"]=stamp
    checks=d.setdefault("category_checks",{})
    for row in d["rows"].values():row["topics"]=topics(row["title"])
    if not refresh or d["checked"] and time(stamp)-time(d["checked"])<timedelta(hours=24):return d
    cat=CATS[d["next_category"]];d["checked"]=stamp
    prior_check=checks.get(cat,{})
    # Move the cursor even after provider failure; one unavailable category cannot block others.
    d["next_category"]=(d["next_category"]+1)%len(CATS)
    try:
        batch=parse(fetch(cat),cat,stamp)
        for key,r in batch.items():
            r["topics"]=topics(r["title"])
            prior=d["rows"].get(key)
            if prior is None or (r["version"],r["updated"])>=(prior["version"],prior["updated"]):d["rows"][key]=r
        d["success"]=stamp;d["status"]="ok"
        checks[cat]=dict(checked=stamp,success=stamp,status="ok",count=len(batch))
    except Exception:
        d["status"]="error"
        checks[cat]=dict(checked=stamp,success=prior_check.get("success"),status="error",count=prior_check.get("count",0))
    ordered=sorted(d["rows"].items(),key=lambda x:(x[1]["updated"],x[0]),reverse=True)
    d["dropped"]+=max(0,len(ordered)-MAX);d["rows"]=dict(ordered[:MAX]);validate(d);return d
def publish(out,previous,stamp,refresh):
    d=blank();p=previous/FILE
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_text(encoding="utf-8"))
        if provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("External index checksum mismatch")
        d=json.loads(p.read_text(encoding="utf-8"))
    d=advance(d,stamp,refresh)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
