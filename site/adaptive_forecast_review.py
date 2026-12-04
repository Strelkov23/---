"""Admission review for future adaptive forecast selection.
No automatic replacement of published forecasts or optimization coefficients.
"""
import json,html,math
from collections import Counter
import provenance
import forecast
import economic_ai_forecast_trials as trials
import economic_ai_forecast_tournament as tournament
from economic_ai_forecast_memory import finite

FILE="adaptive-forecast-review.json"
NOTE="Кандидат для изменения метода оценивается по заранее зафиксированному перспективному испытанию и тем же целям в текущей редакции данных. Пять поздних исторических проверок — дополнительный предохранитель, а не новая независимая выборка. Даже положительный результат не означает статистическую значимость, автоматическую смену прогноза или изменение структурных коэффициентов."
STATES=("no_trial","collecting","not_confirmed","revision_missing","revision_reversal","historical_guard","review_candidate","already_selected")
LABELS={"no_trial":"Нет перспективного испытания","collecting":"Ожидаются фактические данные","not_confirmed":"Преимущество не подтверждено","revision_missing":"Нет сопоставимой текущей редакции","revision_reversal":"Преимущество не выдержало пересмотра","historical_guard":"Не пройдена дополнительная историческая проверка","review_candidate":"Кандидат на рассмотрение","already_selected":"Метод уже используется"}
def identity(s,h):
    return (s["code"],s["source"],s["unit"],h)
def paired_score(rows):
    if not rows:return None
    a=sum(abs(p-x) for p,b,x in rows)/len(rows)
    b=sum(abs(b-x) for p,b,x in rows)/len(rows)
    if not finite(a) or not finite(b):raise ValueError("Nonfinite error")
    return dict(n=len(rows),candidate_mae=a,baseline_mae=b,better=a<b)
def historical(run,candidate):
    h=run["holdout_folds"]
    if candidate not in h or "last" not in h:return None
    def indexed(rows):
        result={}
        for r in rows:
            k=(r["origin"],r["target"])
            if k in result or not all(finite(r[f]) for f in ("prediction","actual")):raise ValueError("Invalid holdout")
            result[k]=r
        return result
    a,b=indexed(h[candidate]),indexed(h["last"])
    if len(a)!=forecast.HOLDOUT or set(a)!=set(b) or any(a[k]["actual"]!=b[k]["actual"] for k in a):return None
    return paired_score([(a[k]["prediction"],b[k]["prediction"],a[k]["actual"]) for k in a])
def collect(current,ledger,competition,stamp,hashes):
    trials.validate(ledger);tournament.validate(competition)
    if competition["summary"]!=tournament.summarize(competition["rows"]):raise ValueError("Tournament summary does not reproduce")
    evidence={tournament.key(r):r for r in competition["rows"]}
    by={}
    for t in ledger["trials"]:
        g=trials.group(t,t["methods"])
        by[g]=t
        for r in t["targets"]:
            k=identity(t,t["horizon"])+(r["origin"],r["target"])
            p=evidence.get(k)
            # Old tournament rows may be rotated out; retain frozen trial but
            # never claim a candidate is currently corroborated without them.
            if p is not None and (p["issued"]!=r["issued"] or p["predictions"].get(t["candidate"])!=r["candidate"] or p["predictions"].get("last")!=r["naive"] or r["actual"] is not None and (p["actual"]!=r["actual"] or p["seen"]!=r["seen"])):raise ValueError("Frozen evidence mismatch")
    rows=[];seen=set()
    for s in current["series"]:
        hist={}
        for o in s["history"]:
            if o["period"] in hist or not finite(o["value"]):raise ValueError("Invalid current observations")
            hist[o["period"]]=o["value"]
        for run in s["results"]:
            h=run["horizon"];k=identity(s,h)
            if k in seen:raise ValueError("Duplicate forecast route")
            seen.add(k)
            t=by.get(trials.group(dict(s,horizon=h),run["development"]))
            r=dict(code=s["code"],title=s["title"],unit=s["unit"],source=s["source"],horizon=h,selected=run["selected"],candidate=None,state="no_trial",first_vintage=None,current_vintage=None,historical=None,corroborated=0,revised=0,trial_targets=0)
            if t:
                c=t["candidate"];r.update(candidate=c,trial_targets=len(t["targets"]),state="collecting")
                scored=[v for v in t["targets"] if v["actual"] is not None]
                r["corroborated"]=sum(identity(t,h)+(v["origin"],v["target"]) in evidence for v in scored)
                r["first_vintage"]=paired_score([(v["candidate"],v["naive"],v["actual"]) for v in scored])
                revised=[v for v in scored if v["target"] in hist]
                r["current_vintage"]=paired_score([(v["candidate"],v["naive"],hist[v["target"]]) for v in revised])
                r["revised"]=sum(v["actual"]!=hist[v["target"]] for v in revised)
                if t["result"]["status"]=="not_confirmed":r["state"]="not_confirmed"
                elif t["result"]["status"]=="confirmed":
                    if len(revised)!=trials.TARGETS or r["corroborated"]!=trials.TARGETS:r["state"]="revision_missing"
                    elif not r["current_vintage"]["better"]:r["state"]="revision_reversal"
                    else:
                        r["historical"]=historical(run,c)
                        if not r["historical"] or not r["historical"]["better"]:r["state"]="historical_guard"
                        else:r["state"]="already_selected" if c==run["selected"] else "review_candidate"
            # Describe the currently selected method on its own matched historical
            # holdout. Never use this result to change the prospective trial gates.
            folds=run.get("holdout_folds",{})
            selected=run["selected"]
            r["selected_robustness"]=forecast.paired_review(folds[selected],folds["last"]) if selected in folds and "last" in folds else None
            rows.append(r)
    counts=Counter(r["state"] for r in rows)
    robustness=Counter(r["selected_robustness"]["status"] if r["selected_robustness"] else "unavailable" for r in rows)
    return dict(schema=1,built=stamp,note=NOTE,hashes=hashes,counts={k:counts[k] for k in STATES},
                historical_robustness={k:robustness[k] for k in ("descriptive_advantage","fragile_advantage","baseline_not_beaten","unavailable")},rows=rows)
def publish(out,stamp):
    names=("forecast.json",trials.FILE,tournament.FILE)
    raw={n:(out/n).read_bytes() for n in names}
    d=collect(*(json.loads(raw[n]) for n in names),stamp,{n:provenance.sha(raw[n]) for n in names})
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    return d
def render(d):
    e=lambda v:html.escape(str(v if v is not None else "—"),quote=True)
    label=lambda m:forecast.LABELS.get(m,m or "—")
    def score(s):
        return "—" if s is None else f'{s["candidate_mae"]:.5g} / {s["baseline_mae"]:.5g} (n={s["n"]})'
    parts=['<section class="mast"><h1>Адаптация прогнозных моделей</h1><p>'+e(NOTE)+'</p><p><a href="forecast.html">Действующие прогнозы</a> · <a href="'+FILE+'">Отчёт JSON</a></p><div class="metrics">']
    for k in STATES:parts.append('<div class="metric"><b>'+e(d["counts"][k])+'</b><span>'+e(LABELS[k])+'</span></div>')
    parts.append('</div></section>')
    robustness_labels={"descriptive_advantage":"Преимущество устойчиво к исключению одной точки","fragile_advantage":"Преимущество зависит от контрольной точки","baseline_not_beaten":"Нет преимущества над последним значением","unavailable":"Нет парной проверки"}
    parts.append('<section><h2>Устойчивость действующих прогнозов</h2><p>Пять контрольных точек из последней редакции статистики. Сравнение с последним значением на одинаковых датах; исключение одной точки — диагностический тест, не статистическая значимость и не основание автоматической смены метода.</p><div class="metrics">')
    for k,n in d.get("historical_robustness",{}).items():
        parts.append('<div class="metric"><b>'+e(n)+'</b><span>'+e(robustness_labels[k])+'</span></div>')
    parts.append('</div></section><section><h2>Проверка кандидатов</h2><p>MAE кандидата / MAE последнего значения в исходных единицах. Не сравнивайте разные ряды по абсолютной величине ошибки.</p><div class="table-scroll"><table><thead><tr><th>Ряд и горизонт</th><th>Текущий метод</th><th>Кандидат</th><th>Первая редакция</th><th>Текущая редакция</th><th>Исторический барьер</th><th>Устойчивость действующего метода</th><th>Состояние</th></tr></thead><tbody>')
    for r in d["rows"]:
        values=(r["title"]+" · "+r["unit"]+" · "+str(r["horizon"]),label(r["selected"]),label(r["candidate"]),score(r["first_vintage"]),score(r["current_vintage"]),score(r["historical"]),robustness_labels[r["selected_robustness"]["status"]] if r.get("selected_robustness") else "Нет парной проверки",LABELS[r["state"]])
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in values)+'</tr>')
    return ''.join(parts)+'</tbody></table></div></section>'
