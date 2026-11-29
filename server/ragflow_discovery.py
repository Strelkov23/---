"""Discover review candidates from the site's existing published archive.

Metadata only. No fetching arbitrary URLs, no inferred publication dates,
no automatic rights approval, no upload to RAGFlow.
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

from ragflow_refresh import atomic_json

FEEDS = {
    "economic-corporate-discovery.json": "corporate",
    "corporate-discovery.json": "corporate_catalog",
    "economic-web-crawl.json": "research",
    "project-source-discovery.json": "regional_projects",
}
MAX_INPUT = 1024 * 1024
MAX_ROWS = 1000
MAX_QUEUE = 40
HEX = re.compile(r"[0-9a-f]{64}")
HOSTS = {
    "corporate": {"www.novatek.ru", "report.rosatom.ru"},
    "corporate_catalog": {"www.x5.ru", "ir.yandex.ru", "ir.ozon.com", "nornickel.ru", "www.phosagro.ru"},
    "research": {"www.federalreserve.gov"},
    "regional_projects": {"invest-don.com", "investinperm.permkrai.ru", "adm-nmar.ru"},
}


def read_bytes(path):
    with path.open("rb") as f:
        raw = f.read(MAX_INPUT + 1)
    if not raw or len(raw) > MAX_INPUT:
        raise ValueError("Invalid archive file size")
    return raw


def verified_feed(root, manifest, name):
    metadata = manifest["files"].get(name)
    if (not isinstance(metadata, dict) or type(metadata.get("bytes")) is not int
            or not isinstance(metadata.get("sha256"), str) or not HEX.fullmatch(metadata["sha256"])):
        raise ValueError("Missing manifest entry")
    raw = read_bytes(root / name)
    if len(raw) != metadata["bytes"] or hashlib.sha256(raw).hexdigest() != metadata["sha256"]:
        raise ValueError("Archive hash mismatch")
    payload = json.loads(raw)
    if not isinstance(payload, dict) or type(payload.get("schema")) is not int or payload["schema"] != 1:
        raise ValueError("Invalid feed schema")
    return payload


def stamp(value):
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError("Invalid observation time")
    time = dt.datetime.fromisoformat(value)
    if time.tzinfo is None:
        raise ValueError("Missing timezone")
    return time.astimezone(dt.timezone.utc).isoformat()


def safe_title(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 500:
        raise ValueError("Invalid candidate title")
    if any(unicodedata.category(c) in ("Cc", "Cs", "Cf") for c in value):
        raise ValueError("Invalid title characters")
    return value.strip()


def safe_url(value, feed):
    if not isinstance(value, str) or not 1 <= len(value) <= 500:
        raise ValueError("Invalid URL")
    if any(c.isspace() or c == "\\" or unicodedata.category(c) in ("Cc", "Cs", "Cf") for c in value):
        raise ValueError("Invalid URL characters")
    url = urlsplit(value)
    if (url.scheme != "https" or url.hostname not in HOSTS[feed] or url.username is not None
            or url.password is not None or url.port is not None or url.fragment or not url.path.startswith("/")):
        raise ValueError("URL outside reviewed source hosts")
    return value


def candidate(url, title, observed, feed, first=None):
    url = safe_url(url, feed)
    checked = stamp(observed)
    first = stamp(first) if first is not None else None
    if first is not None and first > checked:
        raise ValueError("Observation order reversed")
    return {"candidate_id": hashlib.sha256(url.encode()).hexdigest()[:24],
            "url": url, "title": safe_title(title), "feed": feed,
            "first_seen": first, "observed_at": checked,
            "publication_date": None, "approved_public": False,
            "state": "needs_source_and_rights_review"}


def extract(payload, feed):
    rows = payload.get("rows")
    if not isinstance(rows, dict) or len(rows) > MAX_ROWS:
        raise ValueError("Invalid archive rows")
    found, skipped = [], 0
    def add(url, title, observed, first=None):
        nonlocal skipped
        try:
            found.append(candidate(url, title, observed, feed, first))
        except (ValueError, TypeError, OverflowError):
            skipped += 1
    if feed in ("corporate", "research"):
        for url, row in rows.items():
            if not isinstance(row, dict):
                skipped += 1
                continue
            if feed == "research" and payload.get("status") != "ok":
                skipped += 1
                continue
            if feed == "corporate":
                source = payload.get("sources", {}).get(row.get("company")) if isinstance(payload.get("sources"), dict) and isinstance(row.get("company"), str) else None
                if not isinstance(source, dict) or source.get("status") != "ok" or row.get("url") != url:
                    skipped += 1
                    continue
            add(url, row.get("title"), row.get("last_seen"), row.get("first_seen"))
    else:
        for row in rows.values():
            if not isinstance(row, dict) or row.get("status") != "ok":
                skipped += 1
                continue
            candidates = row.get("candidates")
            if not isinstance(candidates, list) or len(candidates) > MAX_ROWS:
                raise ValueError("Invalid candidate list")
            for item in candidates:
                if not isinstance(item, dict):
                    skipped += 1
                    continue
                add(item.get("url"), item.get("title"), item.get("last_seen", row.get("success")),
                    item.get("first_seen"))
                if len(found) + skipped > MAX_ROWS:
                    raise ValueError("Too many candidate rows")
    return found, skipped


def build_queue(root):
    root = Path(root)
    manifest = json.loads(read_bytes(root / "data-manifest.json"))
    if (not isinstance(manifest, dict) or not isinstance(manifest.get("files"), dict)
            or not isinstance(manifest.get("data_fingerprint"), str)
            or not HEX.fullmatch(manifest["data_fingerprint"])):
        raise ValueError("Invalid snapshot manifest")
    by_url, coverage = {}, {}
    for name, feed in FEEDS.items():
        rows, skipped = extract(verified_feed(root, manifest, name), feed)
        coverage[feed] = {"eligible": len(rows), "skipped": skipped}
        for row in rows:
            existing = by_url.get(row["url"])
            if existing is None or row["observed_at"] > existing["observed_at"]:
                by_url[row["url"]] = row
    # Round-robin across source families prevents one large feed monopolizing review.
    queues = {feed: sorted((row for row in by_url.values() if row["feed"] == feed),
                            key=lambda r: (r["observed_at"], r["url"]), reverse=True)
              for feed in FEEDS.values()}
    selected = []
    while len(selected) < MAX_QUEUE and any(queues.values()):
        for queue in queues.values():
            if queue and len(selected) < MAX_QUEUE:
                selected.append(queue.pop(0))
    return {"schema": "economic-corpus-discovery-v1",
            "snapshot": manifest["data_fingerprint"], "archive_built": stamp(manifest.get("built")),
            "coverage": coverage, "unique_candidates": len(by_url),
            "omitted_from_queue": len(by_url) - len(selected), "candidates": selected,
            "scope": "Metadata for review only. Dates are observation times, not publication dates."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, help="Local published archive snapshot")
    parser.add_argument("--output", required=True, help="Operator-owned output path outside published archive")
    args = parser.parse_args()
    try:
        root = Path(args.archive).resolve(strict=True)
        output = Path(args.output).resolve()
        if output == root or root in output.parents:
            raise ValueError("Do not write inside published archive")
        result = build_queue(root)
        atomic_json(output, result)
    except (OSError, ValueError, TypeError, RecursionError, OverflowError):
        print("Discovery stopped; previous queue not intentionally replaced.", file=sys.stderr)
        return 1
    print(json.dumps({"unique_candidates": result["unique_candidates"],
                      "queued": len(result["candidates"]), "coverage": result["coverage"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
