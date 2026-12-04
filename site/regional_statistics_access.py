"""Explicit access to validated archived regional series when primary imports fail."""
import html,json,math
from urllib.parse import urlencode
import provenance
FILE="regional-statistics-access.json"
MIRROR="https://storage.yandexcloud.net/tochno-st-catalog/Rosstat/data_regions_collection_102_v20260313/"
KIND="Росстат · обработка «Если быть точным», CC BY 4.0"
SPECS=(
 ("GRP","ВРП в текущих ценах","млн руб.","GRP_95b8dd2585","Росстат · прямой импорт","https://rosstat.gov.ru/storage/mediabank/VRP_s1998.xlsx","import_GRP"),
 ("INV","Инвестиции в основной капитал","В фактически действовавших ценах, миллионов рублей","R_88230ed30f2f2738_bf6a5a3983",KIND,MIRROR+"data_10_socio_economic_102_v20260313.zip","import_INV"),
 ("POP","Численность населения","Оценка на конец года, тысяч человек","R_f39e59bbabc208f3_4c391d1044",KIND,MIRROR+"data_01_socio_economic_102_v20260313.zip","import_POP"),
 ("UNEMP","Уровень безработицы: Уровень безработицы","По данным выборочных обследований рабочей силы, в процентах","R_a4138d558584b81a_1db3db8e79",KIND,MIRROR+"data_02_socio_economic_102_v20260313.zip",None),
 ("EMP","Уровень занятости населения в трудоспособном возрасте","По данным выборочных обследований рабочей силы, в процентах","R_e8fd80380742955e_1db3db8e79",KIND,MIRROR+"data_02_socio_economic_102_v20260313.zip",None),
 ("AGRI","Индексы производства продукции сельского хозяйства: Всего","В хозяйствах всех категорий, в сопоставимых ценах, в процентах к предыдущему году","R_0d908bcd3212513f_9ad629fc14",KIND,MIRROR+"data_13_socio_economic_102_v20260313.zip",None),
 ("RETAIL","Оборот розничной торговли на душу населения","В фактически действовавших ценах, рублей","R_1f8efa58e94578b7_fca0b9a0b9",KIND,MIRROR+"data_15_socio_economic_102_v20260313.zip",None),
)
NOTE="Отдельные ряды для анализа территорий, без смешивания источников и автоматического замещения. Архивная обработка Росстата не является новым прямым импортом. Территории могут пересекаться; число названий не равно числу субъектов. Номинальные показатели не являются индексами физического объёма."
def verify_series(meta,data,spec,closed):
    ident,title,unit,code,kind,source,channel=spec
    expected=dict(title=title,unit=unit,kind=kind,source=source)
    if any(meta.get(k)!=v or data.get(k)!=v for k,v in expected.items()):raise ValueError("Series identity mismatch")
    if meta.get("code")!=code or meta.get("file")!="regional-data/"+code+".json":raise ValueError("Unexpected series path")
    values=data["values"]
    if not isinstance(values,list) or not 1<=len(values)<=20000:raise ValueError("Invalid series size")
    keys=set();periods={}
    for r in values:
        region,year,value=r["region"],r["year"],r["value"]
        if not isinstance(region,str) or not region.strip() or len(region)>250 or type(year) is not int or not 1990<=year<=closed or type(value) not in (int,float) or not math.isfinite(value) or value<0 or (region,year) in keys:raise ValueError("Invalid or duplicated regional observation")
        if ident in ("EMP","UNEMP") and value>100:raise ValueError("Invalid labour rate")
        keys.add((region,year));periods.setdefault(year,set()).add(region)
    first,last=min(periods),max(periods)
    if (meta["count"],meta["regions"],meta["first"],meta["last"])!=(len(keys),len({r for r,y in keys}),first,last):raise ValueError("Catalogue count mismatch")
    return dict(observations=len(keys),first=first,last=last,latest_territories=len(periods[last]))
def build(out,stamp):
    raw=(out/"historical.json").read_bytes()
    catalogue=json.loads(raw)
    hashes={"historical.json":provenance.sha(raw)}
    rows=[]
    closed=int(stamp[:4])-1
    for spec in SPECS:
        ident,title,unit,code,kind,source,channel=spec
        row=dict(id=ident,title=title,unit=unit,source=source,kind=kind,code=code,state="unavailable",primary_success=None,primary_status="Не проверено",observations=None,first=None,last=None,latest_territories=None)
        if channel is None:row["primary_status"]="Прямой канал не задан в этом реестре"
        channels=[s for s in catalogue["sources"] if channel is not None and s["code"]==channel]
        if len(channels)==1:
            row.update(primary_status=channels[0]["status"],primary_success=channels[0].get("success"))
        matches=[m for m in catalogue["series"] if m["code"]==code]
        if len(matches)==1:
            name="regional-data/"+code+".json"
            try:
                payload=(out/name).read_bytes()
                if len(payload)>16000000:raise ValueError("Series too large")
                verified=verify_series(matches[0],json.loads(payload),spec,closed)
                row.update(verified,state="direct_archive" if ident=="GRP" else "processed_archive")
                hashes[name]=provenance.sha(payload)
            except (OSError,ValueError,TypeError,KeyError,AttributeError):pass
        rows.append(row)
    result=dict(schema=1,built=stamp,note=NOTE,hashes=hashes,rows=rows)
    (out/FILE).write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return result
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    parts=['<section id="regional-statistics-access"><h2>Базовые региональные показатели</h2><p>'+e(NOTE)+'</p><p><a href="'+FILE+'">Протокол наличия и происхождения данных (JSON)</a></p><div class="table-scroll"><table><thead><tr><th>Показатель</th><th>Доступный ряд</th><th>Период</th><th>Записей</th><th>Территорий последнего года</th><th>Прямой импорт</th></tr></thead><tbody>']
    for r in d["rows"]:
        title=e(r["title"])
        if r["state"]!="unavailable":
            title='<a href="historical.html?'+e(urlencode({"hist-series":r["code"]}))+'#hist-form">'+title+'</a>'
        status={"unavailable":"Нет проверенного ряда","direct_archive":"Прямой архив Росстата","processed_archive":"Обработанный архив, CC BY 4.0"}[r["state"]]
        period=str(r["first"])+"–"+str(r["last"]) if r["last"] is not None else "—"
        parts.append('<tr><td>'+title+'<p>'+e(r["unit"])+'</p></td><td>'+e(status)+'<p><a href="'+e(r["source"])+'">Источник</a></p></td>'+''.join('<td>'+e(v)+'</td>' for v in (period,r["observations"],r["latest_territories"],r["primary_status"]))+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
