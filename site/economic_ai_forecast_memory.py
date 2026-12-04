"""Prospective forecast scorecard. Freeze the first forecast before target period.
Compare only identical series/source/unit; never tune models using this ledger.
"""
import json,math,re
from datetime import datetime, timezone
from collections import defaultdict
from copy import deepcopy
import provenance
FILE="economic-ai-forecast-memory.json"
LIMIT=4000
NOTE="Журнал прогнозов, зафиксированных до начала целевого периода. Оценка по первой доступной редакции в архиве сайта; последующие пересмотры показаны отдельно. Не ретроспективный backtest и не автоматическое дообучение нейросети."

def finite(x):return type(x) in (float,int) and math.isfinite(x)
def read(p):return json.loads(p.read_text(encoding="utf-8"))
def period_ok(p):return isinstance(p,str) and bool(re.fullmatch(r"\d{4}(?:-(?:0[1-9]|1[0-2]))?",p))
def clock(s):
    if not isinstance(s,str):raise ValueError("Invalid timestamp")
    d=datetime.fromisoformat(s)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d.astimezone(timezone.utc)
def time_ok(s):
    try:clock(s);return True
    except (ValueError,TypeError,OverflowError):return False
def before(stamp,p):
    if not period_ok(p):return False
    # Compare against UTC calendar period boundaries, not timestamp spelling.
    return clock(stamp).date().isoformat()[:len(p)]<p
def identity(r):return (r["code"],r["source"],r["unit"],r["origin"],r["target"],r["horizon"])
def empty():return {"schema":1,"note":NOTE,"built":None,"rows":[],"dropped":0,"summary":[]}
def validate(d):
    if d["schema"]!=1 or d["note"]!=NOTE or len(d["rows"])>LIMIT or type(d["dropped"]) is not int or d["dropped"]<0:raise ValueError("Invalid forecast ledger")
    if len({identity(r) for r in d["rows"]})!=len(d["rows"]):raise ValueError("Duplicate forecast")
    for r in d["rows"]:
        if not time_ok(r["issued"]) or not before(r["issued"],r["target"]) or not period_ok(r["origin"]) or len(r["origin"])!=len(r["target"]) or r["origin"]>=r["target"] or not all(finite(r[k]) for k in ("point","low","high","naive")) or not r["low"]<=r["point"]<=r["high"] or type(r["horizon"]) is not int or r["horizon"]<1:raise ValueError("Invalid frozen forecast")
        if r["first_actual"] is None:
            if r["first_seen"] is not None:raise ValueError("Missing first fact")
        elif not finite(r["first_actual"]) or not time_ok(r["first_seen"]) or clock(r["first_seen"])<clock(r["issued"]) or before(r["first_seen"],r["target"]):raise ValueError("Invalid first fact")
        if r["latest_actual"] is not None and (r["first_actual"] is None or not finite(r["latest_actual"])):raise ValueError("Invalid revised fact")
    return len(d["rows"])
def summarize(rows):
    groups=defaultdict(list)
    for r in rows:
        if r["first_actual"] is not None:groups[(r["code"],r["source"],r["unit"],r["horizon"])].append(r)
    result=[]
    for (code,source,unit,h),xs in sorted(groups.items()):
        n=len(xs);errors=[abs(r["point"]-r["first_actual"]) for r in xs];baseline=[abs(r["naive"]-r["first_actual"]) for r in xs]
        mae=sum(errors)/n;naive=sum(baseline)/n
        # Use the same paired targets for both vintages. Missing latest facts
        # are not zero and must not alter the frozen first-vintage score.
        paired=[r for r in xs if r["latest_actual"] is not None]
        revision=None
        if paired:
            count=len(paired)
            first=sum(abs(r["point"]-r["first_actual"]) for r in paired)/count
            latest=sum(abs(r["point"]-r["latest_actual"]) for r in paired)/count
            revision=dict(n=count,revised=sum(r["first_actual"]!=r["latest_actual"] for r in paired),
                          first_mae=first,latest_mae=latest,mae_change=latest-first,
                          mean_absolute_revision=sum(abs(r["latest_actual"]-r["first_actual"]) for r in paired)/count)
        result.append(dict(code=code,source=source,unit=unit,horizon=h,n=n,mae=mae,naive_mae=naive,better_than_naive=mae<naive,range_hits=sum(r["low"]<=r["first_actual"]<=r["high"] for r in xs),status="small_sample" if n<10 else "diagnostic",revision=revision))
    return result
def check_build_time(d,stamp):
    now=clock(stamp)
    if d["built"] is not None and now<clock(d["built"]):raise ValueError("Forecast build time moved backwards")
    if any(clock(r["issued"])>now or r["first_seen"] is not None and clock(r["first_seen"])>now for r in d["rows"]):raise ValueError("Forecast history is newer than build")
def advance(d,current,stamp,record_new=True):
    validate(d)
    check_build_time(d,stamp)
    known={};new=[]
    for s in current["series"]:
        key=(s["code"],s["source"],s["unit"])
        if key in known:raise ValueError("Duplicate series")
        hist={v["period"]:v["value"] for v in s["history"] if period_ok(v["period"]) and finite(v["value"])}
        if len(hist)!=sum(period_ok(v["period"]) and finite(v["value"]) for v in s["history"]):raise ValueError("Duplicate observation")
        known[key]=hist
        if not record_new:continue
        for f in s["results"]:
            if not before(stamp,f["target"]) or f["origin"] not in hist or f["target"] in hist or not all(finite(f[k]) for k in ("point","low","high")):continue
            new.append(dict(code=s["code"],title=s["title"],source=s["source"],unit=s["unit"],origin=f["origin"],target=f["target"],horizon=f["horizon"],method=f["selected"],point=f["point"],low=f["low"],high=f["high"],naive=hist[f["origin"]],issued=stamp,first_actual=None,first_seen=None,latest_actual=None))
    # Stage changes so an invalid new forecast cannot alter recorded facts.
    original=d
    d=deepcopy(d)
    rows=d["rows"];ident={identity(r) for r in rows}
    for r in rows:
        actual=known.get((r["code"],r["source"],r["unit"]),{}).get(r["target"])
        r["latest_actual"]=actual if not before(stamp,r["target"]) else None
        if r["first_actual"] is None and actual is not None and not before(stamp,r["target"]):
            r["first_actual"]=actual;r["first_seen"]=stamp
    for r in new:
        if identity(r) not in ident:rows.append(r);ident.add(identity(r))
    # Preserve pending predictions first; old evaluated rows remain in Git.
    rows.sort(key=lambda r:(r["first_actual"] is None,clock(r["issued"]),identity(r)),reverse=True)
    d["dropped"]+=max(0,len(rows)-LIMIT);d["rows"]=rows[:LIMIT];d["summary"]=summarize(d["rows"]);d["built"]=stamp
    validate(d)
    original.update(d)
    return original
def publish(out,previous,stamp,refresh):
    d=empty()
    path=previous/FILE
    if path.exists():
        manifest=read(previous/"data-manifest.json")
        if provenance.file_info(path)!=manifest["files"].get(FILE):raise ValueError("Forecast memory checksum mismatch")
        d=read(path)
    validate(d)
    if d["summary"]!=summarize(d["rows"]):raise ValueError("Forecast memory summary does not match archived observations")
    # Offline builds do not create or score historical forecasts as if published.
    if refresh:d=advance(d,read(out/"forecast.json"),stamp)
    else:
        check_build_time(d,stamp)
        d["built"]=stamp
    validate(d)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    return d
