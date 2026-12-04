"""Versioned shared data contract for two research projects in a single deployment.

Only explicit, already published datasets are admitted; this is a file interface,
not a new database, live API, or assertion that a dataset is fit for any model.
"""
import json
import provenance

FILE="project-data-contract.json"
SCHEMA=1
PROJECTS={
    "overview":{"name":"Экономический обзор","entry":"index.html","role":"collection_and_analysis"},
    "fasp":{"name":"Федеральное агентство стратегического планирования","entry":"planning-centre.html","role":"experimental_modeling"},
}
# Keys remain stable; changes to their meaning require a schema revision.
GROUPS={
    "observations":("data-registry.json","normalized-observations.json","classification-coverage.json","sector-acquisition.json","source-comparability.json"),
    "methods":("method-passports.json",),
    "balance":("sectors.json","product-sensitivity.json","product-labor-input.json"),
    "literature":("literature.json","economic-doaj-discovery.json","literature-identity.json","health-economics.json","fasp-literature.json"),
    "coordination":("economic-ai-planning.json","economic-ai-agents.json","agent-coordination.json"),
}
def create(out):
    groups={}
    for key,names in GROUPS.items():
        members={}
        for name in names:
            path=out/name
            if not path.is_file() or not path.resolve().is_relative_to(out.resolve()):
                raise ValueError("Shared contract: missing or invalid dataset "+name)
            members[name]=provenance.file_info(path)
        groups[key]=members
    return {"schema":SCHEMA,"projects":PROJECTS,"groups":groups,
            "manifest":"data-manifest.json","transport":"same_release_static_files",
            "policy":"Integrity is not authenticity or model admission. Use official published metrics and source methodologies for official reference; distinguish provider estimates, documentary copies, targets and conditional experiments. Preserve source, period, units, methodology and assumptions; no inferred values from missing observations. User-authored metrics are not official indicators."}

def publish(out):
    data=create(out)
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,sort_keys=True,allow_nan=False),encoding="utf-8")
    return data

def verify(out,manifest):
    raw=json.loads((out/FILE).read_text(encoding="utf-8"))
    if raw!=create(out):
        raise ValueError("Shared contract: dataset or schema mismatch")
    if manifest.get("files",{}).get(FILE)!=provenance.file_info(out/FILE):
        raise ValueError("Shared contract: contract missing from manifest")
    for group in raw["groups"].values():
        for name,info in group.items():
            if manifest["files"].get(name)!=info:
                raise ValueError("Shared contract: manifest mismatch "+name)
    return True
