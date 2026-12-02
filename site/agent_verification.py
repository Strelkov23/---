"""Independent arithmetic checks against published inputs; not source authentication."""
import json,math
from statistics import median,mean
import provenance
NOTE="Независимая перепроверка арифметики по тем же опубликованным данным. Совпадение не подтверждает достоверность первичных источников, причинность или качество прогноза вне выборки."
def close(a,b):
    return type(a) in (float,int) and type(b) in (float,int) and math.isfinite(a) and math.isfinite(b) and abs(a-b)<=1e-8*max(1,abs(a),abs(b))
def check_sector(report,b,p):
    names=b["names"];n=len(names)
    if report["names"]!=names or p["names"]!=names or p["output"]!=b["output"] or len(report["rows"])!=n:raise ValueError("group alignment")
    rows=[]
    for j,r in enumerate(report["rows"]):
        q=[b["flows"][i][j]/b["output"][j] for i in range(n)]
        two=[sum(b["flows"][i][k]/b["output"][k]*q[k] for k in range(n)) for i in range(n)]
        checks=[("group",r["group"]==j and r["name"]==names[j]),("output",close(r["output_million"],b["output"][j])),("first",close(sum(q),r["domestic_first"])),("second",close(sum(two),r["domestic_second"])),("direct_import",close(p["imported"][j],r["import_direct"])),("upstream_import",close(sum(a*v for a,v in zip(p["imported"],q)),r["import_via_first_round"]))]
        supply={a["group"]:a["coefficient"] for a in r["suppliers"]}
        checks.append(("supplier_vector",len(supply)==len(r["suppliers"]) and set(supply)=={i for i,v in enumerate(q) if v>0} and all(close(v,q[i]) for i,v in supply.items())))
        paths={a["group"]:a for a in r["upstream"]}
        checks.append(("second_vector",len(paths)==len(r["upstream"]) and set(paths)=={i for i,v in enumerate(two) if v>0} and all(close(a["second_round"],two[i]) for i,a in paths.items())))
        rows.append(item("sector",str(j),names[j],checks))
    return rows
def item(domain,ident,title,checks):
    return dict(domain=domain,id=ident,title=title,state="reproduced" if all(v for _,v in checks) else "mismatch",checks=[dict(id=k,match=bool(v)) for k,v in checks])
def check_signals(report,catalog,datasets):
    index={r["id"]:r for r in catalog}
    rows=[]
    for r in report["rows"]:
        c=index[r["id"]];group=c["group"];s=datasets[group][c["code"]]["values"]
        values=s if group=="wdi" else {str(x.get("period") or x.get("date")):x.get("value") for x in s}
        def delta(year):
            prev=str(int(year[:4])-1)+year[4:]
            a,b=values.get(year),values.get(prev)
            return a-b if type(a) in (int,float) and type(b) in (int,float) else None
        period=r["period"];hist=[delta(str(int(period[:4])-k)+period[4:]) for k in range(1,9)];hist=[v for v in hist if v is not None]
        if len(hist)<5:rows.append(item("signal",r["id"],r["title"],[("history",False)]));continue
        center=median(hist);mad=median(abs(x-center) for x in hist);change=delta(period)
        score=.67448975*(change-center)/mad if mad>0 and change is not None else None
        checks=[("definition",all(c[k]==r[k] for k in ("title","unit","frequency","source","group"))),("period",r["comparison"]==str(int(period[:4])-1)+period[4:]),("change",close(change,r["change"])),("history",len(hist)==r["history_n"]),("median",close(center,r["median"])),("mad",close(mad,r["mad"])),("score",close(score,r["score"]))]
        rows.append(item("signal",r["id"],r["title"],checks))
    return rows
def check_forecasts(data,compare):
    rows=[]
    multi=data["multivariate"];source=compare.get(multi["target"],{}).get("values",{})
    history={r["year"]:r["values"][0] for r in multi["history"]}
    source_ok=all(close(v,source.get(str(y))) for y,v in history.items())
    for r in data["multivariate"]["results"]:
        a,b=r["folds"],r["baseline_folds"]
        checks=[("same_dates",len(a)==len(b)==5 and all((x["origin"],x["target"],x["actual"])==(y["origin"],y["target"],y["actual"]) for x,y in zip(a,b))),("cutoff",all(x["training_target_end"]<=x["origin"]<x["target"] for x in a)),("source_observations",source_ok and all(close(x["actual"],history.get(x["target"])) for x in a)),("naive_prediction",all(close(x["prediction"],history.get(x["origin"])) for x in b))]
        for name,folds,stats in (("model",a,r["holdout"]),("baseline",b,r["baseline"])):
            if not folds:checks.append((name+"_sample",False));continue
            errors=[x["prediction"]-x["actual"] for x in folds]
            checks.extend([(name+"_errors",all(close(e,x["error"]) for e,x in zip(errors,folds))),(name+"_mae",close(mean(abs(e) for e in errors),stats["mae"])),(name+"_rmse",close(math.sqrt(mean(e*e for e in errors)),stats["rmse"])),(name+"_bias",close(mean(errors),stats["bias"]))])
        rows.append(item("forecast",str(r["horizon"]),"Рост ВВП: горизонт "+str(r["horizon"]),checks))
    return rows
def publish(out,stamp):
    files={}
    def read(name):
        raw=(out/name).read_bytes();files[name]=provenance.sha(raw);return json.loads(raw)
    agents=read("economic-ai-agents.json")
    rows=[];domains=[]
    def audit(domain,fn):
        try:
            part=fn();rows.extend(part)
            domains.append(dict(domain=domain,state="checked" if part else "no_cases",count=len(part)))
        except (KeyError,ValueError,TypeError,IndexError,ZeroDivisionError,ArithmeticError,OSError) as exc:
            domains.append(dict(domain=domain,state="unavailable",count=0,reason=type(exc).__name__))
    def sectors():
        b,p=read("sectors.json"),read("price-data.json");r=agents["sector_dossiers"]
        part=check_sector(r,b,p)
        part.append(item("sector","sources","Хеши источников баланса",[(k,r["hashes"].get(k)==files[k]) for k in ("sectors.json","price-data.json")]))
        return part
    def signals():
        c=read("data-registry.json")["rows"];datasets={"wdi":read("compare.json"),"national":read("national.json"),"industry":{r["id"]:r for r in read("industrial.json")["series"]}}
        r=agents["statistical_dossiers"];part=check_signals(r,c,datasets)
        for source in r["rows"]:
            part.append(item("signal_source",source["id"],source["title"],[("sha256",source["source_sha256"]==files.get(source["source_file"]))]))
        return part
    audit("sector",sectors);audit("signal",signals);audit("forecast",lambda:check_forecasts(read("forecast.json"),read("compare.json")))
    import macro_audit
    audit("macro",lambda:macro_audit.audit(read("economic-ai-diagnostics.json"),read("compare.json"),read("catalog.json")))
    result=dict(schema=1,built=stamp,note=NOTE,files=files,domains=domains,rows=rows,counts={k:sum(r["state"]==k for r in rows) for k in ("reproduced","mismatch")})
    (out/"agent-verification.json").write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return result
