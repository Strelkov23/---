"""Release gate for the two research-agent views of a single economic snapshot."""
import json
from collections import Counter
import provenance
import agent_coordination
import research_synthesis

COORD_INPUTS=("economic-ai-planning.json","economic-ai-agents.json","agent-verification.json","data-registry.json")
BRIEF_INPUTS=("economic-ai-diagnostics.json","economic-ai-planning.json","economic-ai-agents.json","agent-verification.json","forecast.json","data-registry.json")
OUTPUTS=("agent-coordination.json","research-synthesis.json")

def index(rows,key):
    result={r[key]:r for r in rows}
    if len(result)!=len(rows):raise ValueError("Duplicate research identity: "+key)
    return result

def crosscheck(coord,brief):
    a=index(coord["rows"],"id");b=index(brief["rows"],"id")
    if not a or a.keys()!=b.keys():raise ValueError("Research task coverage mismatch")
    for ident,c in a.items():
        s=b[ident]
        if c["year"]!=s["observation"]["year"] or set(c["source_codes"])!=set(s["observation"]["codes"]) or c["question"]!=s["question"]:
            raise ValueError("Research task context mismatch: "+ident)
        routes=index(c["routes"],"model");models=index(s["models"],"id")
        if not routes or routes.keys()!=models.keys():raise ValueError("Research model coverage mismatch: "+ident)
        if any(routes[k]["arithmetic"]!=models[k]["arithmetic"] or routes[k]["href"]!=models[k]["href"] for k in routes):
            raise ValueError("Research model audit mismatch: "+ident)
        signals=index(c["signals"],"id");evidence=index(s["signals"],"id")
        if signals.keys()!=evidence.keys() or any((signals[k]["code"],signals[k]["period"],signals[k]["state"])!=(evidence[k]["code"],evidence[k]["period"],evidence[k]["audit"]) for k in signals):
            raise ValueError("Research signal mismatch: "+ident)
        blocked={v for r in routes.values() for v in r["blockers"]}
        if not blocked.issubset(s["blockers"]) or (s["state"]=="verify_first")!=bool(s["blockers"]):
            raise ValueError("Research blocker mismatch: "+ident)
    counts=Counter(r["state"] for t in a.values() for r in t["routes"])
    if coord["counts"]!={k:counts[k] for k in agent_coordination.STATES}:raise ValueError("Route totals mismatch")
    counts=Counter(r["state"] for r in b.values())
    if brief["counts"]!={k:counts[k] for k in ("verify_first","research_draft")}:raise ValueError("Brief totals mismatch")
    return len(a)

def require_productivity(audit,expected):
    domains=[d for d in audit["domains"] if d["domain"]=="productivity"]
    rows=[r for r in audit["rows"] if r["domain"]=="productivity"]
    if len(domains)!=1 or domains[0]["state"]!="checked" or domains[0]["count"]!=4 or len(expected)!=4 or {r["id"] for r in expected}!={"agriculture","industry","services","sources"} or rows!=expected or any(r["state"]!="reproduced" for r in rows):
        raise ValueError("Productivity calculation release blocked")
    return True

def validate(out):
    manifest=json.loads((out/"data-manifest.json").read_bytes())
    names=set(BRIEF_INPUTS+OUTPUTS+("labor-productivity-review.json","labor-data.json"))
    raw={n:(out/n).read_bytes() for n in names}
    data={n:json.loads(v) for n,v in raw.items()}
    for n in names:
        if manifest["files"].get(n)!={"sha256":provenance.sha(raw[n]),"bytes":len(raw[n])}:
            raise ValueError("Research manifest mismatch: "+n)
    import agent_verification as V
    audit=data["agent-verification.json"]
    report=data["labor-productivity-review.json"]
    source_hash=provenance.sha(raw["labor-data.json"])
    report_hash=provenance.sha(raw["labor-productivity-review.json"])
    if audit["files"].get("labor-data.json")!=source_hash or audit["files"].get("labor-productivity-review.json")!=report_hash:
        raise ValueError("Productivity audit inputs changed")
    expected=V.check_productivity(report,data["labor-data.json"])
    expected.append(V.item("productivity","sources","Хеш исходных данных производительности",[("sha256",report["hashes"]=={"labor-data.json":source_hash})]))
    require_productivity(audit,expected)
    coord,brief=(data[n] for n in OUTPUTS)
    for result,inputs in ((coord,COORD_INPUTS),(brief,BRIEF_INPUTS)):
        if result.get("schema")!=1 or result["hashes"]!={n:provenance.sha(raw[n]) for n in inputs}:
            raise ValueError("Research input provenance mismatch")
    c=agent_coordination.coordinate(*(data[n] for n in COORD_INPUTS[:-1]),data[COORD_INPUTS[-1]]["rows"],coord["hashes"])
    s=research_synthesis.synthesize(*(data[n] for n in BRIEF_INPUTS[:-1]),data[BRIEF_INPUTS[-1]]["rows"],brief["hashes"])
    for actual,expected in ((coord,c),(brief,s)):
        if {k:v for k,v in actual.items() if k!="built"}!=expected:
            raise ValueError("Research output is not reproducible")
    return crosscheck(coord,brief)
