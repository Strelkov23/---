"""Recheck the statistical premise of a historical research proposal, not its causal claim."""
import json,html,math,re
from datetime import datetime
from collections import Counter
from statistics import correlation, StatisticsError
import provenance
import macro_audit as M
import research_hypotheses as H
FILE="research-hypothesis-rechecks.json"
LIMIT=52
NOTE="Повторная проверка исходного статистического сигнала на текущей редакции WDI. Сохранение сигнала не доказывает гипотезу, исчезновение сигнала не опровергает причинный механизм. Причинные проверки остаются невыполненными."
STATES=("retained","revised_signal","no_longer_signal","unavailable","source_changed")
def clock(s):
    d=datetime.fromisoformat(s)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def validate(d):
    if d.get("schema")!=1 or d.get("note")!=NOTE or not isinstance(d.get("rows"),list) or len(d["rows"])>LIMIT:raise ValueError("Invalid history")
    seen=set()
    for r in d["rows"]:
        ident=r["rule"];year=r["year"]
        if ident not in H.RULES or type(year) is not int or not 1991<=year<=2100 or r["id"]!=f"{ident}-{year}" or r["id"] in seen or not M.finite(r["original_value"]):raise ValueError("Invalid premise identity")
        seen.add(r["id"])
        if r["hypothesis"]!=H.RULES[ident][0] or r["causal_test"]!="not_run" or r["state"] not in STATES:raise ValueError("Invalid hypothesis state")
        if not clock(r["first_seen"])<=clock(r["last_checked"]):raise ValueError("Invalid history times")
        if r["codes"]!=list(M.RULES[ident][:2]) or r["formula"]!=M.FORMULAS[M.RULES[ident][2]] or len(r["sources"])!=2 or not all(isinstance(s,str) and s for s in r["sources"]):raise ValueError("Invalid source identity")
        if r["current_value"] is not None and not M.finite(r["current_value"]):raise ValueError("Invalid current value")
        if r["current_status"] not in (None,"signal","ordinary","missing","short","constant","unavailable"):raise ValueError("Invalid statistical state")
        if not re.fullmatch("[a-f0-9]{64}",r["origin_sha256"]):raise ValueError("Invalid origin digest")
    c=Counter(r["state"] for r in d["rows"])
    if d["counts"]!={s:c[s] for s in STATES}:raise ValueError("Invalid history counts")
    return d
def blank():
    return dict(schema=1,built=None,note=NOTE,hashes={},rows=[],counts={s:0 for s in STATES})
DEMOGRAPHIC_SERIES=(
    ("SP.POP.65UP.TO.ZS","% населения"),
    ("SP.POP.1564.TO.ZS","% населения"),
    ("SL.TLF.TOTL.IN","человек"),
)

def association_sensitivity(pairs):
    """Leave-one-year-out sensitivity of the descriptive Pearson coefficient.
    Not a confidence interval, significance test or causal estimate.
    """
    if len(pairs)<11:return dict(state="short_series",tested=0,undefined=0,minimum=None,maximum=None)
    values=[]
    undefined=0
    for i in range(len(pairs)):
        subset=pairs[:i]+pairs[i+1:]
        try:
            r=correlation([x["dependency_change"] for x in subset],[x["labour_growth_pct"] for x in subset])
        except StatisticsError:
            undefined+=1
            continue
        if not math.isfinite(r):undefined+=1;continue
        values.append(r)
    return dict(state="partial" if undefined else "calculated",tested=len(values),undefined=undefined,
                minimum=min(values) if values else None,maximum=max(values) if values else None)

def average_ranks(values):
    """One-based midranks, preserving exact ties."""
    if not all(M.finite(v) for v in values):raise ValueError("Invalid rank inputs")
    order=sorted(range(len(values)),key=values.__getitem__)
    ranks=[0.0]*len(values)
    i=0
    while i<len(order):
        j=i+1
        while j<len(order) and values[order[j]]==values[order[i]]:j+=1
        rank=(i+1+j)/2
        for k in order[i:j]:ranks[k]=rank
        i=j
    return ranks

def rank_association(pairs):
    n=len(pairs)
    result=dict(state="short_series",n=n,rho=None)
    if n<10:return result
    a=average_ranks([r["dependency_change"] for r in pairs])
    b=average_ranks([r["labour_growth_pct"] for r in pairs])
    try:rho=correlation(a,b)
    except StatisticsError:
        result["state"]="constant_series"
    else:
        if not math.isfinite(rho):raise ValueError("Nonfinite rank correlation")
        result.update(state="calculated",rho=max(-1.0,min(1.0,rho)))
    return result

def demographic_test(data,catalog,end_year):
    """Compare adjacent-year changes within the observation period of a proposal."""
    report={"state":"source_mismatch","through_year":end_year,"r":None,"pairs":[]}
    values=[]
    for code,unit in DEMOGRAPHIC_SERIES:
        source=f"https://api.worldbank.org/v2/country/RUS/indicator/{code}?format=json&per_page=200"
        meta=catalog.get(code,{})
        series=data.get(code,{})
        if (series.get("unit")!=unit or meta.get("unit")!=unit or meta.get("source")!=source
                or not isinstance(series.get("values"),dict)):
            return report
        values.append(series["values"])
    previous=None
    for year in range(1991,end_year+1):
        older,working,labour=(v.get(str(year)) for v in values)
        if not (all(M.finite(x) for x in (older,working,labour))
                and 0<=older<=100 and 0<working<=100 and older+working<=100.000001 and labour>0):
            previous=None
            continue
        ratio=100*older/working
        if previous is not None:
            change=ratio-previous[0]
            growth=100*(labour/previous[1]-1)
            if M.finite(change) and M.finite(growth):
                report["pairs"].append({"year":year,"dependency_change":change,"labour_growth_pct":growth})
        previous=(ratio,labour)
    pairs=report["pairs"]
    report["state"]="short_series"
    report["rank_association"]=rank_association(pairs)
    if len(pairs)>=10:
        try:
            coefficient=correlation([r["dependency_change"] for r in pairs],[r["labour_growth_pct"] for r in pairs])
        except StatisticsError:
            report["state"]="constant_series"
        else:
            report.update(state="calculated",r=coefficient)
            report["sensitivity"]=association_sensitivity(pairs)
    return report

def collect(old,hypotheses,diagnostics,data,catalog,stamp,hashes):
    validate(old);clock(stamp)
    if hypotheses.get("schema")!=1 or hypotheses.get("template_version")!=H.VERSION or diagnostics.get("schema")!=1:raise ValueError("Invalid current reports")
    closed=diagnostics["closed_year"]
    if closed!=int(stamp[:4])-1:raise ValueError("Wrong closed year")
    diag={r["id"]:r for r in diagnostics["rows"]}
    if len(diag)!=len(diagnostics["rows"]) or set(diag)!=set(M.RULES):raise ValueError("Incomplete diagnostic coverage")
    audits={r["id"]:r["state"] for r in M.audit(diagnostics,data,catalog)}
    rows={r["id"]:dict(r) for r in old["rows"]}
    for h in hypotheses["rows"]:
        ident=h["id"];o=h["observation"];y=o["year"];q=diag[ident]
        if h["hypothesis"]!=H.RULES[ident][0] or h["test_result"]!="not_run" or y!=q["year"] or q["status"]!="signal" or not M.equal(o["value"],q["value"]) or o["codes"]!=q["codes"]:raise ValueError("Inconsistent original hypothesis")
        if audits[ident]!="reproduced" or not all(isinstance(s,str) and s for s in q["sources"]):continue
        key=f"{ident}-{y}"
        if key not in rows:
            rows[key]=dict(id=key,rule=ident,year=y,original_value=o["value"],unit=o["unit"],formula=o["formula"],codes=o["codes"],sources=q["sources"],hypothesis=h["hypothesis"],first_seen=stamp,origin_sha256=hashes["research-hypotheses.json"],causal_test="not_run")
    for r in rows.values():
        ident=r["rule"];q=diag[ident];y=r["year"]
        r.pop("demographic_test",None)
        r.update(last_checked=stamp,current_value=None,current_status=None,delta=None,state="unavailable")
        if q["sources"]!=r["sources"] or q["codes"]!=r["codes"] or q["formula"]!=r["formula"] or q["unit"]!=r["unit"]:
            r["state"]="source_changed";continue
        if y>closed or audits[ident]!="reproduced":continue
        check=M.reproduce(data,M.RULES[ident],y)
        if check["year"]!=y or not M.finite(check["value"]):continue
        if ident=="age-dependency":
            r["demographic_test"]=demographic_test(data,catalog,y)
        v=check["value"]
        r.update(current_value=v,current_status=check["status"],delta=v-r["original_value"])
        if check["status"]=="signal":r["state"]="retained" if M.equal(v,r["original_value"]) else "revised_signal"
        elif check["status"]=="ordinary":r["state"]="no_longer_signal"
    entries=sorted(rows.values(),key=lambda r:(r["year"],r["first_seen"],r["id"]),reverse=True)[:LIMIT]
    c=Counter(r["state"] for r in entries)
    return validate(dict(schema=1,built=stamp,note=NOTE,hashes=hashes,rows=entries,counts={s:c[s] for s in STATES}))
def publish(out,previous,stamp):
    names=("research-hypotheses.json","economic-ai-diagnostics.json","compare.json","catalog.json")
    raw={n:(out/n).read_bytes() for n in names}
    old=blank();p=previous/FILE
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if p.stat().st_size>1000000 or provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("Hypothesis history checksum mismatch")
        old=json.loads(p.read_bytes())
    d=collect(old,*(json.loads(raw[n]) for n in names),stamp,{n:provenance.sha(raw[n]) for n in names})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    labels={"retained":"Сигнал сохранён","revised_signal":"Сигнал сохранён, значение пересмотрено","no_longer_signal":"Сигнал больше не воспроизводится","unavailable":"Недостаточно данных","source_changed":"Изменился паспорт источника"}
    parts=['<section><h2>Повторные проверки статистических оснований</h2><p>'+e(NOTE)+'</p><p><a href="'+FILE+'">Журнал JSON</a> · Сохранено до '+str(LIMIT)+' исходных наблюдений.</p><div class="table-scroll"><table><thead><tr><th>Гипотеза</th><th>Год</th><th>Первоначальное значение</th><th>Текущая редакция</th><th>Состояние основания</th></tr></thead><tbody>']
    for r in d["rows"]:
        parts.append('<tr id="premise-recheck-'+e(r["id"])+'">'+''.join('<td>'+e(v)+'</td>' for v in (r["hypothesis"],r["year"],r["original_value"],r["current_value"],labels[r["state"]]))+'</tr>')
    if not d["rows"]:parts.append('<tr><td colspan="5">Нет сохранённых оснований.</td></tr>')
    parts.append('</tbody></table></div></section>')
    for row in d["rows"]:
        check=row.get("demographic_test")
        if not check:continue
        parts.append('<section><h2>Возрастная нагрузка и рабочая сила до '+e(row["year"])+' года</h2>')
        pairs=check["pairs"]
        if check["state"]=="calculated":
            value=format(check["r"],".3f").replace(".",",").replace("-","−")
            parts.append('<p>Корреляция Пирсона <strong>'+e(value)+'</strong>. В выборке '+e(len(pairs))+
                         ' годовых пар за '+e(pairs[0]["year"])+'–'+e(pairs[-1]["year"])+' годы.</p>')
        else:
            reasons={"constant_series":"В одном из рядов нет вариации.",
                     "short_series":"Для расчёта нужно не менее десяти полных годовых пар.",
                     "source_mismatch":"Паспорт источника или единица измерения не подтверждены."}
            parts.append('<p>'+e(reasons[check["state"]])+' Число пар '+e(len(pairs))+'.</p>')
        parts.append('<p>Сопоставлены годовое изменение числа людей 65 лет и старше на 100 жителей в возрасте 15–64 лет и годовой темп прироста всей рабочей силы России. Расчёт использует только соседние годы с наблюдениями по всем трём рядам WDI.</p>'
                     '<p>Возрастной состав рабочей силы отличается от группы 15–64 лет. Миграция и участие в рабочей силе отдельно не учтены. Корреляция не устанавливает причинную связь.</p>')
        rank=check.get("rank_association")
        if rank:
            if rank["state"]=="calculated":
                parts.append('<p>Ранговая корреляция Спирмена <strong>'+e(format(rank["rho"],".3f"))+'</strong> на тех же '+e(rank["n"])+' парах. Равные значения получают средний ранг. Сопоставление с Пирсоном характеризует линейную и монотонную связь; не проверяет статистическую значимость, причинность или произвольную нелинейную зависимость.</p>')
            else:
                parts.append('<p>Ранговая корреляция недоступна: недостаточная выборка или постоянный ряд.</p>')
        sensitivity=check.get("sensitivity")
        if sensitivity:
            if sensitivity["state"]=="short_series":
                parts.append('<p>Для проверки устойчивости исключением одного года требуется не менее 11 полных пар.</p>')
            else:
                lo,hi=sensitivity["minimum"],sensitivity["maximum"]
                bounds="—" if lo is None or hi is None else format(lo,".3f")+" … "+format(hi,".3f")
                parts.append('<p>Устойчивость при исключении по одному году: диапазон коэффициентов '+e(bounds)+
                             ' · рассчитано '+e(sensitivity["tested"])+' · неопределённых '+e(sensitivity["undefined"])+
                             '. Это анализ чувствительности, не доверительный интервал и не проверка причинности.</p>')
        titles=["Население 65+","Население 15–64","Рабочая сила"]
        links=['<a href="https://api.worldbank.org/v2/country/RUS/indicator/'+code+'?format=json&amp;per_page=200">'+title+'</a>' for (code,_),title in zip(DEMOGRAPHIC_SERIES,titles)]
        parts.append('<p>'+' · '.join(links)+'</p></section>')
    return ''.join(parts)
