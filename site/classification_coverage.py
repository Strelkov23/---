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

def create(industrial):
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
    return {"schema":1,"scope":"industrial.json only","sources":SOURCES,"sections":rows,
            "products":sorted(products,key=lambda s:(str(s["code"]),s["id"])),
            "unmapped_activity":unmapped,
            "note":"Наличие ряда не означает полного охвата раздела. Отсутствие ряда здесь не означает отсутствия данных во всех модулях сайта. Коды ОКПД2 сохраняются как в источнике; связи с ОКВЭД2 не предполагаются."}
def render(data):
    e=lambda x:escape(str(x),quote=True)
    total=sum(r["state"]=="observed" for r in data["sections"])
    body='<section class="mast"><h1>Охват экономики по классификаторам</h1><p>'+e(data["note"])+'</p><p>Первый этап: инвентаризация промышленного набора. '+str(total)+' из 21 раздела имеют хотя бы один числовой ряд именно в этом наборе.</p><p><a href="'+e(SOURCES["okved"])+'">ОКВЭД2 — Росстандарт</a> · <a href="'+e(SOURCES["okpd"])+'">ОКПД2 — Росстандарт</a> · <a href="classification-coverage.json">Данные JSON</a></p></section>'
    body+='<section><h2>Виды деятельности — ОКВЭД2</h2><table><thead><tr><th>Раздел</th><th>Направление</th><th>Ряды с числами</th><th>Наблюдения</th><th>Статус</th></tr></thead><tbody>'
    labels={"observed":"Есть отдельные наблюдения","empty_series":"Ряды без чисел","not_indexed":"Нет рядов в этом наборе"}
    for r in data["sections"]:
        body+='<tr><td>'+e(r["section"])+'</td><td>'+e(r["title"])+'</td><td>'+e(r["numeric_series"])+'</td><td>'+e(r["observations"])+'</td><td>'+e(labels[r["state"]])+'</td></tr>'
    body+='</tbody></table><p>Неклассифицированных кодов источника: '+str(len(data["unmapped_activity"]))+'.</p>'
    for r in data["sections"]:
        if r["series"]:
            body+='<details><summary>'+e(r["section"]+" · "+r["title"])+'</summary><ul>'+''.join('<li><a href="'+e(s["href"])+'">'+e(str(s["code"])+" · "+s["title"])+'</a> · '+e(s["frequency"])+' · наблюдений: '+str(s["observations"])+'</li>' for s in r["series"])+'</ul></details>'
    body+='</section><section><h2>Продукция — ОКПД2</h2><p>Только коды из опубликованных рядов; не полный каталог товаров и услуг.</p><table><thead><tr><th>Код</th><th>Ряд</th><th>Периодичность</th><th>Наблюдения</th></tr></thead><tbody>'
    for s in data["products"]:
        body+='<tr><td>'+e(s["code"])+'</td><td><a href="'+e(s["href"])+'">'+e(s["title"])+'</a></td><td>'+e(s["frequency"])+'</td><td>'+str(s["observations"])+'</td></tr>'
    return body+'</tbody></table></section>'
def publish(page,out):
    data=create(json.loads((out/"industrial.json").read_text(encoding="utf-8")))
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("classification-coverage.html",render(data))
    return data
