"""Conditional demand-composition sensitivity using the detailed 2021 inverse.
Bounds are exact for nonnegative allocations of one unit of demand, not forecasts.
"""
import json,math
from html import escape
from pathlib import Path
import balance_audit as ba
import provenance
FILE="product-sensitivity.json"
NOTE="Один млн рублей дополнительного конечного спроса в оценке баланса 2021 года. Сравнение распределений по продуктам внутри группы при фиксированной обратной матрице Леонтьева. Границы относятся только к неотрицательным долям спроса; не учитывают мощности, цены, труд, физическую заменяемость или вероятность сценария."

def calculate(matrix,model):
    n=len(matrix);names=model["names"];g=len(names)
    if not 1<=n<=200 or not 1<=g<=150 or len(set(names))!=g:raise ValueError("Invalid dimensions")
    codes=[r["code"] for r in matrix]
    if len(set(codes))!=n:raise ValueError("Duplicate product")
    groups=[int(r["group"])-1 for r in matrix]
    if set(groups)!=set(range(g)):raise ValueError("Invalid group map")
    L=[[ba.number(r["L"+str(j+1)]) for j in range(n)] for r in matrix]
    y=[ba.number(r["domestic_final_demand"]) for r in matrix]
    effects=model["effects"];demand=model["demand"]
    if len(effects)!=g or any(len(r)!=g for r in effects) or len(demand)!=g:raise ValueError("Invalid aggregated data")
    members=[[i for i,k in enumerate(groups) if k==j] for j in range(g)]
    # Column j is the detailed response to a unit shock in product j.
    vectors=[[math.fsum(L[i][j] for i in indices) for indices in members] for j in range(n)]
    multipliers=[math.fsum(v) for v in vectors]
    result=[]
    for j,indices in enumerate(members):
        low=min(indices,key=lambda i:(multipliers[i],codes[i]))
        high=max(indices,key=lambda i:(multipliers[i],codes[i]))
        total=math.fsum(y[i] for i in indices)
        if not ba.check("group demand",total,demand[j])["within"]:raise ValueError("Group demand mismatch")
        # Baseline weights can be signed; never call a signed combination a convex allocation.
        base=None
        if total>0 and all(y[i]>=0 for i in indices):
            base=math.fsum(multipliers[i]*y[i]/total for i in indices)
            if not multipliers[low]-1e-10<=base<=multipliers[high]+1e-10:raise ValueError("Convexity failure")
            for k in range(g):
                if not ba.check("group effect",math.fsum(vectors[i][k]*y[i] for i in indices),effects[k][j])["within"]:raise ValueError("Detailed effect mismatch")
        result.append(dict(group=j+1,name=names[j],products=len(indices),
            lower=multipliers[low],upper=multipliers[high],spread=multipliers[high]-multipliers[low],
            lower_product=codes[low],upper_product=codes[high],baseline_composition=base,
            baseline_state="nonnegative_weights" if base is not None else "unavailable_signed_or_nonpositive_demand",
            negative_responses=sum(any(v<0 for v in vectors[i]) for i in indices),
            product_rows=[dict(code=codes[i],multiplier=multipliers[i],group_response=vectors[i]) for i in indices]))
    return dict(schema=1,year=2021,note=NOTE,unit_shock_mln=1,groups=result,
        admission="conditional_experiment_only")

def render(d):
    e=lambda v:escape(str(v),quote=True)
    fmt=lambda v:"—" if v is None else format(v,".5g")
    parts=['<section class="mast"><h1>Чувствительность к составу конечного спроса</h1><p>'+e(NOTE)+'</p><p><a href="balance-audit.html">Проверка баланса</a> · <a href="planning-centre.html">ФАСП</a> · <a href="'+FILE+'">Полный эксперимент JSON</a></p></section><section><h2>Диапазон мультипликаторов валового выпуска</h2><p>Минимум и максимум — крайние продуктовые варианты, а не доверительный интервал. Множитель выпуска не равен изменению ВВП.</p><div class="table-scroll"><table><thead><tr><th>Группа</th><th>Продуктов</th><th>Минимум</th><th>Максимум</th><th>Размах</th><th>Базовый состав</th></tr></thead><tbody>']
    for r in sorted(d["groups"],key=lambda x:(-x["spread"],x["group"])):
        parts.append('<tr>'+''.join('<td>'+e(v)+'</td>' for v in (r["name"],r["products"],fmt(r["lower"]),fmt(r["upper"]),fmt(r["spread"]),fmt(r["baseline_composition"])))+'</tr>')
    parts.append('</tbody></table></div><p>Базовая композиция не рассчитывается, если исходный спрос содержит отрицательные веса или его сумма неположительна.</p></section><section><h2>Детализация по продуктам</h2>')
    for r in d["groups"]:
        parts.append('<details><summary>'+e(r["name"])+'</summary><p>Продукт минимума: '+e(r["lower_product"])+' · максимума: '+e(r["upper_product"])+' · продуктовых сценариев с отрицательным откликом группы: '+e(r["negative_responses"])+'</p><ul>')
        for v in r["product_rows"]:parts.append('<li>'+e(v["code"])+' · '+e(fmt(v["multiplier"]))+'</li>')
        parts.append('</ul></details>')
    return ''.join(parts)+'</section>'
def publish(page,out,root=Path(".")):
    matrix=ba.read_csv(root/"model-input.csv")
    model=json.loads((root/"sectors.json").read_bytes())
    d=calculate(matrix,model)
    d["inputs"]={name:provenance.file_info(root/name)["sha256"] for name in ("model-input.csv","sectors.json")}
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("product-sensitivity.html",render(d))
    return d
