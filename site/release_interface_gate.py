"""Validate that a full responsive audit really covered every required route.

This is an offline release gate, not evidence of live publication or AI quality.
"""
import argparse
import json
from pathlib import Path

WIDTHS = (320, 390, 768, 1440)
CRITICAL_ROUTES = {
    "index.html", "technology.html", "research-projects.html",
    "economic-search.html", "data-registry.html", "report-builder.html",
    "sector-passports.html", "scenario.html", "analyst-cockpit.html",
}
def check_layout(row, key):
    errors = []
    prefix = f"{key[0]} @ {key[1]}px"
    viewport = row.get("viewport")
    actual = row.get("documentWidth")
    if type(viewport) is not int or type(actual) is not int or viewport <= 0 or actual <= 0:
        errors.append(prefix + ": no layout measurements")
    elif actual > viewport + 3:
        errors.append(prefix + ": horizontal overflow")
    if row.get("uncontainedTables") != 0 or row.get("outside") != []:
        errors.append(prefix + ": table or control outside its viewport")
    if row.get("mainCount") != 1 or row.get("lang") != "ru":
        errors.append(prefix + ": missing Russian document structure")
    return errors

def verify(records, pages, both_themes=False):
    if not isinstance(records, list) or not records:
        raise ValueError("Empty layout report")
    pages = set(pages) | CRITICAL_ROUTES
    expected = {(page, width) for page in pages for width in WIDTHS}
    seen = set()
    errors = []
    for row in records:
        key = (row.get("page"), row.get("width"))
        if key in seen:
            errors.append(f"Duplicate measurement: {key}")
        seen.add(key)
        if row.get("audit_error") or row.get("errors") != []:
            errors.append(f"Browser error: {key}")
        errors.extend(check_layout(row, key))
        dark = row.get("dark")
        if both_themes and not isinstance(dark, dict):
            errors.append(f"Missing dark theme: {key}")
        if isinstance(dark, dict):
            errors.extend(check_layout(dark, (key[0] + " (dark)", key[1])))
    errors.extend(f"Missing measurement: {key}" for key in sorted(expected - seen))
    errors.extend(f"Unexpected measurement: {key}" for key in sorted(seen - expected))
    return {"routes": len(pages), "measurements": len(seen),
            "expected_measurements": len(expected), "both_themes": both_themes,
            "errors": errors}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("report", type=Path)
    parser.add_argument("--both-themes", action="store_true")
    args = parser.parse_args()
    from layout_audit import PAGES
    result = verify(json.loads(args.report.read_text(encoding="utf-8")), PAGES, args.both_themes)
    args.report.with_name("release-gate.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))
    if result["errors"]:
        raise SystemExit("Full interface acceptance failed")

if __name__ == "__main__":
    main()
