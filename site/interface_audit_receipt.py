"""Content-addressed audit receipts for local built snapshots, not deployment attestations."""
import hashlib,json,re
from pathlib import Path
from datetime import datetime,timezone
import provenance

def hash_ok(v):
    return isinstance(v,str) and re.fullmatch(r"[a-f0-9]{64}",v) is not None

def receipt(report,manifest_raw,audit_raw,revision,browser,stamp,themes):
    m=json.loads(manifest_raw)
    if m.get("schema")!="1" or not isinstance(m.get("files"),dict) or not m["files"]:raise ValueError("Invalid manifest")
    if not isinstance(revision,str) or not re.fullmatch(r"[a-f0-9]{40}",revision) or m.get("source_revision")!=revision:raise ValueError("Source revision mismatch")
    if not hash_ok(m.get("data_fingerprint")) or provenance.fingerprint(m["files"])!=m["data_fingerprint"]:raise ValueError("Manifest fingerprint mismatch")
    if not isinstance(browser,str) or not re.fullmatch(r"[0-9.]{1,60}",browser):raise ValueError("Invalid browser version")
    if datetime.fromisoformat(stamp).tzinfo is None or themes not in ("light","light_dark"):raise ValueError("Invalid audit context")
    rows=json.loads(report)
    if not isinstance(rows,list) or not rows:raise ValueError("Invalid audit report")
    return dict(schema=1,mode="local_snapshot_audit",source_revision=revision,manifest_sha256=provenance.sha(manifest_raw),
                data_fingerprint=m["data_fingerprint"],report_sha256=provenance.sha(report),audit_sha256=provenance.sha(audit_raw),
                browser=browser,completed=stamp,themes=themes,measurements=len(rows))

def publish(folder,public,audit_path,browser,both_themes):
    manifest=(public/"data-manifest.json").read_bytes()
    m=json.loads(manifest)
    revision=m.get("source_revision")
    # A local ad-hoc build may have no repository revision. Do not invent it.
    if revision is None:
        result=dict(schema=1,mode="unversioned_local_audit",reason="missing_source_revision")
    else:
        source=public/"source-version.txt"
        if source.is_file() and source.read_text(encoding="utf-8").strip()!=revision:raise ValueError("Source marker mismatch")
        result=receipt((folder/"report.json").read_bytes(),manifest,audit_path.read_bytes(),revision,browser,
                       datetime.now(timezone.utc).isoformat(),"light_dark" if both_themes else "light")
    (folder/"audit-receipt.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    return result

def verify_report(receipt_data,raw):
    if receipt_data.get("schema")!=1 or receipt_data.get("mode")!="local_snapshot_audit" or not hash_ok(receipt_data.get("report_sha256")) or receipt_data["report_sha256"]!=provenance.sha(raw):
        raise ValueError("Audit report identity mismatch")
    return True
