"""Prepare reviewed public PDF candidates for offline Docling extraction.

Network fetch and offline extraction are separate CLI operations.
Output is an unapproved draft, never a corpus import manifest.
"""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import urlsplit

from docling_worker import MAX_INPUT, MAX_OUTPUT, validate_input, convert_bytes, encode_result
from ragflow_discovery import safe_url
from ragflow_corpus_sync import SOURCE, SHA

# Reuse the project's bounded HTTPS transport, not a second crawler.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "site"))
from source_transport import download

MAX_TEXT = 100000
MAX_APPROVAL = 16384
FIELDS = {"schema", "candidate_id", "feed", "url", "source_id", "title",
          "publication_date", "rights_basis", "approved_download", "expected_sha256"}


def text_field(value, size):
    if (not isinstance(value, str) or not value.strip() or len(value) > size
            or any(unicodedata.category(c) in ("Cc", "Cs", "Cf") for c in value)):
        raise ValueError("Invalid metadata")
    return value.strip()


def approval(value):
    if (not isinstance(value, dict) or set(value) != FIELDS
            or value["schema"] != "economic-pdf-download-v1"
            or value["approved_download"] is not True):
        raise ValueError("Explicit operator approval required")
    if value["feed"] not in ("corporate", "corporate_catalog", "regional_projects", "research"):
        raise ValueError("Unknown source family")
    url = safe_url(value["url"], value["feed"])
    if not urlsplit(url).path.lower().endswith(".pdf"):
        raise ValueError("Only direct PDF links supported")
    candidate_id = hashlib.sha256(url.encode()).hexdigest()[:24]
    if value["candidate_id"] != candidate_id:
        raise ValueError("Candidate ID mismatch")
    if not isinstance(value["source_id"], str) or not SOURCE.fullmatch(value["source_id"]):
        raise ValueError("Invalid source ID")
    day = value["publication_date"]
    if not isinstance(day, str) or dt.date.fromisoformat(day).isoformat() != day:
        raise ValueError("Publication date must be verified")
    sha = value["expected_sha256"]
    if sha is not None and (not isinstance(sha, str) or not SHA.fullmatch(sha)):
        raise ValueError("Invalid expected hash")
    return {**value, "title": text_field(value["title"], 200),
            "rights_basis": text_field(value["rights_basis"], 240)}


def read_limited(path, limit):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError("Regular local file required")
    with path.open("rb") as f:
        raw = f.read(limit + 1)
    if not raw or len(raw) > limit:
        raise ValueError("File size limit")
    return raw


def fetch_pdf(meta, fetcher=download):
    meta = approval(meta)
    url = meta["url"]
    parsed = urlsplit(url)
    # Strict exact path and final URL, even within an approved host.
    payload = fetcher(url, hosts=(parsed.hostname,), max_bytes=MAX_INPUT,
                      timeout=20, path_check=lambda path: path == parsed.path)
    if payload.requested_url != url or payload.final_url != url or payload.media_type != "application/pdf":
        raise ValueError("Unexpected response URL or media type")
    raw = payload.raw
    validate_input(raw, "pdf")
    sha = hashlib.sha256(raw).hexdigest()
    if payload.sha256 != sha or meta["expected_sha256"] is not None and meta["expected_sha256"] != sha:
        raise ValueError("PDF hash mismatch")
    return raw, sha


def make_draft(meta, raw, artifacts, converter=convert_bytes):
    meta = approval(meta)
    validate_input(raw, "pdf")
    sha = hashlib.sha256(raw).hexdigest()
    # Extraction requires the operator to have pinned the exact downloaded bytes.
    if meta["expected_sha256"] != sha:
        raise ValueError("Pin and review the original PDF hash before conversion")
    parsed = converter(raw, "pdf", artifacts)
    encode_result(parsed)
    if (not isinstance(parsed, dict) or set(parsed) != {"schema", "format", "sections", "table_count", "ocr"}
            or parsed["schema"] != "economic-docling-v1" or parsed["format"] != "pdf"
            or parsed["ocr"] is not False or type(parsed["table_count"]) is not int
            or not 0 <= parsed["table_count"] <= 10000
            or not isinstance(parsed["sections"], list) or not 1 <= len(parsed["sections"]) <= 80):
        raise ValueError("Invalid conversion result")
    pages = []
    for index, row in enumerate(parsed["sections"], 1):
        if (not isinstance(row, dict) or set(row) != {"page", "text"}
                or type(row["page"]) is not int or row["page"] != index or not isinstance(row["text"], str)):
            raise ValueError("Invalid page mapping")
        text = row["text"]
        if any(unicodedata.category(c) in ("Cc", "Cs", "Cf") and c not in "\n\t\r" for c in text):
            raise ValueError("Invalid extracted text characters")
        pages.append("[Страница " + str(index) + "]\n" + text.strip())
    if not any(row["text"].strip() for row in parsed["sections"]):
        raise ValueError("No text extracted")
    text = "\n\n".join(pages)
    raw_text = text.encode("utf-8")
    if len(raw_text) > MAX_TEXT:
        raise ValueError("Text exceeds corpus limit; manual segmentation needed")
    return {"schema": "economic-corpus-draft-v1",
            "candidate_id": meta["candidate_id"], "original_sha256": sha,
            "pages": len(pages), "empty_pages": sum(not row["text"].strip() for row in parsed["sections"]),
            "table_count": parsed["table_count"], "ocr": False,
            "document": {"source_id": meta["source_id"], "title": meta["title"],
                         "source_url": meta["url"], "publication_date": meta["publication_date"],
                         "rights_basis": meta["rights_basis"], "approved_public": False,
                         "text": text, "text_sha256": hashlib.sha256(raw_text).hexdigest()},
            "scope": "Draft only: compare pages, tables, rights and dates before approval."}


def exclusive_write(path, raw):
    import os
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("approval")
    sub = parser.add_subparsers(dest="action", required=True)
    fetch = sub.add_parser("fetch")
    fetch.add_argument("--output", required=True)
    extract = sub.add_parser("extract")
    extract.add_argument("--input", required=True)
    extract.add_argument("--artifacts", required=True)
    extract.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        meta = approval(json.loads(read_limited(args.approval, MAX_APPROVAL)))
        if args.action == "fetch":
            raw, sha = fetch_pdf(meta)
            exclusive_write(args.output, raw)
            print(json.dumps({"original_sha256": sha, "state": "downloaded_not_reviewed"}))
        else:
            raw = read_limited(args.input, MAX_INPUT)
            draft = make_draft(meta, raw, args.artifacts)
            encoded = json.dumps(draft, ensure_ascii=False, allow_nan=False).encode("utf-8")
            if len(encoded) > MAX_OUTPUT:
                raise ValueError("Draft size limit")
            exclusive_write(args.output, encoded)
            print(json.dumps({"state": "draft_not_approved", "pages": draft["pages"],
                              "empty_pages": draft["empty_pages"]}))
    except Exception:
        print("PDF preparation stopped; check approval, source, hashes and offline converter.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
