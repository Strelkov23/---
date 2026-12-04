"""Execute bounded, exact-identity searches for scenario research tasks.
Only manifest-verified local data are read. Discovery links are candidates,
not extracted or validated corporate observations. No economic constraints
are cleared by a successful search.
"""
import hashlib
import json
import math
from decimal import Decimal, InvalidOperation
from pathlib import Path

WDI="economic-ai-discovery.json"
CORP="economic-corporate-discovery.json"
OBS="normalized-observations.json"
REGIONAL="regional-manufacturing.json"
PROGRAMMES="programme-budget.json"
CONTEXT_TASKS={"scenario-regional":REGIONAL,"scenario-programmes":PROGRAMMES}
LIMITS={WDI:16*1024*1024,CORP:4*1024*1024,OBS:96*1024*1024,REGIONAL:8*1024*1024,PROGRAMMES:256*1024}
CODES={
    "scenario-investment":("NE.GDI.FTOT.KD","NE.GDI.FTOT.ZS","NE.GDI.TOTL.ZS","NY.GNS.ICTR.ZS","NE.GDI.FTOT.KD.ZG"),
    "scenario-labor":("SL.TLF.TOTL.IN","SL.EMP.TOTL.SP.ZS","SL.UEM.TOTL.ZS","SL.GDP.PCAP.EM.KD"),
    "scenario-sector":("NV.IND.MANF.KD.ZG","NE.IMP.GNFS.ZS","NV.IND.TOTL.KD.ZG"),
    "scenario-capacity":("NV.IND.MANF.KD.ZG",),
    "scenario-fiscal":("GC.REV.XGRT.GD.ZS","GC.XPN.TOTL.GD.ZS","GC.DOD.TOTL.GD.ZS"),
}
CORPORATE_TASKS={"scenario-capacity","scenario-enterprises","scenario-sector"}
NOTE="Автоматический поиск по уже опубликованным проверенным каталогам. Совпадение кода ряда означает наличие справочного наблюдения, а не пригодность для калибровки модели. Ссылки на корпоративные документы — кандидаты, не проверенные производственные данные. Ограничения сценария не снимаются автоматически."

def read_verified(public,manifest,name):
    try:
        info=manifest["files"][name];path=Path(public)/name
        if not 0<info["bytes"]<=LIMITS[name] or path.stat().st_size!=info["bytes"]:
            raise ValueError("Invalid size")
        raw=path.read_bytes()
        if len(raw)!=info["bytes"] or hashlib.sha256(raw).hexdigest()!=info["sha256"]:
            raise ValueError("Hash mismatch")
        data=json.loads(raw)
        if name==WDI:
            import economic_ai_discovery
            economic_ai_discovery.validate(data)
        elif name==CORP:
            import economic_corporate_discovery
            economic_corporate_discovery.validate(data)
        elif name==REGIONAL:
            import regional_manufacturing
            regional_manufacturing.quality(data)
        elif name==PROGRAMMES:
            if data.get("mode")!="manual documentary snapshot" or not isinstance(data.get("rows"),list):raise ValueError("Invalid programme budget")
        else:
            if data.get("schema")!=1 or not isinstance(data.get("rows"),list):
                raise ValueError("Invalid normalized observations")
        return {"name":name,"state":"verified","sha256":info["sha256"]},data
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError):
        return {"name":name,"state":"unavailable","sha256":None},None

def finite_number(x):
    if isinstance(x,bool) or not isinstance(x,(int,float,str)) or isinstance(x,str) and not x.strip():
        return None
    try:
        y=float(x)
        return y if math.isfinite(y) else None
    except (ValueError,OverflowError):return None

def exact_observations(data, codes, closed):
    """Match only WDI annual Russian facts with exact series identity.
    Multiple incompatible identities for one code are not collapsed."""
    groups={}
    if not data:return []
    for r in data["rows"]:
        if not isinstance(r,dict) or r.get("dataset")!="wdi" or r.get("kind")!="fact" or r.get("frequency")!="annual" or r.get("territory")!="Россия" or r.get("series") not in codes:
            continue
        period=r.get("period")
        if not isinstance(period,str) or len(period)!=4 or not period.isascii() or not period.isdecimal() or not 1991<=int(period)<=closed:
            continue
        v=finite_number(r.get("value"))
        if v is None or any(not isinstance(r.get(k),str) or not r[k] for k in ("title","unit","source")):
            continue
        key=(r["series"],r["title"],r["unit"],r["source"])
        y=int(period)
        row=groups.setdefault(key,{})
        row.setdefault(y,[]).append(v)
    result=[]
    for code in codes:
        matches=[(k,v) for k,v in groups.items() if k[0]==code]
        if len(matches)!=1:continue
        (_,title,unit,source),values=matches[0]
        if any(len(x)!=1 for x in values.values()):continue
        year=max(values)
        result.append(dict(code=code,title=title,unit=unit,year=year,value=values[year][0],observations=len(values),
                           source=source,dataset=OBS,kind="reference_observation"))
    return result

def reference_unit(code,row):
    """Resolve only an explicitly documented missing provider unit.
    Keep the raw archive intact; never infer units from numerical scale.
    """
    unit=row.get("unit")
    if isinstance(unit,str) and unit.strip():return unit,"provider_field"
    if unit!="" or code!="NE.GDI.FTOT.KD":return "","unavailable"
    definition=row.get("definition")
    if row.get("title")=="Gross fixed capital formation (constant 2015 US$)" and isinstance(definition,str) and all(p in definition for p in ("This indicator is expressed in constant prices","The reference year for this adjustment is 2015.","This indicator is expressed in United States dollars.")):
        return "constant 2015 US$","provider_title_and_definition"
    return "","unavailable"

def discovered_observations(data,codes,closed):
    result=[]
    for code in codes:
        r=(data or {}).get("rows",{}).get(code)
        if not r or r["status"]!="ok":continue
        years=[int(y) for y in r["values"] if 1991<=int(y)<=closed]
        if not years:continue
        year=max(years)
        result.append(dict(code=code,title=r["title"],unit=reference_unit(code,r)[0],year=year,value=r["values"][str(year)],
                           observations=len(years),source=r["url"],dataset=WDI,kind="reference_observation"))
    return result

# Compare the two verified WDI snapshots by exact identity and closed year.
# This is an admission screen, not automatic calibration or a write to the archive.
ADMISSION_STATES=("already_registered","candidate_extension","candidate_new_series","conflict","unverified_overlap","insufficient_metadata","no_candidate","inputs_unavailable")
def observation_admission(normalized,discovered,codes,closed):
    out=[]
    def numeric(v):
        if isinstance(v,bool) or not isinstance(v,(int,float,str)):raise ValueError("Non-numeric")
        d=Decimal(str(v))
        if not d.is_finite():raise ValueError("Non-finite")
        return d
    for code in sorted(set(codes)):
        existing=[r for r in (normalized or {}).get("rows",[]) if isinstance(r,dict) and r.get("dataset")=="wdi" and r.get("series")==code and r.get("territory")=="Россия" and r.get("frequency")=="annual" and r.get("kind")=="fact" and isinstance(r.get("period"),str) and len(r["period"])==4 and r["period"].isascii() and r["period"].isdecimal() and 1991<=int(r["period"])<=closed]
        candidate=(discovered or {}).get("rows",{}).get(code)
        row=dict(code=code,state="no_candidate",registeredYears=0,candidateYears=0,matchingYears=0,newYears=0,conflictingYears=0,planningEligible=False)
        if normalized is None or discovered is None:
            row["state"]="inputs_unavailable"
            out.append(row);continue
        try:
            known={}
            identities=set()
            origins=set()
            for r in existing:
                if r["period"] in known:raise ValueError("Duplicate year")
                if any(not isinstance(r.get(k),str) or not r[k].strip() for k in ("title","unit","source")):raise ValueError("Incomplete registered metadata")
                identities.add((r["title"],r["unit"]))
                origins.add(r["source"])
                known[r["period"]]=numeric(r["value"])
            row["registeredYears"]=len(known)
            if len(identities)>1 or len(origins)>1:raise ValueError("Incompatible registered metadata or source")
            if not candidate or candidate.get("status")!="ok":
                out.append(row);continue
            incoming={y:numeric(v) for y,v in candidate["values"].items() if 1991<=int(y)<=closed}
            row["candidateYears"]=len(incoming)
            if not incoming:
                out.append(row);continue
            unit,unit_origin=reference_unit(code,candidate)
            if not unit or not all(isinstance(candidate.get(k),str) and candidate[k].strip() for k in ("title","definition","success")):
                row["state"]="insufficient_metadata"
            elif identities and (candidate["title"],unit) not in identities:
                row["state"]="conflict"
            else:
                shared=set(known)&set(incoming)
                row["matchingYears"]=sum(known[y]==incoming[y] for y in shared)
                row["conflictingYears"]=len(shared)-row["matchingYears"]
                row["newYears"]=len(set(incoming)-set(known))
                row["state"]="conflict" if row["conflictingYears"] else "unverified_overlap" if known and not shared else "candidate_extension" if known and row["newYears"] else "already_registered" if known else "candidate_new_series"
        except (KeyError,TypeError,ValueError,InvalidOperation,OverflowError):
            row["state"]="conflict"
        out.append(row)
    return {"scope":"reference_admission_screen_only","rows":out,"counts":{k:sum(r["state"]==k for r in out) for k in ADMISSION_STATES},"planningEligibleCount":0}

def reference_supplement(normalized,discovered,admission,source_info,closed):
    """Publish a separate reference-only overlay; original values are never overwritten."""
    eligible={r["code"]:r for r in admission["rows"] if r["state"] in ("candidate_extension","candidate_new_series")}
    hashes={x["name"]:x["sha256"] for x in source_info if x["state"]=="verified" and x["name"] in (OBS,WDI)}
    series=[]
    if normalized is not None and discovered is not None and set(hashes)=={OBS,WDI}:
        for code,screen in sorted(eligible.items()):
            known={r["period"] for r in normalized["rows"] if isinstance(r,dict) and r.get("dataset")=="wdi" and r.get("series")==code and r.get("territory")=="Россия" and r.get("frequency")=="annual" and r.get("kind")=="fact"}
            candidate=discovered["rows"][code]
            values={y:str(Decimal(str(v))) for y,v in sorted(candidate["values"].items()) if 1991<=int(y)<=closed and y not in known}
            if len(values)!=screen["newYears"] or any(len(v)>80 for v in values.values()):continue
            unit,unit_origin=reference_unit(code,candidate)
            if not unit:continue
            series.append(dict(code=code,title=candidate["title"],unit=unit,unitOrigin=unit_origin,definition=candidate["definition"],source=candidate["url"],success=candidate["success"],territory="Россия",frequency="annual",kind="fact",values=values,state=screen["state"],planningEligible=False))
    return dict(scope="reference_supplement_only",sourceHashes=hashes,series=series,seriesCount=len(series),observationCount=sum(len(r["values"]) for r in series),planningEligibleCount=0)

SHADOW_SCOPE="retrospective_extension_check_only"
SHADOW_MIN_TRAIN=5
SHADOW_MAX_YEARS=5

def shadow_metrics(rows):
    return {method:sum(abs(r[method]-r["actual"]) for r in rows)/len(rows) for method in ("last","drift")} if rows else {}

SHADOW_MIN_COMPARISON=3
SHADOW_MIN_GAIN=0.10

def shadow_method_screen(rows):
    """A conservative retrospective shortlist, never a method change.
    Count distinct paired target years, not snapshots of the same experiment.
    The thresholds are operational heuristics, not a significance test.
    """
    if len({r["year"] for r in rows})!=len(rows):
        raise ValueError("Duplicate comparison year")
    mae=shadow_metrics(rows)
    wins=sum(abs(r["drift"]-r["actual"])<abs(r["last"]-r["actual"]) for r in rows)
    gain=(mae["last"]-mae["drift"])/mae["last"] if mae and mae["last"]>0 else None
    if gain is not None and (not math.isfinite(gain) or abs(gain)>1e100):gain=None
    state="insufficient_targets" if len(rows)<SHADOW_MIN_COMPARISON else "baseline_exact" if mae["last"]==0 else "candidate_for_review" if gain is not None and gain>=SHADOW_MIN_GAIN and wins*2>len(rows) else "no_robust_gain"
    return dict(state=state,targets=len(rows),wins=wins,relativeGain=gain,adopted=False)

def shadow_history(normalized,code,unit,closed):
    """Single annual Russian WDI fact series; fail closed on ambiguous history."""
    known={}
    identities=set()
    for r in (normalized or {}).get("rows",[]):
        if not isinstance(r,dict) or (r.get("dataset"),r.get("kind"),r.get("frequency"),r.get("territory"),r.get("series"))!=("wdi","fact","annual","Россия",code):
            continue
        period=r.get("period")
        if not isinstance(period,str) or len(period)!=4 or not period.isascii() or not period.isdecimal() or not 1991<=int(period)<=closed:
            continue
        year=int(period);value=finite_number(r.get("value"))
        if year in known or value is None or r.get("unit")!=unit or any(not isinstance(r.get(k),str) or not r[k].strip() for k in ("title","source")):
            return {}
        known[year]=value
        identities.add((r["title"],r["unit"],r["source"]))
    return known if len(identities)==1 else {}

def shadow_validation(normalized,supplement,closed):
    """One-year rolling-origin check on newly found closed observations.
    Not historical vintages, not a prospective forecast, and never adoption.
    Only contiguous forward extensions of a matched registered series qualify.
    """
    out=[];coverage=[]
    for s in supplement["series"]:
        code=s["code"]
        if s["state"]!="candidate_extension":
            coverage.append(dict(code=code,state="new_series",tested=0));continue
        if normalized is None:
            coverage.append(dict(code=code,state="inputs_unavailable",tested=0));continue
        if normalized is not None:
            known=shadow_history(normalized,code,s["unit"],closed)
            if not known:
                coverage.append(dict(code=code,state="missing_history",tested=0));continue
            origin=max(known)
            history=[]
            while known.get(origin-len(history)) is not None:history.append(known[origin-len(history)])
            history.reverse()
            if len(history)<SHADOW_MIN_TRAIN:
                coverage.append(dict(code=code,state="short_history",tested=0));continue
            train_count=len(history)
            first,last_initial=history[0],history[-1]
            rows=[]
            for year in range(origin+1,min(closed,origin+SHADOW_MAX_YEARS)+1):
                if str(year) not in s["values"]:break
                actual=finite_number(s["values"][str(year)])
                last=history[-1]
                drift=last+(last-history[0])/(len(history)-1)
                if actual is None or not all(math.isfinite(v) and abs(v)<=1e100 for v in (actual,last,drift)):break
                rows.append(dict(year=year,actual=actual,last=last,drift=drift))
                history.append(actual)
            if rows:
                out.append(dict(code=code,origin=origin,unit=s["unit"],trainCount=train_count,first=first,lastInitial=last_initial,rows=rows,mae=shadow_metrics(rows),methodScreen=shadow_method_screen(rows),planningEligible=False))
            coverage.append(dict(code=code,state="evaluated" if rows else "no_forward_window" if str(origin+1) not in s["values"] else "numeric_limit",tested=len(rows)))
    return dict(scope=SHADOW_SCOPE,series=out,coverage=coverage,planningEligibleCount=0)

INVESTMENT_SCOPE="fixed_capital_growth_retrospective_only"
INVESTMENT_CODE="NE.GDI.FTOT.KD"

def investment_experiment(supplement,closed):
    """Backtest annual growth of real fixed capital formation, not GDP growth.
    Use only trailing contiguous closed observations; reserve the last five
    growth rates for a fixed rolling comparison with zero growth and median
    of the preceding five rates. No use of target-period data in predictions.
    """
    from statistics import median
    result=dict(scope=INVESTMENT_SCOPE,state="unavailable",planningEligible=False,adopted=False)
    s=next((r for r in supplement["series"] if r["code"]==INVESTMENT_CODE and r["unit"]=="constant 2015 US$" and r["state"]=="candidate_new_series"),None)
    if s is None:return result
    levels={int(y):finite_number(v) for y,v in s["values"].items() if 1991<=int(y)<=closed}
    if not levels:return result
    end=max(levels)
    years=[]
    while levels.get(end-len(years)) is not None and 0<levels[end-len(years)]<=1e100:
        years.append(end-len(years))
    years.reverse()
    if len(years)<11:
        result["state"]="insufficient_history"
        return result
    growth={y:100*(levels[y]/levels[y-1]-1) for y in years[1:]}
    if any(not math.isfinite(v) or abs(v)>1e6 for v in growth.values()):
        result["state"]="invalid_growth"
        return result
    rows=[]
    for year in years[-5:]:
        train=[growth[y] for y in range(year-5,year)]
        rows.append(dict(year=year,actual=growth[year],zero=0.0,median5=median(train)))
    mae={k:sum(abs(r[k]-r["actual"]) for r in rows)/len(rows) for k in ("zero","median5")}
    result.update(state="calculated",code=INVESTMENT_CODE,unit="percentage_points",firstYear=years[0],lastYear=end,observations=len(years),rows=rows,mae=mae,latestGrowth=growth[end])
    return result

GDP_GROWTH_CODE="NY.GDP.MKTP.KD.ZG"
INVESTMENT_LINK_SCOPE="investment_gdp_paired_history_only"

def gdp_growth_observations(normalized,closed):
    """Accept only a single exact registered annual Russian GDP growth series."""
    rows=(normalized or {}).get("rows",[])
    found={};identity=set()
    for r in rows:
        if not isinstance(r,dict) or (r.get("dataset"),r.get("kind"),r.get("frequency"),r.get("territory"),r.get("series"))!=("wdi","fact","annual","Россия",GDP_GROWTH_CODE):continue
        y=r.get("period")
        if not isinstance(y,str) or len(y)!=4 or not y.isascii() or not y.isdecimal() or not 1991<=int(y)<=closed:continue
        value=finite_number(r.get("value"))
        if r.get("unit")!="% за год" or r.get("title")!="Реальный прирост ВВП" or not isinstance(r.get("source"),str) or not r["source"] or y in found or value is None or abs(value)>1e6:return {}
        identity.add(r["source"]);found[y]=value
    return found if len(identity)==1 else {}

def investment_gdp_link(supplement,gdp,closed):
    """Descriptive matched annual rates; no causal or planning coefficient."""
    result=dict(scope=INVESTMENT_LINK_SCOPE,state="unavailable",adopted=False,planningEligible=False)
    s=next((r for r in supplement["series"] if r["code"]==INVESTMENT_CODE and r["unit"]=="constant 2015 US$" and r["state"]=="candidate_new_series"),None)
    if s is None:return result
    levels={int(y):finite_number(v) for y,v in s["values"].items() if 1991<=int(y)<=closed}
    pairs=[]
    for y in sorted(levels):
        a,b=levels.get(y-1),levels[y]
        g=gdp.get(str(y))
        if a is None or b is None or not 0<a<=1e100 or not 0<b<=1e100 or type(g) not in (int,float) or not math.isfinite(g) or abs(g)>1e6:continue
        growth=100*(b/a-1)
        if not math.isfinite(growth) or abs(growth)>1e6:continue
        pairs.append(dict(year=y,investment=growth,gdp=g))
    if len(pairs)<10:
        result.update(state="insufficient_pairs",count=len(pairs));return result
    def stats(rows):
        n=len(rows)
        x=sum(r["investment"] for r in rows)/n
        y=sum(r["gdp"] for r in rows)/n
        xx=sum((r["investment"]-x)**2 for r in rows)
        yy=sum((r["gdp"]-y)**2 for r in rows)
        xy=sum((r["investment"]-x)*(r["gdp"]-y) for r in rows)
        return dict(count=n,correlation=max(-1.0,min(1.0,xy/math.sqrt(xx*yy))) if xx>0 and yy>0 else None)
    result.update(state="calculated",rows=pairs,full=stats(pairs),recent=stats(pairs[-10:]),firstYear=pairs[0]["year"],lastYear=pairs[-1]["year"])
    return result

def corporate_candidates(data,closed):
    if not data:return []
    rows=[r for r in data["rows"].values() if data["sources"][r["company"]]["status"]=="ok" and any(y<=closed for y in r["years"])]
    rows.sort(key=lambda r:(max(r["years"]),r["last_seen"],r["url"]),reverse=True)
    return [dict(title=r["title"],source=r["url"],company=r["company"],years=r["years"],dataset=CORP,kind="document_candidate")
            for r in rows[:3]]

def planning_observation_subset(data,codes):
    """Filter the verified archive once for all scenario research tasks.
    Preserve every matching row (including duplicates, malformed periods and
    values) so downstream identity, conflict and admission checks are unchanged.
    A missing archive remains None, distinct from an empty verified selection.
    """
    if data is None:return None
    codes=tuple(codes)
    return {"schema":data.get("schema"),"rows":[r for r in data["rows"] if isinstance(r,dict) and r.get("dataset")=="wdi" and r.get("kind")=="fact" and r.get("frequency")=="annual" and r.get("territory")=="Россия" and r.get("series") in codes]}

def contextual_findings(name,data,closed):
    """Report reference-only coverage and programme expenditures, never model coefficients."""
    if not data:return []
    if name==REGIONAL:
        import regional_manufacturing as R
        rows=[r for r in data["rows"] if r["group"]=="total" and r["level"]=="Регион" and r["year"]<=closed and finite_number(r["value"]) is not None]
        if not rows:return []
        year=max(r["year"] for r in rows)
        regions={r["region"] for r in rows if r["year"]==year}
        return [dict(code="regional-manufacturing-coverage",title="Регионы с числовыми данными об отгрузках обрабатывающих производств",unit="регионов",year=year,value=len(regions),observations=len(regions),source=R.PRIMARY,dataset=name,kind="reference_observation")]
    if name==PROGRAMMES:
        result=[]
        for code in ("social","health"):
            rows=[r for r in data["rows"] if isinstance(r,dict) and r.get("id")==code and r.get("scope")=="Отдельная госпрограмма, федеральный бюджет" and r.get("unit")=="млн руб." and type(r.get("year")) is int and 1991<=r["year"]<=closed]
            if not rows:continue
            year=max(r["year"] for r in rows)
            selected=[r for r in rows if r["year"]==year]
            if len(selected)!=1:continue
            r=selected[0];value=finite_number(r.get("actual"))
            source=r.get("actual_source")
            import re
            if value is None or value<0 or not isinstance(source,str) or not re.fullmatch(r"https://base\.garant\.ru/[0-9]+/",source) or not isinstance(r.get("title"),str) or not 1<=len(r["title"])<=200:continue
            result.append(dict(code="programme-"+code,title=r["title"]+" — фактические расходы, не оценка эффективности",unit="млн руб.",year=year,value=value,observations=1,source=source,dataset=name,kind="reference_observation"))
        return result
    return []

def execution_sources(key):
    return ([OBS,WDI] if key in CODES else [])+([CORP] if key in CORPORATE_TASKS else [])+([CONTEXT_TASKS[key]] if key in CONTEXT_TASKS else [])

def execute(public,manifest,queue):
    if queue["fingerprint"]!=manifest["data_fingerprint"]:raise ValueError("Mixed archives")
    closed=int(manifest["built"][:4])-1
    tasks=queue["tasks"]
    if len(tasks)>10 or len({t["id"] for t in tasks})!=len(tasks):raise ValueError("Invalid task registry")
    required=set()
    if any(t["id"] in CODES for t in tasks):required.update((OBS,WDI))
    if any(t["id"] in CORPORATE_TASKS for t in tasks):required.add(CORP)
    required.update(CONTEXT_TASKS[t["id"]] for t in tasks if t["id"] in CONTEXT_TASKS)
    datasets={name:read_verified(public,manifest,name) for name in sorted(required)}
    all_codes={code for t in tasks for code in CODES.get(t["id"],())}
    normalized=planning_observation_subset(datasets.get(OBS,(None,None))[1],all_codes|{GDP_GROWTH_CODE})
    rows=[]
    for t in tasks:
        key=t["id"];codes=CODES.get(key,())
        sources=execution_sources(key)
        findings=[]
        if codes:
            current=exact_observations(normalized,codes,closed)
            present={r["code"] for r in current}
            findings.extend(current)
            findings.extend(discovered_observations(datasets[WDI][1],[k for k in codes if k not in present],closed))
        if key in CORPORATE_TASKS:findings.extend(corporate_candidates(datasets[CORP][1],closed))
        if key in CONTEXT_TASKS:
            name=CONTEXT_TASKS[key]
            findings.extend(contextual_findings(name,datasets[name][1],closed))
        state="evidence_found" if findings else "not_configured" if not sources else "inputs_unavailable" if not any(datasets[n][0]["state"]=="verified" for n in sources) else "no_match"
        rows.append(dict(id=key,state=state,sources=sources,findings=findings,taskResolved=False))
    wd=datasets.get(WDI,(None,None))[1]
    acquisition=wd.get("planning_priority") if wd else None
    admission=observation_admission(normalized,wd,all_codes,closed)
    supplement=reference_supplement(normalized,wd,admission,[x[0] for x in datasets.values()],closed)
    return dict(schema=1,fingerprint=manifest["data_fingerprint"],closedYear=closed,mode="verified_catalogue_search",acquisition=acquisition,admission=admission,referenceSupplement=supplement,shadowValidation=shadow_validation(normalized,supplement,closed),investmentExperiment=investment_experiment(supplement,closed),investmentGDPLink=investment_gdp_link(supplement,gdp_growth_observations(normalized,closed),closed),
                sources=[x[0] for x in datasets.values()],rows=rows,
                counts={k:sum(r["state"]==k for r in rows) for k in ("evidence_found","not_configured","inputs_unavailable","no_match")},note=NOTE)

def validate(result,queue,manifest):
    if result["fingerprint"]!=queue["fingerprint"] or result["fingerprint"]!=manifest["data_fingerprint"] or result["closedYear"]!=int(manifest["built"][:4])-1 or result["schema"]!=1 or result["mode"]!="verified_catalogue_search" or result["note"]!=NOTE:
        raise ValueError("Invalid execution binding")
    if [r["id"] for r in result["rows"]]!=[t["id"] for t in queue["tasks"]]:
        raise ValueError("Invalid execution task list")
    sources={x["name"]:x for x in result["sources"]}
    if len(sources)!=len(result["sources"]) or set(sources)-set(LIMITS):
        raise ValueError("Invalid source list")
    for name,x in sources.items():
        if x["state"]=="verified":
            if x["sha256"]!=manifest["files"][name]["sha256"]:raise ValueError("Wrong source hash")
        elif x["state"]!="unavailable" or x["sha256"] is not None:raise ValueError("Invalid source state")
    admission=result.get("admission")
    expected_codes=sorted({code for t in queue["tasks"] for code in CODES.get(t["id"],())})
    if not isinstance(admission,dict) or admission.get("scope")!="reference_admission_screen_only" or admission.get("planningEligibleCount")!=0 or not isinstance(admission.get("rows"),list) or [r.get("code") for r in admission["rows"]]!=expected_codes:
        raise ValueError("Invalid admission screen")
    for row in admission["rows"]:
        if row.get("state") not in ADMISSION_STATES or row.get("planningEligible") is not False or any(type(row.get(k)) is not int or not 0<=row[k]<=110 for k in ("registeredYears","candidateYears","matchingYears","newYears","conflictingYears")):
            raise ValueError("Invalid admission row")
        if row["matchingYears"]+row["conflictingYears"]>min(row["registeredYears"],row["candidateYears"]) or row["matchingYears"]+row["conflictingYears"]+row["newYears"]>row["candidateYears"]:
            raise ValueError("Invalid admission counts")
        if row["state"] in ("candidate_extension","candidate_new_series","already_registered") and (row["conflictingYears"] or not row["candidateYears"] or row["matchingYears"]+row["newYears"]!=row["candidateYears"]):
            raise ValueError("Invalid candidate state")
        if row["state"] in ("candidate_extension","already_registered") and not row["matchingYears"]:
            raise ValueError("No verified overlapping observations")
        if row["state"]=="candidate_extension" and not row["newYears"] or row["state"]=="already_registered" and row["newYears"] or row["state"]=="candidate_new_series" and (row["registeredYears"] or row["matchingYears"]):
            raise ValueError("Inconsistent reference admission state")
        if row["state"]=="unverified_overlap" and (not row["registeredYears"] or not row["candidateYears"] or row["matchingYears"] or row["conflictingYears"] or row["newYears"]!=row["candidateYears"]):
            raise ValueError("Invalid overlap state")
    if admission.get("counts")!={k:sum(r["state"]==k for r in admission["rows"]) for k in ADMISSION_STATES}:
        raise ValueError("Invalid admission summary")
    supplement=result.get("referenceSupplement")
    hashes={name:x["sha256"] for name,x in sources.items() if name in (OBS,WDI) and x["state"]=="verified"}
    if not isinstance(supplement,dict) or supplement.get("scope")!="reference_supplement_only" or supplement.get("sourceHashes")!=hashes or supplement.get("planningEligibleCount")!=0 or not isinstance(supplement.get("series"),list) or supplement.get("seriesCount")!=len(supplement["series"]):
        raise ValueError("Invalid reference supplement")
    eligible={r["code"]:r for r in admission["rows"] if r["state"] in ("candidate_extension","candidate_new_series")}
    seen=set();n=0
    for r in supplement["series"]:
        code=r.get("code");screen=eligible.get(code)
        if set(hashes)!={OBS,WDI} or code in seen or not screen or r.get("state")!=screen["state"] or r.get("planningEligible") is not False or (r.get("territory"),r.get("frequency"),r.get("kind"))!=("Россия","annual","fact") or not all(isinstance(r.get(k),str) and r[k].strip() for k in ("title","unit","definition","success")) or r.get("source")!="https://api.worldbank.org/v2/country/RUS/indicator/"+code+"?format=json&per_page=200":
            raise ValueError("Invalid supplemental series")
        if "unitOrigin" in r:
            origin=r["unitOrigin"]
            if origin not in ("provider_field","provider_title_and_definition") or origin=="provider_title_and_definition" and reference_unit(code,{**r,"unit":""})!=(r["unit"],origin):
                raise ValueError("Invalid reference unit provenance")
        values=r.get("values")
        if not isinstance(values,dict) or not values or len(values)!=screen["newYears"] or any(not isinstance(y,str) or len(y)!=4 or not y.isascii() or not y.isdecimal() or not 1991<=int(y)<=result["closedYear"] or not isinstance(v,str) or len(v)>80 or finite_number(v) is None for y,v in values.items()):
            raise ValueError("Invalid supplemental observations")
        seen.add(code);n+=len(values)
    if supplement.get("observationCount")!=n:raise ValueError("Invalid supplement count")
    shadow=result.get("shadowValidation")
    if shadow is not None:
        if not isinstance(shadow,dict) or shadow.get("scope")!=SHADOW_SCOPE or shadow.get("planningEligibleCount")!=0 or not isinstance(shadow.get("series"),list) or len(shadow["series"])>len(supplement["series"]):
            raise ValueError("Invalid shadow evaluation")
        extensions={r["code"]:r for r in supplement["series"] if r["state"]=="candidate_extension"}
        codes=set()
        for trial in shadow["series"]:
            code=trial.get("code")
            source=extensions.get(code)
            origin=trial.get("origin")
            rows=trial.get("rows")
            if not source or code in codes or trial.get("planningEligible") is not False or trial.get("unit")!=source["unit"] or type(origin) is not int or not 1995<=origin<result["closedYear"] or not isinstance(rows,list) or not 1<=len(rows)<=SHADOW_MAX_YEARS:
                raise ValueError("Invalid shadow trial")
            codes.add(code)
            count=trial.get("trainCount")
            first,last=trial.get("first"),trial.get("lastInitial")
            if type(count) is not int or not SHADOW_MIN_TRAIN<=count<=origin-1990 or any(type(v) not in (int,float) or not math.isfinite(v) for v in (first,last)):
                raise ValueError("Invalid shadow training summary")
            for i,row in enumerate(rows,1):
                year=origin+i
                if row.get("year")!=year or year>result["closedYear"] or str(year) not in source["values"] or any(type(row.get(k)) not in (int,float) or not math.isfinite(row[k]) or abs(row[k])>1e100 for k in ("actual","last","drift")) or row["actual"]!=finite_number(source["values"][str(year)]) or i>1 and row["last"]!=rows[i-2]["actual"]:
                    raise ValueError("Invalid shadow observation")
                if row["last"]!=last or row["drift"]!=last+(last-first)/(count+i-2):
                    raise ValueError("Invalid shadow forecast")
                last=row["actual"]
            if trial.get("mae")!=shadow_metrics(rows):raise ValueError("Invalid shadow score")
            if "methodScreen" in trial and trial["methodScreen"]!=shadow_method_screen(rows):raise ValueError("Invalid shadow method screen")
        coverage=shadow.get("coverage")
        if coverage is not None:
            if not isinstance(coverage,list) or [r.get("code") for r in coverage]!=[r["code"] for r in supplement["series"]]:
                raise ValueError("Invalid shadow coverage")
            by={r["code"]:r for r in shadow["series"]}
            for entry,source in zip(coverage,supplement["series"]):
                code=entry["code"];state=entry.get("state");tested=entry.get("tested")
                if type(tested) is not int or state not in ("new_series","inputs_unavailable","missing_history","short_history","no_forward_window","numeric_limit","evaluated") or (state=="new_series")!=(source["state"]=="candidate_new_series") or (state=="evaluated")!=(code in by) or tested!=(len(by[code]["rows"]) if code in by else 0):
                    raise ValueError("Invalid shadow coverage state")
    if "investmentExperiment" in result and result["investmentExperiment"]!=investment_experiment(supplement,result["closedYear"]):
        raise ValueError("Invalid investment experiment")
    link=result.get("investmentGDPLink")
    if link is not None:
        if not isinstance(link,dict) or link.get("scope")!=INVESTMENT_LINK_SCOPE or link.get("adopted") is not False or link.get("planningEligible") is not False or link.get("state") not in ("unavailable","insufficient_pairs","calculated"):
            raise ValueError("Invalid investment GDP link")
        if link["state"]=="calculated":
            rows=link.get("rows")
            if sources.get(OBS,{}).get("state")!="verified" or not isinstance(rows,list) or not 10<=len(rows)<=110 or any(type(r.get("year")) is not int or not 1992<=r["year"]<=result["closedYear"] or type(r.get("gdp")) not in (int,float) or not math.isfinite(r["gdp"]) or abs(r["gdp"])>1e6 for r in rows):
                raise ValueError("Invalid paired observations")
            if link!=investment_gdp_link(supplement,{str(r["year"]):r["gdp"] for r in rows},result["closedYear"]):raise ValueError("Invalid investment GDP calculation")
        elif link["state"]=="insufficient_pairs" and (type(link.get("count")) is not int or not 0<=link["count"]<10):raise ValueError("Invalid pair count")
    acquisition=result.get("acquisition")
    if acquisition is not None:
        # The discovery ledger also contains approved sector-reference requests,
        # not just the codes for current scenario tasks. Use its exact policy.
        from economic_ai_discovery import planning_codes, MAX_BATCH
        if sources.get(WDI,{}).get("state")!="verified" or not isinstance(acquisition,dict) or set(acquisition)!={"requested","attempted","populated"} or any(not isinstance(v,list) or list(planning_codes(v))!=v for v in acquisition.values()) or not set(acquisition["populated"])<=set(acquisition["attempted"])<=set(acquisition["requested"]) or len(acquisition["attempted"])>MAX_BATCH:
            raise ValueError("Invalid acquisition report")
    for r in result["rows"]:
        expected=execution_sources(r["id"])
        if r["sources"]!=expected or any(x not in sources for x in expected) or r["taskResolved"] is not False or len(r["findings"])>7:
            raise ValueError("Invalid execution result")
        state="evidence_found" if r["findings"] else "not_configured" if not expected else "inputs_unavailable" if not any(sources[x]["state"]=="verified" for x in expected) else "no_match"
        if r["state"]!=state:raise ValueError("Invalid execution state")
        for f in r["findings"]:
            if f["dataset"] not in expected or sources[f["dataset"]]["state"]!="verified":raise ValueError("Unverified finding")
            if f["kind"]=="reference_observation":
                if not 1991<=f["year"]<=result["closedYear"] or finite_number(f["value"]) is None:raise ValueError("Invalid observation")
                if f["dataset"]==REGIONAL and r["id"]=="scenario-regional":
                    import regional_manufacturing as R
                    if f["code"]!="regional-manufacturing-coverage" or f["unit"]!="регионов" or f["source"]!=R.PRIMARY or type(f["value"]) is not int or not 1<=f["value"]<=200 or f["observations"]!=f["value"]:raise ValueError("Invalid regional coverage")
                elif f["dataset"]==PROGRAMMES and r["id"]=="scenario-programmes":
                    import re
                    if f["code"] not in ("programme-social","programme-health") or f["unit"]!="млн руб." or f["value"]<0 or f["observations"]!=1 or not re.fullmatch(r"https://base\.garant\.ru/[0-9]+/",f["source"]):raise ValueError("Invalid programme reference")
                elif f["dataset"] not in (OBS,WDI) or f["code"] not in CODES.get(r["id"],()):raise ValueError("Invalid observation identity")
            elif f["kind"]!="document_candidate" or f["dataset"]!=CORP or r["id"] not in CORPORATE_TASKS:raise ValueError("Invalid candidate")
    if result["counts"]!={k:sum(r["state"]==k for r in result["rows"]) for k in ("evidence_found","not_configured","inputs_unavailable","no_match")}:
        raise ValueError("Invalid execution counts")
    return True


def release_preflight(public):
    """Check all configured research routes on the newly built archive.
    This is not a scenario receipt and must never be published or adopted.
    The later browser replay remains mandatory.
    """
    import provenance
    manifest=json.loads((Path(public)/"data-manifest.json").read_text(encoding="utf-8"))
    if manifest.get("schema")!=provenance.SCHEMA or provenance.fingerprint(manifest["files"])!=manifest["data_fingerprint"]:
        raise ValueError("Invalid preflight manifest")
    tasks=sorted(set(CODES)|set(CONTEXT_TASKS)|CORPORATE_TASKS)
    queue={"fingerprint":manifest["data_fingerprint"],"tasks":[{"id":key} for key in tasks]}
    report=execute(public,manifest,queue)
    validate(report,queue,manifest)
    # Discovery and normalized observations are required build products.
    if any(not any(s["name"]==name and s["state"]=="verified" for s in report["sources"]) for name in (WDI,OBS)):
        raise ValueError("Required research archive input unavailable")
    return {"routes":len(tasks),"counts":report["counts"],"acquisition":report["acquisition"]}

if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser(description="Research archive release preflight")
    parser.add_argument("--preflight",type=Path,required=True)
    args=parser.parse_args()
    print("Research release preflight:",json.dumps(release_preflight(args.preflight),ensure_ascii=False))
