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
