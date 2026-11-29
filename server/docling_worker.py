"""Offline Docling adapter for explicitly selected, local PDF and DOCX files.
This is an administrator tool, not a public upload endpoint.
"""
import argparse
import io
import json
import os
from pathlib import Path, PurePosixPath
import stat
import sys
import zipfile

MAX_INPUT = 8 * 1024 * 1024
MAX_DOCX = 4 * 1024 * 1024
MAX_EXPANDED = 32 * 1024 * 1024
MAX_PAGES = 80
MAX_TEXT = 262144
MAX_OUTPUT = 2 * 1024 * 1024
SCHEMA = "economic-docling-v1"


def validate_input(data, kind):
    if not isinstance(data, bytes) or kind not in ("pdf", "docx") or not 1 <= len(data) <= (MAX_DOCX if kind == "docx" else MAX_INPUT):
        raise ValueError("Invalid input size or format")
    if kind == "pdf":
        if not data.startswith(b"%PDF-"):
            raise ValueError("Invalid PDF header")
        return
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        items = archive.infolist()
        names = {item.filename for item in items}
        if len(items) > 256 or len(names) != len(items) or not {"[Content_Types].xml", "word/document.xml"} <= names:
            raise ValueError("Invalid DOCX archive")
        if sum(item.file_size for item in items) > MAX_EXPANDED:
            raise ValueError("Expanded DOCX limit")
        for item in items:
            p = PurePosixPath(item.filename)
            if (p.is_absolute() or ".." in p.parts or "\\" in item.filename
                    or any(ord(c) < 32 for c in item.filename)
                    or item.flag_bits & 1 or stat.S_ISLNK(item.external_attr >> 16)
                    or item.file_size > 16 * 1024 * 1024
                    or item.filename.lower().endswith("vbaproject.bin")):
                raise ValueError("Unsupported DOCX entry")
            # Refuse DTDs/entities and external relationship targets in this
            # conservative first profile. No embedded attachment is executed.
            if item.filename.lower().endswith((".xml", ".rels")):
                raw = archive.read(item)
                lowered = raw.replace(b"\x00", b"").lower()
                if b"<!doctype" in lowered or b"<!entity" in lowered:
                    raise ValueError("Unsupported XML")
                if item.filename.lower().endswith(".rels"):
                    import xml.etree.ElementTree as ET
                    root = ET.fromstring(raw)
                    if any(node.get("TargetMode", "").casefold() == "external" for node in root.iter()):
                        raise ValueError("External DOCX relationship")


def clean_text(value):
    if not isinstance(value, str):
        raise ValueError("Invalid extracted text")
    return value.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "").strip()


def utf16_length(value):
    return len(value.encode("utf-16-le")) // 2


def package_document(document, kind):
    if kind == "pdf":
        pages = getattr(document, "pages", None)
        if not isinstance(pages, dict) or not 1 <= len(pages) <= MAX_PAGES or set(pages) != set(range(1, len(pages) + 1)):
            raise ValueError("Incomplete PDF page mapping")
        sections = [{"page": n, "text": clean_text(document.export_to_text(page_no=n))}
                    for n in range(1, len(pages) + 1)]
    elif kind == "docx":
        # DOCX does not have reliable physical page numbers.
        sections = [{"page": None, "text": clean_text(document.export_to_text())}]
    else:
        raise ValueError("Unsupported input format")
    length = sum(utf16_length(section["text"]) for section in sections) + 2 * (len(sections) - 1)
    if length > MAX_TEXT or not any(section["text"] for section in sections):
        raise ValueError("Empty or oversized extracted text")
    count = len(document.tables)
    if count > 10000:
        raise ValueError("Table count limit")
    return {"schema": SCHEMA, "format": kind, "sections": sections,
            "table_count": count, "ocr": False}


def convert_bytes(data, kind, artifacts):
    validate_input(data, kind)
    # Lazy import so offline unit tests do not install large model dependencies.
    # This is not a security sandbox: deploy in a network-isolated environment.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    from docling.datamodel.base_models import DocumentStream, InputFormat, ConversionStatus
    from docling.datamodel.pipeline_options import PdfPipelineOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    artifacts = Path(artifacts).resolve(strict=True)
    if not artifacts.is_dir():
        raise ValueError("Missing local model artifacts")
    options = PdfPipelineOptions(
        artifacts_path=artifacts, do_ocr=False, do_table_structure=True,
        enable_remote_services=False, allow_external_plugins=False,
        generate_page_images=False, generate_picture_images=False,
        document_timeout=90,
    )
    converter = DocumentConverter(
        allowed_formats=[InputFormat.PDF, InputFormat.DOCX],
        format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)},
    )
    source = DocumentStream(name="input." + kind, stream=io.BytesIO(data))
    result = converter.convert(source, max_num_pages=MAX_PAGES, max_file_size=MAX_INPUT)
    if result.status != ConversionStatus.SUCCESS:
        raise ValueError("Conversion incomplete")
    output = package_document(result.document, kind)
    if kind == "pdf" and getattr(result.input, "page_count", None) != len(output["sections"]):
        raise ValueError("Page coverage incomplete")
    return output


def encode_result(value):
    encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(encoded) > MAX_OUTPUT:
        raise ValueError("Output exceeds limit")
    return encoded


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--artifacts", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--confirm-local-file", action="store_true", required=True)
    args = parser.parse_args()
    try:
        kind = args.input.suffix.lower().lstrip(".")
        if kind not in ("pdf", "docx") or args.input.is_symlink() or not args.input.is_file() or not args.output.name.endswith(".docling.json"):
            raise ValueError("Invalid path")
        with args.input.open("rb") as handle:
            data = handle.read(MAX_INPUT + 1)
        result = encode_result(convert_bytes(data, kind, args.artifacts))
        # Never overwrite an existing export; do not print document content.
        fd = os.open(args.output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(result)
        print("Conversion complete; review original before relying on extraction.")
        return 0
    except Exception:
        print("Conversion failed or incomplete. Check format, model artifacts and limits.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
