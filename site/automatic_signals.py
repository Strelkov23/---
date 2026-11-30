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
from datetime import datetime, timedelta, timezone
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

def scope_summary(catalog, diagnostics):
    counts = {}
    assessed = {r["id"]:r["state"] for r in diagnostics}
    for r in catalog:
        group = r["group"]
        g = counts.setdefault(group,{"catalogue":0,"eligible":0,"scored":0,"unusual":0,"unassessed":0,"outside_scope":0})
        g["catalogue"] += 1
        if not eligible(r):
            g["outside_scope"] += 1
            continue
        g["eligible"] += 1
        state = assessed[r["id"]]
        if state in ("within","unusual"):
            g["scored"] += 1
            if state == "unusual":
                g["unusual"] += 1
        else:
            g["unassessed"] += 1
    return dict(sorted(counts.items()))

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
    return dict(built=stamp, input_fingerprint=digest(inputs), file_hashes=hashes, scanned=len(rows), states=counts, warnings=warnings, scope=scope_summary(catalog,rows), diagnostics=[{k:r.get(k) for k in ("id","state","period","comparison","frequency","unit","score","change","definition_fingerprint")} for r in rows])

def history(batch, old):
    if old.get("schema") != 1 or old.get("method") != METHOD:
        return [dict(batch, first_seen=batch["built"])]
    previous = old.get("builds", [])
    if previous and previous[0].get("input_fingerprint") == batch["input_fingerprint"]:
        batch = dict(batch, first_seen=previous[0].get("first_seen", previous[0]["built"]))
        previous = previous[1:]
    else:
        batch = dict(batch, first_seen=batch["built"])
    # Preserve A -> B -> A as three observations, not two unique hashes.
    return [batch] + previous[:MAX_BUILDS-1]

def timestamp(value):
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

def weekly_review(data):
    builds = data["builds"]
    latest = builds[0]
    cutoff = timestamp(latest["built"]) - timedelta(days=7)
    candidates = []
    for b in builds:
        for field in ("built", "first_seen"):
            if field in b and "diagnostics" in b and timestamp(b[field]) <= cutoff:
                candidates.append((timestamp(b[field]), b, field))
    baseline = max(candidates, key=lambda x:x[0]) if candidates else None
    current = {r["id"]:r for r in latest.get("diagnostics",[])}
    previous = {r["id"]:r for r in baseline[1]["diagnostics"]} if baseline else {}
    names = {r["id"]:r["title"] for b in builds for r in b.get("warnings",[])}
    events = []
    for ident in sorted(current.keys() | previous.keys()) if baseline else []:
        a,b = previous.get(ident),current.get(ident)
        if not ((a and a["state"] == "unusual") or (b and b["state"] == "unusual")):
            continue
        if not a or not b:
            kind = "coverage_changed"
        elif not a.get("definition_fingerprint") or a["definition_fingerprint"] != b.get("definition_fingerprint") or a["unit"] != b["unit"] or a["frequency"] != b["frequency"]:
            kind = "incompatible"
        elif a["state"] not in ("unusual","within") or b["state"] not in ("unusual","within"):
            kind = "unassessed"
        elif a["state"] == "within":
            kind = "new_signal"
        elif b["state"] == "within":
            kind = "below_threshold"
        else:
            kind = "still_flagged"
        events.append({"id":ident,"title":names.get(ident,ident),"kind":kind,"before":a,"after":b})
    # Two distinct reference periods, not repeated builds of the same annual/monthly observation.
    repeated = {}
    for batch in builds:
        for r in batch.get("warnings",[]):
            if not r.get("definition_fingerprint") or not r.get("period"):
                continue
            key = (r["id"],r["definition_fingerprint"])
            repeated.setdefault(key,set()).add(r["period"])
    recurring = []
    for r in latest.get("warnings",[]):
        periods = sorted(repeated.get((r["id"],r.get("definition_fingerprint")),set()))
        if len(periods) >= 2:
            recurring.append({"id":r["id"],"title":r["title"],"periods":periods,"frequency":r["frequency"]})
    return dict(schema=1,built=latest["built"],window_start=cutoff.isoformat(),current_fingerprint=latest["input_fingerprint"],
                baseline=None if baseline is None else {"observed_at":baseline[0].isoformat(),"field":baseline[2],"input_fingerprint":baseline[1]["input_fingerprint"]},
                scanned=latest["scanned"],states=latest["states"],events=events,recurring=recurring,
                note="Сравнение с ближайшим сохранённым снимком не позднее границы семи дней; не точный недельный ряд. Повтор сигнала в разных отчётных периодах не доказывает непрерывность или структурный кризис.")

def quality(out, data, review):
    if data.get("schema") != 1 or data.get("method") != METHOD or data.get("groups") != sorted(GROUPS):
        raise ValueError("Invalid automatic signal method or scope")
    builds = data.get("builds")
    if not isinstance(builds, list) or not 1 <= len(builds) <= MAX_BUILDS:
        raise ValueError("Invalid diagnostic history size")
    states = {"unusual","within","quality","missing","insufficient","no_scale"}
    last = None
    for b in builds:
        stamp = timestamp(b["built"])
        first = timestamp(b.get("first_seen",b["built"]))
        if first > stamp or (last is not None and stamp > last):
            raise ValueError("Diagnostic history order")
        last = first
        if not re.fullmatch(r"[a-f0-9]{64}",b["input_fingerprint"]):
            raise ValueError("Invalid input fingerprint")
        if type(b["scanned"]) is not int or b["scanned"] < 0 or set(b["states"])-states or any(type(n) is not int or n<0 for n in b["states"].values()) or sum(b["states"].values()) != b["scanned"]:
            raise ValueError("Diagnostic counts do not reconcile")
        warnings = b["warnings"]
        if len(warnings) != b["states"].get("unusual",0) or len({r["id"] for r in warnings}) != len(warnings) or any(r["state"]!="unusual" or not number(r.get("score")) or abs(r["score"])<METHOD["threshold"] for r in warnings):
            raise ValueError("Invalid warning set")
        if "diagnostics" in b:
            rows=b["diagnostics"]
            if len(rows)!=b["scanned"] or len({r["id"] for r in rows})!=len(rows) or dict(Counter(r["state"] for r in rows))!=b["states"]:
                raise ValueError("Diagnostic rows do not reconcile")
            if {r["id"] for r in rows if r["state"]=="unusual"}!={r["id"] for r in warnings}:
                raise ValueError("Warning identities do not reconcile")
            for r in rows:
                if not re.fullmatch(r"[a-f0-9]{64}",r["definition_fingerprint"]):
                    raise ValueError("Invalid definition fingerprint")
                if r["state"] in ("within","unusual"):
                    if not number(r["score"]) or not number(r["change"]) or (abs(r["score"])>=METHOD["threshold"])!=(r["state"]=="unusual"):
                        raise ValueError("Invalid scored diagnostic")
    if data["built"] != builds[0]["built"]:
        raise ValueError("Diagnostic build time mismatch")
    expected = scan(out,data["built"])
    if {k:v for k,v in builds[0].items() if k!="first_seen"} != expected:
        raise ValueError("Current diagnostics do not reproduce")
    if review != weekly_review(data):
        raise ValueError("Weekly review does not reproduce")
    return {"automatic_signal_builds":len(builds),"automatic_signal_scanned":expected["scanned"],
            "automatic_signal_warnings":len(expected["warnings"]),"automatic_signal_scored":expected["states"].get("within",0)+expected["states"].get("unusual",0),
            "weekly_signal_events":len(review["events"]),"weekly_signal_recurring":len(review["recurring"])}

def review_html(review):
    esc = lambda v: html.escape(str(v),quote=True)
    names = {"coverage_changed":"Изменение охвата","incompatible":"Несопоставимые определения","unassessed":"Нет сопоставимой оценки","new_signal":"Порог превышен","below_threshold":"Порог больше не превышен","still_flagged":"Сигнал в обоих снимках"}
    parts = ['<section id="weekly-statistical-review"><h2>Статистическая сводка за неделю</h2><p>'+esc(review["note"])+'</p><p><a href="weekly-signals.json">Доказательная выгрузка JSON</a></p>']
    if review["baseline"] is None:
        parts.append('<p>Нет сохранённого сопоставимого снимка не позднее начала семидневного окна. Изменения за неделю не оцениваются.</p>')
    else:
        parts.append('<p>Базовый снимок: '+esc(review["baseline"]["observed_at"])+'; текущий: '+esc(review["built"])+'.</p>')
        counts = Counter(r["kind"] for r in review["events"])
        parts.append('<p>'+esc(" · ".join(names[k]+": "+str(v) for k,v in sorted(counts.items())) or "В сравниваемых снимках нет рядов с превышением порога.")+'</p>')
        parts.append('<ul>')
        for r in review["events"]:
            href="data-registry.html?"+urlencode({"id":r["id"]})
            parts.append('<li><a href="'+esc(href)+'">'+esc(r["title"])+'</a> — '+esc(names[r["kind"]])+'</li>')
        parts.append('</ul>')
    parts.append('<h3>Повторные сигналы в разных отчётных периодах</h3>')
    if not review["recurring"]:
        parts.append('<p>В сохранённых снимках таких повторов не обнаружено.</p>')
    else:
        parts.append('<ul>')
        for r in review["recurring"]:
            parts.append('<li>'+esc(r["title"])+': '+esc(", ".join(r["periods"]))+'</li>')
        parts.append('</ul>')
    parts.append('</section>')
    return "".join(parts)

def publish(page, out, previous, stamp):
    batch = scan(out, stamp)
    old = read(previous, "automatic-signals.json") if (previous/"automatic-signals.json").is_file() else {}
    data = dict(schema=1, built=stamp, method=METHOD, groups=sorted(GROUPS), builds=history(batch,old),
        note="Автоматическая диагностика опубликованных рядов WDI, российской макростатистики и промышленности; не все данные сайта. История до 12 последовательных изменившихся входных снимков. Сигнал не прогноз и не доказательство кризиса; отсутствие сигнала не доказывает благополучие.")
    (out/"automatic-signals.json").write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    esc = lambda v: html.escape(str(v), quote=True)
    labels = {"unusual":"Необычное изменение","within":"Порог не достигнут","quality":"Проблема качества","missing":"Нет годового сравнения","insufficient":"Недостаточно истории","no_scale":"Не определён разброс"}
    parts = ['<section class="mast"><h1>Автоматический мониторинг статистических сигналов</h1><p>Расчёт выполняется при сборке сайта на опубликованных наблюдениях. Охват: WDI, российская макростатистика и промышленность. Сигнал — диагностический повод для проверки, не прогноз кризиса. История содержит до 12 последовательных изменившихся входных снимков.</p><p><a href="data-registry.html">Каталог и индивидуальная диагностика</a> · <a href="automatic-signals.json">Выгрузка JSON</a> · <a href="stat-revisions.html">Пересмотры статистики</a></p></section><section><h2>Состояние проверок</h2>']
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
    scope = batch["scope"]
    parts.append('<section id="automatic-signal-scope"><h2>Охват мониторинга</h2><p>Число записей каталога не равно числу независимых экономических показателей. Доля рассчитанных сигналов характеризует охват диагностики, а не состояние экономики. Ряды вне области расчёта и ряды без достаточной истории не считаются нормальными.</p><div style="overflow-x:auto"><table><thead><tr><th>Набор</th><th>В каталоге</th><th>В области расчёта</th><th>Оценено</th><th>Не оценено</th><th>Вне области расчёта</th><th>Сигналы</th></tr></thead><tbody>')
    group_names={"wdi":"Всемирный банк (WDI)","national":"Российская макростатистика","industry":"Промышленность","cbr":"Банк России","regional":"Региональные данные","capital":"Основные фонды","capacity":"Производственные мощности","finance":"Финансовые показатели","finance_original":"Первичные финансовые таблицы","debt":"Задолженность","cost":"Структура затрат","fbs":"Продовольственные балансы","energy":"Энергетические балансы","forecast":"Прогнозы","budget_law":"Бюджетные законы"}
    for group,g in scope.items():
        parts.append('<tr><th scope="row">'+esc(group_names.get(group,group))+'</th>'+''.join('<td>'+esc(g[k])+'</td>' for k in ("catalogue","eligible","scored","unassessed","outside_scope","unusual"))+'</tr>')
    total={k:sum(g[k] for g in scope.values()) for k in ("catalogue","eligible","scored","unassessed","outside_scope","unusual")}
    parts.append('<tr><th scope="row">Всего записей</th>'+''.join('<td>'+esc(v)+'</td>' for v in total.values())+'</tr></tbody></table></div></section>')
    review = weekly_review(data)
    (out/"weekly-signals.json").write_text(json.dumps(review,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    page("automatic-signals.html","".join(parts)+review_html(review))
    return data
