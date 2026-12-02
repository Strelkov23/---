"""Post-calculation coordination of the public scenario and existing research agents.
This queue records research needs and existing agent readiness, not completed tasks.
"""
import hashlib
import json
from pathlib import Path
from datetime import datetime, timedelta

RULES = {
    "investment": ("macro","Инвестиции","planning",2,"compare.json","reproduction-plan","Проверить норму накопления, капиталоёмкость и источники финансирования."),
    "labor": ("macro","Трудовые ресурсы","coverage",1,"compare.json","reproduction-plan","Уточнить доступную занятость, производительность и кадровые ограничения."),
    "sector": ("sector","Межотраслевой спрос","planning",2,"sectors.json","dynamic-plan","Проверить узкие места межотраслевых поставок и импортные ограничения."),
    "capacity": ("capacity","Продуктовые мощности","discovery",1,"capital-data.json","development-planner","Дополнить или проверить наблюдения загрузки мощностей по видам продукции."),
    "regional": ("regional","Территориальное распределение","coverage",1,"regional-manufacturing.json","development-planner","Уточнить сопоставимые региональные отгрузки, охват и ограничения."),
    "fiscal": ("fiscal","Федеральный бюджет","quality",1,"federal-budget.json","development-planner","Проверить доходы, расходы, долговые ограничения и финансирование."),
    "programmes": ("programmes","Государственные программы","planning",2,"programme-budget.json","development-planner","Связать затраты программ с измеримыми целями и результатами."),
    "enterprises": ("enterprises","Предприятия и поставки","discovery",1,"economic-ai-physical.json","development-planner","Получить подтверждённые мощности предприятий и материальные потоки."),
}
STATES=("within","constraint","unknown")
AGENTS=("quality","coverage","discovery","planning")
def scenario_checks(report, reference):
    rows=[v for v in report.get("review",{}).get("variants",[]) if v.get("id")==reference]
    checks=rows[0].get("checks",[]) if len(rows)==1 else []
    result={}
    for key,(domain,label,*_) in RULES.items():
        matches=[x for x in checks if x.get("domain")==domain and x.get("label")==label]
        state=matches[0].get("state") if len(matches)==1 else None
        result[key]=state if state in STATES else "unknown"
    return result

def agent_context(public, manifest):
    name="economic-ai-agents.json"
    try:
        path=Path(public)/name
        expected=manifest["files"][name]
        if path.stat().st_size>16*1024*1024:
            raise ValueError("Agent report size")
        raw=path.read_bytes()
        if len(raw)!=expected["bytes"] or hashlib.sha256(raw).hexdigest()!=expected["sha256"]:
            raise ValueError("Agent report hash mismatch")
        report=json.loads(raw)
        import economic_ai_agents
        economic_ai_agents.validate(report)
        # Agent report is generated earlier in the same build. Exact byte
        # binding to the manifest is mandatory; timestamps need not be identical.
        age=datetime.fromisoformat(manifest["built"])-datetime.fromisoformat(report["built"])
        if age<timedelta(0) or age>timedelta(hours=2):
            raise ValueError("Agent report timestamp")
        agents={x["id"]:x["state"] for x in report["agents"]}
        if not all(agents.get(x) in ("ok","attention","waiting") for x in AGENTS):
            raise ValueError("Agent registry")
        return {"baseline":"verified","sha256":expected["sha256"],"states":{x:agents[x] for x in AGENTS}}
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError):
        return {"baseline":"unverified","sha256":None,"states":{x:"unknown" for x in AGENTS}}

def build(receipt, agents, manifest):
    tasks=[]
    for key,(_,label,owner,priority,source,anchor,action) in RULES.items():
        evidence=[]
        for case in receipt["cases"]:
            if case["state"]!="calculated" or not case.get("current"):
                continue
            state=case["current"].get("checks",{}).get(key,"unknown")
            if state not in STATES:state="unknown"
            if state!="within":
                evidence.append({"case":case["id"],"state":state})
        if not evidence:
            continue
        required=[source]+(["regional-mining-energy.json"] if key=="regional" else [])
        files=[]
        for name in required:
            sha=manifest["files"].get(name,{}).get("sha256")
            verified=all(name in next(x for x in receipt["cases"] if x["id"]==r["case"])["current"]["verified"] for r in evidence)
            files.append({"name":name,"sha256":sha,"state":"verified_input" if sha and verified else "unverified_input"})
        state="needs_data" if any(r["state"]=="unknown" for r in evidence) or any(x["state"]!="verified_input" for x in files) else "review_constraint"
        tasks.append({"id":"scenario-"+key,"title":label,"owner":owner,"priority":priority,"state":state,
                      "agentState":agents["states"][owner],"evidence":evidence,"inputs":files,
                      "action":action,"href":"scenario.html#"+anchor})
    for case in receipt["cases"]:
        if case["state"]=="calculated":continue
        tasks.append({"id":"scenario-replay-"+case["id"],"title":"Проверить недоступный расчёт: "+case["title"],
                      "owner":"planning","priority":1,"state":"needs_data","agentState":agents["states"]["planning"],
                      "evidence":[{"case":case["id"],"state":"unknown"}],"inputs":[],
                      "action":"Проверить горизонт, доступность базы и выполнение расчётного модуля.","href":"scenario.html#development-planner"})
    tasks.sort(key=lambda t:(t["priority"],t["state"]!="needs_data",t["id"]))
    return {"schema":1,"fingerprint":receipt["fingerprint"],"mode":"research_recommendations_only",
            "agentBaseline":agents["baseline"],"agentSha256":agents["sha256"],"agentStates":agents["states"],"tasks":tasks,
            "counts":{k:sum(t["state"]==k for t in tasks) for k in ("needs_data","review_constraint")},
            "note":"Автоматически сформированные задачи по ограничениям условных сценариев. Назначение модуля не означает выполнения исследования, загрузки новых данных или снятия ограничения."}

def constraint_matrix(receipt, manifest):
    """Compare the resource screens on the same archive, never claim a joint balance."""
    if receipt["fingerprint"]!=manifest["data_fingerprint"]:raise ValueError("Mixed constraint archive")
    cases=receipt["cases"]
    if len(cases)>8 or len({c["id"] for c in cases})!=len(cases):raise ValueError("Invalid scenario registry")
    matrix=[]
    for key,(_,label,owner,priority,source,anchor,action) in RULES.items():
        required=[source]+(["regional-mining-energy.json"] if key=="regional" else [])
        cells=[]
        for c in cases:
            current=c.get("current") or {}
            matched=c["state"]=="calculated" and current.get("fingerprint")==receipt["fingerprint"]
            verified=matched and all(n in current.get("verified",[]) and manifest["files"].get(n,{}).get("sha256") for n in required)
            state=current.get("checks",{}).get(key,"unknown") if verified else "unknown"
            if state not in STATES:state="unknown"
            cells.append({"case":c["id"],"state":state,"inputVerified":bool(verified)})
        blocked=sum(x["state"]=="constraint" for x in cells)
        unknown=sum(x["state"]=="unknown" for x in cells)
        matrix.append({"id":key,"title":label,"owner":owner,"action":action,"href":"scenario.html#"+anchor,
                       "cells":cells,"blocked":blocked,"unknown":unknown,"within":len(cells)-blocked-unknown})
    summaries=[]
    for i,c in enumerate(cases):
        counts={state:sum(r["cells"][i]["state"]==state for r in matrix) for state in STATES}
        summaries.append({"id":c["id"],"endYear":c.get("endYear"),"counts":counts,
                          "screen":"constraint" if counts["constraint"] else "unknown" if counts["unknown"] else "within_separate_screens"})
    return {"scope":"separate_resource_screens_only","fingerprint":receipt["fingerprint"],"rows":matrix,"cases":summaries,
            "jointFeasibilityEstablished":False,"financingEstablished":False}

def validate(result, receipt, manifest):
    if result["fingerprint"]!=manifest["data_fingerprint"] or receipt["fingerprint"]!=manifest["data_fingerprint"]:
        raise ValueError("Mixed archive")
    baseline=result["agentBaseline"]
    states=result["agentStates"]
    if set(states)!=set(AGENTS) or baseline not in ("verified","unverified"):
        raise ValueError("Invalid agent registry")
    if baseline=="verified":
        if result["agentSha256"]!=manifest["files"]["economic-ai-agents.json"]["sha256"] or any(x not in ("ok","attention","waiting") for x in states.values()):
            raise ValueError("Invalid agent binding")
    elif result["agentSha256"] is not None or any(x!="unknown" for x in states.values()):
        raise ValueError("Unverified agents")
    expected=build(receipt,{"baseline":baseline,"sha256":result["agentSha256"],"states":states},manifest)
    if result!=expected:
        raise ValueError("Queue inconsistent with scenario checks")
    return True
