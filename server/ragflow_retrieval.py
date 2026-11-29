"""Read-only local RAGFlow retrieval adapter, disabled unless invoked explicitly.

Contract: RAGFlow v1 retrieval API. No browser secrets, uploads, chat history,
redirects or external URLs. Only operator-selected PUBLIC datasets.
"""
import argparse
import http.client
import json
import math
import os
import re
import sys
import unicodedata

MAX_REPLY = 512 * 1024
MAX_QUERY = 2048
MAX_CHUNKS = 6
MAX_CHUNK = 2400
MAX_CONTEXT = 8000
ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
TOKEN = re.compile(r"[!-~]{1,512}")


def config(port, datasets, token):
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError("Invalid local RAGFlow port")
    if not isinstance(datasets, (tuple, list)) or not 1 <= len(datasets) <= 8:
        raise ValueError("Select 1–8 public datasets")
    if any(not isinstance(d, str) or not ID.fullmatch(d) for d in datasets):
        raise ValueError("Invalid dataset identifier")
    if len(set(datasets)) != len(datasets):
        raise ValueError("Duplicate dataset identifier")
    if not isinstance(token, str) or not TOKEN.fullmatch(token):
        raise ValueError("Invalid or missing server token")
    return port, tuple(datasets), token


def query_text(question):
    if not isinstance(question, str) or not question.strip():
        raise ValueError("Empty question")
    question = question.strip()
    if any(unicodedata.category(c) in ("Cc", "Cs") for c in question):
        raise ValueError("Invalid query characters")
    if len(question.encode("utf-8")) > MAX_QUERY:
        raise ValueError("Query too large")
    return question


def clean_text(value, limit):
    if not isinstance(value, str) or len(value) > MAX_REPLY:
        raise ValueError("Invalid text")
    value = "".join(c if unicodedata.category(c) not in ("Cc", "Cs", "Cf") or c in "\n\t" else " " for c in value)
    return value.strip()[:limit]


def normalize(payload, datasets):
    if not isinstance(payload, dict) or type(payload.get("code")) is not int or payload["code"] != 0:
        raise ValueError("Retrieval failed")
    data = payload.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("chunks"), list) or len(data["chunks"]) > MAX_CHUNKS:
        raise ValueError("Invalid chunk list")
    result, seen, remaining = [], set(), MAX_CONTEXT
    for row in data["chunks"]:
        if not isinstance(row, dict):
            raise ValueError("Invalid chunk")
        dataset, document, chunk = (row.get(k) for k in ("dataset_id", "document_id", "id"))
        if any(not isinstance(v, str) or not ID.fullmatch(v) for v in (dataset, document, chunk)):
            raise ValueError("Invalid provenance")
        if dataset not in datasets:
            raise ValueError("Unexpected dataset")
        score = row.get("similarity")
        if type(score) not in (int, float) or not math.isfinite(score) or not -1 <= score <= 1:
            raise ValueError("Invalid similarity")
        title = clean_text(row.get("document_keyword"), 200)
        content = clean_text(row.get("content"), MAX_CHUNK)
        if not title or not content:
            raise ValueError("Empty source")
        key = (dataset, document, chunk)
        if key in seen:
            continue
        seen.add(key)
        # Bound actual UTF-8 bytes, not just character count.
        raw = content.encode("utf-8")[:remaining]
        content = raw.decode("utf-8", errors="ignore").strip()
        if not content:
            continue
        remaining -= len(content.encode("utf-8"))
        result.append({"source_id": "R" + str(len(result) + 1), "dataset_id": dataset,
                       "document_id": document, "chunk_id": chunk, "title": title,
                       "excerpt": content, "similarity": score})
    return result


def retrieve(question, port, datasets, token, connection_factory=http.client.HTTPConnection):
    port, datasets, token = config(port, datasets, token)
    question = query_text(question)
    body = json.dumps({"question": question, "dataset_ids": list(datasets),
                       "page": 1, "page_size": MAX_CHUNKS, "similarity_threshold": 0.2,
                       "keyword": True, "highlight": False,
                       "include_knowledge_compilation": False, "use_kg": False},
                      ensure_ascii=False).encode("utf-8")
    connection = connection_factory("127.0.0.1", port, timeout=12)
    try:
        connection.request("POST", "/api/v1/retrieval", body=body,
                           headers={"Content-Type": "application/json",
                                    "Authorization": "Bearer " + token})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("Retrieval HTTP failure")
        if response.getheader("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            raise ValueError("Unexpected content type")
        raw = response.read(MAX_REPLY + 1)
        if not raw or len(raw) > MAX_REPLY:
            raise ValueError("Invalid response size")
        return normalize(json.loads(raw), datasets)
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confirm-public-datasets", action="store_true", required=True)
    args = parser.parse_args()
    try:
        # Read from stdin rather than exposing the question in process arguments.
        question = sys.stdin.read(MAX_QUERY + 1)
        port = int(os.environ.get("ECONOMIC_AI_RAGFLOW_PORT", "9380"))
        datasets = os.environ.get("ECONOMIC_AI_RAGFLOW_DATASETS", "").split(",")
        token = os.environ.get("ECONOMIC_AI_RAGFLOW_TOKEN", "")
        rows = retrieve(question, port, datasets, token)
    except (OSError, ValueError, TypeError, RecursionError, http.client.HTTPException):
        # Never echo credentials, raw upstream errors or questions.
        print("RAGFlow retrieval failed; check local configuration and service.", file=sys.stderr)
        return 1
    print(json.dumps({"sources": rows, "scope": "Retrieved excerpts; not verified facts."},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
