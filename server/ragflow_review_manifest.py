"""Assemble an approved corpus manifest from pinned Docling drafts.

Local-only operation. No automatic approval, network access or publication.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

from ragflow_corpus_sync import MAX_MANIFEST, MAX_ROWS, SHA, prepare
from ragflow_pdf_prepare import read_limited, exclusive_write, approval
from docling_worker import MAX_OUTPUT, MAX_INPUT, validate_input

PLAN_LIMIT = 65536
FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}")
ENTRY_FIELDS = {"draft", "draft_sha256", "original", "original_sha256",
                "approval", "approval_sha256", "approved_public",
                "reviewed_pages", "reviewed_tables", "reviewed_rights_and_date"}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def pinned_file(root, name, expected, limit):
    if (not isinstance(name, str) or not FILE.fullmatch(name)
            or not isinstance(expected, str) or not SHA.fullmatch(expected)):
        raise ValueError("Invalid pinned file")
    raw = read_limited(root / name, limit)
    if sha(raw) != expected:
        raise ValueError("Pinned file changed")
    return raw


def reviewed_document(root, entry):
    if (not isinstance(entry, dict) or set(entry) != ENTRY_FIELDS
            or any(entry[k] is not True for k in ("approved_public", "reviewed_pages",
                                                "reviewed_tables", "reviewed_rights_and_date"))):
        raise ValueError("Explicit review required")
    raw = pinned_file(root, entry["original"], entry["original_sha256"], MAX_INPUT)
    validate_input(raw, "pdf")
    meta = approval(json.loads(pinned_file(root, entry["approval"], entry["approval_sha256"], 16384)))
    if meta["expected_sha256"] != entry["original_sha256"]:
        raise ValueError("Approval not pinned to original")
    draft = json.loads(pinned_file(root, entry["draft"], entry["draft_sha256"], MAX_OUTPUT))
    if (not isinstance(draft, dict) or set(draft) != {
            "schema", "candidate_id", "original_sha256", "pages", "empty_pages",
            "table_count", "ocr", "document", "scope"}
            or draft["schema"] != "economic-corpus-draft-v1"
            or draft["candidate_id"] != meta["candidate_id"]
            or draft["original_sha256"] != entry["original_sha256"]
            or draft["ocr"] is not False
            or type(draft["pages"]) is not int or not 1 <= draft["pages"] <= 80
            or type(draft["empty_pages"]) is not int or not 0 <= draft["empty_pages"] < draft["pages"]
            or type(draft["table_count"]) is not int or not 0 <= draft["table_count"] <= 10000
            or not isinstance(draft["document"], dict)
            or draft["document"].get("approved_public") is not False):
        raise ValueError("Invalid unapproved draft")
    document = draft["document"]
    for key in ("source_id", "title", "publication_date", "rights_basis"):
        if document.get(key) != meta[key]:
            raise ValueError("Metadata changed after approval")
    if document.get("source_url") != meta["url"]:
        raise ValueError("Source changed")
    text = document.get("text")
    if not isinstance(text, str):
        raise ValueError("Invalid text")
    markers = re.findall(r"(?m)^\[Страница ([0-9]+)\]$", text)
    if markers != [str(i) for i in range(1, draft["pages"] + 1)]:
        raise ValueError("Page sequence mismatch")
    result = {**document, "approved_public": True}
    prepare({"schema": "economic-public-corpus-v1", "documents": [result]})
    return result


def assemble(root, plan, previous=None):
    if (not isinstance(plan, dict) or set(plan) != {"schema", "entries"}
            or plan["schema"] != "economic-corpus-review-v1"
            or not isinstance(plan["entries"], list) or not 1 <= len(plan["entries"]) <= MAX_ROWS):
        raise ValueError("Invalid review plan")
    current = {}
    if previous is not None:
        prepare(previous)
        current = {row["source_id"]: row for row in previous["documents"]}
    seen = set()
    for entry in plan["entries"]:
        row = reviewed_document(root, entry)
        sid = row["source_id"]
        if sid in seen:
            raise ValueError("Duplicate reviewed source")
        seen.add(sid)
        old = current.get(sid)
        if old is not None and (old["source_url"] != row["source_url"]
                                or old["publication_date"] > row["publication_date"]):
            raise ValueError("Source URL changed or publication date regressed")
        current[sid] = row
    result = {"schema": "economic-public-corpus-v1",
              "documents": [current[k] for k in sorted(current)]}
    prepare(result)
    raw = json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    if len(raw) > MAX_MANIFEST:
        raise ValueError("Combined corpus too large")
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-dir", required=True)
    parser.add_argument("--plan", required=True)
    parser.add_argument("--previous")
    parser.add_argument("--output", required=True)
    parser.add_argument("--confirm-reviewed", action="store_true", required=True)
    args = parser.parse_args()
    try:
        root = Path(args.work_dir).resolve(strict=True)
        if not root.is_dir():
            raise ValueError("Missing work directory")
        plan = json.loads(read_limited(args.plan, PLAN_LIMIT))
        previous = json.loads(read_limited(args.previous, MAX_MANIFEST)) if args.previous else None
        raw = assemble(root, plan, previous)
        exclusive_write(args.output, raw)
    except (OSError, ValueError, TypeError, RecursionError):
        print("Manifest assembly stopped; previous manifest was not modified.", file=sys.stderr)
        return 1
    print(json.dumps({"state": "reviewed_manifest_prepared", "sha256": sha(raw),
                      "documents": len(json.loads(raw)["documents"])}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
