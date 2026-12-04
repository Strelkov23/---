"""Bounded discovery of previously unregistered Russian WDI time series.
Uses the existing approved transport and parser; no arbitrary crawling.
"""
import json,re,math
from datetime import datetime,timedelta
from pathlib import Path
import provenance,series,wdi_metadata

FILE="economic-ai-discovery.json"
INITIAL_LIMIT=150
GENERAL_LIMIT=200
EXPANSION_STEP=10
EXPANSION_BACKLOG=16
PLANNING_SLOTS=16
MAX_SERIES=GENERAL_LIMIT+PLANNING_SLOTS
PRIORITY_BATCH=2
BATCH=6
MAX_BATCH=8
RETRY_BATCH=2
REFRESH_DAYS=30
PRIORITY_REFRESH_DAYS=7
PRIORITY_CATALOG_DAYS=2
PREFIXES=("NV.","NY.","NE.","BX.","BM.","BN.","FS.","FM.","FP.","SL.","SP.","EG.","AG.","GB.","IT.","IS.","IC.","GC.","DT.","TX.","TM.")
NOTE="Пилот расширения WDI: оригинальные названия и единицы поставщика; при пустой единице см. название и методику. Годовые наблюдения России, не независимая оценка всей экономики. Не заменяет основной каталог."
def dt(s):return datetime.fromisoformat(s)
def due(last,stamp,days):return not last or dt(stamp)-dt(last)>=timedelta(days=days)
def code_ok(code):return isinstance(code,str) and bool(re.fullmatch(r"[A-Z0-9][A-Z0-9_.-]{1,79}",code)) and code.startswith(PREFIXES)
def discover(excluded,request=None):
    if request is None:request=wdi_metadata.fetch
    found={};expected=None;total=None;received=0;seen=set()
    for page in range(1,11):
        raw=request(page)
        if not isinstance(raw,list) or len(raw)!=2 or not isinstance(raw[0],dict) or not isinstance(raw[1],list):raise ValueError("Invalid metadata response")
        h,rows=raw;pages=int(h["pages"]);size=int(h["total"])
        if int(h["page"])!=page or not 1<=pages<=10 or (expected is not None and (expected!=pages or total!=size)):raise ValueError("Invalid pagination")
        expected,total=pages,size;received+=len(rows)
        for r in rows:
            code=r.get("id")
            if not isinstance(code,str) or not code or code in seen:raise ValueError("Duplicate or invalid metadata code")
            seen.add(code)
            if code in excluded or not code_ok(code) or str(r.get("source",{}).get("id"))!="2":continue
            fields={k:r.get(k) or "" for k in ("name","unit","sourceNote","sourceOrganization")}
            if any(not isinstance(v,str) for v in fields.values()) or not fields["name"].strip() or not fields["sourceNote"].strip():continue
            found[code]={"title":fields["name"][:500],"unit":fields["unit"][:100],"definition":fields["sourceNote"][:3000],"organization":fields["sourceOrganization"][:500]}
        if page==pages:break
    if received!=total or not found:raise ValueError("Incomplete or empty discovery catalogue")
    return found
def values_from_payload(raw,code,stamp):
    values,updated=series.parse_response(raw,code)
    clean={y:v for y,v in values.items() if 1991<=int(y)<=int(stamp[:4]) and v is not None}
    return clean,str(updated or "")
def blank():
    return {"schema":1,"note":NOTE,"built":None,"catalog_checked":None,"catalog_success":None,"catalog_status":"waiting","rows":{}}
def validate(data):
    if data["schema"]!=1 or data["note"]!=NOTE or not isinstance(data["rows"],dict) or len(data["rows"])>MAX_SERIES:raise ValueError("Invalid discovery ledger")
    if data["catalog_status"] not in ("waiting","ok","error"):raise ValueError("Invalid catalogue state")
    for code,r in data["rows"].items():
        if not code_ok(code) or r["url"]!=series.api(code) or r["status"] not in ("waiting","ok","empty","error","metadata_missing"):raise ValueError("Invalid series identity")
        if not r["title"] or not r["definition"] or not isinstance(r["values"],dict):raise ValueError("Incomplete metadata")
        if any(not re.fullmatch(r"\d{4}",y) or not 1991<=int(y)<=2100 or type(v) not in (int,float) or not math.isfinite(v) for y,v in r["values"].items()):raise ValueError("Invalid observation")
        if r["values"] and not r["success"]:raise ValueError("Unverified cache")
        if r["status"]=="ok" and not r["values"]:raise ValueError("Empty successful row")
        for field in ("checked","success"):
            if r[field] and dt(r[field]).tzinfo is None:raise ValueError("Timezone missing")
    if "planning_priority" in data:
        p=data["planning_priority"]
        if set(p)!={"requested","attempted","populated"} or any(not isinstance(p[k],list) or list(planning_codes(p[k]))!=p[k] for k in p) or not set(p["populated"])<=set(p["attempted"])<=set(p["requested"]) or len(p["attempted"])>MAX_BATCH or any(code not in data["rows"] or data["rows"][code]["status"]!="ok" or not data["rows"][code]["values"] for code in p["populated"]):raise ValueError("Invalid planning acquisition ledger")
    return {"discovery_candidates":len(data["rows"]),"discovery_populated":sum(bool(r["values"]) for r in data["rows"].values()),"discovery_observations":sum(len(r["values"]) for r in data["rows"].values())}
def planning_codes(codes):
    from development_research_execution import CODES
    from sector_acquisition import REFERENCE_ALLOWLIST
    allowed={code for group in CODES.values() for code in group}|REFERENCE_ALLOWLIST
    return tuple(dict.fromkeys(code for code in codes if isinstance(code,str) and code in allowed))[:PLANNING_SLOTS]

def combine_priorities(*groups):
    # Round-robin research sources within the existing exact-code allowlist.
    return planning_codes(g[i] for i in range(max(map(len,groups),default=0)) for g in groups if i<len(g))

def research_feedback_priorities(queue,execution_result,excluded):
    """Prioritize unresolved evidence gaps in validated scenario receipts.
    Finding an observation is not equivalent to finding a usable time series.
    This is only a scheduling hint; admission, source identity and cooldown
    remain unchanged. Never request codes outside the planning allowlist.
    """
    from development_research_execution import CODES
    by={r["id"]:r for r in execution_result["rows"]}
    screens={r["code"]:r["state"] for r in execution_result["admission"]["rows"]}
    closed=execution_result["closedYear"]
    urgent=[];recheck=[]
    for task in queue["tasks"]:
        if task["state"] not in ("needs_data","review_constraint"):continue
        found={f["code"]:f for f in by[task["id"]]["findings"] if f["kind"]=="reference_observation"}
        for code in CODES.get(task["id"],()):
            if code in excluded:continue
            row=found.get(code)
            if row is None:
                urgent.append(code)
            elif screens.get(code) in ("conflict","unverified_overlap","insufficient_metadata","inputs_unavailable") or row["year"]<closed-2 or row["observations"]<5:
                recheck.append(code)
    return planning_codes(urgent+recheck)

def planning_priorities(previous,excluded,stamp):
    """Previous derived receipt is a bounded scheduling hint, not a new source.
    Reconcile it with the previous manifest and validate its task/result contract.
    No URL or unregistered indicator can be supplied by a receipt.
    """
    import development_research_queue as tasks
    import development_research_execution as execution
    path=previous/"development-public-scenarios.json"
    try:
        if not path.is_file() or path.stat().st_size>200000:return ()
        manifest=json.loads((previous/"data-manifest.json").read_text(encoding="utf-8"))
        if manifest.get("schema")!=provenance.SCHEMA or provenance.fingerprint(manifest["files"])!=manifest["data_fingerprint"]:return ()
        receipt=json.loads(path.read_text(encoding="utf-8"))
        if receipt.get("schema")!=1 or receipt.get("fingerprint")!=manifest["data_fingerprint"] or receipt.get("built")!=manifest["built"]:return ()
        age=dt(stamp)-dt(receipt["built"])
        if age<timedelta(0) or age>timedelta(days=14):return ()
        q=receipt["researchQueue"];x=receipt["researchExecution"]
        tasks.validate(q,receipt,manifest);execution.validate(x,q,manifest)
        return research_feedback_priorities(q,x,excluded)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,OverflowError):
        return ()

def next_check(code,row,priority_codes=()):
    """Earliest permitted attempt, not a promise of execution."""
    if row["status"]=="metadata_missing" or row["checked"] is None:return None
    days=(PRIORITY_REFRESH_DAYS if code in priority_codes else REFRESH_DAYS) if row["status"] in ("ok","empty") else 2
    return dt(row["checked"])+timedelta(days=days)

def eligible_rows(rows,stamp,priority_codes=()):
    priority=set(planning_codes(priority_codes))
    now=dt(stamp)
    return [(code,r) for code,r in rows.items() if r["status"]!="metadata_missing" and (r["checked"] is None or next_check(code,r,priority)<=now)]

def refresh_queue(rows,stamp,priority_codes=()):
    priority={code:i for i,code in enumerate(planning_codes(priority_codes))}
    # A validated research gap can accelerate its own existing indicator,
    # not the entire catalogue. Error backoff and the global budget remain intact.
    eligible=eligible_rows(rows,stamp,priority)
    new=sorted((x for x in eligible if x[1]["checked"] is None),key=lambda x:x[0])
    regular=sorted((x for x in eligible if x[1]["checked"] is not None and x[1]["status"]!="error"),key=lambda x:(x[1]["checked"],x[0]))
    retry=sorted((x for x in eligible if x[1]["status"]=="error" and x[1]["checked"] is not None),key=lambda x:(x[1]["checked"],x[0]))[:RETRY_BATCH]
    # Reserve acquisition capacity even when the established catalogue is overdue.
    budget=MAX_BATCH if len(eligible)>30 else BATCH
    selected=[]
    # Interleave new and overdue established rows, reserving limited capacity for retries.
    for pool in (retry,):
        selected.extend(pool[:budget])
    # Reserve at most two non-error slots, without overriding due dates or retry caps.
    targeted=sorted([x for x in regular+new if x[0] in priority],key=lambda x:(x[1]["checked"] or "",priority[x[0]]))[:min(PRIORITY_BATCH,budget-len(selected))]
    selected.extend(targeted)
    used={code for code,_ in targeted}
    regular=[x for x in regular if x[0] not in used]
    new=[x for x in new if x[0] not in used]
    if new and len(selected)<budget and not any(r["checked"] is None for _,r in selected):
        selected.append(new.pop(0))
    while len(selected)<budget and (regular or new):
        for pool in (regular,new):
            if pool and len(selected)<budget:selected.append(pool.pop(0))
    return selected

def freshness(data,stamp):
    now=dt(stamp)
    rows=data["rows"]
    populated=[r for r in rows.values() if r["values"] and r["status"] in ("ok","error")]
    stale=sum(now-dt(r["success"])>=timedelta(days=REFRESH_DAYS) for r in populated)
    return dict(candidates=len(rows),populated=len(populated),fresh=len(populated)-stale,stale=stale,
                cached_after_error=sum(r["status"]=="error" for r in populated),
                never_checked=sum(r["checked"] is None and r["status"]!="metadata_missing" for r in rows.values()),
                metadata_missing=sum(r["status"]=="metadata_missing" for r in rows.values()),
                pending=len(eligible_rows(rows,stamp,data.get("planning_priority",{}).get("requested",[]))),
                refresh_days=REFRESH_DAYS)

def get_series(code):
    from source_registry import fetch
    from observation_contract import json_load
    return json_load(fetch(series.api(code)).raw)
def coverage_candidates(candidates,rows,slots):
    """Fill the least represented eligible domains first, within existing capacity.
    Count retained catalogue entries even when observations are unavailable: an
    unavailable indicator must not trigger unlimited substitutes in that domain.
    """
    if type(slots) is not int or slots<0:raise ValueError("Invalid acquisition capacity")
    buckets={p:[] for p in PREFIXES}
    counts={p:0 for p in PREFIXES}
    for code in rows:
        counts[next(p for p in PREFIXES if code.startswith(p))]+=1
    for code in sorted(candidates.keys()-rows.keys()):
        if not code_ok(code):raise ValueError("Invalid candidate code")
        buckets[next(p for p in PREFIXES if code.startswith(p))].append(code)
    selected=[]
    while len(selected)<slots:
        available=[p for p in PREFIXES if buckets[p]]
        if not available:break
        prefix=min(available,key=lambda p:(counts[p],PREFIXES.index(p)))
        selected.append(buckets[prefix].pop(0))
        counts[prefix]+=1
    return selected

def advance(data,excluded,stamp,refresh,metadata_request=None,series_request=None,priority_codes=()):
    validate(data)
    if dt(stamp).tzinfo is None:raise ValueError("Build time must have timezone")
    data["built"]=stamp
    data["rows"]={k:v for k,v in data["rows"].items() if k not in excluded}
    priority_codes=tuple(x for x in planning_codes(priority_codes) if x not in excluded)
    data["planning_priority"]={"requested":list(priority_codes),"attempted":[],"populated":[]}
    if not refresh:return data
    rows=data["rows"]
    # A newly required series should not wait a full weekly catalogue cycle.
    # Bound early refreshes; unavailable metadata must not cause a request on every build.
    missing_priority=any(code not in rows for code in priority_codes) and len(rows)<MAX_SERIES
    catalog_days=(PRIORITY_CATALOG_DAYS if missing_priority else 7) if data["catalog_status"]=="ok" else 1
    if due(data["catalog_checked"],stamp,catalog_days):
        data["catalog_checked"]=stamp
        try:
            candidates=discover(excluded,metadata_request)
            for code,r in rows.items():
                if code not in candidates:r["status"]="metadata_missing";continue
                meta=candidates[code]
                if any(r[k]!=meta[k] for k in ("title","unit","definition","organization")):
                    # Do not silently attach an old numerical series to a changed definition.
                    r.update(meta,values={},checked=None,success=None,status="waiting",source_updated=None)
                elif r["status"]=="metadata_missing":r["status"]="waiting"
            # Keep the original general capacity and reserve additional places
            # only for exact, catalogued planning indicators. Never evict history.
            for code in priority_codes:
                if code in candidates and code not in rows and len(rows)<MAX_SERIES:
                    rows[code]=dict(candidates[code],url=series.api(code),values={},checked=None,success=None,status="waiting",source_updated=None)
            # Gradual expansion only after the previous acquisition backlog is manageable.
            # Existing records, reserved planning slots and network request caps are preserved.
            waiting=sum(r["checked"] is None and r["status"]!="metadata_missing" for r in rows.values())
            ceiling=min(GENERAL_LIMIT,max(INITIAL_LIMIT,len(rows)+(EXPANSION_STEP if waiting<=EXPANSION_BACKLOG else 0)))
            for code in coverage_candidates(candidates,rows,max(0,ceiling-len(rows))):
                rows[code]=dict(candidates[code],url=series.api(code),values={},checked=None,success=None,status="waiting",source_updated=None)
            data["catalog_success"]=stamp;data["catalog_status"]="ok"
        except Exception:
            data["catalog_status"]="error"
    queue=refresh_queue(rows,stamp,priority_codes)
    data["planning_priority"]["attempted"]=[code for code,_ in queue if code in priority_codes]
    request=series_request or get_series
    for code,r in queue:
        r["checked"]=stamp
        try:
            vals,updated=values_from_payload(request(code),code,stamp)
            r.update(values=vals,success=stamp,source_updated=updated,status="ok" if vals else "empty")
        except Exception:r["status"]="error"
    data["planning_priority"]["populated"]=[code for code in data["planning_priority"]["attempted"] if rows[code]["status"]=="ok" and rows[code]["values"]]
    validate(data)
    return data
def publish(out,previous,excluded,stamp,refresh):
    data=blank()
    path=previous/FILE
    if path.exists():
        manifest=json.loads((previous/"data-manifest.json").read_text(encoding="utf-8"))
        if provenance.file_info(path)!=manifest["files"].get(FILE):raise ValueError("Discovery archive checksum mismatch")
        data=json.loads(path.read_text(encoding="utf-8"))
    priority=planning_priorities(previous,excluded,stamp) if refresh else ()
    if refresh:
        from calibration_acquisition import priorities as evidence_priorities
        from sector_acquisition import priorities as sector_priorities
        priority=combine_priorities(priority,calibration_priorities(previous,excluded,stamp),evidence_priorities(previous,excluded,stamp),sector_priorities(previous,excluded,stamp))
    data=advance(data,excluded,stamp,refresh,priority_codes=priority)
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    return data

def calibration_priorities(previous,excluded,stamp):
    """Use only recent manifest-verified sensitivity evidence as an acquisition hint."""
    from development_research_execution import CODES
    try:
        p=previous/"calibration-research.json"
        if not p.is_file() or p.stat().st_size>100000:return ()
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=manifest["files"].get(p.name):return ()
        d=json.loads(p.read_bytes())
        age=dt(stamp)-dt(d["built"])
        if not timedelta(0)<=age<=timedelta(days=14) or d.get("schema")!=1:return ()
        rows=d["rows"]
        if len(rows)!=3 or {r["id"] for r in rows}!={"output","gap","maximin"} or any(r["admission"]!="not_admitted" for r in rows):return ()
        if not any(r["state"]=="assumption_sensitive" for r in rows):return ()
        return planning_codes(c for c in CODES["scenario-investment"]+CODES["scenario-capacity"] if c not in excluded)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError):
        return ()
