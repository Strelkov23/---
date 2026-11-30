"""Autonomous diagnostic of published WDI, national and industrial time series.
Uses the same robust annual differences as the interactive catalogue.
No network, forecasting, official release-date claims or AI inference.
"""
import hashlib
import json
import math
import re
from collections import Counter
from statistics import median

MAX_BUILDS = 12
GROUPS = {"wdi", "national", "industry"}
METHOD = {"type": "robust_yoy_difference", "threshold": 3.5, "history_min": 5, "history_max": 8, "monthly": "same_calendar_month"}

def read(folder, name):
    return json.loads((folder / name).read_text(encoding="utf-8"))

def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()).hexdigest()

def number(value):
    return type(value) in (float, int) and math.isfinite(value)

def eligible(r):
    return (r["group"] in GROUPS and r["territory"] == "Россия"
            and r["frequency"] in ("годовая", "месячная") and r["mode"] != "derived"
            and r.get("measurement_kind") != "Цель, не фактическое наблюдение")

def diagnostic(r, pairs, stamp):
    monthly = r["frequency"] == "месячная"
    pattern = r"[0-9]{4}-(0[1-9]|1[0-2])" if monthly else r"[0-9]{4}"
    reference = stamp[:7 if monthly else 4]
    values = {}
    base = {k: r[k] for k in ("id", "group", "title", "unit", "frequency", "source")}
    for p, v in pairs:
        if v is None:
            continue
        if not number(v) or not re.fullmatch(pattern, p) or not 1900 <= int(p[:4]) <= 2100 or p > reference or p in values:
            return dict(base, state="quality")
        values[p] = v
    if len(values) != r["count"]:
        return dict(base, state="quality")
    if not values:
        return dict(base, state="quality")
    last = max(values)
    def previous(p):
        return str(int(p[:4])-1) + p[4:]
    def delta(p):
        q = previous(p)
        if p not in values or q not in values:
            return None
        d = values[p] - values[q]
        return d if number(d) else None
    current = delta(last)
    if current is None:
        return dict(base, state="missing", period=last)
    history = []
    p = last
    for _ in range(8):
        p = previous(p)
        d = delta(p)
        if d is not None:
            history.append(d)
    base.update(period=last, comparison=previous(last), change=current, n=len(history))
    if len(history) < 5:
        return dict(base, state="insufficient")
    center = median(history)
    mad = median([abs(v-center) for v in history])
    if not number(mad) or mad == 0:
        return dict(base, state="no_scale", median=center if number(center) else None, mad=mad if number(mad) else None)
    score = 0.67448975 * (current-center) / mad
    if not number(score):
        return dict(base, state="no_scale", median=center if number(center) else None, mad=mad)
    return dict(base, state="unusual" if abs(score) >= 3.5 else "within", median=center, mad=mad, score=score)

def scan(out, stamp):
    catalog = read(out, "data-registry.json")["rows"]
    wdi, national = read(out, "compare.json"), read(out, "national.json")
    industrial = {r["id"]:r for r in read(out, "industrial.json")["series"]}
    files = ("compare.json", "national.json", "industrial.json", "data-registry.json")
    hashes = {name: hashlib.sha256((out/name).read_bytes()).hexdigest() for name in files}
    rows, inputs = [], []
    for r in sorted(filter(eligible, catalog), key=lambda r:r["id"]):
        source_file = {"wdi":"compare.json","national":"national.json","industry":"industrial.json"}[r["group"]]
        source = {"wdi":wdi,"national":national,"industry":industrial}[r["group"]].get(r["code"])
        if source is None:
            row = {k:r[k] for k in ("id","group","title","unit","frequency","source")}
            row["state"] = "quality"
            pairs = []
        else:
            values = source["values"]
            pairs = list(values.items()) if r["group"] == "wdi" else [(str(v.get("period") or v.get("date")), v.get("value")) for v in values]
            row = diagnostic(r, pairs, stamp)
        inputs.append({"id":r["id"],"definition":r.get("method_definition"),"method_version":r.get("method_version"),"source":r["source"],"title":r["title"],"unit":r["unit"],"frequency":r["frequency"],"count":r["count"],"pairs":pairs,"state":row["state"]})
        row.update(source_file=source_file, source_sha256=hashes[source_file])
        rows.append(row)
    counts = dict(Counter(r["state"] for r in rows))
    warnings = [r for r in rows if r["state"] == "unusual"]
    return dict(built=stamp, input_fingerprint=digest(inputs), file_hashes=hashes, scanned=len(rows), states=counts, warnings=warnings)

def history(batch, old):
    if old.get("schema") != 1 or old.get("method") != METHOD:
        return [batch]
    return [batch] + [b for b in old.get("builds", []) if b.get("input_fingerprint") != batch["input_fingerprint"]][:MAX_BUILDS-1]

def publish(out, previous, stamp):
    batch = scan(out, stamp)
    old = read(previous, "automatic-signals.json") if (previous/"automatic-signals.json").is_file() else {}
    data = dict(schema=1, built=stamp, method=METHOD, groups=sorted(GROUPS), builds=history(batch,old),
        note="Автоматическая диагностика опубликованных рядов WDI, российской макростатистики и промышленности; не все данные сайта. История до 12 различных входных снимков. Сигнал не прогноз и не доказательство кризиса; отсутствие сигнала не доказывает благополучие.")
    (out/"automatic-signals.json").write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    return data
