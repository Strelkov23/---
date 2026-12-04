"""Coverage inventory of existing explicitly coded industrial series.
Section labels are short display labels, not a full official classifier import.
No crosswalk between economic activities and product codes is inferred.
"""
import json,math,re
from html import escape
from urllib.parse import urlencode

FILE="classification-coverage.json"
SOURCES={"okved":"https://protect.gost.ru/classificators/details/62840d4b-4fcf-49cd-8416-991e6efc77d3",
         "okpd":"https://protect.gost.ru/classificators/details/d62a528e-5761-40c2-a67b-2966a9d0911c"}
# Section bounds serve only to group source-coded classes; unused codes are not
# enumerated as real classes. The inventory never treats a section as covered in full.
SECTIONS=(
 ("A","Сельское и лесное хозяйство, рыболовство",1,3),
 ("B","Добыча",5,9),("C","Обрабатывающие производства",10,33),
 ("D","Энергетика",35,35),("E","Вода и отходы",36,39),
 ("F","Строительство",41,43),("G","Торговля и ремонт",45,47),
 ("H","Транспорт и хранение",49,53),("I","Гостиницы и питание",55,56),
 ("J","Информация и связь",58,63),("K","Финансы и страхование",64,66),
 ("L","Недвижимость",68,68),("M","Профессиональная и научная деятельность",69,75),
 ("N","Административные услуги",77,82),("O","Государственное управление",84,84),
 ("P","Образование",85,85),("Q","Здравоохранение и социальные услуги",86,88),
 ("R","Культура и спорт",90,93),("S","Прочие услуги",94,96),
 ("T","Домашние хозяйства",97,98),("U","Экстерриториальные организации",99,99),
)
def section(code):
    if not isinstance(code,str):return None
    if code in {r[0] for r in SECTIONS}:return code
    if not re.fullmatch(r"[0-9]{2}(?:\.[0-9]{1,3}){0,3}",code):return None
    n=int(code[:2])
    return next((k for k,_,lo,hi in SECTIONS if lo<=n<=hi),None)
def finite(value):
    return type(value) in (int,float) and math.isfinite(value)

def supplemental(finance,regional,profiles):
    """Separate evidence inventories; never sum money, ratios or physical output."""
    from finance_workbooks import CROSSWALK
    from regional_manufacturing import LABELS
    sections={key:{"finance":[],"regional":[],"context":[]} for key,_,_,_ in SECTIONS}
    reverse={}
    for code,aliases in CROSSWALK.items():
        for alias in aliases:
            if alias in reverse and reverse[alias]!=code:raise ValueError("Ambiguous FNS crosswalk")
            reverse[alias]=code
    finance_groups={}
    for batch in finance.get("years",[]):
        for r in batch["rows"]:
            code=reverse.get(r["code"])
            key=section(code)
            if key is None:continue
            k=(code,r["metric"])
            g=finance_groups.setdefault(k,{"code":code,"title":r["title"],"metric":r["metric"],"numeric":0,"missing":0,"years":set(),"sources":set(),"href":"finance-workbooks.html"})
            g["years"].add(r["year"]);g["sources"].add(r["source"])
            if r["sign"]=="numeric" and finite(r["value"]):g["numeric"]+=1
            else:g["missing"]+=1
    for (code,_),g in sorted(finance_groups.items()):
        g["years"]=sorted(g["years"]);g["sources"]=sorted(g["sources"])
        sections[section(code)]["finance"].append(g)
    groups={}
    for r in regional.get("rows",[]):
        label=LABELS.get(r["group"])
        if label is None:raise ValueError("Unknown regional manufacturing group")
        if r["level"]!="Регион":continue
        g=groups.setdefault(r["group"],{"group":r["group"],"code":label["okved"],"title":label["title"],"numeric":0,"missing":0,"years":set(),"regions":set(),"href":"regional-manufacturing.html"})
        g["years"].add(r["year"])
        if finite(r["value"]):
            g["numeric"]+=1
            g["regions"].add((r["region"],r["okato"],r["oktmo"]))
        else:g["missing"]+=1
    for _,g in sorted(groups.items()):
        g["years"]=sorted(g["years"]);g["regions"]=len(g["regions"])
        sections["C"]["regional"].append(g)
    # The source profile is explicitly broader than a classified industry.
    # A contextual reference is not evidence that the section's output is measured.
    context_map={"social":("P","Q"),"digital":("J",),"technology":("M",),"finance":("K",)}
    for p in profiles.get("profiles",[]):
        for key in context_map.get(p["id"],()):
            sections[key]["context"].append({"profile":p["id"],"title":p["title"],"note":p["note"],"numeric_series":sum(r["count"]>0 for r in p["rows"]),"href":"sector-passports.html"})
    return sections

def create(industrial,finance=None,regional=None,profiles=None):
    rows=[{"section":key,"title":title,"series":[],"numeric_series":0,"observations":0}
          for key,title,_,_ in SECTIONS]
    by_section={r["section"]:r for r in rows}
    products=[];unmapped=[];seen=set()
    for s in industrial["series"]:
        cl=s["classification"]
        if cl not in ("ОКВЭД2","ОКПД2 (код источника)"):continue
        ident=s["id"]
        if ident in seen:raise ValueError("Duplicate classified series "+ident)
        seen.add(ident)
        obs=[r for r in s["values"] if finite(r.get("value"))]
        item={"id":ident,"code":s["code"],"title":s["title"],"unit":s["unit"],
              "frequency":s["frequency"],"source":s["source"],
              "observations":len(obs),"last":max((str(r["period"]) for r in obs),default=None),
              "href":"industrial.html?"+urlencode({"ind-series":ident})}
        if cl=="ОКПД2 (код источника)":
            products.append(item);continue
        key=section(s["code"])
        if key is None:unmapped.append(item);continue
        row=by_section[key];row["series"].append(item)
        row["numeric_series"]+=bool(obs);row["observations"]+=len(obs)
    for row in rows:
        row["state"]="observed" if row["numeric_series"] else "empty_series" if row["series"] else "not_indexed"
        row["series"].sort(key=lambda s:(str(s["code"]),s["id"]))
    extra=supplemental(finance or {},regional or {},profiles or {})
    for row in rows:
        row.update(extra[row["section"]])
        row["has_numeric_evidence"]=bool(row["numeric_series"] or any(x["numeric"] for x in row["finance"]+row["regional"]))
    return {"schema":2,"scope":"industrial.json; finance-workbooks.json; regional-manufacturing.json; contextual sector-passports.json","sources":SOURCES,"sections":rows,
            "products":sorted(products,key=lambda s:(str(s["code"]),s["id"])),
            "unmapped_activity":unmapped,
            "note":"Наличие ряда не означает полного охвата раздела. Отсутствие ряда здесь не означает отсутствия данных во всех модулях сайта. Коды ОКПД2 сохраняются как в источнике; связи с ОКВЭД2 не предполагаются."}
def render(data):
    e=lambda x:escape(str(x),quote=True)
    total=sum(r["has_numeric_evidence"] for r in data["sections"])
    body='<section class="mast"><h1>Охват экономики по классификаторам</h1><p>'+e(data["note"])+'</p><p>Промышленные ряды, рентабельность ФНС и региональная отгрузка. '+str(total)+' из 21 раздела имеют хотя бы одно числовое наблюдение в этих классифицированных наборах. Это не полнота статистики отрасли.</p><p><a href="'+e(SOURCES["okved"])+'">ОКВЭД2 — Росстандарт</a> · <a href="'+e(SOURCES["okpd"])+'">ОКПД2 — Росстандарт</a> · <a href="classification-coverage.json">Данные JSON</a> · <a href="sector-acquisition.html">Очередь пополнения</a></p></section>'
    body+='<section><h2>Виды деятельности — ОКВЭД2</h2><table><thead><tr><th>Раздел</th><th>Направление</th><th>Ряды с числами</th><th>Наблюдения</th><th>Статус промышленного набора</th><th>ФНС: числовые записи</th><th>Регионы: числовые записи</th><th>Справочный контекст</th></tr></thead><tbody>'
    labels={"observed":"Есть отдельные наблюдения","empty_series":"Ряды без чисел","not_indexed":"Нет рядов в этом наборе"}
    for r in data["sections"]:
        body+='<tr><td>'+e(r["section"])+'</td><td>'+e(r["title"])+'</td><td>'+e(r["numeric_series"])+'</td><td>'+e(r["observations"])+'</td><td>'+e(labels[r["state"]])+'</td><td>'+str(sum(x["numeric"] for x in r["finance"]))+'</td><td>'+str(sum(x["numeric"] for x in r["regional"]))+'</td><td>'+str(len(r["context"]))+'</td></tr>'
    body+='</tbody></table><p>Неклассифицированных кодов источника: '+str(len(data["unmapped_activity"]))+'.</p>'
    for r in data["sections"]:
        if r["series"]:
            body+='<details><summary>'+e(r["section"]+" · "+r["title"])+'</summary><ul>'+''.join('<li><a href="'+e(s["href"])+'">'+e(str(s["code"])+" · "+s["title"])+'</a> · '+e(s["frequency"])+' · наблюдений: '+str(s["observations"])+'</li>' for s in r["series"])+'</ul></details>'
    body+='</section><section><h2>Дополнительные источники по разделам</h2><p>Рентабельность, отгрузка и социально-экономический контекст учитываются раздельно. Число записей не характеризует экономический вес отрасли. Контекст не засчитывается в классифицированный охват.</p>'
    for r in data["sections"]:
        if not (r["finance"] or r["regional"] or r["context"]):continue
        body+='<details><summary>'+e(r["section"]+" · "+r["title"])+'</summary><ul>'
        for g in r["finance"]:
            body+='<li><a href="'+e(g["href"])+'">ФНС: '+e(g["code"]+" · "+g["title"])+'</a> · '+e(g["metric"])+' · числовых записей: '+str(g["numeric"])+' · без числа: '+str(g["missing"])+'</li>'
        for g in r["regional"]:
            body+='<li><a href="'+e(g["href"])+'">Региональная отгрузка: '+e(g["code"]+" · "+g["title"])+'</a> · территорий с числами: '+str(g["regions"])+' · числовых записей: '+str(g["numeric"])+'</li>'
        for g in r["context"]:
            body+='<li><a href="'+e(g["href"])+'">Справочный профиль: '+e(g["title"])+'</a> · '+e(g["note"])+'</li>'
        body+='</ul></details>'
    body+='</section><section><h2>Продукция — ОКПД2</h2><p>Только коды из опубликованных рядов; не полный каталог товаров и услуг.</p><table><thead><tr><th>Код</th><th>Ряд</th><th>Периодичность</th><th>Наблюдения</th></tr></thead><tbody>'
    for s in data["products"]:
        body+='<tr><td>'+e(s["code"])+'</td><td><a href="'+e(s["href"])+'">'+e(s["title"])+'</a></td><td>'+e(s["frequency"])+'</td><td>'+str(s["observations"])+'</td></tr>'
    return body+'</tbody></table></section>'
def publish(page,out):
    def read(name):return json.loads((out/name).read_text(encoding="utf-8"))
    data=create(read("industrial.json"),read("finance-workbooks.json"),read("regional-manufacturing.json"),read("sector-passports.json"))
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("classification-coverage.html",render(data))
    return data
