"""Scheduled staging-only sync with conservative, read-only chunk sampling.

Never publishes, deletes, promotes or modifies the public retrieval allowlist.
"""
import argparse
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import tempfile
import sys
import http.client

from ragflow_corpus_sync import Client, load_manifest, run_sync, SOURCE, SHA
from ragflow_retrieval import ID

SCHEMA = "economic-corpus-refresh-v1"
MAX_STATE = 65536
MAX_SAMPLE = 3


def normalized(text):
    return " ".join(text.split())


def audit_chunks(client, item, document_id):
    if not isinstance(document_id, str) or not ID.fullmatch(document_id):
        raise ValueError("Invalid document ID")
    data = client.request("GET", "/documents/" + document_id + "/chunks?page=1&page_size=3")
    if not isinstance(data, dict):
        raise ValueError("Invalid chunk response")
    doc, chunks, total = data.get("doc"), data.get("chunks"), data.get("total")
    if (not isinstance(doc, dict) or doc.get("id") != document_id
            or doc.get("dataset_id") != client.dataset or doc.get("name") != item["name"]
            or str(doc.get("run")) not in ("3", "DONE")
            or type(doc.get("chunk_count")) is not int or type(total) is not int
            or not 1 <= total or total != doc["chunk_count"]
            or not isinstance(chunks, list) or len(chunks) != min(total, MAX_SAMPLE)):
        raise ValueError("Chunk index mismatch")
    original = normalized(item["body"].decode("utf-8"))
    seen = set()
    for chunk in chunks:
        if not isinstance(chunk, dict):
            raise ValueError("Invalid chunk")
        cid, content = chunk.get("id"), chunk.get("content")
        if (not isinstance(cid, str) or not ID.fullmatch(cid) or cid in seen
                or chunk.get("document_id") != document_id
                or chunk.get("docnm_kwd") != item["name"] or chunk.get("available") is not True
                or not isinstance(content, str) or not 1 <= len(content) <= 30000):
            raise ValueError("Invalid chunk provenance")
        seen.add(cid)
        text = normalized(content)
        # Exact whitespace-normalized containment, deliberately not fuzzy.
        # A parser that transforms text requires manual review instead.
        if not text or text not in original:
            raise ValueError("Sample differs from source")
    return {"sampled_chunks": len(chunks), "reported_chunks": total}


def read_candidate(path):
    if not path.exists():
        return None
    with path.open("rb") as f:
        raw = f.read(MAX_STATE + 1)
    if len(raw) > MAX_STATE:
        raise ValueError("Candidate too large")
    data = json.loads(raw)
    if (not isinstance(data, dict) or data.get("schema") != SCHEMA
            or data.get("state") != "sampled_candidate"
            or not isinstance(data.get("dataset"), str) or not ID.fullmatch(data["dataset"])
            or not isinstance(data.get("documents"), list)
            or not 1 <= len(data["documents"]) <= 20):
        raise ValueError("Invalid previous candidate")
    seen = set()
    for row in data["documents"]:
        if (not isinstance(row, dict) or not isinstance(row.get("source_id"), str)
                or not SOURCE.fullmatch(row["source_id"]) or row["source_id"] in seen
                or not isinstance(row.get("version_sha256"), str) or not SHA.fullmatch(row["version_sha256"])
                or not isinstance(row.get("publication_date"), str)
                or dt.date.fromisoformat(row["publication_date"]).isoformat() != row["publication_date"]
                or row.get("state") != "sampled"):
            raise ValueError("Invalid prior document")
        seen.add(row["source_id"])
    return data


def check_continuity(items, prior, dataset):
    if prior is None:
        return
    if prior["dataset"] != dataset:
        raise ValueError("Dataset changed; separate state directory required")
    current = {item["source_id"]: item for item in items}
    for old in prior["documents"]:
        new = current.get(old["source_id"])
        if new is None or new["publication_date"] < old["publication_date"]:
            raise ValueError("Source removed or date regressed")


def atomic_json(path, value):
    raw = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False).encode("utf-8") + b"\n"
    if len(raw) > MAX_STATE:
        raise ValueError("Report too large")
    fd, name = tempfile.mkstemp(prefix=".corpus-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def refresh(items, client, directory):
    directory = Path(directory)
    previous = read_candidate(directory / "last-sampled.json")
    check_continuity(items, previous, client.dataset)
    reports = run_sync(items, client, True)
    if len(reports) != len(items):
        raise ValueError("Incomplete sync report")
    rows = []
    for item, report in zip(items, reports):
        if report["source_id"] != item["source_id"] or report["version_sha256"] != item["version_sha256"]:
            raise ValueError("Unexpected sync report")
        row = {**report, "publication_date": item["publication_date"]}
        if row["state"] == "indexed_reported":
            try:
                row.update(audit_chunks(client, item, row["document_id"]))
                row["state"] = "sampled"
            except (OSError, ValueError, TypeError, RecursionError, http.client.HTTPException):
                row["state"] = "sample_needs_review"
        rows.append(row)
    complete = all(row["state"] == "sampled" for row in rows)
    result = {"schema": SCHEMA, "dataset": client.dataset,
              "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
              "state": "sampled_candidate" if complete else "incomplete",
              "documents": rows,
              "scope": "Staging only; first-page exact-text sample, not factual or publication approval."}
    atomic_json(directory / "latest-refresh.json", result)
    if complete:
        atomic_json(directory / "last-sampled.json", result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest")
    parser.add_argument("--state-dir", required=True)
    parser.add_argument("--confirm-reviewed-staging", action="store_true", required=True)
    args = parser.parse_args()
    try:
        directory = Path(args.state_dir).resolve(strict=True)
        if not directory.is_dir():
            raise ValueError("Missing state directory")
        # Same lock path must be used by manual corpus sync on this dataset.
        with (directory / "corpus.lock").open("a", encoding="utf-8") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            items = load_manifest(args.manifest)
            client = Client(int(os.getenv("ECONOMIC_AI_RAGFLOW_PORT", "9380")),
                            os.getenv("ECONOMIC_AI_RAGFLOW_STAGING_DATASET", ""),
                            os.getenv("ECONOMIC_AI_RAGFLOW_INGEST_TOKEN", ""),
                            os.getenv("ECONOMIC_AI_RAGFLOW_DATASETS", "").split(","))
            result = refresh(items, client, directory)
    except (OSError, ValueError, TypeError, RecursionError, http.client.HTTPException):
        # Do not log prompts, credentials, source text or upstream payloads.
        print("Staging refresh stopped; prior sampled candidate not intentionally replaced.", file=sys.stderr)
        return 1
    counts = {}
    for row in result["documents"]:
        counts[row["state"]] = counts.get(row["state"], 0) + 1
    print(json.dumps({"state": result["state"], "counts": counts}))
    return 0 if result["state"] == "sampled_candidate" else 2


if __name__ == "__main__":
    sys.exit(main())
