"""Recheck the statistical premise of a historical research proposal, not its causal claim."""
import json,html,math,re
from datetime import datetime
from collections import Counter
import provenance
import macro_audit as M
import research_hypotheses as H
FILE="research-hypothesis-rechecks.json"
LIMIT=52
NOTE="Повторная проверка исходного статистического сигнала на текущей редакции WDI. Сохранение сигнала не доказывает гипотезу, исчезновение сигнала не опровергает причинный механизм. Причинные проверки остаются невыполненными."
STATES=("retained","revised_signal","no_longer_signal","unavailable","source_changed")
def clock(s):
    d=datetime.fromisoformat(s)
    if d.tzinfo is None:raise ValueError("Missing timezone")
    return d
def validate(d):
    if d.get("schema")!=1 or d.get("note")!=NOTE or not isinstance(d.get("rows"),list) or len(d["rows"])>LIMIT:raise ValueError("Invalid history")
    seen=set()
    for r in d["rows"]:
        ident=r["rule"];year=r["year"]
        if ident not in H.RULES or type(year) is not int or not 1991<=year<=2100 or r["id"]!=f"{ident}-{year}" or r["id"] in seen or not M.finite(r["original_value"]):raise ValueError("Invalid premise identity")
        seen.add(r["id"])
        if r["hypothesis"]!=H.RULES[ident][0] or r["causal_test"]!="not_run" or r["state"] not in STATES:raise ValueError("Invalid hypothesis state")
        if not clock(r["first_seen"])<=clock(r["last_checked"]):raise ValueError("Invalid history times")
        if r["codes"]!=list(M.RULES[ident][:2]) or r["formula"]!=M.FORMULAS[M.RULES[ident][2]] or len(r["sources"])!=2 or not all(isinstance(s,str) and s for s in r["sources"]):raise ValueError("Invalid source identity")
        if r["current_value"] is not None and not M.finite(r["current_value"]):raise ValueError("Invalid current value")
        if r["current_status"] not in (None,"signal","ordinary","missing","short","constant","unavailable"):raise ValueError("Invalid statistical state")
        if not re.fullmatch("[a-f0-9]{64}",r["origin_sha256"]):raise ValueError("Invalid origin digest")
    c=Counter(r["state"] for r in d["rows"])
    if d["counts"]!={s:c[s] for s in STATES}:raise ValueError("Invalid history counts")
    return d
def blank():
    return dict(schema=1,built=None,note=NOTE,hashes={},rows=[],counts={s:0 for s in STATES})
def collect(old,hypotheses,diagnostics,data,catalog,stamp,hashes):
    validate(old);clock(stamp)
    if hypotheses.get("schema")!=1 or hypotheses.get("template_version")!=H.VERSION or diagnostics.get("schema")!=1:raise ValueError("Invalid current reports")
    closed=diagnostics["closed_year"]
    if closed!=int(stamp[:4])-1:raise ValueError("Wrong closed year")
    diag={r["id"]:r for r in diagnostics["rows"]}
    if len(diag)!=len(diagnostics["rows"]) or set(diag)!=set(M.RULES):raise ValueError("Incomplete diagnostic coverage")
    audits={r["id"]:r["state"] for r in M.audit(diagnostics,data,catalog)}
    rows={r["id"]:dict(r) for r in old["rows"]}
    for h in hypotheses["rows"]:
        ident=h["id"];o=h["observation"];y=o["year"];q=diag[ident]
        if h["hypothesis"]!=H.RULES[ident][0] or h["test_result"]!="not_run" or y!=q["year"] or q["status"]!="signal" or not M.equal(o["value"],q["value"]) or o["codes"]!=q["codes"]:raise ValueError("Inconsistent original hypothesis")
        if audits[ident]!="reproduced" or not all(isinstance(s,str) and s for s in q["sources"]):continue
        key=f"{ident}-{y}"
        if key not in rows:
            rows[key]=dict(id=key,rule=ident,year=y,original_value=o["value"],unit=o["unit"],formula=o["formula"],codes=o["codes"],sources=q["sources"],hypothesis=h["hypothesis"],first_seen=stamp,origin_sha256=hashes["research-hypotheses.json"],causal_test="not_run")
    for r in rows.values():
        ident=r["rule"];q=diag[ident];y=r["year"]
        r.update(last_checked=stamp,current_value=None,current_status=None,delta=None,state="unavailable")
        if q["sources"]!=r["sources"] or q["codes"]!=r["codes"] or q["formula"]!=r["formula"] or q["unit"]!=r["unit"]:
            r["state"]="source_changed";continue
        if y>closed or audits[ident]!="reproduced":continue
        check=M.reproduce(data,M.RULES[ident],y)
        if check["year"]!=y or not M.finite(check["value"]):continue
        v=check["value"]
        r.update(current_value=v,current_status=check["status"],delta=v-r["original_value"])
        if check["status"]=="signal":r["state"]="retained" if M.equal(v,r["original_value"]) else "revised_signal"
        elif check["status"]=="ordinary":r["state"]="no_longer_signal"
    entries=sorted(rows.values(),key=lambda r:(r["year"],r["first_seen"],r["id"]),reverse=True)[:LIMIT]
    c=Counter(r["state"] for r in entries)
    return validate(dict(schema=1,built=stamp,note=NOTE,hashes=hashes,rows=entries,counts={s:c[s] for s in STATES}))
def publish(out,previous,stamp):
    names=("research-hypotheses.json","economic-ai-diagnostics.json","compare.json","catalog.json")
    raw={n:(out/n).read_bytes() for n in names}
    old=blank();p=previous/FILE
    if p.exists():
        manifest=json.loads((previous/"data-manifest.json").read_bytes())
        if p.stat().st_size>1000000 or provenance.file_info(p)!=manifest["files"].get(FILE):raise ValueError("Hypothesis history checksum mismatch")
        old=json.loads(p.read_bytes())
    d=collect(old,*(json.loads(raw[n]) for n in names),stamp,{n:provenance.sha(raw[n]) for n in names})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    labels={"retained":"Сигнал сохранён","revised_signal":"Сигнал сохранён, значение пересмотрено","no_longer_signal":"Сигнал больше не воспроизводится","unavailable":"Недостаточно данных","source_changed":"Изменился паспорт источника"}
    parts=['<section><h2>Повторные проверки статистических оснований</h2><p>'+e(NOTE)+'</p><p><a href="'+FILE+'">Журнал JSON</a> · Сохранено до '+str(LIMIT)+' исходных наблюдений.</p><div class="table-scroll"><table><thead><tr><th>Гипотеза</th><th>Год</th><th>Первоначальное значение</th><th>Текущая редакция</th><th>Состояние основания</th></tr></thead><tbody>']
    for r in d["rows"]:
        parts.append('<tr id="premise-recheck-'+e(r["id"])+'">'+''.join('<td>'+e(v)+'</td>' for v in (r["hypothesis"],r["year"],r["original_value"],r["current_value"],labels[r["state"]]))+'</tr>')
    if not d["rows"]:parts.append('<tr><td colspan="5">Нет сохранённых оснований.</td></tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
