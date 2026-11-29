"""Read-only, administrator-reviewed public web text snapshots.

No network, user-supplied files, path lookups or HTML processing at request time.
"""
import datetime
import hashlib
import json
import re
from types import MappingProxyType
from urllib.parse import urlsplit

MAX_MANIFEST = 1048576
MAX_TEXT = 24000


def canonical_url(value):
    if (not isinstance(value, str) or not 1 <= len(value) <= 1800
            or any(c.isspace() or ord(c) < 33 or ord(c) == 127 or c in "\\<>#" for c in value)):
        raise ValueError("Invalid source URL")
    url = urlsplit(value)
    host = url.hostname or ""
    if (url.scheme != "https" or url.netloc != host or not url.path.startswith("/")
            or not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?", host)
            or "." not in host or not re.fullmatch(r"[a-z]{2,63}", host.rsplit(".", 1)[-1])
            or host.endswith((".local", ".internal", ".localhost", ".test", ".invalid", ".example"))):
        raise ValueError("Expected canonical public HTTPS URL")
    return value


def unique_object(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("Duplicate manifest key")
        out[key] = value
    return out


def clean_text(value, size, multiline=False):
    if (not isinstance(value, str) or not value.strip() or len(value.encode("utf-8")) > size
            or any((ord(c) < 32 and (not multiline or c not in "\n\t"))
                   or 127 <= ord(c) <= 159 for c in value)):
        raise ValueError("Invalid reviewed text")
    return value


def prepare(data):
    if (not isinstance(data, dict) or set(data) != {"schema", "pages"}
            or data["schema"] != "economic-public-web-snapshots-v1"
            or not isinstance(data["pages"], list) or not 1 <= len(data["pages"]) <= 16):
        raise ValueError("Invalid snapshot manifest")
    pages = {}
    for row in data["pages"]:
        if (not isinstance(row, dict) or set(row) != {"url", "title", "captured_at",
                "text", "text_sha256", "rights_basis", "approved_public"}
                or row["approved_public"] is not True):
            raise ValueError("Snapshot requires explicit review")
        url = canonical_url(row["url"])
        if url in pages:
            raise ValueError("Duplicate snapshot URL")
        title = clean_text(row["title"], 800)
        rights = clean_text(row["rights_basis"], 800)
        text = clean_text(row["text"], MAX_TEXT, multiline=True)
        stamp = row["captured_at"]
        if not isinstance(stamp, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", stamp):
            raise ValueError("Invalid capture date")
        datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        if row["text_sha256"] != digest:
            raise ValueError("Text integrity mismatch")
        pages[url] = MappingProxyType({"scope": "reviewed_public_snapshot", "url": url,
            "title": title, "captured_at": stamp, "text": text,
            "text_sha256": digest, "rights_basis": rights})
    return MappingProxyType(pages)


def load(path):
    # The administrator controls this path. The HTTP handler never reads files.
    with open(path, "rb") as source:
        raw = source.read(MAX_MANIFEST + 1)
    if not raw or len(raw) > MAX_MANIFEST:
        raise ValueError("Invalid snapshot manifest size")
    return prepare(json.loads(raw, object_pairs_hook=unique_object))


def lookup(payload, pages):
    if (not isinstance(payload, dict) or set(payload) != {"url", "confirm_public_read"}
            or payload["confirm_public_read"] is not True):
        raise ValueError("Invalid snapshot request")
    url = canonical_url(payload["url"])
    page = pages.get(url)
    return dict(page) if page is not None else None
