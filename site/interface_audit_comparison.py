"""Compare two complete two-theme browser audits; never execute report content."""
import argparse, hashlib, json, re, sys
from pathlib import Path
from release_interface_gate import WIDTHS, CRITICAL_ROUTES

HARD=("browser","overflow_px","uncontained_tables","outside","contrast","structure","navigation")
SOFT=("unnamed","svg","anchors","network")

def counts(records,pages):
    expected={(p,w) for p in set(pages)|CRITICAL_ROUTES for w in WIDTHS}
    if not isinstance(records,list) or len(records)!=len(expected):
        raise ValueError("Incomplete audit coverage")
    seen=set()
    out={}
    def length(r,k):
        value=r.get(k)
        if not isinstance(value,list):raise ValueError("Missing audit field: "+k)
        return len(value)
    for r in records:
        if not isinstance(r,dict):raise ValueError("Invalid audit row")
        page,w=r.get("page"),r.get("width")
        key=(page,w)
        if not isinstance(page,str) or not re.fullmatch(r"[a-z0-9-]+\.html",page) or type(w) is not int or key not in expected or key in seen:
            raise ValueError("Unexpected or duplicate measurement")
        seen.add(key)
        # A failed load is not a comparable layout measurement.
        if r.get("audit_error"):raise ValueError("Incomplete browser measurement")
        for theme,d in (("light",r),("dark",r.get("dark"))):
            if not isinstance(d,dict):raise ValueError("Missing theme measurement")
            v,a,t=d.get("viewport"),d.get("documentWidth"),d.get("uncontainedTables")
            if any(type(x) is not int for x in (v,a,t)) or v<=0 or a<=0 or t<0:
                raise ValueError("Invalid layout measurement")
            if type(d.get("mainCount")) is not int or not isinstance(d.get("lang"),str):
                raise ValueError("Missing document structure")
            m=dict(browser=length(r,"errors") if theme=="light" else 0,
                   overflow_px=max(0,a-v-3),uncontained_tables=t,outside=length(d,"outside"),
                   contrast=length(d,"contrastIssues"),
                   structure=int(d["mainCount"]!=1 or d["lang"]!="ru"),
                   unnamed=length(d,"unnamedControls"),svg=length(d,"svgIssues"),
                   anchors=length(r,"missingCatalogueAnchors") if theme=="light" else 0,
                   network=int(bool(r.get("network_warning"))) if theme=="light" else 0,
                   navigation=0)
            if page=="data-centre.html" and theme=="light":
                n=r.get("moduleNavigation")
                m["navigation"]=int(not isinstance(n,dict) or n.get("filter_hides_all") is not True or type(n.get("clear_restores")) is not int or n["clear_restores"]<1 or n.get("destination")!="data-registry.html")
            out[(page,w,theme)]=m
    if seen!=expected:raise ValueError("Missing audit measurements")
    return out

def compare(before,after,pages):
    a,b=counts(before,pages),counts(after,pages)
    changes=[]
    for page,w,theme in sorted(a):
        for kind in HARD+SOFT:
            left,right=a[(page,w,theme)][kind],b[(page,w,theme)][kind]
            if left!=right:
                changes.append(dict(page=page,width=w,theme=theme,kind=kind,before=left,after=right,
                                    direction="regressed" if right>left else "improved",blocking=kind in HARD))
    regressions=sum(c["blocking"] and c["direction"]=="regressed" for c in changes)
    remaining=sum(m[k]>0 for m in b.values() for k in HARD)
    return dict(schema=1,mode="matched_measurement_counts",measurements=len(a),changes=changes,
                blocking_regressions=regressions,remaining_blocking_cases=remaining,
                accepted=regressions==0 and remaining==0,
                note="Сопоставление числа дефектов на одинаковых страницах, ширинах и темах. Не доказывает тождество отдельных дефектов, данных или среды выполнения.")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("baseline",type=Path)
    parser.add_argument("candidate",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    # layout_audit reads command-line arguments at import time.
    argv=sys.argv
    try:
        sys.argv=argv[:1]
        from layout_audit import PAGES
    finally:sys.argv=argv
    result={}
    try:
        blobs=[]
        for p in (args.baseline,args.candidate):
            if not p.is_file() or p.stat().st_size>32*1024*1024:raise ValueError("Missing or oversized audit")
            blobs.append(p.read_bytes())
        result=compare(*(json.loads(x) for x in blobs),PAGES)
        result["sha256"]={k:hashlib.sha256(v).hexdigest() for k,v in zip(("baseline","candidate"),blobs)}
    except (ValueError,TypeError,KeyError,OSError) as exc:
        result=dict(schema=1,accepted=False,mode="incomparable",reason=type(exc).__name__)
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({k:v for k,v in result.items() if k!="changes"},ensure_ascii=False))
    if not result["accepted"]:raise SystemExit("Interface regression comparison not accepted")

if __name__=="__main__":main()
