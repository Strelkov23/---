"""Read-only release recovery verification. Never changes the public site or source archive."""
import argparse,hashlib,json,re
from pathlib import Path
from datetime import datetime
import provenance

def sha_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()

def validate_receipt(r):
    if r.get("schema")!=1 or r.get("status")!="public_verified":raise ValueError("Unverified release")
    for k in ("version","source_revision"):
        if not isinstance(r.get(k),str) or not re.fullmatch("[a-f0-9]{40}",r[k]):raise ValueError("Invalid revision")
    for k in ("manifest_sha256","data_fingerprint"):
        if not isinstance(r.get(k),str) or not re.fullmatch("[a-f0-9]{64}",r[k]):raise ValueError("Invalid fingerprint")
    if type(r.get("run_id")) is not int or r["run_id"]<1 or type(r.get("run_attempt")) is not int or r["run_attempt"]<1:raise ValueError("Invalid run identity")
    if datetime.fromisoformat(r["verified_at"]).tzinfo is None:raise ValueError("Missing timezone")
    files=r.get("analytics_sha256")
    if not isinstance(files,dict) or not files or len(files)>200:raise ValueError("Invalid asset inventory")
    for n,h in files.items():
        if not re.fullmatch(r"[a-zA-Z0-9_-]+\.(?:html|js|css|json|csv|svg|xml|txt)",n) or not isinstance(h,str) or not re.fullmatch("[a-f0-9]{64}",h):raise ValueError("Invalid asset identity")
    if not {"index.html","global-economic-assistant.js","style.css","scenario.html","analyst-cockpit.html"}<=files.keys():raise ValueError("Missing critical assets")
    return r

def verify(folder,r):
    validate_receipt(r)
    folder=folder.resolve()
    def file(name):
        p=folder/name
        if not p.is_file() or not p.resolve().is_relative_to(folder):raise ValueError("Missing recovery asset: "+name)
        return p
    for name,key in (("version.txt","version"),("source-version.txt","source_revision")):
        if file(name).read_text(encoding="utf-8").strip()!=r[key]:raise ValueError("Recovery version mismatch")
    raw=file("data-manifest.json").read_bytes()
    if provenance.sha(raw)!=r["manifest_sha256"]:raise ValueError("Recovery manifest mismatch")
    m=json.loads(raw)
    if m.get("source_revision")!=r["source_revision"] or m.get("data_fingerprint")!=r["data_fingerprint"]:raise ValueError("Recovery source mismatch")
    provenance.validate(folder,m)
    for name,h in r["analytics_sha256"].items():
        if sha_file(file(name))!=h:raise ValueError("Recovery asset mismatch: "+name)
    return dict(schema=1,status="verified_local_recovery_candidate",version=r["version"],source_revision=r["source_revision"],
                data_fingerprint=r["data_fingerprint"],run_id=r["run_id"],verified_data_files=len(m["files"]),
                verified_analytics_files=len(r["analytics_sha256"]),deployment="not_performed",archive="not_modified")

def main():
    p=argparse.ArgumentParser()
    p.add_argument("folder",type=Path);p.add_argument("receipt",type=Path);p.add_argument("output",type=Path)
    a=p.parse_args()
    if a.receipt.stat().st_size>256*1024:raise ValueError("Receipt too large")
    result=verify(a.folder,json.loads(a.receipt.read_bytes()))
    a.output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(result,ensure_ascii=False))
if __name__=="__main__":main()
