"""Replay the same browser calculation on the freshly built public archive.
No AI inference, private data, or network sources beyond the local build.
The derived receipt is separately hashed by the release workflow, not inserted
into the input manifest (which would create a circular fingerprint).
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
from urllib.parse import urlencode, urlsplit
import development_research_queue as queue
import development_research_execution as execution

FILE = "development-public-scenarios.json"
FILES = ("compare.json","sectors.json","capital-data.json","regional-manufacturing.json",
         "regional-mining-energy.json","federal-budget.json","programme-budget.json","economic-ai-physical.json")
CASES = (
    ("baseline-2030", 2030, None, "Исторически калиброванный сценарий до 2030 года"),
    ("target-2035", 2035, 4, "Условная цель 4% в год до 2035 года"),
)
SCHEMA = 1

def finite(v):
    return type(v) in (int,float) and math.isfinite(v)

def inputs(manifest):
    return {name: manifest["files"].get(name,{}).get("sha256") for name in FILES}

def autonomous_audit(report, manifest):
    """Bounded summaries of the same verified browser calculations; never adopt a model."""
    assert report["fingerprint"] == manifest["data_fingerprint"]
    def bound_source(source, name):
        return bool(isinstance(source, dict) and source.get("name")==name
                    and isinstance(source.get("sha256"),str) and len(source["sha256"])==64
                    and source["sha256"]==manifest["files"].get(name,{}).get("sha256"))
    adaptive=report.get("adaptiveForecast",{})
    forecasts=[]
    if adaptive.get("state")=="calculated":
        assert adaptive.get("adopted") is False
        assert [r["years"] for r in adaptive["results"]]==[1,3,5]
        for r in adaptive["results"]:
            if r["state"]!="calculated":
                continue
            current=r["current"]
            assert current["origin"]==report["base"]["year"] and current["outcomeYear"]==current["origin"]+r["years"]
            assert type(r["count"]) is int and r["count"]==len(r["evaluated"])>=5
            assert len(current["weights"])==4 and all(finite(v) and v>=0 for v in current["weights"])
            assert abs(sum(current["weights"])-1)<1e-8
            assert finite(current["adaptive"]) and current["adaptive"]>0
            for e in [*r["evaluated"],current]:
                assert 5<=len(e["training"])<=10
                assert all(t["outcomeYear"]<=e["origin"] and t["outcomeYear"]==t["origin"]+r["years"] for t in e["training"])
            metrics={k:r["metrics"][k] for k in ("adaptive","equal","flat","median10")}
            assert all(finite(v) and v>=0 for v in metrics.values())
            forecasts.append({"years":r["years"],"count":r["count"],"estimate":current["adaptive"],"mape":metrics,"weights":current["weights"]})
    health=report.get("forecastHealth",{})
    signals=[]
    if health.get("state")=="calculated":
        assert health.get("adopted") is False and health["baseYear"]==report["base"]["year"]
        assert len(health["signals"])<=4 and health["reviewRequired"]==bool(health["signals"])
        for r in health["signals"]:
            assert r["year"]==health["baseYear"]
            if r["id"]=="growth_shift":
                assert r["direction"] in ("upshift","downshift")
                signals.append("growth-"+r["direction"])
            else:
                assert r["id"]=="forecast_review" and r["years"] in (1,3,5)
                signals.append("forecast-"+str(r["years"]))
        assert len(set(signals))==len(signals)
    bridge=report.get("agentBridge",{})
    tasks=[]
    if bridge.get("state")=="calculated":
        assert bridge["fingerprint"]==report["fingerprint"] and bridge["jointFeasibility"]=="not_established"
        assert len(bridge["rows"])<=8
        if bridge.get("agentSource"):
            assert bound_source(bridge["agentSource"],"economic-ai-agents.json")
        for r in bridge["rows"]:
            assert r["id"] in queue.RULES and r["state"] in ("constraint","unknown")
            assert r["taskResolved"] is False and r["planningEligible"] is False
            # Published search hints may depend on the previous publication; do not retain them here.
            tasks.append({"id":r["id"],"state":r["state"],"agentState":r["agentState"],"queueState":r["queueState"]})
    admission=report.get("admission",{})
    admitted=[]
    if admission.get("state")=="calculated":
        assert admission["fingerprint"]==report["fingerprint"] and admission["adopted"] is False
        assert bound_source(admission["source"],"compare.json")
        assert len(admission["rows"])==4
        if admission.get("candidateSource"):
            assert bound_source(admission["candidateSource"],"economic-ai-discovery.json")
        for r in admission["rows"]:
            assert all(int(y)<=admission["closedYear"] for y in r["added"])
            assert r["planningEligible"]==(r["state"]=="experimental_extension")
            admitted.append({"code":r["code"],"state":r["state"],"added":len(r["added"])})
        assert sum(r["added"] for r in admitted)==admission["admittedObservations"]
        if admission.get("experiment"):
            assert admission["experiment"]["adopted"] is False
            assert admission["experiment"]["summary"]["year"]==report["base"]["year"]+report["years"]
    return {
        "forecast":{"state":adaptive.get("state","unavailable"),"rows":forecasts},
        "health":{"state":health.get("state","unavailable"),"signals":sorted(signals)},
        "research":{"state":bridge.get("state","unavailable"),"source":bridge.get("agentSource"),"tasks":sorted(tasks,key=lambda r:r["id"])},
        "admission":{"state":admission.get("state","unavailable"),"source":admission.get("candidateSource"),"rows":sorted(admitted,key=lambda r:r["code"])},
        "adopted":False,"jointFeasibility":"not_established"
    }

def verify_research_bridge(report,reference,checks):
    """The browser agent worklist must agree with the selected scenario.
    An unavailable bridge is not silently treated as a successful check.
    """
    bridge=report.get("agentBridge",{})
    if bridge.get("state")!="calculated":
        return False
    if bridge.get("reference")!=reference:
        raise ValueError("Research bridge uses another scenario")
    expected={k:v for k,v in checks.items() if v!="within"}
    rows=bridge["rows"]
    actual={r["id"]:r["state"] for r in rows}
    if len(actual)!=len(rows) or actual!=expected:
        raise ValueError("Research bridge disagrees with scenario constraints")
    if any(r.get("owner")!=queue.RULES[r["id"]][2] or r.get("taskResolved") is not False or r.get("planningEligible") is not False for r in rows):
        raise ValueError("Invalid agent assignment or premature task resolution")
    return True

def summarize(report, manifest, end, target):
    assert report["fingerprint"] == manifest["data_fingerprint"]
    assert report["source"]["sha256"] == manifest["files"]["compare.json"]["sha256"]
    assert report["schema"] >= 15 and report["request"]["endYear"] == end and report["request"]["target"] == target
    assert report["base"]["year"] + report["years"] == end
    ref = next(x for x in report["variants"] if x["id"] == ("central" if target is None else "target"))
    assert ref["summary"]["year"] == end
    data = {"baseYear":report["base"]["year"],"endYear":end,"growth":ref["params"]["growth"],
            "gdp":ref["summary"]["gdp"],"investmentGap":ref["summary"]["gap"],"laborGap":ref["summary"]["laborGap"]}
    assert all(finite(x) for x in data.values()) and data["gdp"]>0 and data["investmentGap"]>=0 and data["laborGap"]>=0
    sources = [report["source"],report.get("sector",{}).get("source"),report.get("capacity",{}).get("source"),
               *(d.get("source") for d in report.get("regional",{}).get("datasets",[])),
               report.get("fiscal",{}).get("source"),report.get("fiscal",{}).get("programmes",{}).get("source"),
               report.get("enterprises",{}).get("source")]
    verified = sorted({x["name"] for x in sources if x and x.get("sha256") and x.get("name") in FILES
                       and x["sha256"]==inputs(manifest)[x["name"]]})
    checks=queue.scenario_checks(report,ref["id"])
    verify_research_bridge(report,ref["id"],checks)
    calibration=report.get("calibration",{})
    audit={"state":calibration.get("state","unavailable"),"accepted":[r["key"] for r in calibration.get("results",[]) if r.get("accepted") is True],"adopted":False}
    sensitivity=report.get("investmentSensitivity",{})
    investment_audit={"state":sensitivity.get("state","unavailable"),"requiredBudget":sensitivity.get("baseThreshold"),"tested":len(sensitivity.get("results",[]))}
    robust=report.get("robustness",{})
    robustness_audit={"state":robust.get("state","unavailable"),"preferred":robust.get("preferred",[]),"gainVsUniform":robust.get("gainVsUniform")}
    history=report.get("enterpriseHistory",{})
    enterprise_audit={"state":history.get("state","unavailable"),"rows":len(history.get("rows",[])),"endYear":history.get("endYear"),"historical":sum(r.get("median") is not None for r in history.get("rows",[]))}
    chain=report.get("chainAllocation",{})
    chain_audit={"state":chain.get("state","unavailable"),"tested":len(chain.get("results",[])),"maxGain":max((r["gain"] for r in chain.get("results",[])),default=None)}
    decisions=report.get("decisions",{})
    decision_audit={"state":decisions.get("state","unavailable"),"selection":decisions.get("selection"),"bestGrowth":decisions.get("bestGrowth"),"preferred":decisions.get("preferred",[]),"count":len(decisions.get("rows",[]))}
    return {"autonomy":autonomous_audit(report,manifest),"decisions":decision_audit,"chainAllocation":chain_audit,"enterpriseHistory":enterprise_audit,"robustness":robustness_audit,"investmentSensitivity":investment_audit,"calibration":audit,"checks":checks,"fingerprint":report["fingerprint"],"built":manifest["built"],"modelSchema":report["schema"],
            "inputs":inputs(manifest),"verified":verified,**data}

def prior_versions(previous, case_id, end, target):
    if not previous or previous.get("schema")!=SCHEMA:
        return []
    found=next((x for x in previous.get("cases",[]) if x.get("id")==case_id and x.get("endYear")==end and x.get("target")==target),{})
    versions=found.get("versions",[])
    if not isinstance(versions,list) or len(versions)>8:
        return []
    for v in versions:
        if not isinstance(v,dict) or v.get("endYear")!=end or not isinstance(v.get("inputs"),dict) or set(v["inputs"])!=set(FILES) or not all(finite(v.get(k)) for k in ("baseYear","growth","gdp","investmentGap","laborGap")):
            return []
    return versions

def append(versions,new):
    comparable=("modelSchema","inputs","verified","baseYear","endYear","growth","gdp","investmentGap","laborGap","checks","calibration","investmentSensitivity","robustness","enterpriseHistory","chainAllocation","decisions","autonomy")
    if versions and all(versions[-1].get(k)==new[k] for k in comparable):
        return versions
    return (versions+[new])[-8:]

SHADOW_HISTORY_LIMIT=8
SHADOW_HISTORY_SCOPE="retrospective_experiment_history_only"

def shadow_snapshot(receipt):
    ex=receipt.get("researchExecution",{})
    shadow=ex.get("shadowValidation",{})
    if shadow.get("scope")!=execution.SHADOW_SCOPE or shadow.get("planningEligibleCount")!=0:return None
    rows=[]
    for t in shadow.get("series",[]):
        # Retain enough identity to distinguish revisions even when MAEs coincide.
        digest=hashlib.sha256(json.dumps(t,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()).hexdigest()
        rows.append({"code":t["code"],"unit":t["unit"],"origin":t["origin"],"tested":len(t["rows"]),"mae":t["mae"],"digest":digest})
    return {"fingerprint":receipt["fingerprint"],"built":receipt["built"],"rows":rows}

def shadow_history_valid(versions):
    import re
    from datetime import datetime
    allowed={code for group in execution.CODES.values() for code in group}
    def hash_ok(v):return isinstance(v,str) and re.fullmatch("[a-f0-9]{64}",v) is not None
    if not isinstance(versions,list) or len(versions)>SHADOW_HISTORY_LIMIT:return False
    last_time=None
    try:
        for v in versions:
            if set(v)!={"fingerprint","built","rows"} or not hash_ok(v["fingerprint"]) or not isinstance(v["rows"],list) or not 1<=len(v["rows"])<=len(allowed):return False
            stamp=datetime.fromisoformat(v["built"])
            if stamp.tzinfo is None or last_time is not None and stamp<=last_time:return False
            last_time=stamp
            seen=set()
            for row in v["rows"]:
                if set(row)!={"code","unit","origin","tested","mae","digest"} or row["code"] not in allowed or row["code"] in seen or not isinstance(row["unit"],str) or not 0<len(row["unit"])<=300 or not hash_ok(row["digest"]):return False
                if type(row["origin"]) is not int or type(row["tested"]) is not int or not 1<=row["tested"]<=execution.SHADOW_MAX_YEARS or not 1995<=row["origin"]<=stamp.year-1-row["tested"]:return False
                if set(row["mae"])!={"last","drift"} or not all(finite(x) and 0<=x<=2e100 for x in row["mae"].values()):return False
                seen.add(row["code"])
        return True
    except (ValueError,TypeError,AttributeError,KeyError,OverflowError):return False

def shadow_history(previous,receipt):
    # Archived summaries are diagnostic history, never inputs to a model.
    old=(previous or {}).get("shadowHistory",{})
    versions=old.get("versions",[]) if isinstance(old,dict) and old.get("scope")==SHADOW_HISTORY_SCOPE and old.get("adopted") is False else []
    if not shadow_history_valid(versions):versions=[]
    current=shadow_snapshot(receipt)
    if current and current["rows"] and shadow_history_valid([current]):
        if not versions or versions[-1]["rows"]!=current["rows"]:
            candidate=(versions+[current])[-SHADOW_HISTORY_LIMIT:]
            if shadow_history_valid(candidate):versions=candidate
    return {"scope":SHADOW_HISTORY_SCOPE,"adopted":False,"versions":versions}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--public",type=Path,default=Path("."))
    parser.add_argument("--previous",type=Path)
    parser.add_argument("--base",default="http://localhost:8765/")
    parser.add_argument("--require-calculated",action="store_true")
    args=parser.parse_args()
    base=args.base.rstrip("/")+"/"
    assert urlsplit(base).scheme=="http" and urlsplit(base).hostname in ("localhost","127.0.0.1")
    manifest=json.loads((args.public/"data-manifest.json").read_text())
    previous=None
    if args.previous and args.previous.is_file() and args.previous.stat().st_size<200000:
        try: previous=json.loads(args.previous.read_text())
        except (ValueError,OSError): pass
    receipt={"schema":SCHEMA,"fingerprint":manifest["data_fingerprint"],"built":manifest["built"],
             "note":"Публичные условные сценарии, не прогноз и не государственный план. Расчёт при обновлении архива; история до восьми различающихся версий.","cases":[]}
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
        for case_id,end,target,title in CASES:
            versions=prior_versions(previous,case_id,end,target)
            row={"id":case_id,"title":title,"endYear":end,"target":target,"state":"unavailable","current":None,"versions":versions}
            context=browser.new_context(accept_downloads=True)
            # Do not let the headless session call the configured cloud AI or other third parties.
            context.route("**/*",lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())
            page=context.new_page()
            try:
                command=f"Сценарии развития России до {end} года"+(f" с ростом ВВП {target}%" if target is not None else "")
                page.goto(base+"scenario.html?"+urlencode({"dev-plan":command})+"#development-planner",wait_until="load",timeout=60000)
                page.wait_for_function("""()=>{const b=document.querySelector('#dev-plan-download'),s=document.querySelector('#dev-plan-status');return b&&!b.disabled||s&&(/Для доступной базы|Недостаточно сопоставимых|Историческая оценка/.test(s.textContent))}""",timeout=60000)
                if page.locator("#dev-plan-download").is_enabled():
                    with page.expect_download() as downloaded:
                        page.locator("#dev-plan-download").click()
                    report=json.loads(Path(downloaded.value.path()).read_text())
                    current=summarize(report,manifest,end,target)
                    row.update(state="calculated",current=current,versions=append(versions,current))
                else: row["reason"]="Горизонт или статистическая база недоступны."
            except Exception as exc:
                print("Scenario unavailable:",case_id,type(exc).__name__)
                row["reason"]="Не удалось проверить расчёт на текущей базе."
            finally:
                context.close()
            receipt["cases"].append(row)
        browser.close()
    receipt["researchQueue"]=queue.build(receipt,queue.agent_context(args.public,manifest),manifest)
    queue.validate(receipt["researchQueue"],receipt,manifest)
    receipt["constraintMatrix"]=queue.constraint_matrix(receipt,manifest)
    receipt["researchExecution"]=execution.execute(args.public,manifest,receipt["researchQueue"])
    execution.validate(receipt["researchExecution"],receipt["researchQueue"],manifest)
    receipt["shadowHistory"]=shadow_history(previous,receipt)
    if args.require_calculated:
        assert all(x["state"]=="calculated" for x in receipt["cases"]),receipt
        assert receipt["researchQueue"]["agentBaseline"]=="verified",receipt["researchQueue"]
    data=json.dumps(receipt,ensure_ascii=False,allow_nan=False,separators=(",",":"))+"\n"
    assert len(data.encode())<200000
    out=args.public/FILE
    temp=out.with_suffix(".tmp")
    temp.write_text(data,encoding="utf-8")
    temp.replace(out)
    print("Public scenario receipt",hashlib.sha256(out.read_bytes()).hexdigest(),[x["state"] for x in receipt["cases"]])

if __name__=="__main__":
    main()
