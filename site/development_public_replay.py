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
    return {"decisions":decision_audit,"chainAllocation":chain_audit,"enterpriseHistory":enterprise_audit,"robustness":robustness_audit,"investmentSensitivity":investment_audit,"calibration":audit,"checks":checks,"fingerprint":report["fingerprint"],"built":manifest["built"],"modelSchema":report["schema"],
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
    comparable=("modelSchema","inputs","verified","baseYear","endYear","growth","gdp","investmentGap","laborGap","checks","calibration","investmentSensitivity","robustness","enterpriseHistory","chainAllocation","decisions")
    if versions and all(versions[-1].get(k)==new[k] for k in comparable):
        return versions
    return (versions+[new])[-8:]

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
    receipt["researchExecution"]=execution.execute(args.public,manifest,receipt["researchQueue"])
    execution.validate(receipt["researchExecution"],receipt["researchQueue"],manifest)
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
