"""Publish verified detailed inverse and a blank hours template, never imputed hours."""
import csv,json
from pathlib import Path
import balance_audit as ba
import provenance
FILE="product-labor-input.json"
NOTE="Человеко-часы за 2021 год должны относиться к тому же валовому выпуску продуктовой позиции. Распределение труда по ОКВЭД2 на ОКПД2 требует документированной таблицы перехода; автоматически не выполняется."
def create(matrix,products):
    codes=[r["code"] for r in matrix];n=len(codes)
    by={r["code"]:r for r in products}
    if not 1<=n<=200 or len(set(codes))!=n or len(by)!=len(products) or set(by)!=set(codes):raise ValueError("Invalid product identity")
    rows=[dict(code=c,name=by[c]["name"],output=ba.number(by[c]["output_mln"])) for c in codes]
    if any(r["output"]<=0 for r in rows):raise ValueError("Nonpositive output")
    return dict(schema=1,year=2021,note=NOTE,products=rows,L=[[ba.number(r["L"+str(j+1)]) for j in range(n)] for r in matrix])
def publish(page,out,root=Path(".")):
    d=create(ba.read_csv(root/"model-input.csv"),ba.read_csv(root/"products.csv"))
    d["inputs"]={name:provenance.file_info(root/name)["sha256"] for name in ("model-input.csv","products.csv")}
    (out/FILE).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    page("product-labor.html",'''<section class="mast"><h1>Прямые и полные затраты труда по продуктам</h1><p>Эксперимент ФАСП на детальном балансе 2021 года. Для каждого продукта необходимо задать фактические либо явно условные годовые человеко-часы, соответствующие указанному выпуску. Нули только явные. Нет автоматического перевода занятости или ВДС в часы труда.</p><p><a href="planning-centre.html">ФАСП</a> · <a href="labor.html">Статистика труда</a> · <a href="product-labor-input.json">Исходная матрица JSON</a></p></section><section><h2>Исходные трудовые затраты</h2><p>Заполните все строки либо загрузите подготовленный JSON. Файл обрабатывается локально, не отправляется на сервер. Укажите тип исходных данных и источник или обоснование для каждого значения. Весь результат — условный расчёт, не официальный статистический показатель. Документированный ввод не означает, что сайт проверил первоисточник.</p><button id="pl-template" type="button" disabled>Скачать пустой шаблон JSON</button><label>Загрузить заполненный шаблон<input id="pl-file" type="file" accept=".json,application/json" disabled></label><div id="pl-fields" class="table-scroll"></div><button id="pl-run" type="button" disabled>Рассчитать трудоёмкость</button><p id="pl-status" role="status">Проверка данных…</p></section><section><h2>Трудоёмкость единицы конечного спроса</h2><p>Прямой коэффициент — годовые часы / млн рублей валового выпуска. Полные затраты — сумма прямых коэффициентов, умноженных на столбец обратной матрицы Леонтьева. Косвенный компонент — разность полного и прямого. Отрицательные компоненты не скрываются; результат в человеко-часах на млн рублей спроса в оценке 2021 года, а не физическая трудоёмкость изделия или доказательство теории стоимости.</p><div id="pl-results" class="table-scroll"></div><button id="pl-export" type="button" disabled>Скачать протокол JSON</button></section><script defer src="provenance.js"></script><script defer src="product-labor.js"></script>''')
    return d
