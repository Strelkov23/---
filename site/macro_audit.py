"""Independent Python reproduction of the published paired-year WDI diagnostic.
Checks observation, change, rolling MAD and signal state, not economic causality.
"""
import math
from statistics import median

RULES={
 "manufacturing":("NV.IND.MANF.KD.ZG","NY.GDP.MKTP.KD.ZG","diff"),
 "trade":("NE.EXP.GNFS.ZS","NE.IMP.GNFS.ZS","diff"),
 "saving":("NY.GNS.ICTR.ZS","NE.GDI.TOTL.ZS","diff"),
 "industry-services":("NV.IND.TOTL.KD.ZG","NV.SRV.TOTL.KD.ZG","diff"),
 "investment-growth":("NE.GDI.FTOT.KD.ZG","NY.GDP.MKTP.KD.ZG","diff"),
 "manufacturing-share":("NV.IND.MANF.ZS","NV.IND.TOTL.ZS","ratio100"),
 "productivity-ind":("NV.IND.EMPL.KD","NV.SRV.EMPL.KD","ratio"),
 "productivity-agr":("NV.AGR.EMPL.KD","NV.SRV.EMPL.KD","ratio"),
 "employment-youth":("SL.UEM.1524.ZS","SL.UEM.TOTL.ZS","diff"),
 "age-dependency":("SP.POP.65UP.TO.ZS","SP.POP.1564.TO.ZS","ratio100"),
 "price-gap":("FP.CPI.TOTL.ZG","NY.GDP.DEFL.KD.ZG","diff"),
 "export-cover":("NE.EXP.GNFS.ZS","NE.IMP.GNFS.ZS","ratio100"),
 "fixed-savings":("NE.GDI.FTOT.ZS","NY.GNS.ICTR.ZS","ratio100"),
}
FORMULAS={"diff":"A − B","ratio":"A / B","ratio100":"A / B × 100"}
def finite(x):return type(x) in (float,int) and math.isfinite(x)
def equal(a,b):
    if a is None or b is None:return a is None and b is None
    if not finite(a) or not finite(b):return False
    return abs(a-b)<=1e-8*max(1,abs(a),abs(b))
def robustness(changes,y):
    eligible=signals=0
    if y is not None and y in changes:
        for window in (5,10,15):
            h=[changes[k] for k in range(y-window,y) if k in changes]
            if len(h)<5:continue
            center=median(h);mad=median(abs(t-center) for t in h)
            if mad<=0:continue
            scale=1.4826*mad
            if scale<=0:continue
            q=(changes[y]-center)/scale
            if not finite(q):continue
            eligible+=3
            signals+=sum(abs(q)>=threshold for threshold in (2.5,3.5,4.5))
    return dict(eligible=eligible,signals=signals,classification="incomplete" if eligible!=9 else "stable_signal" if signals==9 else "no_signal" if not signals else "sensitive")
def reproduce(data,rule,closed):
    a,b,op=rule
    left=data.get(a,{}).get("values",{});right=data.get(b,{}).get("values",{})
    rows={}
    for y in range(1991,closed+1):
        x,z=left.get(str(y)),right.get(str(y))
        if not finite(x) or not finite(z):continue
        if op!="diff" and (z<=0 or x<0):continue
        v=x-z if op=="diff" else x/z*(100 if op=="ratio100" else 1)
        if finite(v):rows[y]=(x,z,v)
    if not rows:return dict(count=0,year=None,value=None,a=None,b=None,change=None,score=None,history_count=0,age=None,status="missing",robustness=robustness({},None))
    y=max(rows);x,z,v=rows[y]
    changes={k:r[2]-rows[k-1][2] for k,r in rows.items() if k-1 in rows and finite(r[2]-rows[k-1][2])}
    h=[changes[k] for k in range(y-10,y) if k in changes]
    center=median(h) if h else None
    mad=median(abs(t-center) for t in h) if h else None
    change=changes.get(y);score=None
    if change is not None and len(h)>=5 and mad is not None and mad>0:
        q=(change-center)/(1.4826*mad)
        if finite(q):score=q
    status="missing" if change is None else "short" if len(h)<5 else "constant" if mad==0 else "unavailable" if score is None else "signal" if abs(score)>=3.5 else "ordinary"
    return dict(count=len(rows),year=y,a=x,b=z,value=v,change=change,score=score,history_count=len(h),age=closed-y,status=status,baseline_median=center,baseline_mad=mad,robustness=robustness(changes,y))
def audit(report,data,catalog):
    if report.get("schema")!=1 or report.get("window")!=10 or report.get("threshold")!=3.5 or report.get("min_history")!=5:raise ValueError("Invalid macro method")
    closed=report["closed_year"]
    if type(closed)!=int or not 1991<=closed<=2100 or int(report["built"][:4])-1!=closed:raise ValueError("Invalid macro period")
    rows={r["id"]:r for r in report["rows"]}
    if len(rows)!=len(report["rows"]) or set(rows)!=set(RULES):raise ValueError("Invalid macro coverage")
    result=[]
    for ident,rule in RULES.items():
        r=rows[ident];x=reproduce(data,rule,closed);a,b,op=rule
        checks=[("codes",r["codes"]==[a,b]),("formula",r["formula"]==FORMULAS[op]),("sources",r["sources"]==[catalog.get(a,{}).get("source") or None,catalog.get(b,{}).get("source") or None])]
        for k,v in x.items():
            if k=="robustness" and "robustness" not in r:continue # legacy report
            same=r.get(k)==v if k in ("status","robustness") else equal(r.get(k),v)
            checks.append((k,same))
        result.append(dict(domain="macro",id=ident,title=r["title"],state="reproduced" if all(v for _,v in checks) else "mismatch",checks=[dict(id=k,match=bool(v)) for k,v in checks]))
    return result
