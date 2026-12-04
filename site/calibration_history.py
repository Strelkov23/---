"""Bounded memory of reproducible hypothetical experiments, not learned coefficients."""
import json, math, re, html
from datetime import datetime
from pathlib import Path
import provenance
FILE="calibration-history.json"
LIMIT=30
NOTE="История условных экспериментов. Изменение результата при изменении предпосылок не подтверждает их реалистичность."
def stamp(v):
    d=datetime.fromisoformat(v)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def digest(v):
    return provenance.sha(json.dumps(v,sort_keys=True,allow_nan=False,separators=(",",":")).encode())
MODEL_FILES=("analyst-scenario.js","calibration-experiment.js","calibration-grid-publish.js","dynamic-plan.js")
def validate_identity(identity):
    if not isinstance(identity,dict) or set(identity)!={"method","files","fingerprint"} or identity["method"]!="dynamic-2021-grid-v1":raise ValueError("Invalid model identity")
    files=identity["files"]
    if not isinstance(files,dict) or set(files)!=set(MODEL_FILES) or any(not isinstance(v,str) or not re.fullmatch("[a-f0-9]{64}",v) for v in files.values()):raise ValueError("Invalid model code hashes")
    expected=provenance.sha("".join(f"{n}\t{files[n]}\n" for n in MODEL_FILES).encode("ascii"))
    if identity["fingerprint"]!=expected:raise ValueError("Model fingerprint mismatch")
    return identity

def validate_grid(g):
    if g.get("schema")!=1 or g.get("mode")!="hypothetical_sensitivity" or g.get("admission")!="not_admitted" or g.get("balanceYear")!=2021:raise ValueError("Invalid experiment")
    stamp(g["built"])
    if "modelIdentity" in g:validate_identity(g["modelIdentity"])
    if set(g["hashes"])!={"sectors.json"} or not re.fullmatch("[a-f0-9]{64}",g["hashes"]["sectors.json"]):raise ValueError("Invalid digest")
    if g["base"]!={"years":5,"growth":3,"spare":5,"investment":1000,"capitalRatio":3,"depreciation":5,"importLimit":500}:raise ValueError("Unexpected baseline")
    cases=g["cases"]
    if len(cases)!=9 or {(c["capitalRatio"],c["depreciation"]) for c in cases}!={(r,d) for r in (2,3,4) for d in (2,5,8)}:raise ValueError("Invalid grid")
    for c in cases:
        if c.get("assumptionOnly") is not True or len(c["rows"])!=3 or {r["id"] for r in c["rows"]}!={"output","gap","maximin"}:raise ValueError("Invalid strategies")
        for r in c["rows"]:
            if set(r)!={"id","deltaPP","deltaDemand"} or any(type(r[k]) not in (int,float) or not math.isfinite(r[k]) for k in ("deltaPP","deltaDemand")) or abs(r["deltaPP"])>100.000001:raise ValueError("Invalid result")
            if c["capitalRatio"]==3 and c["depreciation"]==5 and (r["deltaPP"]!=0 or r["deltaDemand"]!=0):raise ValueError("Invalid control")
    return g
def key(g):
    return digest({k:v for k,v in g.items() if k!="built"})
def _quality_review(d):
    """Check all retained comparable results, not just the preceding revision.
    The report gates interpretation; it does not approve any coefficient.
    """
    entries=d["entries"]
    if not entries:
        return dict(state="insufficient_history",current=None,matched=0,conflicts=[],planningEligible=False,reviewRequired=True)
    current=entries[0];g=current["grid"];identity=g.get("modelIdentity")
    def cells(grid):
        return {(c["capitalRatio"],c["depreciation"],r["id"]):(r["deltaPP"],r["deltaDemand"]) for c in grid["cases"] for r in c["rows"]}
    reference=cells(g);matched=0;conflicts=[]
    if identity:
        for e in entries[1:]:
            old=e["grid"]
            if old["hashes"]!=g["hashes"] or old.get("modelIdentity")!=identity:continue
            matched+=1;prior=cells(old)
            if set(prior)!=set(reference):raise ValueError("Nonmatching quality cells")
            changed=sum(any(not math.isclose(x,y,rel_tol=1e-8,abs_tol=1e-8) for x,y in zip(reference[k],prior[k])) for k in reference)
            if changed:conflicts.append(dict(id=e["id"],changed=changed))
    state=("legacy_identity" if not identity else "reproduction_conflict" if conflicts else
           "consistent_archive" if matched else "changed_context" if len(entries)>1 else "insufficient_history")
    return dict(state=state,current=current["id"],matched=matched,conflicts=conflicts,planningEligible=False,reviewRequired=state!="consistent_archive")
def validate(d):
    if d.get("schema")!=1 or d.get("note")!=NOTE or type(d["dropped"]) is not int or d["dropped"]<0 or len(d["entries"])>LIMIT:raise ValueError("Invalid history")
    ids=set()
    for e in d["entries"]:
        g=validate_grid(e["grid"])
        if e["id"]!=key(g) or e["id"] in ids:raise ValueError("Invalid history identity")
        ids.add(e["id"])
    if "qualityReview" in d and d["qualityReview"]!=_quality_review(d):raise ValueError("Quality review inconsistent with archive")
    return d
def advance(d,g,built):
    validate(d);validate_grid(g)
    if stamp(g["built"])>stamp(built):raise ValueError("Future experiment")
    k=key(g)
    # Retain one record per identity; the first record is always the last evaluated result,
    # including a return to a previously encountered input/code combination.
    prior=next((e for e in d["entries"] if e["id"]==k),None)
    if prior is not None:d["entries"].remove(prior)
    d["entries"].insert(0,prior if prior is not None else {"id":k,"grid":g})
    d["dropped"]+=max(0,len(d["entries"])-LIMIT)
    d["entries"]=d["entries"][:LIMIT];d["built"]=built
    d["qualityReview"]=_quality_review(d)
    return validate(d)
def publish(out,previous,built):
    d={"schema":1,"note":NOTE,"entries":[],"dropped":0}
    p=previous/FILE
    if p.exists():
        if p.stat().st_size>1000000:raise ValueError("History too large")
        m=json.loads((previous/"data-manifest.json").read_bytes())
        if provenance.file_info(p)!=m["files"].get(FILE):raise ValueError("History checksum mismatch")
        d=json.loads(p.read_bytes())
    g=json.loads((out/"calibration-grid.json").read_bytes())
    identity=validate_identity(g.get("modelIdentity"))
    if identity["files"]!={n:provenance.file_info(Path(__file__).resolve().parent/n)["sha256"] for n in MODEL_FILES}:raise ValueError("Current calibration code mismatch")
    if g["hashes"]["sectors.json"]!=provenance.sha((out/"sectors.json").read_bytes()):raise ValueError("Balance mismatch")
    d=advance(d,g,built)
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def compare_latest(d):
    """Match all 27 sensitivity cells by identity; distinguish data and code changes.
    Results are differences of conditional effects, not new measured economic values.
    """
    validate(d)
    if len(d["entries"])<2:return {"state":"insufficient_history","rows":[]}
    current,previous=d["entries"][:2]
    a,b=current["grid"],previous["grid"]
    same_data=a["hashes"]==b["hashes"]
    ia,ib=a.get("modelIdentity"),b.get("modelIdentity")
    same_code=ia["fingerprint"]==ib["fingerprint"] if ia and ib else None
    state=("code_unknown" if same_code is None else
           "same_inputs" if same_data and same_code else
           "data_changed" if same_code else
           "code_changed" if same_data else "mixed_change")
    def cells(g):
        return {(c["capitalRatio"],c["depreciation"],r["id"]):r for c in g["cases"] for r in c["rows"]}
    x,y=cells(a),cells(b)
    if len(x)!=27 or set(x)!=set(y):raise ValueError("Nonmatching calibration cells")
    rows=[]
    for k in sorted(x):
        pp=x[k]["deltaPP"]-y[k]["deltaPP"]
        demand=x[k]["deltaDemand"]-y[k]["deltaDemand"]
        if not math.isfinite(pp) or not math.isfinite(demand):raise ValueError("Nonfinite change")
        changed=any(not math.isclose(x[k][v],y[k][v],rel_tol=1e-8,abs_tol=1e-8) for v in ("deltaPP","deltaDemand"))
        rows.append(dict(capitalRatio=k[0],depreciation=k[1],strategy=k[2],changePP=pp,changeDemand=demand,changed=changed))
    count=sum(r["changed"] for r in rows)
    # A same-input discrepancy is a reproducibility signal, never proof of a code defect.
    if state=="same_inputs" and count:state="reproduction_review"
    return dict(state=state,current=current["id"],previous=previous["id"],sameData=same_data,sameCode=same_code,
                changed=count,rows=rows,reviewRequired=bool(count or state in ("mixed_change","code_changed","code_unknown")),
                admitted=False)
def render_comparison(d):
    r=compare_latest(d)
    if r["state"]=="insufficient_history":return '<p>Повторная оценка: пока нет двух различных сохранённых результатов.</p>'
    labels={"code_unknown":"Версия прежнего кода неизвестна","same_inputs":"Те же входы и отпечаток кода",
            "data_changed":"Изменился файл баланса; отпечаток кода совпадает",
            "code_changed":"Изменился отпечаток кода; файл баланса совпадает",
            "mixed_change":"Изменились и данные, и код","reproduction_review":"Расхождение при совпадающих входах и отпечатке кода"}
    names={"output":"Выпуск","gap":"Разрыв","maximin":"Максимин"}
    rows=sorted(r["rows"],key=lambda x:(not x["changed"],x["capitalRatio"],x["depreciation"],x["strategy"]))
    table='<div class="table-scroll"><table><thead><tr><th>Капиталоёмкость</th><th>Выбытие, %</th><th>Стратегия</th><th>Изменение эффекта, п. п.</th><th>Изменение эффекта спроса, млрд ₽</th></tr></thead><tbody>'
    for x in rows:
        table+='<tr>'+''.join('<td>'+html.escape(str(v))+'</td>' for v in (x["capitalRatio"],x["depreciation"],names[x["strategy"]],format(x["changePP"],".8g"),format(x["changeDemand"],".8g")))+'</tr>'
    table+='</tbody></table></div>'
    return '<h3>Повторная оценка расчётов</h3><p>'+html.escape(labels[r["state"]])+'. Изменились '+str(r["changed"])+' из 27 сопоставленных ячеек. '+('Требуется исследовательская проверка.' if r["reviewRequired"] else 'Численных расхождений сверх допуска не выявлено.')+'</p><p>Сравниваются последние два различных сохранённых результата, в порядке последней оценки, а не обязательно соседние календарные публикации. Хеш файла не доказывает изменение конкретного показателя; совпадение хеша кода не гарантирует совпадение среды. Различия эффектов не подтверждают новые коэффициенты и не принимаются автоматически.</p><details><summary>Все 27 сопоставлений</summary>'+table+'</details>'
def render_quality(d):
    validate(d)
    r=_quality_review(d)
    labels={"legacy_identity":"Неизвестен отпечаток кода","reproduction_conflict":"Расхождения в сопоставимых результатах",
            "consistent_archive":"Сохранённые сопоставимые результаты согласуются в пределах допуска",
            "changed_context":"Нет сопоставимой прежней записи с теми же данными и кодом",
            "insufficient_history":"Недостаточно сохранённых результатов"}
    return ('<h3>Контроль качества экспериментов</h3><p>'+html.escape(labels[r["state"]])+'. Сопоставимых прежних записей: '+str(r["matched"])+
            '; записей с расхождениями: '+str(len(r["conflicts"]))+'.</p><p>'+
            ('Требуется исследовательская проверка. ' if r["reviewRequired"] else 'Численных расхождений сверх допуска не выявлено. ')+
            'Допуск сравнения: 1e-8 относительный и абсолютный. История ограничена последними 30 уникальными результатами; повторный запуск с тождественным результатом не образует независимого свидетельства. Ни один эксперимент не допущен к изменению плановых коэффициентов.</p>')
def render(d):
    legacy=sum("modelIdentity" not in e["grid"] for e in d["entries"])
    versions={e["grid"]["modelIdentity"]["fingerprint"] for e in d["entries"] if "modelIdentity" in e["grid"]}
    current=d["entries"][0]["grid"].get("modelIdentity") if d["entries"] else None
    detail=('<p>Отпечаток последнего сохранённого эксперимента: <code>'+html.escape(current["fingerprint"])+'</code>.</p>') if current else ''
    return '<section><h2>Память экспериментов</h2><p>'+html.escape(NOTE)+'</p><p>Уникальных наборов: '+str(len(d["entries"]))+'; удалено при ротации: '+str(d["dropped"])+'. Повторные расчёты на неизменных данных и коде не дублируются.</p><p>Версий расчётного кода: '+str(len(versions))+'; старых записей без отпечатка кода: '+str(legacy)+'. Отпечаток связывает четыре файла реализации, но не гарантирует идентичность среды выполнения.</p>'+detail+render_quality(d)+render_comparison(d)+'<p><a href="'+FILE+'">История результатов (JSON)</a></p></section>'
