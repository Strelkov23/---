"""Bounded rolling-origin reference checks on consecutive historical observations.

Not archived vintages or a prospective forecast. Comparisons are per series,
never pooled over industries. No model selection or coefficient admission.
"""
import math
from statistics import median

MAX_TARGETS=8
MIN_REVIEW_TARGETS=5

def finite(x):
    return type(x) in (float,int) and math.isfinite(x) and abs(x)<=1e100

def compare(values,train=2):
    if type(train) is not int or not 2<=train<=5:
        raise ValueError("Invalid training window")
    if any(type(y) is not int or not 1991<=y<=2100 or not finite(v) for y,v in values.items()):
        raise ValueError("Invalid reference observations")
    rows=[]
    for year in sorted(values):
        years=list(range(year-train,year))
        if not all(y in values for y in years):
            continue
        history=[values[y] for y in years]
        actual=values[year]
        rows.append(dict(year=year,train_years=years,actual=actual,last=history[-1],median=median(history)))
    rows=rows[-MAX_TARGETS:]
    errors={method:sum(abs(r[method]-r["actual"]) for r in rows)/len(rows) for method in ("last","median")} if rows else {}
    state="unavailable" if not rows else "small_sample" if len(rows)<MIN_REVIEW_TARGETS else "review_only"
    return dict(method="rolling_origin_current_vintage",train=train,rows=rows,targets=len(rows),mae=errors,state=state,admission="not_admitted")


# Fixed candidate family and chronological split, on common eligible targets.
# A calibration candidate remains descriptive, never an admitted coefficient.
WINDOWS=(2,3,5)
HOLDOUT=5
MIN_DEVELOPMENT=5
def calibrate(values):
    if any(type(y) is not int or not 1991<=y<=2100 or not finite(v) for y,v in values.items()):
        raise ValueError("Invalid reference observations")
    methods=("last",)+tuple(f"median{w}" for w in WINDOWS)
    rows=[]
    for year in sorted(values):
        years=list(range(year-max(WINDOWS),year))
        if not all(y in values for y in years):continue
        row=dict(year=year,train_years=years,actual=values[year],last=values[year-1])
        row.update({f"median{w}":median([values[y] for y in years[-w:]]) for w in WINDOWS})
        rows.append(row)
    result=dict(state="insufficient",selected=None,development=[],holdout=[],development_mae={},holdout_mae={},candidate=None,admission="not_admitted")
    if len(rows)<HOLDOUT+MIN_DEVELOPMENT:return result
    development=rows[:-HOLDOUT][-MAX_TARGETS:]
    holdout=rows[-HOLDOUT:]
    def scores(folds):
        return {m:sum(abs(r[m]-r["actual"]) for r in folds)/len(folds) for m in methods}
    dev=scores(development)
    selected=min(methods,key=dev.__getitem__)
    test=scores(holdout)
    end=max(values)
    last_years=list(range(end-max(WINDOWS)+1,end+1))
    candidate=None
    if all(y in values for y in last_years):
        candidate=values[end] if selected=="last" else median([values[y] for y in last_years[-int(selected[-1]):]])
    result.update(state="review_only",selected=selected,development=development,holdout=holdout,development_mae=dev,holdout_mae=test,candidate=candidate,candidate_year=end+1 if candidate is not None else None)
    return result
