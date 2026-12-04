"""Deterministic coordination of research work; no automatic conclusions or assumptions."""
import json
from collections import Counter
import provenance
NOTE="Маршруты связывают диагностические задачи с проверками и паспортами моделей. Совпадение кода ряда означает общий вход, не причинную связь. Готовность означает только возможность подготовить допущения, не выполненное исследование."
MODEL_DOMAINS={"balance":"sector","feasibility":"sector","capital":"sector","substitution":"sector","price":"sector","forecast":"forecast","labor":None}
STATES=("verify_diagnostic","verify_inputs","verify_arithmetic","prepare_assumptions")
def domain_complete(domains,checks,domain):
    """Require the declared audit inventory, including paired signal source rows."""
    names=("signal","signal_source") if domain=="signal" else (domain,)
    part={key:state for key,state in checks.items() if key[0] in names}
    meta=domains.get(domain,{})
    if (meta.get("state")!="checked" or type(meta.get("count")) is not int
            or not part or meta["count"]!=len(part)):
        return False
    if domain=="signal":
        return {ident for name,ident in part if name=="signal"}=={ident for name,ident in part if name=="signal_source"}
    return True

def domain_state(domains,checks,domain):
    if domain is None:return "not_covered"
    if not domain_complete(domains,checks,domain):return "unavailable"
    names=("signal","signal_source") if domain=="signal" else (domain,)
    return "reproduced" if all(v=="reproduced" for (name,_),v in checks.items() if name in names) else "mismatch"

def signal_state(domains,checks,ident):
    if not domain_complete(domains,checks,"signal"):return "unavailable"
    pair=[checks.get((k,ident)) for k in ("signal","signal_source")]
    return "reproduced" if all(v=="reproduced" for v in pair) else "mismatch" if "mismatch" in pair else "unavailable"

def macro_ready(domains,checks,task_id):
    """Missing, incomplete or unavailable audit evidence cannot clear a task."""
    return domain_complete(domains,checks,"macro") and checks.get(("macro",task_id))=="reproduced"

def coordinate(planning,agents,audit,catalog,hashes):
    passports=planning["model_passports"]
    models={r["id"]:r for r in passports["models"]}
    if len(models)!=len(passports["models"]) or set(models)!=set(MODEL_DOMAINS):raise ValueError("Invalid model registry")
    domains={r["domain"]:r for r in audit["domains"]}
    if len(domains)!=len(audit["domains"]):raise ValueError("Duplicate audit domains")
    checks={}
    for r in audit["rows"]:
        key=(r["domain"],r["id"])
        if key in checks:raise ValueError("Duplicate audit result")
        checks[key]=r["state"]
    registry={r["id"]:r for r in catalog}
    if len(registry)!=len(catalog):raise ValueError("Duplicate catalogue record")
    signal_by_code={}
    for r in agents["statistical_dossiers"]["rows"]:
        c=registry.get(r["id"])
        if not c:raise ValueError("Unknown signal row")
        signal_by_code.setdefault(c["code"],[]).append(r)
    rows=[]
    for t in passports["tasks"]:
        if not t["models"] or len(set(t["models"]))!=len(t["models"]):raise ValueError("Missing or duplicate model route")
        if t["state"] not in ("verify_diagnostic","verify_model_inputs","prepare_assumptions"):raise ValueError("Unknown task state")
        signals=[]
        for code in sorted(set(t["source_codes"])):
            for r in signal_by_code.get(code,[]):
                status=signal_state(domains,checks,r["id"])
                signals.append(dict(id=r["id"],code=code,title=r["title"],period=r["period"],state=status))
        routes=[]
        for ident in t["models"]:
            m=models[ident];domain=MODEL_DOMAINS[ident];arithmetic=domain_state(domains,checks,domain)
            # Do not let an unverified signal or input become an approved model assumption.
            blockers=[]
            if t["state"]=="verify_diagnostic":blockers.append("diagnostic")
            if m["state"]!="needs_assumptions":blockers.append("inputs")
            if not macro_ready(domains,checks,t["id"]) or arithmetic!="reproduced" or any(r["state"]!="reproduced" for r in signals):blockers.append("arithmetic")
            state="verify_diagnostic" if "diagnostic" in blockers else "verify_inputs" if "inputs" in blockers else "verify_arithmetic" if "arithmetic" in blockers else "prepare_assumptions"
            routes.append(dict(model=ident,title=m["title"],href=m["href"],state=state,blockers=blockers,arithmetic=arithmetic,limit=m["limit"]))
        rows.append(dict(id=t["id"],title=t["diagnostic"],year=t["year"],question=t["question"],source_codes=t["source_codes"],signals=signals,routes=routes))
    if len({r["id"] for r in rows})!=len(rows):raise ValueError("Duplicate research tasks")
    # An empty route must not be presented as a completed task.
    if any(not t["routes"] for t in rows):raise ValueError("Missing research route")
    counts=Counter(r["state"] for t in rows for r in t["routes"])
    return dict(schema=1,note=NOTE,hashes=hashes,rows=rows,counts={k:counts[k] for k in STATES})
def publish(out,stamp):
    names=("economic-ai-planning.json","economic-ai-agents.json","agent-verification.json","data-registry.json")
    raw={n:(out/n).read_bytes() for n in names}
    data={n:json.loads(v) for n,v in raw.items()}
    hashes={n:provenance.sha(v) for n,v in raw.items()}
    result=coordinate(data[names[0]],data[names[1]],data[names[2]],data[names[3]]["rows"],hashes)
    result["built"]=stamp
    (out/"agent-coordination.json").write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return result
