"""Convert saved cloud questions into bounded review tasks, never autonomous decisions."""
import json,re,html
from urllib.parse import urlencode
from collections import Counter
import provenance
import cloud_research_history as H

FILE="cloud-research-followup.json"
NOTE="Очередь проверки архивных черновиков. Связь с актуальным сигналом по идентификатору — только маршрут повторной проверки, не подтверждение старой гипотезы. Внешние публикации и новости не превращаются автоматически в численные допущения."
STATES=("review_diagnostic","review_source","review_literature","review_route_missing")
LABELS={"review_diagnostic":"Перепроверить текущую диагностику","review_source":"Изучить первоисточник новости","review_literature":"Проверить публикацию и методику","review_route_missing":"Актуальный маршрут отсутствует"}
MODEL_STATES=("verify_diagnostic","verify_inputs","verify_arithmetic","prepare_assumptions")
def collect(history,coord,stamp,hashes):
    H.validate(history)
    if coord.get("schema")!=1 or not isinstance(coord.get("rows"),list):raise ValueError("Invalid coordination")
    by={}
    for t in coord["rows"]:
        ident=t["id"]
        if not isinstance(ident,str) or not re.fullmatch(r"[a-z0-9-]+",ident) or ident in by or not isinstance(t["routes"],list):raise ValueError("Invalid route identity")
        by[ident]=t
    result=[]
    for entry in history["entries"]:
        draft=entry["draft"];cards={c["id"]:c for c in draft["evidence"]}
        for q in draft["rows"]:
            c=cards[q["ref"]]
            r=dict(id=entry["id"]+"-"+q["ref"],generated=draft["generated"],question=q["question"],test=q["test"],source_title=c["title"],source_url=c["url"],kind=c["kind"],routes=[],current_year=None)
            if c["id"].startswith("signal-acquisition-") and c["kind"]=="signal":
                r.update(state="review_diagnostic",href="calibration-centre.html")
            elif c["id"]=="signal-calibration-sensitivity" and c["kind"]=="signal":
                r.update(state="review_diagnostic",href="calibration-centre.html")
            elif c["kind"]=="signal":
                ident=c["id"].removeprefix("signal-");t=by.get(ident) if c["id"].startswith("signal-") else None
                if t is None:
                    r.update(state="review_route_missing",href="diagnostics.html")
                else:
                    r.update(state="review_diagnostic",href="diagnostics.html",current_year=t["year"])
                    for route in t["routes"]:
                        model=route["model"]
                        if not isinstance(model,str) or not re.fullmatch(r"[a-z0-9-]+",model) or route["state"] not in MODEL_STATES:raise ValueError("Invalid current model route")
                        r["routes"].append(dict(model=model,title=route["title"],state=route["state"],href="planning-centre.html?"+urlencode({"task":ident,"model":model})+"#modeling-agent"))
            elif c["kind"]=="paper":
                r.update(state="review_literature",href="open-research.html" if c.get("catalogue")=="doaj" else "papers.html")
            else:
                r.update(state="review_source",href="monitoring.html")
            result.append(r)
    if len({r["id"] for r in result})!=len(result):raise ValueError("Duplicate follow-up")
    counts=Counter(r["state"] for r in result)
    return dict(schema=1,built=stamp,note=NOTE,hashes=hashes,counts={s:counts[s] for s in STATES},rows=result)
def publish(out,stamp):
    names=(H.FILE,"agent-coordination.json")
    raw={n:(out/n).read_bytes() for n in names}
    report=collect(*(json.loads(raw[n]) for n in names),stamp,{n:provenance.sha(raw[n]) for n in names})
    (out/FILE).write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return report
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    parts=['<section class="mast"><h1>Очередь проверки облачных исследований</h1><p>'+e(NOTE)+'</p><p><a href="cloud-research-history.html">История исследований</a> · <a href="'+FILE+'">Очередь JSON</a></p><div class="metrics">']
    for state in STATES:parts.append('<div class="metric"><b>'+e(d["counts"][state])+'</b><span>'+e(LABELS[state])+'</span></div>')
    parts.append('</div></section><section><h2>Задачи повторной проверки</h2>')
    if not d["rows"]:parts.append('<p>В сохранённой истории пока нет вопросов для проверки.</p>')
    names={"verify_diagnostic":"Проверить сигнал","verify_inputs":"Проверить данные","verify_arithmetic":"Проверить арифметику","prepare_assumptions":"Подготовить новые допущения"}
    for state in STATES:
        rows=[r for r in d["rows"] if r["state"]==state]
        if not rows:continue
        parts.append('<details><summary>'+e(LABELS[state])+' · '+e(len(rows))+'</summary>')
        for r in rows:
            parts.append('<article><h3>'+e(r["question"])+'</h3><p>Черновик от '+e(r["generated"])+'</p><p>'+e(r["test"])+'</p><p>Исходный материал: <a href="'+e(r["source_url"])+'">'+e(r["source_title"])+'</a></p><p><a href="'+e(r["href"])+'">Открыть инструмент проверки</a></p>')
            if r["routes"]:
                parts.append('<p>Год актуального сигнала: '+e(r["current_year"])+'. Сверьте его с исходным исследованием; прежние выводы не переносятся.</p><ul>')
                for m in r["routes"]:parts.append('<li><a href="'+e(m["href"])+'">'+e(m["title"])+'</a> · '+e(names[m["state"]])+'</li>')
                parts.append('</ul>')
            parts.append('</article>')
        parts.append('</details>')
    return ''.join(parts)+'</section>'
