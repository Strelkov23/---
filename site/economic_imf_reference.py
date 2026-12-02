"""Bounded IMF DataMapper WEO reference series. No automatic model admission."""
import json,math,re,html
from datetime import datetime,timedelta
from source_transport import download
import provenance
FILE="economic-imf-reference.json"
BASE="https://www.imf.org/external/datamapper/api/v1/"
SOURCE="https://www.imf.org/external/datamapper/datasets/WEO"
NOTE="МВФ, World Economic Outlook: опубликованные значения, включая возможные оценки за прошлые годы. Не ряд подтверждённых фактических наблюдений. Текущий и будущие годы исключаются. Полученная дата — дата загрузки, а не идентификатор выпуска WEO. Данные не подставляются автоматически в плановые модели."
CODES={
"NGDP_RPCH":("Рост реального ВВП","% к предыдущему году"),
"PCPIPCH":("Инфляция потребительских цен, среднегодовая","% к предыдущему году"),
"LUR":("Безработица","% рабочей силы"),
"GGXWDG_NGDP":("Валовой долг сектора государственного управления","% ВВП"),
"BCA_NGDPD":("Сальдо текущего счёта","% ВВП"),
"NID_NGDP":("Инвестиции","% ВВП"),
}
COUNTRY="RUS"
def clock(s):
    d=datetime.fromisoformat(s)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def query(code):
    if code not in CODES:raise ValueError("Unknown series")
    return BASE+code+"/"+COUNTRY
def request(code):
    return download(query(code),hosts=("www.imf.org",),path_check=lambda p:p=="/external/datamapper/api/v1/"+code+"/"+COUNTRY,max_bytes=200000,timeout=20).raw
def parse(raw,code,stamp):
    if code not in CODES or not isinstance(raw,bytes) or len(raw)>200000:raise ValueError("Invalid source")
    d=json.loads(raw);v=d["values"]
    if not isinstance(v,dict) or set(v)!={code} or set(v[code])!={COUNTRY}:raise ValueError("Unexpected country or indicator")
    series=v[code][COUNTRY]
    if not isinstance(series,dict) or len(series)>150:raise ValueError("Invalid years")
    closed=clock(stamp).year-1
    rows=[]
    for y,x in series.items():
        if not re.fullmatch(r"\d{4}",y) or not 1980<=int(y)<=2100:raise ValueError("Invalid year")
        if x is None:continue
        if type(x) not in (int,float) or not math.isfinite(x):raise ValueError("Invalid value")
        if int(y)<1991 or int(y)>closed:continue
        rows.append(dict(year=int(y),value=x))
    if not rows:raise ValueError("No closed-year values")
    return sorted(rows,key=lambda r:r["year"])
def blank():
    return dict(schema=1,note=NOTE,source=SOURCE,built=None,checked=None,next_code=0,series={k:dict(title=v[0],unit=v[1],status="waiting",checked=None,success=None,rows=[],payload_sha256=None) for k,v in CODES.items()})
def validate(d):
    if d["schema"]!=1 or d["note"]!=NOTE or d["source"]!=SOURCE or set(d["series"])!=set(CODES) or type(d["next_code"])!=int or not 0<=d["next_code"]<len(CODES):raise ValueError("Invalid archive")
    for k in ("built","checked"):
        if d[k] is not None:clock(d[k])
    for code,r in d["series"].items():
        if (r["title"],r["unit"])!=CODES[code] or r["status"] not in ("waiting","ok","error") or len(r["rows"])>110:raise ValueError("Invalid series")
        years=[]
        for x in r["rows"]:
            if type(x["year"])!=int or not 1991<=x["year"]<=2100 or type(x["value"]) not in (int,float) or not math.isfinite(x["value"]):raise ValueError("Invalid observation")
            years.append(x["year"])
        if years!=sorted(set(years)):raise ValueError("Unsorted or duplicate years")
        if r["checked"] is not None:clock(r["checked"])
        if r["success"] is not None:
            if not r["checked"] or clock(r["success"])>clock(r["checked"]):raise ValueError("Invalid timestamps")
        if bool(years)!=bool(r["success"]) or bool(years)!=bool(r["payload_sha256"]):raise ValueError("Missing provenance")
        if r["payload_sha256"] and not re.fullmatch(r"[a-f0-9]{64}",r["payload_sha256"]):raise ValueError("Invalid payload digest")
        if r["status"]=="ok" and (not years or r["success"]!=r["checked"]):raise ValueError("Invalid success")
        if d["built"] and any(y>=clock(d["built"]).year for y in years):raise ValueError("Unclosed year")
    return d
def advance(d,stamp,refresh,fetch=request):
    validate(d);clock(stamp);d["built"]=stamp
    if not refresh or d["checked"] and clock(stamp)-clock(d["checked"])<timedelta(hours=24):return d
    code=list(CODES)[d["next_code"]];d["checked"]=stamp
    d["next_code"]=(d["next_code"]+1)%len(CODES)
    row=d["series"][code];row["checked"]=stamp
    try:
        raw=fetch(code);rows=parse(raw,code,stamp)
        row.update(rows=rows,status="ok",success=stamp,payload_sha256=provenance.sha(raw))
    except Exception:
        row["status"]="error"
    return validate(d)
def publish(out,previous,stamp,refresh):
    p=previous/FILE;d=blank()
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("IMF archive checksum mismatch")
        d=json.loads(p.read_bytes())
    d=advance(d,stamp,refresh)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    parts=['<section class="mast"><h1>Макроэкономические данные МВФ</h1><p>'+e(NOTE)+'</p><p><a href="'+SOURCE+'">Методика и база WEO</a> · <a href="statistics.html">Статистический центр</a> · <a href="'+FILE+'">Данные JSON</a></p><p>Обновление архива: '+e(d["built"])+'</p></section><section><h2>Паспорта дополнительных рядов</h2>']
    states={"waiting":"Ожидает загрузки","ok":"Получено","error":"Источник недоступен"}
    for code,r in d["series"].items():
        parts.append('<article><h3>'+e(r["title"])+'</h3><p>'+e(r["unit"])+' · '+e(states[r["status"]])+' · последняя успешная загрузка: '+e(r["success"])+'</p><p><a href="'+e(query(code))+'">Запрос первоисточника</a></p>')
        if not r["rows"]:parts.append('<p>Нет загруженных значений.</p></article>');continue
        parts.append('<p>Год последнего значения: '+e(r["rows"][-1]["year"])+'; значение: '+e(r["rows"][-1]["value"])+' (может быть оценкой МВФ).</p><details><summary>Все закрытые годы и происхождение</summary><p>SHA-256 ответа: '+e(r["payload_sha256"])+'</p><div class="table-scroll"><table><thead><tr><th>Год</th><th>Значение</th></tr></thead><tbody>')
        for x in r["rows"]:parts.append('<tr><td>'+e(x["year"])+'</td><td>'+e(x["value"])+'</td></tr>')
        parts.append('</tbody></table></div></details></article>')
    return ''.join(parts)+'</section>'
