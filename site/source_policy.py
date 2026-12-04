"""Conservative source and value labels. Publisher classification is not validation.
Do not infer official status from a title, a numerical value or an unknown domain.
"""
from urllib.parse import urlsplit
OFFICIAL_RU=("rosstat.gov.ru","gks.ru","fedstat.ru","cbr.ru","nalog.gov.ru","minfin.gov.ru","roskazna.gov.ru")
OFFICIAL_INT=("worldbank.org","fao.org","imf.org","oecd.org","ilo.org","un.org")
INDEPENDENT=("ourworldindata.org","github.com","ember-energy.org")
def domain(url):
    try:
        p=urlsplit(url)
        if p.scheme not in ("https","http") or p.username or p.password or p.port not in (None,80,443):return ""
        return (p.hostname or "").rstrip(".").lower()
    except (ValueError,TypeError,AttributeError):return ""
def matches(host,domains):
    return any(host==d or host.endswith("."+d) for d in domains)
def describe(row):
    g=row["group"];host=domain(row["source"])
    if matches(host,OFFICIAL_RU):origin="official_ru";origin_label="Российский официальный поставщик"
    elif matches(host,OFFICIAL_INT):origin="official_international";origin_label="Международный официальный поставщик"
    elif g=="energy" or matches(host,INDEPENDENT) and g=="energy":origin="independent";origin_label="Независимый агрегатор (OWID)"
    else:origin="other_or_unconfirmed";origin_label="Другой источник или статус не установлен"
    if g=="forecast" or row.get("mode")=="derived" or row.get("method_level")=="calculated":
        kind="calculated";label="Расчёт сайта / условная экстраполяция, НЕ официальный факт"
    elif g=="national" and row["code"]=="CPI_TARGET":
        kind="target";label="Целевое значение, НЕ фактическое наблюдение"
    elif row.get("mode")=="manual" or g=="budget_law":
        kind="documentary";label="Документальная копия / ручная транскрипция, проверить оригинал"
    elif g in ("wdi","fbs"):
        kind="published_estimate_possible";label="Опубликованный ряд; возможны оценки и импутации поставщика"
    else:
        kind="published";label="Опубликованный ряд; статус конкретных значений — у поставщика"
    return dict(source_class=origin,source_class_label=origin_label,value_class=kind,value_class_label=label,
        source_policy_version=1,
        official_reference=origin in ("official_ru","official_international") and kind in ("published","published_estimate_possible"),
        source_policy_note="Класс поставщика не подтверждает достоверность числа, методику или совпадение с другим источником. Дата, территория, единица, методика и URL сохраняются; пропуск не равен нулю.")
