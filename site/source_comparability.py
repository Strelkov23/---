"""Explicit method distinctions in published series; no numerical reconciliation by title."""
import json
from html import escape
import provenance
import observation_contract as observations
FILE="source-comparability.json"
INPUTS=("normalized-observations.json","data-registry.json")
NOTE="Сопоставление паспортов и отдельных последних опубликованных значений. Значения разных периодов, определений и способов получения не объединяются, не усредняются и не заменяют друг друга. Отсутствие ряда означает отсутствие в данном архиве. Сходство единиц не доказывает методологическую сопоставимость."
RULES=(
 ("inflation_period","Инфляция: годовая и месячная г/г","wdi:FP.CPI.TOTL.ZG","national:CPI_YOY","Годовой показатель WDI не следует автоматически отождествлять с декабрём к декабрю или отдельным месяцем г/г.","https://data.worldbank.org/indicator/FP.CPI.TOTL.ZG","https://www.cbr.ru/hd_base/infl/"),
 ("inflation_target","Инфляция: наблюдение и цель","national:CPI_YOY","national:CPI_TARGET","Цель не является наблюдением; её нельзя использовать для заполнения фактического ряда.","https://www.cbr.ru/hd_base/infl/","https://www.cbr.ru/hd_base/infl/"),
 ("fx_period","Курс доллара: средний за год и на дату","wdi:PA.NUS.FCRF","cbr:USD","Среднее за период не равно курсу на конкретную дату. Не рассчитывать среднее из неполных дневных записей без проверки календаря и методики.","https://data.worldbank.org/indicator/PA.NUS.FCRF","https://www.cbr.ru/development/sxml/"),
 ("unemployment_estimate","Безработица: модельная оценка МОТ и национальная оценка","wdi:SL.UEM.TOTL.ZS","wdi:SL.UEM.TOTL.NE.ZS","Всемирный банк отдельно публикует модельные и национальные оценки. Не заменять одну другой; возможны различия гармонизации, охвата и источника.","https://databank.worldbank.org/metadataglossary/world-development-indicators/series/SL.UEM.TOTL.ZS","https://databank.worldbank.org/metadataglossary/world-development-indicators/series/SL.UEM.TOTL.NE.ZS"),
 ("money_scope","Денежная масса: М2 и М2Х","national:M2","national:M2X","Национальное определение и широкая денежная масса различаются охватом. Не складывать вложенные агрегаты и не заменять М2 величиной М2Х.","https://www.cbr.ru/statistics/macro_itm/dkfs/monetary_agg/","https://www.cbr.ru/statistics/macro_itm/dkfs/monetary_agg/"),
)
def create(normalized,registry,stamp):
    if normalized.get("schema")!=1:raise ValueError("Unsupported observation schema")
    observations.validate_rows(normalized["rows"])
    wanted={k for r in RULES for k in r[2:4]}
    passports={}
    for r in registry["rows"]:
        if r["id"] not in wanted:continue
        if r["id"] in passports:raise ValueError("Duplicate series passport")
        passports[r["id"]]=r
    latest={}
    for o in normalized["rows"]:
        ident=o["dataset"]+":"+o["series"]
        if ident not in wanted or o["value"] is None:continue
        if o["territory"]!="Россия":continue
        old=latest.get(ident)
        if old is None or o["period"]>old["period"]:latest[ident]=o
    def side(ident,method):
        p=passports.get(ident);o=latest.get(ident)
        if p is None:
            if o is not None:raise ValueError("Missing series passport: "+ident)
            return dict(id=ident,state="not_indexed",method_reference=method,latest=None)
        if o and (o["unit"]!=p["unit"] or o["title"]!=p["title"]):raise ValueError("Series metadata mismatch: "+ident)
        if not observations.url_valid(p["source"]) or not observations.url_valid(method):raise ValueError("Invalid source URL")
        return dict(id=ident,state="published" if o else "no_numeric_observation",title=p["title"],unit=p["unit"],frequency=p["frequency"],territory=p["territory"],source=p["source"],method_reference=method,
            provider_organization=p.get("provider_organization",""),provider_definition=p.get("provider_definition",""),
            value_class=p["value_class"],value_class_label=p["value_class_label"],source_class_label=p["source_class_label"],
            latest={k:o[k] for k in ("period","value","unit","frequency","territory","source","source_level","checked_at","success_at","status")} if o else None)
    pairs=[]
    for key,title,a,b,reason,ma,mb in RULES:
        pairs.append(dict(id=key,title=title,reason=reason,left=side(a,ma),right=side(b,mb),
            merge_allowed=False,substitution_allowed=False,automatic_difference_allowed=False))
    return dict(schema=1,built=stamp,note=NOTE,pairs=pairs)
def render(d):
    e=lambda v:escape(str(v),quote=True)
    parts=['<section class="mast"><h1>Сопоставимость статистических источников</h1><p>'+e(NOTE)+'</p><p><a href="data-registry.html">Паспорта рядов</a> · <a href="consistency.html">Числовые сверки известных сопоставимых таблиц</a> · <a href="'+FILE+'">JSON</a></p></section>']
    for pair in d["pairs"]:
        parts.append('<section><h2>'+e(pair["title"])+'</h2><p><strong>Не объединять автоматически.</strong> '+e(pair["reason"])+'</p><div class="table-scroll"><table><thead><tr><th>Ряд</th><th>Последнее значение</th><th>Период</th><th>Единица</th><th>Тип данных</th><th>Источник и методика</th></tr></thead><tbody>')
        for r in (pair["left"],pair["right"]):
            o=r["latest"]
            links='<a href="'+e(r["method_reference"])+'">Определение поставщика</a>'
            if r.get("source"):links+=' · <a href="'+e(r["source"])+'">Паспорт источника</a>'
            if o:links+=' · <a href="'+e(o["source"])+'">Источник значения</a>'
            state=r.get("value_class_label","Нет ряда в архиве")
            parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (r["id"]+" · "+r.get("title","Не индексирован"),o["value"] if o else "—",o["period"] if o else "—",r.get("unit","—"),state))+'<td>'+links+'</td></tr>')
        parts.append('</tbody></table></div><p>Периоды показаны независимо. Разность между значениями не вычисляется.</p></section>')
    return ''.join(parts)
def publish(page,out,stamp):
    raw={n:(out/n).read_bytes() for n in INPUTS}
    d=create(*(json.loads(raw[n]) for n in INPUTS),stamp)
    d["inputs"]={n:provenance.sha(b) for n,b in raw.items()}
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("source-comparability.html",render(d))
    return d
