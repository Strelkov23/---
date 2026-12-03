"""Evidence-linked research briefs: deterministic statements, not automated causal findings."""
import json,math
from collections import Counter
import provenance
from agent_coordination import macro_ready
NOTE="Заключения объединяют наблюдения, проверку арифметики, варианты исследования и библиографические связи. Они не доказывают причины, не утверждают эффективность политики и не заменяют изучение полных текстов."
def number(x):return type(x) in (int,float) and math.isfinite(x)
def unique(rows,key):
    result={r[key]:r for r in rows}
    if len(result)!=len(rows):raise ValueError("Duplicate evidence identity")
    return result
def synthesize(diag,planning,agents,audit,forecast,catalog,hashes):
    tasks=unique(planning["model_passports"]["tasks"],"id")
    models=unique(planning["model_passports"]["models"],"id")
    diagnostics=unique(diag["rows"],"id")
    registry=unique(catalog,"id")
    checks={(r["domain"],r["id"]):r["state"] for r in audit["rows"]}
    if len(checks)!=len(audit["rows"]) or set(tasks)!=set(diagnostics):raise ValueError("Incompatible evidence registry")
    if any(not t['models'] or len(set(t['models']))!=len(t['models']) for t in tasks.values()):raise ValueError('Missing or duplicate model route')
    domain_registry=unique(audit['domains'],'domain')
    signals=agents["statistical_dossiers"]["rows"]
    topics=agents["literature_dossiers"]["rows"]
    reviews=forecast.get("forecast_agent",{}).get("rows",[])
    rows=[]
    for t in planning["model_passports"]["tasks"]:
        r=diagnostics[t["id"]];codes=set(t["source_codes"])
        if r["year"]!=t["year"] or codes!=set(r["codes"]):raise ValueError("Diagnostic task mismatch")
        if r["value"] is not None and not number(r["value"]):raise ValueError("Invalid observation")
        evidence=[]
        for s in signals:
            c=registry[s["id"]]
            if c["code"] not in codes:continue
            state="reproduced" if all(checks.get((k,s["id"]))=="reproduced" for k in ("signal","signal_source")) else "mismatch" if any(checks.get((k,s["id"]))=="mismatch" for k in ("signal","signal_source")) else "unavailable"
            evidence.append(dict(id=s["id"],code=c["code"],title=s["title"],period=s["period"],change=s["change"],unit=s["unit"],score=s["score"],audit=state,source_file=s["source_file"],source_sha256=s["source_sha256"]))
        literature=[]
        for l in topics:
            shared=sorted(codes & {a["code"] for a in l["inputs"]})
            if shared:literature.append(dict(topic=l["topic"],shared_codes=shared,matched=l["matched"],papers=l["papers"][:2],state=l["state"]))
        projections=[]
        if forecast.get("multivariate",{}).get("target") in codes:
            for a in reviews:
                projections.append(dict(horizon=a["horizon"],target=a["target"],target_status=a["target_status"],point=a["model_point"],model_mae=a["model_mae"],baseline_mae=a["baseline_mae"],comparison=a["comparison"]["status"],audit=checks.get(("forecast",str(a["horizon"])),"unavailable"),limit=a["limit"]))
        domains={"balance":"sector","feasibility":"sector","capital":"sector","substitution":"sector","price":"sector","forecast":"forecast","labor":None}
        routes=[]
        for k in t["models"]:
            m=models[k];domain=domains[k];states=[v for (d,i),v in checks.items() if d==domain]
            audit_state="not_covered" if domain is None else "unavailable" if not states or domain_registry.get(domain,{}).get("state")!="checked" else "mismatch" if any(v!="reproduced" for v in states) else "reproduced"
            routes.append(dict(id=k,title=m["title"],href=m["href"],state=m["state"],arithmetic=audit_state,limit=m["limit"],assumptions=m["assumptions"],checks=m["checks"]))
        blockers=[]
        if t["state"]=="verify_diagnostic":blockers.append("diagnostic")
        if any(m["state"]!="needs_assumptions" for m in routes):blockers.append("inputs")
        if not macro_ready(domain_registry,checks,t["id"]) or any(s["audit"]!="reproduced" for s in evidence) or any(p["audit"]!="reproduced" for p in projections) or any(m["arithmetic"] in ("mismatch","unavailable") for m in routes):blockers.append("arithmetic")
        state="verify_first" if blockers else "research_draft"
        rows.append(dict(id=t["id"],title=r["title"],state=state,blockers=blockers,observation=dict(year=r["year"],value=r["value"],unit=r["unit"],status=r["status"],formula=r["formula"],codes=r["codes"],limit=r["note"]),signals=evidence,
            literature=literature,forecasts=projections,models=routes,question=t["question"],
            next_steps=["Сверить период, единицы, определения и источники наблюдений.","Проверить спорные числа и доступность исходных данных; отсутствие сигнала не доказывает отсутствие риска.","Изучить полный текст связанных публикаций, сформулировать проверяемую гипотезу.","Задать обоснованные параметры модели и проверить альтернативные сценарии."]))
    counts=Counter(r["state"] for r in rows)
    return dict(schema=1,note=NOTE,hashes=hashes,rows=rows,counts={k:counts[k] for k in ("verify_first","research_draft")})
def publish(out,stamp):
    names=("economic-ai-diagnostics.json","economic-ai-planning.json","economic-ai-agents.json","agent-verification.json","forecast.json","data-registry.json")
    raw={n:(out/n).read_bytes() for n in names}
    data={n:json.loads(v) for n,v in raw.items()}
    result=synthesize(*(data[n] for n in names[:-1]),data[names[-1]]["rows"],{n:provenance.sha(v) for n,v in raw.items()})
    result["built"]=stamp
    (out/"research-synthesis.json").write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    import research_hypotheses
    research_hypotheses.publish(out,stamp)
    return result
