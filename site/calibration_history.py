"""Bounded memory of reproducible hypothetical experiments, not learned coefficients."""
import json, math, re, html
from datetime import datetime
from pathlib import Path
import provenance
FILE="calibration-history.json"
LIMIT=30
NOTE="История условных экспериментов. Изменение результата при изменении предпосылок не подтверждает их реалистичность."
def stamp(v):
    d=datetime.fromisoformat(v)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def digest(v):
    return provenance.sha(json.dumps(v,sort_keys=True,allow_nan=False,separators=(",",":")).encode())
MODEL_FILES=("analyst-scenario.js","calibration-experiment.js","calibration-grid-publish.js","dynamic-plan.js")
def validate_identity(identity):
    if not isinstance(identity,dict) or set(identity)!={"method","files","fingerprint"} or identity["method"]!="dynamic-2021-grid-v1":raise ValueError("Invalid model identity")
    files=identity["files"]
    if not isinstance(files,dict) or set(files)!=set(MODEL_FILES) or any(not isinstance(v,str) or not re.fullmatch("[a-f0-9]{64}",v) for v in files.values()):raise ValueError("Invalid model code hashes")
    expected=provenance.sha("".join(f"{n}\t{files[n]}\n" for n in MODEL_FILES).encode("ascii"))
    if identity["fingerprint"]!=expected:raise ValueError("Model fingerprint mismatch")
    return identity

def validate_grid(g):
    if g.get("schema")!=1 or g.get("mode")!="hypothetical_sensitivity" or g.get("admission")!="not_admitted" or g.get("balanceYear")!=2021:raise ValueError("Invalid experiment")
    stamp(g["built"])
    if "modelIdentity" in g:validate_identity(g["modelIdentity"])
    if set(g["hashes"])!={"sectors.json"} or not re.fullmatch("[a-f0-9]{64}",g["hashes"]["sectors.json"]):raise ValueError("Invalid digest")
    if g["base"]!={"years":5,"growth":3,"spare":5,"investment":1000,"capitalRatio":3,"depreciation":5,"importLimit":500}:raise ValueError("Unexpected baseline")
    cases=g["cases"]
    if len(cases)!=9 or {(c["capitalRatio"],c["depreciation"]) for c in cases}!={(r,d) for r in (2,3,4) for d in (2,5,8)}:raise ValueError("Invalid grid")
    for c in cases:
        if c.get("assumptionOnly") is not True or len(c["rows"])!=3 or {r["id"] for r in c["rows"]}!={"output","gap","maximin"}:raise ValueError("Invalid strategies")
        for r in c["rows"]:
            if set(r)!={"id","deltaPP","deltaDemand"} or any(type(r[k]) not in (int,float) or not math.isfinite(r[k]) for k in ("deltaPP","deltaDemand")) or abs(r["deltaPP"])>100.000001:raise ValueError("Invalid result")
            if c["capitalRatio"]==3 and c["depreciation"]==5 and (r["deltaPP"]!=0 or r["deltaDemand"]!=0):raise ValueError("Invalid control")
    return g
def key(g):
    return digest({k:v for k,v in g.items() if k!="built"})
def validate(d):
    if d.get("schema")!=1 or d.get("note")!=NOTE or type(d["dropped"]) is not int or d["dropped"]<0 or len(d["entries"])>LIMIT:raise ValueError("Invalid history")
    ids=set()
    for e in d["entries"]:
        g=validate_grid(e["grid"])
        if e["id"]!=key(g) or e["id"] in ids:raise ValueError("Invalid history identity")
        ids.add(e["id"])
    return d
def advance(d,g,built):
    validate(d);validate_grid(g)
    if stamp(g["built"])>stamp(built):raise ValueError("Future experiment")
    k=key(g)
    if not any(e["id"]==k for e in d["entries"]):d["entries"].insert(0,{"id":k,"grid":g})
    d["dropped"]+=max(0,len(d["entries"])-LIMIT)
    d["entries"]=d["entries"][:LIMIT];d["built"]=built
    return validate(d)
def publish(out,previous,built):
    d={"schema":1,"note":NOTE,"entries":[],"dropped":0}
    p=previous/FILE
    if p.exists():
        if p.stat().st_size>1000000:raise ValueError("History too large")
        m=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=m["files"].get(FILE):raise ValueError("History checksum mismatch")
        d=json.loads(p.read_bytes())
    g=json.loads((out/"calibration-grid.json").read_bytes())
    identity=validate_identity(g.get("modelIdentity"))
    if identity["files"]!={n:provenance.file_info(Path(__file__).resolve().parent/n)["sha256"] for n in MODEL_FILES}:raise ValueError("Current calibration code mismatch")
    if g["hashes"]["sectors.json"]!=provenance.sha((out/"sectors.json").read_bytes()):raise ValueError("Balance mismatch")
    d=advance(d,g,built)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    legacy=sum("modelIdentity" not in e["grid"] for e in d["entries"])
    versions={e["grid"]["modelIdentity"]["fingerprint"] for e in d["entries"] if "modelIdentity" in e["grid"]}
    current=d["entries"][0]["grid"].get("modelIdentity") if d["entries"] else None
    detail=('<p>Отпечаток последнего сохранённого эксперимента: <code>'+html.escape(current["fingerprint"])+'</code>.</p>') if current else ''
    return '<section><h2>Память экспериментов</h2><p>'+html.escape(NOTE)+'</p><p>Уникальных наборов: '+str(len(d["entries"]))+'; удалено при ротации: '+str(d["dropped"])+'. Повторные расчёты на неизменных данных и коде не дублируются.</p><p>Версий расчётного кода: '+str(len(versions))+'; старых записей без отпечатка кода: '+str(legacy)+'. Отпечаток связывает четыре файла реализации, но не гарантирует идентичность среды выполнения.</p>'+detail+'<p><a href="'+FILE+'">История результатов (JSON)</a></p></section>'
