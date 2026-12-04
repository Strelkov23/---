"""Render the published deterministic scenario screen, not an economic forecast."""
import html
import json

STATES={"related_experiment":"Есть проверенный маршрут к условному эксперименту","verify_first":"Сначала проверить данные или арифметику","outside_screen":"Нужна другая модель"}
STRATEGIES={"output":"По выпуску","gap":"По дефицитам","maximin":"Максимизация доли"}
def render(data):
    esc=lambda v:html.escape(str(v),quote=True)
    fmt=lambda v:esc(f"{v:,.2f}".replace(","," ").replace(".",","))
    parts=['<section class="mast"><h1>Автоматические сценарные эксперименты</h1><p>'+esc(data["note"])+'</p><p>Расчётный снимок: '+esc(data["built"])+' · <a href="automatic-scenarios.json">Все результаты и исходные допущения (JSON)</a></p><p><a href="analyst-cockpit.html">Кабинет аналитика</a> · <a href="planning-centre.html">Расчётные инструменты</a></p></section>']
    parts.append('<section><h2>Сопоставление пяти условий</h2><p>Одинаковый горизонт, база и целевой темп спроса. Изменяются только указанные ограничения. Разности рассчитаны относительно базового эксперимента для каждой стратегии отдельно.</p>')
    parts.append('<div class="table-scroll"><table><thead><tr><th>Условие</th><th>Стратегия</th><th>Доля в конце, %</th><th>Разность, п.п.</th><th>Суммарный дополнительный спрос, млрд ₽</th><th>Разность, млрд ₽</th></tr></thead><tbody>')
    for row in data["rows"]:
        for v in row["variants"]:
            cells=[esc(row["title"]),esc(STRATEGIES[v["id"]]),fmt(100*v["terminalShare"]),fmt(v["deltaPP"]),fmt(v["cumulativeDemand"]),fmt(v["deltaDemand"])]
            parts.append('<tr>'+''.join('<td>'+cell+'</td>' for cell in cells)+'</tr>')
    parts.append('</tbody></table></div></section>')
    if data.get("interaction"):
        parts.append('<section><h2>Совместное действие ограничений</h2><p>Разность совместной потери и суммы двух отдельных потерь. Отрицательная величина показывает перекрытие ограничений в данном расчёте; положительная — усиление. Это сравнение четырёх условных экспериментов, не вероятностная оценка и не причинный эффект.</p><div class="table-scroll"><table><thead><tr><th>Стратегия</th><th>Потеря от импорта, млрд ₽</th><th>Потеря от мощностей, млрд ₽</th><th>Совместная потеря, млрд ₽</th><th>Взаимодействие, млрд ₽</th><th>Взаимодействие конечной доли, п.п.</th></tr></thead><tbody>')
        for v in data["interaction"]:
            q=v["cumulativeDemand"]
            cells=[esc(STRATEGIES[v["id"]]),fmt(q["importLoss"]),fmt(q["capacityLoss"]),fmt(q["jointLoss"]),fmt(q["interaction"]),fmt(v["terminalPP"]["interaction"])]
            parts.append('<tr>'+''.join('<td>'+cell+'</td>' for cell in cells)+'</tr>')
        parts.append('</tbody></table></div></section>')
    parts.append('<section><h2>Параметры и ограничения по периодам</h2>')
    for row in data["rows"]:
        p=row["params"]
        parts.append('<details><summary>'+esc(row["title"])+'</summary><p>Горизонт: '+esc(p["years"])+' лет · рост спроса '+fmt(p["growth"])+'% · резерв мощностей '+fmt(p["spare"])+'% · инвестиции '+fmt(p["investment"])+' млрд ₽/год · импорт '+fmt(p["importLimit"])+' млрд ₽/год · капиталоёмкость '+fmt(p["capitalRatio"])+' · выбытие '+fmt(p["depreciation"])+'%.</p>')
        for v in row["variants"]:
            parts.append('<h3>'+esc(STRATEGIES[v["id"]])+'</h3><div class="table-scroll"><table><thead><tr><th>Период</th><th>Доля, %</th><th>Доп. спрос, млрд ₽</th><th>Импорт, млрд ₽</th><th>Инвестиции, млрд ₽</th><th>Связывающие ограничения</th></tr></thead><tbody>')
            for r in v["periods"]:
                binding=list(r["binding"])+(["импорт"] if r["importBinding"] else [])
                cells=[esc(r["period"]),fmt(100*r["share"]),fmt(r["realized"]),fmt(r["imports"]),fmt(r["investment"]),esc(", ".join(binding) or "Не выделены")]
                parts.append('<tr>'+''.join('<td>'+cell+'</td>' for cell in cells)+'</tr>')
            parts.append('</tbody></table></div>')
        parts.append('</details>')
    parts.append('</section><section><h2>Связь с исследовательскими задачами</h2><p>Связанные маршруты определяются по проверенному отчёту координации. Это не вывод о причинах наблюдаемого сигнала и не численная калибровка экспериментов.</p>')
    if not data["tasks"]:parts.append('<p>Нет задач со статусом «исследовать сигнал» в данном снимке.</p>')
    for task in data["tasks"]:
        parts.append('<article><h3>'+esc(task["title"])+'</h3><p>'+esc(task["year"] if task["year"] is not None else "Нет года")+' · '+esc(STATES[task["state"]])+'</p><ul>')
        for r in task["routes"]:
            parts.append('<li>'+esc(r["model"])+' · '+esc(r["state"])+' · '+esc(", ".join(r["blockers"]) or "Нет указанных блокировок")+'</li>')
        parts.append('</ul><p><a href="planning-centre.html#modeling-agent">Подготовить постановку исследования</a></p></article>')
    parts.append('</section><section><h2>Проверяемость</h2><p>Входные наборы привязаны к точным байтам источников. <a href="reproducibility.html">Манифест данных</a>.</p><ul>')
    for name,digest in data["hashes"].items():
        parts.append('<li>'+esc(name)+' · <code>'+esc(digest)+'</code></li>')
    parts.append('</ul></section>')
    return ''.join(parts)

def publish(page,out):
    data=json.loads((out/"automatic-scenarios.json").read_text(encoding="utf-8"))
    page("automatic-scenarios.html",render(data))
