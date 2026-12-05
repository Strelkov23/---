"""Validate that a full responsive audit really covered every required route.

This is an offline release gate, not evidence of live publication or AI quality.
"""
import argparse
import json
import re
import hashlib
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
    else:
        if actual > viewport + 3:
            errors.append(prefix + ": horizontal overflow")
        if not 0 <= key[1] - viewport <= 24:
            errors.append(prefix + ": viewport does not match requested width")
    if type(row.get("browserWidth")) is not int or row["browserWidth"] != key[1]:
        errors.append(prefix + ": browser width does not match requested width")
    contrast = row.get("contrastIssues")
    if not isinstance(contrast, list):
        errors.append(prefix + ": missing contrast evidence")
    elif contrast:
        errors.append(prefix + ": contrast violations")
    if type(row.get("uncontainedTables")) is not int or row["uncontainedTables"] != 0 or row.get("outside") != []:
        errors.append(prefix + ": table or control outside its viewport")
    if type(row.get("mainCount")) is not int or row["mainCount"] != 1 or row.get("lang") != "ru":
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
        if not isinstance(row, dict):
            errors.append("Invalid measurement row")
            continue
        page, width = row.get("page"), row.get("width")
        if not isinstance(page, str) or type(width) is not int:
            errors.append("Invalid measurement identity")
            continue
        key = (page, width)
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

def repair_queue(records,pages,both_themes=False):
    """Bounded deterministic repair proposals; never execute browser error text."""
    allowed=set(pages)|CRITICAL_ROUTES
    findings={}
    actions={
        "coverage":("Восстановить полноту измерений","Проверить все обязательные ширины и темы"),
        "browser":("Воспроизвести ошибку браузера","Нет ошибок JS или загрузки в повторном аудите"),
        "overflow":("Исправить выход элементов за границы","Нет горизонтального переполнения и внешних таблиц"),
        "contrast":("Исправить контраст текста","Нет выявленных нарушений контраста"),
        "structure":("Исправить структуру страницы","Один main, русский язык документа"),
        "anchor":("Проверить ссылки на разделы","Все объявленные якоря найдены"),
        "controls":("Добавить доступные имена элементов управления","Нет выявленных элементов без имени"),
        "network":("Проверить задержки загрузки","Повторный аудит без предупреждения о сети"),
        "svg":("Проверить отображение графиков","Нет выявленных предупреждений SVG"),
    }
    def add(page,kind,width,theme):
        key=(page,kind)
        findings.setdefault(key,set()).add((width,theme))
    seen=set()
    for row in records:
        if not isinstance(row,dict):
            add("audit","coverage",0,"unknown");continue
        page,width=row.get("page"),row.get("width")
        if not isinstance(page,str) or page not in allowed or not re.fullmatch(r"[a-z0-9-]+\.html",page) or type(width) is not int or width not in WIDTHS:
            add("audit","coverage",0,"unknown");continue
        if (page,width) in seen:add(page,"coverage",width,"light")
        seen.add((page,width))
        if row.get("audit_error") or row.get("errors"):add(page,"browser",width,"light")
        if row.get("network_warning"):add(page,"network",width,"light")
        if row.get("missingCatalogueAnchors"):add(page,"anchor",width,"light")
        for theme,data in (("light",row),("dark",row.get("dark"))):
            if not isinstance(data,dict):
                if theme=="dark" and both_themes:add(page,"coverage",width,theme)
                continue
            viewport,actual=data.get("viewport"),data.get("documentWidth")
            if type(viewport) is not int or type(actual) is not int or viewport<=0 or actual<=0:add(page,"coverage",width,theme)
            elif actual>viewport+3 or data.get("uncontainedTables") or data.get("outside"):add(page,"overflow",width,theme)
            if (type(data.get("browserWidth")) is not int or data["browserWidth"]!=width or
                type(viewport) is int and not 0<=width-viewport<=24 or
                not isinstance(data.get("contrastIssues"),list)):
                add(page,"coverage",width,theme)
            if data.get("contrastIssues"):add(page,"contrast",width,theme)
            if data.get("unnamedControls"):add(page,"controls",width,theme)
            if data.get("svgIssues"):add(page,"svg",width,theme)
            if data.get("mainCount")!=1 or data.get("lang")!="ru":add(page,"structure",width,theme)
    for page,width in {(p,w) for p in allowed for w in WIDTHS}-seen:add(page,"coverage",width,"light")
    tasks=[]
    for (page,kind),cases in sorted(findings.items()):
        action,criterion=actions[kind]
        tasks.append(dict(id=hashlib.sha256((page+":"+kind).encode()).hexdigest()[:20],page=page,kind=kind,
                          priority=1 if kind in ("coverage","browser","overflow","contrast","structure") else 2,
                          evidence=[dict(width=w,theme=t) for w,t in sorted(cases)],action=action,acceptance=criterion,
                          execution="proposal_only"))
    tasks.sort(key=lambda t:(t["priority"],t["page"],t["kind"]))
    return dict(schema=1,mode="diagnostic_repair_proposals",tasks=tasks,
                counts={str(p):sum(t["priority"]==p for t in tasks) for p in (1,2)})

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
