"""Exact annual Polyus release: distinct units and no inferred prior-year values."""
import json,re,html
from datetime import timedelta
import provenance
from economic_corporate_monitor import fetch_html,clock,Blocked,Text
from corporate_production import norm
FILE="corporate-polyus-production.json"
URL="https://www.polyus.com/ru/media/press-releases/proizvodstvennye-i-finansovye-rezultaty-za-2-polugodie-2025-i-2025-god/"
NOTE="Полюс: фактические показатели группы за 2025 год из годового пресс-релиза. Не прогноз, не продажи, не общероссийские итоги; кандидаты для проверки."
SPECS={
 "gold_output":("Производство золота","тыс. унций",r"объем производства золота снизился на\s+\d+% год к году и составил\s+([0-9 ]+,\d)\s*тыс\. унций",100000),
 "overburden":("Вскрыша","тыс. м³",r"объем вскрыши в 2025 году достиг рекордного уровня\s+([0-9 ]+)\s*тыс\. м\s*3",10000000),
 "capex":("Капитальные затраты","млн долл. США",r"капитальные затраты в 2025 году выросли на\s+\d+% в годовом сопоставлении и достигли рекордного уровня в\s*\$\s*([0-9 ]+)\s*млн",1000000)
}
def parse(raw,charset="utf-8"):
    if not isinstance(raw,bytes) or not 0<len(raw)<=2000000:raise ValueError("Invalid response")
    p=Text();p.feed(raw.decode(charset,errors="strict"));p.close()
    text=norm(" ".join(p.parts))
    start="основные показатели за 2025 год"
    if text.count(start)!=1:raise ValueError("Annual section ambiguous")
    part=text.split(start,1)[1]
    end="социальная ответственность, местные сообщества и персонал"
    if end not in part:raise ValueError("Annual section end missing")
    part=part.split(end,1)[0]
    rows=[]
    for metric,(title,unit,pat,limit) in SPECS.items():
        matches=re.findall(pat,part)
        if len(matches)!=1:raise ValueError("Missing or ambiguous annual metric "+metric)
        value=float(matches[0].replace(" ","").replace(",","."))
        if not 0<value<=limit:raise ValueError("Out of range")
        rows.append(dict(metric=metric,year=2025,unit=unit,value=value))
    return rows
def blank():
    return dict(schema=1,built=None,url=URL,note=NOTE,status="waiting",checked=None,success=None,sha256=None,rows=[],error=None)
def validate(d):
    if d.get("schema")!=1 or d.get("url")!=URL or d.get("note")!=NOTE or d.get("status") not in ("waiting","extracted","blocked","error"):raise ValueError("Invalid ledger")
    for k in ("checked","success"):
        if d[k] is not None:clock(d[k])
    if d["rows"]:
        if len(d["rows"])!=len(SPECS) or {r["metric"] for r in d["rows"]}!=set(SPECS) or not d["success"] or not re.fullmatch(r"[a-f0-9]{64}",d["sha256"] or ""):raise ValueError("Invalid evidence")
        for r in d["rows"]:
            if r["year"]!=2025 or r["unit"]!=SPECS[r["metric"]][1] or type(r["value"]) not in (int,float) or not 0<r["value"]<=SPECS[r["metric"]][3]:raise ValueError("Invalid observation")
    elif d["success"] or d["sha256"] or d["status"]=="extracted":raise ValueError("Missing evidence")
    return d
def fetch():
    r=fetch_html(URL);return provenance.sha(r.raw),parse(r.raw,r.charset)
def advance(d,stamp,refresh,loader=fetch):
    validate(d);now=clock(stamp);d["built"]=stamp
    if not refresh or d["checked"] and now-clock(d["checked"])<timedelta(days=30 if d["status"]=="extracted" else 7):return d
    d["checked"]=stamp
    try:
        sha,rows=loader()
        d=validate(dict(d,success=stamp,sha256=sha,rows=rows,status="extracted",error=None))
    except Exception as e:d.update(status="blocked" if isinstance(e,Blocked) else "error",error=type(e).__name__)
    return validate(d)
def publish(out,previous,stamp,refresh):
    d=blank();p=previous/FILE
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("Polyus archive checksum mismatch")
        d=json.loads(p.read_bytes())
    d=advance(d,stamp,refresh)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    states={"waiting":"Ожидает загрузки","extracted":"Извлечено; требуется проверка","blocked":"Доступ ограничен","error":"Ошибка получения или проверки"}
    parts=['<section><h2>Полюс · золото и инвестиции</h2><p>'+e(NOTE)+'</p><p><a href="'+URL+'">Официальный пресс-релиз</a> · <a href="'+FILE+'">JSON</a></p><p>'+e(states[d["status"]])+' · последний успех: '+e(d["success"])+'</p>']
    if d["rows"]:
        if d["status"]!="extracted":parts.append('<p>Сохранённая редакция после ошибки обновления.</p>')
        parts.append('<p>SHA-256: '+e(d["sha256"])+'</p><div class="table-scroll"><table><thead><tr><th>Показатель</th><th>Год</th><th>Значение</th><th>Единица</th></tr></thead><tbody>')
        for r in d["rows"]:parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (SPECS[r["metric"]][0],r["year"],r["value"],r["unit"]))+'</tr>')
        parts.append('</tbody></table></div>')
    return ''.join(parts)+'</section>'
