"""Bounded archive of accepted cloud research drafts, not scientific findings."""
import json,re,html
from datetime import datetime
from urllib.parse import urlsplit
import provenance
import cloud_research_drafts as C

FILE="cloud-research-history.json"
LIMIT=30
MAX_BYTES=2500000
NOTE="История черновиков облачного ИИ: сохранены вопросы, альтернативные объяснения, планы проверки и происхождение материалов. Это не проверенные научные результаты и не история обучения весов модели. Повторные сборки не создают новую запись."
def stamp(value):
    d=datetime.fromisoformat(value)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def digest(d):
    return provenance.sha(json.dumps(d,ensure_ascii=False,allow_nan=False,sort_keys=True,separators=(",",":")).encode("utf-8"))
def safe_url(url):
    if url=="diagnostics.html":return True
    if not isinstance(url,str) or len(url)>2048 or any(c.isspace() or ord(c)<32 for c in url):return False
    try:
        p=urlsplit(url)
        return p.scheme in ("https","http") and bool(p.hostname) and p.username is None and p.password is None and p.port in (None,80,443)
    except ValueError:return False
def check_draft(d):
    if not isinstance(d,dict) or set(d)!={"generated","hashes","evidence","rows"}:raise ValueError("Invalid draft")
    stamp(d["generated"])
    keys=set(d["hashes"])
    if keys not in ({"economic-ai-agents.json","research-synthesis.json"},{"economic-ai-agents.json","research-synthesis.json","literature.json"},{"economic-ai-agents.json","research-synthesis.json","literature.json","calibration-research.json"}) or any(not isinstance(v,str) or not re.fullmatch(r"[a-f0-9]{64}",v) for v in d["hashes"].values()):raise ValueError("Missing source provenance")
    cards=d["evidence"]
    if not isinstance(cards,list) or not 1<=len(cards)<=12:raise ValueError("Invalid evidence count")
    ids=set()
    for c in cards:
        if not isinstance(c,dict) or not isinstance(c.get("id"),str) or not re.fullmatch(r"[a-z0-9-]{1,100}",c["id"]) or c["id"] in ids or not isinstance(c.get("title"),str) or not c["title"].strip() or not safe_url(c.get("url")) or c.get("kind") not in ("news","signal","paper"):raise ValueError("Invalid evidence")
        if c["kind"]=="paper":
            if "literature.json" not in keys or c.get("scope") not in ("metadata_only","licensed_abstract_excerpt") or not isinstance(c.get("doi"),str):raise ValueError("Invalid scientific evidence")
            if c["scope"]=="licensed_abstract_excerpt" and (c.get("license")!="https://creativecommons.org/licenses/by/4.0/" or not c.get("authors") or not isinstance(c.get("abstract_excerpt"),str) or not 1<=len(c["abstract_excerpt"])<=1000):raise ValueError("Invalid abstract")
            if c["scope"]=="metadata_only" and "abstract_excerpt" in c:raise ValueError("Unexpected abstract")
        ids.add(c["id"])
    if C.validate(json.dumps({"drafts":d["rows"]},ensure_ascii=False),cards)!=d["rows"]:raise ValueError("Invalid generated questions")
    if len(json.dumps(d,ensure_ascii=False,allow_nan=False).encode("utf-8"))>65536:raise ValueError("Draft too large")
    return d
def blank():
    return dict(schema=1,note=NOTE,built=None,entries=[],dropped=0)
def validate(d):
    if d.get("schema")!=1 or d.get("note")!=NOTE or type(d["dropped"]) is not int or d["dropped"]<0 or not isinstance(d["entries"],list) or len(d["entries"])>LIMIT:raise ValueError("Invalid history")
    if d["built"]:stamp(d["built"])
    ids=set();dates=[]
    for r in d["entries"]:
        if set(r)!={"id","draft"} or r["id"]!=digest(check_draft(r["draft"])) or r["id"] in ids:raise ValueError("Invalid history entry")
        ids.add(r["id"]);dates.append((stamp(r["draft"]["generated"]),r["id"]))
    if dates!=sorted(dates,reverse=True):raise ValueError("Invalid history order")
    if d["built"] and any(t>stamp(d["built"]) for t,_ in dates):raise ValueError("Future draft")
    return d
def advance(d,report,built):
    validate(d);stamp(built);d["built"]=built
    if report.get("schema")!=1:raise ValueError("Invalid cloud report")
    draft=report.get("draft")
    if draft:
        check_draft(draft)
        if stamp(draft["generated"])>stamp(built):raise ValueError("Future generation")
        key=digest(draft)
        if not any(r["id"]==key for r in d["entries"]):d["entries"].append(dict(id=key,draft=draft))
    d["entries"].sort(key=lambda r:(stamp(r["draft"]["generated"]),r["id"]),reverse=True)
    d["dropped"]+=max(0,len(d["entries"])-LIMIT);d["entries"]=d["entries"][:LIMIT]
    return validate(d)
def publish(out,previous,report,built):
    d=blank();p=previous/FILE
    if p.exists():
        if p.stat().st_size>MAX_BYTES:raise ValueError("History too large")
        m=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=m["files"].get(FILE):raise ValueError("Cloud history checksum mismatch")
        d=json.loads(p.read_bytes())
    d=advance(d,report,built)
    raw=json.dumps(d,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode("utf-8")
    if len(raw)>MAX_BYTES:raise ValueError("History too large")
    (out/FILE).write_bytes(raw)
    return d
def render(d):
    e=lambda v:html.escape(str(v),quote=True)
    parts=['<section class="mast"><h1>История облачных исследований</h1><p>'+e(NOTE)+'</p><p><a href="cloud-research-drafts.html">Последний облачный черновик</a> · <a href="analyst-cockpit.html">Кабинет аналитика</a> · <a href="'+FILE+'">Выгрузить JSON</a></p><div class="metrics"><div class="metric"><b>'+e(len(d["entries"]))+'</b><span>Сохранённых циклов генерации</span></div><div class="metric"><b>'+e(sum(len(r["draft"]["rows"]) for r in d["entries"]))+'</b><span>Вопросов для проверки</span></div></div><p>Хранятся до '+e(LIMIT)+' последних циклов; удалено при ротации: '+e(d["dropped"])+'.</p></section><section><h2>Хронология</h2>']
    if not d["entries"]:parts.append('<p>Подтверждённых по формату черновиков пока нет.</p>')
    for item in d["entries"]:
        draft=item["draft"];cards={c["id"]:c for c in draft["evidence"]}
        parts.append('<details><summary>'+e(draft["generated"])+' · вопросов: '+e(len(draft["rows"]))+'</summary>')
        for r in draft["rows"]:
            c=cards[r["ref"]]
            parts.append('<article><h3>'+e(r["question"])+'</h3><p>'+e(r["alternative"])+'</p><p>Порядок проверки: '+e(r["test"])+'</p><p>Основание: <a href="'+e(c["url"])+'">'+e(c["title"])+'</a></p>')
            if c["kind"]=="paper":parts.append('<p>Авторы: '+e(c.get("authors",""))+' · DOI: '+e(c.get("doi",""))+' · '+("Фрагмент лицензированной аннотации" if c.get("scope")=="licensed_abstract_excerpt" else "Только метаданные")+'</p>')
            parts.append('</article>')
        parts.append('<details><summary>Происхождение данных</summary>'+''.join('<p>'+e(k)+' · '+e(v)+'</p>' for k,v in sorted(draft["hashes"].items()))+'</details></details>')
    return ''.join(parts)+'</section>'
