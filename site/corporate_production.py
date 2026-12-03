"""Exact HTML production table adapter for a disclosed group, not national data."""
import json,re,html,unicodedata
from decimal import Decimal
from datetime import timedelta
from html.parser import HTMLParser
import provenance
from economic_corporate_monitor import fetch_html,clock,Blocked
FILE="corporate-production.json"
URL="https://ar2025.phosagro.ru/perfomance-review/operational-performance/"
YEARS=(2023,2024,2025)
PARSER_VERSION=4
class ParseError(ValueError):
    pass
LABELS={"dap/map":"dap_map","npk":"npk","nps":"nps","app":"app","mcp":"mcp","итого":"total"}
TITLE="объем производства фосфорсодержащих удобрений и кормового монокальцийфосфата, тыс. т"
NOTE="ФосАгро: кандидаты из таблицы выпуска фосфорсодержащих удобрений и кормового монокальцийфосфата, тыс. т. Не продажи, не общероссийская статистика; автоматического допуска в модели нет."
def norm(s):
    return " ".join(unicodedata.normalize("NFKC",s).casefold().replace("ё","е").split())
class Tables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.context=[];self.tables=[];self.table=None;self.row=None;self.cell=None;self.skip=0;self.caption=None
        self.sticky_depth=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style","template"):self.skip+=1;return
        if self.skip:return
        if tag=="div" and (self.sticky_depth or "b-table__sticky-head" in dict(attrs).get("class","").split()):
            self.sticky_depth+=1
        if self.sticky_depth:return
        if tag=="table":
            if self.table is not None:raise ValueError("Nested tables")
            self.table=(norm(" ".join(self.context))[-600:],[]);self.context=[]
        elif tag=="caption" and self.table is not None:self.caption=[]
        elif tag=="tr" and self.table is not None:self.row=[]
        elif tag in ("td","th") and self.row is not None:self.cell=[]
    def handle_data(self,data):
        if self.skip:return
        if self.sticky_depth:return
        if self.cell is not None:self.cell.append(data)
        elif self.caption is not None:self.caption.append(data)
        elif self.table is None:
            self.context.append(data);self.context=self.context[-100:]
    def handle_endtag(self,tag):
        if tag in ("script","style","template") and self.skip:self.skip-=1;return
        if self.skip:return
        if self.sticky_depth:
            if tag=="div":self.sticky_depth-=1
            return
        if tag in ("td","th") and self.cell is not None:
            self.row.append(norm(" ".join(self.cell)));self.cell=None
        elif tag=="tr" and self.row is not None:
            self.table[1].append(self.row);self.row=None
        elif tag=="caption" and self.caption is not None:
            self.table=(self.table[0]+" "+norm(" ".join(self.caption)),self.table[1]);self.caption=None
        elif tag=="table" and self.table is not None:
            self.tables.append(self.table);self.table=None
def number(x):
    if not re.fullmatch(r"(?:\d{1,3}(?: \d{3})+|\d+),\d",x):raise ValueError("Unexpected numeric cell")
    v=Decimal(x.replace(" ","").replace(",","."))
    if not 0<=v<=100000:raise ValueError("Out of range")
    return v
def check_rows(rows):
    if len(rows)!=18 or {(r["metric"],r["year"]) for r in rows}!={(m,y) for m in LABELS.values() for y in YEARS}:raise ValueError("Incomplete production table")
    for r in rows:
        if type(r["value"]) not in (int,float) or not 0<=r["value"]<=100000:raise ValueError("Invalid production")
    for y in YEARS:
        d={r["metric"]:Decimal(str(r["value"])) for r in rows if r["year"]==y}
        if abs(d["total"]-sum(d[k] for k in d if k!="total"))>Decimal(".3"):raise ValueError("Production total differs")
def parse(raw,charset="utf-8"):
    if not isinstance(raw,bytes) or not 0<len(raw)<=2000000:raise ValueError("Invalid HTML")
    p=Tables();p.feed(raw.decode(charset,errors="strict"));p.close()
    tables=[t for context,t in p.tables if TITLE in context]
    if not tables:raise ParseError("table_context_missing")
    def header(r):return len(r)==5 and r[:4]==["показатель","2023","2024","2025"] and "2025/2024" in r[4] and "%" in r[4]
    # Responsive and auxiliary tables can share surrounding text. Match
    # the complete product signature before selecting a table, never sales
    # or partial tables and never choose between conflicting data candidates.
    def signature(t):
        names=[r[0] for r in t if r and not header(r) and any(r)]
        return len(names)==len(LABELS) and set(names)==set(LABELS)
    candidates=[t for t in tables if signature(t)]
    if not candidates:raise ParseError("product_signature_missing")
    if len(candidates)!=1:raise ParseError("table_ambiguous")
    table=candidates[0]
    if not any(header(r) for r in table):raise ParseError("year_header_missing")
    rows=[]
    for label,metric in LABELS.items():
        matches=[r for r in table if r and r[0]==label]
        if len(matches)!=1 or len(matches[0])!=5:raise ParseError("product_row_missing_or_duplicate")
        for y,v in zip(YEARS,matches[0][1:4]):rows.append(dict(metric=metric,year=y,value=float(number(v))))
    try:check_rows(rows)
    except ValueError as e:raise ParseError("production_totals_invalid") from e
    return rows
def blank():
    return dict(schema=1,built=None,url=URL,note=NOTE,status="waiting",parser_version=PARSER_VERSION,checked=None,success=None,sha256=None,rows=[],error=None)
def validate(d):
    if d.get("schema")!=1 or d.get("url")!=URL or d.get("note")!=NOTE or d.get("status") not in ("waiting","extracted","error","blocked"):raise ValueError("Invalid ledger")
    if d.get("parser_version",1) not in (1,2,3,PARSER_VERSION):raise ValueError("Invalid parser version")
    for k in ("checked","success"):
        if d[k] is not None:clock(d[k])
    if d["rows"]:
        check_rows(d["rows"])
        if not d["success"] or not re.fullmatch("[a-f0-9]{64}",d["sha256"] or ""):raise ValueError("Missing provenance")
    elif d["success"] or d["sha256"] or d["status"]=="extracted":raise ValueError("Missing rows")
    return d
def fetch():
    r=fetch_html(URL);return provenance.sha(r.raw),parse(r.raw,r.charset)
def advance(d,stamp,refresh,loader=fetch):
    validate(d);now=clock(stamp);d["built"]=stamp
    retry_after_upgrade=d.get("parser_version",1)<PARSER_VERSION and d["status"]=="error"
    if not refresh or (not retry_after_upgrade and d["checked"] and now-clock(d["checked"])<timedelta(days=30 if d["status"]=="extracted" else 7)):return d
    d["checked"]=stamp;d["parser_version"]=PARSER_VERSION
    try:
        sha,rows=loader()
        proposed=dict(d,success=stamp,sha256=sha,rows=rows,status="extracted",error=None)
        validate(proposed);d=proposed
    except Exception as e:d.update(status="blocked" if isinstance(e,Blocked) else "error",error=str(e) if isinstance(e,ParseError) else type(e).__name__)
    return validate(d)
def publish(page,out,previous,stamp,refresh):
    d=blank();p=previous/FILE
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("Production archive checksum mismatch")
        d=json.loads(p.read_bytes())
    d=advance(d,stamp,refresh)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    import corporate_polyus_production as polyus
    gold=polyus.publish(out,previous,stamp,refresh)
    import corporate_documentary_reconciliation as reconciliation
    checked=reconciliation.publish(out,stamp)
    page("corporate-production.html",render(d)+polyus.render(gold)+reconciliation.render(checked))
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    names={"dap_map":"DAP/MAP","npk":"NPK","nps":"NPS","app":"APP","mcp":"MCP","total":"Итого"}
    states={"waiting":"Ожидает загрузки","extracted":"Извлечено; требуется проверка","blocked":"Доступ ограничен","error":"Не удалось получить или проверить таблицу"}
    parts=['<section class="mast"><h1>Производственные данные предприятий</h1><p>'+e(NOTE)+'</p><p><a href="'+URL+'">Операционный отчёт ФосАгро</a> · <a href="'+FILE+'">JSON</a> · <a href="company-atlas.html">Атлас предприятий</a></p><p>'+e(states[d["status"]])+' · последний успех: '+e(d["success"])+'</p><p>Код последней ошибки: '+e(d["error"])+'</p></section><section><h2>Годовой выпуск, тыс. т</h2>']
    if d["rows"]:
        if d["status"]!="extracted":parts.append('<p>Показана последняя сохранённая редакция после ошибки обновления.</p>')
        parts.append('<p>Хеш исходного HTML: '+e(d["sha256"])+'</p><div class="table-scroll"><table><thead><tr><th>Продукт</th>'+''.join('<th>'+str(y)+'</th>' for y in YEARS)+'</tr></thead><tbody>')
        for metric in LABELS.values():
            by={r["year"]:r["value"] for r in d["rows"] if r["metric"]==metric}
            parts.append('<tr><td>'+e(names[metric])+'</td>'+''.join('<td>'+e(by[y])+'</td>' for y in YEARS)+'</tr>')
        parts.append('</tbody></table></div>')
    else:parts.append('<p>Числовые наблюдения пока отсутствуют.</p>')
    return ''.join(parts)+'</section>'
