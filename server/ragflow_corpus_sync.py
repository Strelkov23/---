"""Bounded administrator-only sync of reviewed public text to a staging dataset.
No crawler, no deletion, no promotion, no browser files or chat history.
"""
import argparse
import datetime as dt
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import sys
import unicodedata
from urllib.parse import urlencode, urlsplit

from ragflow_retrieval import config, ID

MAX_MANIFEST = 2 * 1024 * 1024
MAX_TEXT = 100000
MAX_ROWS = 20
MAX_RESPONSE = 512 * 1024
FIELDS = {"source_id", "title", "source_url", "publication_date", "rights_basis",
          "approved_public", "text", "text_sha256"}
SOURCE = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
SHA = re.compile(r"[0-9a-f]{64}")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def clean(value, maxlen, multiline=False):
    if not isinstance(value, str) or not value.strip() or len(value) > maxlen:
        raise ValueError("Invalid text field")
    if any(unicodedata.category(c) in ("Cc", "Cs", "Cf") and
           not (multiline and c in "\n\t\r") for c in value):
        raise ValueError("Invalid text characters")
    return value


def prepare(manifest):
    if not isinstance(manifest, dict) or set(manifest) != {"schema", "documents"} or manifest["schema"] != "economic-public-corpus-v1":
        raise ValueError("Invalid manifest")
    rows = manifest["documents"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_ROWS:
        raise ValueError("Invalid document count")
    result, ids, hashes = [], set(), set()
    for row in rows:
        if not isinstance(row, dict) or set(row) != FIELDS or row["approved_public"] is not True:
            raise ValueError("Document needs explicit public approval")
        sid = row["source_id"]
        if not isinstance(sid, str) or not SOURCE.fullmatch(sid) or sid in ids:
            raise ValueError("Invalid or duplicate source")
        title = clean(row["title"], 200)
        url = clean(row["source_url"], 500)
        parsed = urlsplit(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username is not None or parsed.password is not None or parsed.fragment or any(c.isspace() or c == "\\" for c in url):
            raise ValueError("Invalid source URL")
        # URL is provenance only; this tool never follows it.
        day = row["publication_date"]
        if not isinstance(day, str) or dt.date.fromisoformat(day).isoformat() != day:
            raise ValueError("Invalid publication date")
        rights = clean(row["rights_basis"], 240)
        text = clean(row["text"], MAX_TEXT, multiline=True)
        raw = text.encode("utf-8")
        sha = row["text_sha256"]
        if len(raw) > MAX_TEXT or not isinstance(sha, str) or not SHA.fullmatch(sha) or digest(raw) != sha:
            raise ValueError("Text hash or size mismatch")
        if sha in hashes:
            raise ValueError("Duplicate text across sources; review provenance")
        ids.add(sid)
        hashes.add(sha)
        body = ("Title: " + title + "\nSource: " + url + "\nPublished: " + day +
                "\nRights basis: " + rights + "\nSource ID: " + sid +
                "\nText SHA-256: " + sha + "\n\n" + text).encode("utf-8")
        version = digest(body)
        result.append({"source_id": sid, "text_sha256": sha, "version_sha256": version,
                       "name": "econ-" + sid + "-" + version + ".txt", "publication_date": day, "body": body})
    return sorted(result, key=lambda x: x["source_id"])


def load_manifest(path):
    with open(path, "rb") as f:
        raw = f.read(MAX_MANIFEST + 1)
    if len(raw) > MAX_MANIFEST:
        raise ValueError("Manifest too large")
    return prepare(json.loads(raw.decode("utf-8")))


def staging_config(port, dataset, token, public_datasets):
    port, (dataset,), token = config(port, [dataset], token)
    if dataset in public_datasets:
        raise ValueError("Staging dataset must not be in retrieval allowlist")
    return port, dataset, token


class Client:
    def __init__(self, port, dataset, token, public_datasets=(), factory=http.client.HTTPConnection):
        self.port, self.dataset, self.token = staging_config(port, dataset, token, public_datasets)
        self.factory = factory
        self.path = "/api/v1/datasets/" + self.dataset

    def request(self, method, suffix, body=None, mime="application/json", binary=False):
        conn = self.factory("127.0.0.1", self.port, timeout=20)
        try:
            conn.request(method, self.path + suffix, body=body,
                         headers={"Authorization": "Bearer " + self.token, "Content-Type": mime})
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError("RAGFlow HTTP failure")
            raw = response.read(MAX_RESPONSE + 1)
            if len(raw) > MAX_RESPONSE or not raw:
                raise ValueError("Invalid response size")
            if binary:
                return raw
            if response.getheader("Content-Type", "").split(";")[0].strip().lower() != "application/json":
                raise ValueError("Unexpected response type")
            data = json.loads(raw)
            if not isinstance(data, dict) or type(data.get("code")) is not int or data["code"] != 0:
                raise ValueError("RAGFlow API failure")
            return data.get("data")
        finally:
            conn.close()

    def find(self, name):
        data = self.request("GET", "/documents?" + urlencode({"name": name, "page": 1, "page_size": 2}))
        if not isinstance(data, dict) or not isinstance(data.get("docs"), list):
            raise ValueError("Invalid list response")
        rows = data["docs"]
        total = data.get("total_datasets")
        if type(total) is not int or total != len(rows) or len(rows) > 1:
            raise ValueError("Ambiguous document lookup")
        if not rows:
            return None
        row = rows[0]
        if (not isinstance(row, dict) or row.get("name") != name
                or row.get("knowledgebase_id", row.get("dataset_id")) != self.dataset
                or not isinstance(row.get("id"), str) or not ID.fullmatch(row["id"])):
            raise ValueError("Unexpected document")
        return row

    def verify_bytes(self, document, item):
        raw = self.request("GET", "/documents/" + document["id"], binary=True)
        if digest(raw) != item["version_sha256"]:
            raise ValueError("Remote file hash mismatch")

    def upload(self, item):
        boundary = "econ-" + secrets.token_hex(24)
        head = ('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' +
                item["name"] + '"\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n').encode("ascii")
        body = head + item["body"] + ("\r\n--" + boundary + "--\r\n").encode("ascii")
        data = self.request("POST", "/documents", body, "multipart/form-data; boundary=" + boundary)
        if not isinstance(data, list) or len(data) != 1 or not isinstance(data[0], dict):
            raise ValueError("Unexpected upload result")
        row = data[0]
        if (row.get("name") != item["name"] or row.get("dataset_id") != self.dataset
                or not isinstance(row.get("id"), str) or not ID.fullmatch(row["id"])):
            raise ValueError("Unexpected uploaded document")
        return row

    def parse(self, document):
        self.request("POST", "/chunks", json.dumps({"document_ids": [document["id"]]}).encode())


def run_sync(items, client=None, apply=False):
    """Plan without network by default; apply at most MAX_ROWS items, stop on ambiguity."""
    reports = []
    for item in items:
        report = {k: item[k] for k in ("source_id", "text_sha256", "version_sha256", "name")}
        if not apply:
            reports.append({**report, "state": "planned"})
            continue
        row = client.find(item["name"])
        if row is None:
            row = client.upload(item)
            # Even newly uploaded bytes must match before scheduling.
            client.verify_bytes(row, item)
            client.parse(row)
            reports.append({**report, "document_id": row["id"], "state": "parse_requested"})
            continue
        client.verify_bytes(row, item)
        state = str(row.get("run"))
        if state in ("0", "UNSTART"):
            client.parse(row)
            status = "parse_requested"
        elif state in ("3", "DONE") and type(row.get("chunk_count")) is int and row["chunk_count"] > 0:
            status = "indexed_reported"
        elif state in ("1", "5", "RUNNING", "SCHEDULE"):
            status = "pending"
        else:
            status = "needs_review"
        reports.append({**report, "document_id": row["id"], "state": status})
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--confirm-reviewed-public", action="store_true")
    parser.add_argument("--lock-file", help="Operator-owned lock path; required with --apply")
    args = parser.parse_args()
    try:
        items = load_manifest(args.manifest)
        if args.apply:
            if not args.confirm_reviewed_public or not args.lock_file:
                raise ValueError("Explicit approval and lock required")
            port = int(os.getenv("ECONOMIC_AI_RAGFLOW_PORT", "9380"))
            dataset = os.getenv("ECONOMIC_AI_RAGFLOW_STAGING_DATASET", "")
            token = os.getenv("ECONOMIC_AI_RAGFLOW_INGEST_TOKEN", "")
            public = os.getenv("ECONOMIC_AI_RAGFLOW_DATASETS", "").split(",")
            client = Client(port, dataset, token, public)
            # Linux advisory lock prevents overlapping runs using this same path.
            with open(args.lock_file, "a", encoding="utf-8") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                rows = run_sync(items, client, True)
        else:
            rows = run_sync(items)
    except (OSError, ValueError, TypeError, RecursionError, http.client.HTTPException):
        print("Corpus sync stopped; inspect staging dataset before retrying. No deletion attempted.", file=sys.stderr)
        return 1
    print(json.dumps({"documents": rows, "mode": "staging" if args.apply else "plan",
                      "scope": "No automatic publication or claim of factual accuracy."}, ensure_ascii=False, indent=2))
    return 0 if all(row["state"] != "needs_review" for row in rows) else 2


if __name__ == "__main__":
    sys.exit(main())
