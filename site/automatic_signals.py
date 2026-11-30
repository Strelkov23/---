"""Autonomous diagnostic of published WDI, national and industrial time series.
Uses the same robust annual differences as the interactive catalogue.
No network, forecasting, official release-date claims or AI inference.
"""
import hashlib
import html
import json
import math
import re
from collections import Counter
from statistics import median
from urllib.parse import urlencode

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
        row.update(source_file=source_file, source_sha256=hashes[source_file], definition_fingerprint=digest([r["title"],r["unit"],r["frequency"],r["source"],r.get("method_definition"),r.get("method_version")]))
        rows.append(row)
    counts = dict(Counter(r["state"] for r in rows))
    warnings = [r for r in rows if r["state"] == "unusual"]
    return dict(built=stamp, input_fingerprint=digest(inputs), file_hashes=hashes, scanned=len(rows), states=counts, warnings=warnings, diagnostics=[{k:r.get(k) for k in ("id","state","period","comparison","frequency","unit","score","change","definition_fingerprint")} for r in rows])

def history(batch, old):
    if old.get("schema") != 1 or old.get("method") != METHOD:
        return [dict(batch, first_seen=batch["built"])]
    previous = old.get("builds", [])
    if previous and previous[0].get("input_fingerprint") == batch["input_fingerprint"]:
        batch = dict(batch, first_seen=previous[0].get("first_seen", previous[0]["built"]))
    else:
        batch = dict(batch, first_seen=batch["built"])
    return [batch] + [b for b in previous if b.get("input_fingerprint") != batch["input_fingerprint"]][:MAX_BUILDS-1]

def publish(page, out, previous, stamp):
    batch = scan(out, stamp)
    old = read(previous, "automatic-signals.json") if (previous/"automatic-signals.json").is_file() else {}
    data = dict(schema=1, built=stamp, method=METHOD, groups=sorted(GROUPS), builds=history(batch,old),
        note="Автоматическая диагностика опубликованных рядов WDI, российской макростатистики и промышленности; не все данные сайта. История до 12 различных входных снимков. Сигнал не прогноз и не доказательство кризиса; отсутствие сигнала не доказывает благополучие.")
    (out/"automatic-signals.json").write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    esc = lambda v: html.escape(str(v), quote=True)
    labels = {"unusual":"Необычное изменение","within":"Порог не достигнут","quality":"Проблема качества","missing":"Нет годового сравнения","insufficient":"Недостаточно истории","no_scale":"Не определён разброс"}
    parts = ['<section class="mast"><h1>Автоматический мониторинг статистических сигналов</h1><p>Расчёт выполняется при сборке сайта на опубликованных наблюдениях. Охват: WDI, российская макростатистика и промышленность. Сигнал — диагностический повод для проверки, не прогноз кризиса. История содержит до 12 различных входных снимков.</p><p><a href="data-registry.html">Каталог и индивидуальная диагностика</a> · <a href="automatic-signals.json">Выгрузка JSON</a> · <a href="stat-revisions.html">Пересмотры статистики</a></p></section><section><h2>Состояние проверок</h2>']
    for i,b in enumerate(data["builds"]):
        parts.append('<details'+(' open' if i == 0 else '')+'><summary>'+esc(b["built"])+' · '+esc(b["scanned"])+' рядов · '+esc(len(b["warnings"]))+' сигналов</summary>')
        parts.append('<p>'+esc(" · ".join(labels.get(k,k)+": "+str(v) for k,v in sorted(b["states"].items())))+'</p><p>Отпечаток входных наблюдений: <code>'+esc(b["input_fingerprint"])+'</code></p>')
        if b["warnings"]:
            parts.append('<div style="overflow-x:auto"><table><thead><tr><th>Показатель</th><th>Период</th><th>Годовая разность</th><th>Робастная оценка</th></tr></thead><tbody>')
            for r in sorted(b["warnings"],key=lambda r:(-abs(r["score"]),r["id"])):
                href="data-registry.html?"+urlencode({"id":r["id"]})
                parts.append('<tr><td><a href="'+esc(href)+'">'+esc(r["title"])+'</a></td><td>'+esc(r["period"])+'</td><td>'+esc(format(r["change"],".7g"))+' '+esc(r["unit"])+'</td><td>'+esc(format(r["score"],".5g"))+'</td></tr>')
            parts.append('</tbody></table></div>')
        else:
            parts.append('<p>В данном снимке порог не превышен ни одним из рассчитанных рядов. Это не означает отсутствие экономических рисков.</p>')
        parts.append('</details>')
    parts.append('<p>Порог: |робастная оценка| ≥ 3,5; 5–8 исторических годовых разностей. Для месячных рядов используется тот же календарный месяц. Пропуски не заменяются нулями. Сравнение снимков не устанавливает официальные даты пересмотров или причины изменений. Ссылки ведут к текущему каталогу; для исторических результатов используйте сохранённые в JSON отпечатки.</p></section>')
    page("automatic-signals.html","".join(parts))
    return data
