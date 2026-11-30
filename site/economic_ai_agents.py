"""Deterministic agent coordinator for every scheduled economic build.
Agents are bounded analytical routines, not autonomous LLM processes.
"""
import json,math,re
import provenance
from collections import Counter
from datetime import datetime
from urllib.parse import urlsplit
FILE="economic-ai-agents.json"
NOTE="Автоматический обзор по опубликованным наборам. Агенты — проверяемые программные модули, не фоновые языковые модели. Статус сборки не подтверждает истинность источника."

def read(out,name):
    return json.loads((out/name).read_text(encoding="utf-8"))
def finite(x):return type(x) in (float,int) and math.isfinite(x)
def safe_url(v):
    try:
        p=urlsplit(v)
        return p.scheme in ("https","http") and bool(p.hostname) and p.username is None and p.password is None
    except (ValueError,TypeError):return False
def doc(r,kind):
    title=r.get("title");date=r.get("published")
    url=r.get("url") if kind=="news" else "https://doi.org/"+str(r.get("doi",""))
    if not isinstance(title,str) or not title.strip() or not safe_url(url) or kind=="papers" and not str(r.get("doi","")).startswith("10."):return None
    return dict(title=title[:350],date=str(date or "")[:10],source=str(r.get("source") if kind=="news" else r.get("journal") or "")[:200],url=url,kind=kind)
def latest(rows,kind,old,limit=8):
    key="url" if kind=="news" else "doi"
    result=[]
    for r in sorted(rows,key=lambda x:(str(x.get("published") or ""),str(x.get(key) or "")),reverse=True):
        if r.get(key) in old:continue
        d=doc(r,kind)
        if d:result.append(d)
        if len(result)==limit:break
    return result
def agent(name,state,metrics,links,items=None):
    return dict(id=name,state=state,metrics=metrics,links=links,items=items or [])
STATES = ('ok','attention','waiting')
def continuity(agents, stamp, prior=None, baseline='missing'):
    old = {r['id']:r for r in prior['agents']} if prior else {}
    same = prior is not None and prior['built'] == stamp
    result = []
    for a in agents:
        previous = old.get(a['id'])
        previous_state = previous['state'] if previous else None
        old_run = previous.get('continuity', {}) if previous else {}
        unchanged = previous_state == a['state']
        if unchanged:
            count = old_run.get('consecutive', 1) + (0 if same else 1)
            since = old_run.get('since', prior['built'])
        else:
            count, since = 1, stamp
        result.append(dict(id=a['id'], state=a['state'], previous_state=previous_state,
                           consecutive=count, since=since,
                           transition='initial' if previous is None else 'unchanged' if unchanged else 'changed'))
    return dict(baseline=baseline, previous_built=prior['built'] if prior else None, rows=result)

def validate_continuity(d):
    c=d['continuity']
    if c['baseline'] not in ('verified','missing','unverified') or (c['baseline']=='verified') != bool(c['previous_built']):
        raise ValueError('Invalid continuity baseline')
    if [r['id'] for r in c['rows']] != [a['id'] for a in d['agents']]:
        raise ValueError('Invalid continuity registry')
    if c['previous_built'] and datetime.fromisoformat(c['previous_built']).tzinfo is None:
        raise ValueError('Invalid previous time')
    for r,a in zip(c['rows'],d['agents']):
        if r['state']!=a['state'] or type(r['consecutive']) is not int or r['consecutive']<1 or r['previous_state'] not in (*STATES,None) or datetime.fromisoformat(r['since']).tzinfo is None:
            raise ValueError('Invalid continuity row')
        expected='initial' if r['previous_state'] is None else 'unchanged' if r['previous_state']==r['state'] else 'changed'
        if r['transition']!=expected or (expected!='unchanged' and (r['consecutive']!=1 or r['since']!=d['built'])) or (c['baseline']!='verified' and expected!='initial'):
            raise ValueError('Invalid continuity transition')
    return True

def prior_agent_report(previous, stamp):
    if not (previous/FILE).is_file():
        return None, 'missing'
    try:
        manifest=read(previous,'data-manifest.json')
        if manifest.get('schema')!=provenance.SCHEMA or provenance.fingerprint(manifest['files'])!=manifest.get('data_fingerprint') or provenance.file_info(previous/FILE)!=manifest['files'].get(FILE):
            raise ValueError('Previous report checksum mismatch')
        prior=read(previous,FILE)
        validate(prior)
        if datetime.fromisoformat(prior['built'])>datetime.fromisoformat(stamp):
            raise ValueError('Previous report is newer')
        if 'continuity' in prior:
            prior['agents']=[dict(a,continuity=r) for a,r in zip(prior['agents'],prior['continuity']['rows'])]
        return prior,'verified'
    except (OSError,ValueError,TypeError,KeyError,AttributeError):
        return None,'unverified'

# Fixed, read-only coordination policy. A dependency is a prerequisite for
# interpreting a downstream report, not a command to modify the source.
TASK_RULES = (
    ('quality', 1, 'Проверить качество и свежесть источников', 'freshness.html', ()),
    ('discovery', 1, 'Проверить доступность новых показателей', 'economic-ai-discovery.json', ()),
    ('search', 1, 'Проверить покрытие и источники поиска', 'economic-search-audit.json', ()),
    ('coverage', 1, 'Проверить статистическое покрытие', 'data-registry.html', ('quality',)),
    ('diagnostics', 2, 'Исследовать макроэкономические сигналы', 'diagnostics.html', ('quality','coverage')),
    ('forecast', 2, 'Проверить качество прогнозов', 'forecast.html', ('quality',)),
    ('planning', 2, 'Проверить предпосылки экономических сценариев', 'planning-centre.html', ('quality','coverage','diagnostics')),
    ('research', 3, 'Проверить доступность научных материалов', 'papers.html', ('search',)),
)
def research_queue(agents, continuity_report):
    states = {a['id']:a['state'] for a in agents}
    runs = {r['id']:r for r in continuity_report['rows']}
    tasks = []
    for owner,priority,title,href,dependencies in TASK_RULES:
        if states[owner]=='ok':
            continue
        run = runs[owner]
        blockers = [d for d in dependencies if states[d]!='ok']
        # A waiting agent needs data, not a premature analytical conclusion.
        status = 'blocked' if blockers else 'needs_data' if states[owner]=='waiting' else 'ready_for_review'
        tasks.append(dict(id='review-'+owner,owner=owner,priority=priority,title=title,href=href,
                          state=status,source_state=states[owner],blockers=blockers,
                          consecutive=run['consecutive'],since=run['since']))
    tasks.sort(key=lambda t:(t['priority'], t['state']=='blocked', -t['consecutive'], t['id']))
    return dict(schema=1, mode='recommendations_only', tasks=tasks,
                counts={k:sum(t['state']==k for t in tasks) for k in ('ready_for_review','blocked','needs_data')})

# Automatic local preflight: measure actual availability of the fixed inputs.
# A successful check is not the completion of a substantive research task.
PREFLIGHT_INPUTS = {
    'quality': ('freshness.json','source-pipeline.json'),
    'discovery': ('economic-ai-discovery.json','economic-corporate-discovery.json'),
    'search': ('economic-search-audit.json','economic-search-index.json'),
    'coverage': ('data-registry.json','economic-ai-physical.json'),
    'diagnostics': ('economic-ai-diagnostics.json',),
    'forecast': ('economic-ai-forecast-memory.json','economic-ai-forecast-tournament.json'),
    'planning': ('economic-ai-planning.json',),
    'research': ('archive.json','literature.json'),
}
def preflight(out, queue, stamp):
    rows=[]
    for task in queue['tasks']:
        if task['state']=='blocked':
            rows.append(dict(id=task['id'],status='deferred',files=[]))
            continue
        files=[]
        for name in PREFLIGHT_INPUTS[task['owner']]:
            try:
                path=out/name
                if not path.is_file():
                    files.append(dict(name=name,status='missing'));continue
                raw=path.read_bytes()
                value=json.loads(raw)
                if not isinstance(value,(dict,list)) or not value:
                    files.append(dict(name=name,status='empty_or_invalid'));continue
                files.append(dict(name=name,status='readable',bytes=len(raw),sha256=provenance.sha(raw)))
            except (OSError,ValueError,TypeError):
                files.append(dict(name=name,status='unreadable'))
        rows.append(dict(id=task['id'],status='inputs_readable' if all(f['status']=='readable' for f in files) else 'inputs_unavailable',files=files))
    return dict(schema=1, mode='local_preflight_only', checked=stamp, rows=rows,
                counts={k:sum(r['status']==k for r in rows) for k in ('inputs_readable','inputs_unavailable','deferred')})

def validate_preflight(d):
    p=d['preflight'];q=d['research_queue']
    if p['schema']!=1 or p['mode']!='local_preflight_only' or p['checked']!=d['built'] or [r['id'] for r in p['rows']]!=[t['id'] for t in q['tasks']]:
        raise ValueError('Invalid preflight report')
    for row,task in zip(p['rows'],q['tasks']):
        if task['state']=='blocked':
            if row['status']!='deferred' or row['files']:raise ValueError('Blocked preflight')
            continue
        if [f['name'] for f in row['files']]!=list(PREFLIGHT_INPUTS[task['owner']]):raise ValueError('Invalid preflight inputs')
        for f in row['files']:
            if f['status']=='readable':
                if type(f['bytes']) is not int or f['bytes']<1 or not re.fullmatch(r'[a-f0-9]{64}',f['sha256']):raise ValueError('Invalid preflight hash')
            elif f['status'] not in ('missing','empty_or_invalid','unreadable'):raise ValueError('Invalid preflight state')
        expected='inputs_readable' if all(f['status']=='readable' for f in row['files']) else 'inputs_unavailable'
        if row['status']!=expected:raise ValueError('Invalid preflight result')
    if p['counts']!={k:sum(r['status']==k for r in p['rows']) for k in ('inputs_readable','inputs_unavailable','deferred')}:raise ValueError('Invalid preflight counts')
    return True

# Bounded history of actual local checks, not a memory of economic conclusions.
HISTORY_LIMIT=30
def preflight_snapshot(data):
    return dict(checked=data['built'], mode=data['mode'], rows=data['preflight']['rows'],
                counts=data['preflight']['counts'])

def preflight_history(data, prior):
    current=preflight_snapshot(data)
    older=[]
    if prior and 'preflight' in prior:
        older=prior.get('preflight_history',{}).get('snapshots',[preflight_snapshot(prior)])
    now=datetime.fromisoformat(current['checked'])
    older=[r for r in older if datetime.fromisoformat(r['checked'])<now]
    return dict(schema=1, limit=HISTORY_LIMIT, snapshots=[current]+older[:HISTORY_LIMIT-1])

def validate_preflight_history(data):
    h=data['preflight_history']
    if h['schema']!=1 or h['limit']!=HISTORY_LIMIT or not 1<=len(h['snapshots'])<=HISTORY_LIMIT or h['snapshots'][0]!=preflight_snapshot(data):
        raise ValueError('Invalid preflight history')
    previous=None
    for snap in h['snapshots']:
        stamp=datetime.fromisoformat(snap['checked'])
        if stamp.tzinfo is None or previous is not None and stamp>=previous or snap['mode'] not in ('scheduled_refresh','offline_build'):
            raise ValueError('Invalid history time')
        previous=stamp
        ids=set()
        for row in snap['rows']:
            owner=row['id'].removeprefix('review-')
            if owner not in PREFLIGHT_INPUTS or row['id']!='review-'+owner or row['id'] in ids:
                raise ValueError('Invalid history task')
            ids.add(row['id'])
            if row['status']=='deferred':
                if row['files']:raise ValueError('Deferred history files')
                continue
            if [f['name'] for f in row['files']]!=list(PREFLIGHT_INPUTS[owner]):raise ValueError('Invalid history inputs')
            for f in row['files']:
                if f['status']=='readable':
                    if type(f['bytes']) is not int or f['bytes']<1 or not re.fullmatch(r'[a-f0-9]{64}',f['sha256']):raise ValueError('Invalid history checksum')
                elif f['status'] not in ('missing','empty_or_invalid','unreadable'):raise ValueError('Invalid history file state')
            if row['status']!=('inputs_readable' if all(f['status']=='readable' for f in row['files']) else 'inputs_unavailable'):
                raise ValueError('Invalid history status')
        if snap['counts']!={k:sum(r['status']==k for r in snap['rows']) for k in ('inputs_readable','inputs_unavailable','deferred')}:
            raise ValueError('Invalid history counts')
    return True

# Matched-sample sensitivity to statistical revisions, not retrospective tuning.
def forecast_revision_audit(rows):
    groups={}
    for r in rows:
        key=(r['code'],r['source'],r['unit'],r['horizon'])
        groups.setdefault(key,[]).append(r)
    result=[]
    for (code,source,unit,horizon),xs in sorted(groups.items()):
        first=[r for r in xs if finite(r.get('first_actual'))]
        paired=[r for r in first if finite(r.get('latest_actual'))]
        if len({r['target'] for r in paired})!=len(paired):
            # Repeated targets must not masquerade as independent observations.
            result.append(dict(code=code,source=source,unit=unit,horizon=horizon,
                               frozen=len(xs),first_scored=len(first),paired=len(paired),status='duplicate_targets',
                               first_mae=None,latest_mae=None,first_naive_mae=None,latest_naive_mae=None,
                               revised=None,revision_mae=None,advantage_changed=None))
            continue
        def mae(actual,forecast):
            return sum(abs(r[forecast]-r[actual]) for r in paired)/len(paired) if paired else None
        a,b=mae('first_actual','point'),mae('latest_actual','point')
        c,d=mae('first_actual','naive'),mae('latest_actual','naive')
        result.append(dict(code=code,source=source,unit=unit,horizon=horizon,
                           frozen=len(xs),first_scored=len(first),paired=len(paired),
                           status='waiting' if not paired else 'small_sample' if len(paired)<10 else 'diagnostic',
                           first_mae=a,latest_mae=b,first_naive_mae=c,latest_naive_mae=d,
                           revised=sum(r['first_actual']!=r['latest_actual'] for r in paired),
                           revision_mae=mae('first_actual','latest_actual'),
                           advantage_changed=(a<c)!=(b<d) if paired else None))
    return dict(schema=1,method='matched_first_latest',rows=result,
                note='MAE на одной выборке целевых периодов. Пересмотр факта не означает ошибку источника; преимущество перед наивным прогнозом не является статистически доказанным. При выборке менее 10 вывод предварительный. Методы прогнозирования не меняются.')

# Compare individual diagnostic records on an identical method and period.
SIGNAL_STATES=('signal','ordinary','missing','short','constant','unavailable')
SIGNAL_TRANSITIONS=('initial','new_signal','persistent','cleared','lost_observation','ordinary','unavailable','method_changed','period_changed')
def signal_identity(row):
    return tuple(json.dumps(row.get(k),ensure_ascii=False,sort_keys=True) for k in ('unit','formula','codes','sources','note'))

def signal_memory(current, prior=None):
    old_rows=next((a['items'] for a in prior['agents'] if a['id']=='diagnostics'),[]) if prior else []
    old={r['id']:r for r in old_rows}
    rows=[]
    for r in current:
        p=old.get(r['id'])
        now=r['status'];before=p['status'] if p else None
        comparable=bool(p and signal_identity(p)==signal_identity(r) and p.get('year')==r.get('year') and type(r.get('year')) is int and finite(r.get('value')) and finite(p.get('value')))
        if p is None:transition='initial'
        elif signal_identity(p)!=signal_identity(r):transition='method_changed'
        elif before=='signal' and (not finite(r.get('value')) or now not in ('ordinary','signal')):transition='lost_observation'
        elif p.get('year')!=r.get('year'):transition='period_changed'
        elif not comparable or now not in ('ordinary','signal') or before not in ('ordinary','signal'):transition='unavailable'
        elif before=='signal' and now=='signal':transition='persistent'
        elif before=='ordinary' and now=='signal':transition='new_signal'
        elif before=='signal' and now=='ordinary':transition='cleared'
        else:transition='ordinary'
        rows.append(dict(id=r['id'],title=r['title'],unit=r['unit'],year=r.get('year'),status=now,
                         value=r.get('value'),previous_status=before,previous_year=p.get('year') if p else None,
                         previous_value=p.get('value') if p else None,transition=transition,
                         revision_delta=r['value']-p['value'] if comparable else None))
    return dict(schema=1,previous_built=prior['built'] if prior else None,rows=rows,
                removed_ids=sorted(old.keys()-{r['id'] for r in current}),
                counts={k:sum(r['transition']==k for r in rows) for k in SIGNAL_TRANSITIONS},
                note='Сравнение двух снимков диагностики. Изменение значения одного периода может отражать пересмотр данных, а не новый экономический рост. Снятие сигнала не доказывает устранение проблемы. При изменении методики или периода значения не вычитаются.')

def validate_signal_memory(data):
    m=data['signal_memory'];diag=next(a for a in data['agents'] if a['id']=='diagnostics')['items']
    if m['schema']!=1 or [r['id'] for r in m['rows']]!=[r['id'] for r in diag] or len({r['id'] for r in m['rows']})!=len(diag):
        raise ValueError('Invalid diagnostic memory registry')
    if m['previous_built'] is not None and (datetime.fromisoformat(m['previous_built']).tzinfo is None or datetime.fromisoformat(m['previous_built'])>datetime.fromisoformat(data['built'])):
        raise ValueError('Invalid diagnostic memory time')
    for row,r in zip(m['rows'],diag):
        if any(row[k]!=r.get(k) for k in ('title','unit','year','status','value')) or row['status'] not in SIGNAL_STATES or row['previous_status'] not in (*SIGNAL_STATES,None) or row['transition'] not in SIGNAL_TRANSITIONS:
            raise ValueError('Invalid diagnostic memory row')
        delta=row['revision_delta']
        if delta is not None and (not finite(delta) or not finite(row['value']) or not finite(row['previous_value']) or row['year']!=row['previous_year'] or delta!=row['value']-row['previous_value'] or row['transition'] in ('method_changed','period_changed','initial')):
            raise ValueError('Invalid diagnostic delta')
    if m['counts']!={k:sum(r['transition']==k for r in m['rows']) for k in SIGNAL_TRANSITIONS}:
        raise ValueError('Invalid diagnostic counts')
    if len(set(m['removed_ids']))!=len(m['removed_ids']) or set(m['removed_ids'])&{r['id'] for r in diag}:
        raise ValueError('Invalid removed diagnostic IDs')
    if m['previous_built'] is None and (m['removed_ids'] or any(r['transition']!='initial' or r['previous_status'] is not None or r['revision_delta'] is not None for r in m['rows'])):
        raise ValueError('Diagnostic history without baseline')
    return True

# Join diagnostic observations and planning routes by exact record identity.
# A dossier prepares a research question, not a causal explanation.
def signal_dossiers(agents, memory):
    by={a['id']:a for a in agents}
    diagnostics=by['diagnostics']['items']
    plans=by['planning']['items']
    routes={r['id']:r for r in plans}
    changes={r['id']:r for r in memory['rows']}
    if len(routes)!=len(plans) or len(changes)!=len(memory['rows']):
        raise ValueError('Duplicate dossier identity')
    rows=[]
    for r in diagnostics:
        change=changes[r['id']]
        if r['status']!='signal' and change['transition'] not in ('cleared','lost_observation'):
            continue
        p=routes.get(r['id'])
        match=bool(p and p['status']==r['status'] and p['year']==r['year'] and p['inputs']==r['codes'])
        blockers=[k for k in ('quality','coverage') if by[k]['state']!='ok']
        state='unmatched_route' if not match else 'review_transition' if r['status']!='signal' else 'refresh_first' if p['priority']=='refresh_first' else 'needs_data' if p['priority']!='investigate' else 'check_inputs' if blockers else 'ready_for_review'
        rows.append(dict(id=r['id'],title=r['title'],state=state,transition=change['transition'],
                         year=r['year'],value=r['value'],unit=r['unit'],score=r.get('score'),
                         formula=r['formula'],codes=r['codes'],sources=[x for x in r['sources'] if safe_url(x)],
                         limit=r['note'],blockers=blockers,
                         route=dict(title=p['title'],href=p['href'],action=p['action'],priority=p['priority']) if match else None))
    order={'unmatched_route':0,'needs_data':1,'refresh_first':2,'check_inputs':3,'ready_for_review':4,'review_transition':5}
    rows.sort(key=lambda r:(order[r['state']],r['id']))
    return dict(schema=1,rows=rows,counts={k:sum(r['state']==k for r in rows) for k in order},
                note='Исследовательские досье по диагностическим сигналам. Сопоставление по идентификатору, периоду, статусу и кодам рядов; ссылки ведут к исходным рядам. Не доказательство причинности, не результат оптимизации и не автоматическое изменение параметров.')

# Thematic discovery from deposited titles, never extraction of an author's conclusion.
LITERATURE_NOTE="Тематические связи по названиям и метаданным публикаций. Это приглашение к исследованию, не пересказ статьи, не подтверждение её гипотезы и не причинный вывод. Ряды WDI относятся к России; применимость к выборке статьи проверяется отдельно."
LITERATURE_ROUTES={
 "Макроэкономика и рост": (["NY.GDP.MKTP.KD.ZG","FP.CPI.TOTL.ZG"],"forecast.html","Как менялись темпы роста и инфляции в сопоставимые годы?"),
 "Деньги и финансы": (["FM.LBL.BMNY.GD.ZS","FS.AST.PRVT.GD.ZS"],"national.html","Как менялись денежные и кредитные агрегаты относительно ВВП?"),
 "Труд и доходы": (["SL.UEM.TOTL.ZS","SL.TLF.CACT.ZS"],"labor.html","Какие изменения наблюдались в занятости и участии в рабочей силе?"),
 "Инвестиции и инновации": (["NE.GDI.FTOT.ZS","GB.XPD.RSDV.GD.ZS"],"scenario.html#cr-horizon","Как менялись доли накопления и расходов на НИОКР?"),
 "Промышленность и АПК": (["NV.IND.MANF.KD.ZG","NV.AGR.TOTL.KD.ZG"],"sector-passports.html","Как различаются динамики добавленной стоимости обработки и сельского хозяйства?"),
 "Стратегическое планирование": (["NY.GDP.MKTP.KD.ZG","NE.GDI.FTOT.ZS"],"planning-centre.html","Какие наблюдения пригодны для проверки исходных допущений плана?"),
 "Энергетика": (["EG.ELC.NUCL.ZS","EG.ELC.COAL.ZS","EG.ELC.NGAS.ZS"],"sector-passports.html","Как изменялась структура электрогенерации по источникам?"),
 "АПК и продовольствие": (["AG.PRD.FOOD.XD","AG.YLD.CREL.KG"],"sector-passports.html","Как менялись индекс производства продовольствия и урожайность зерновых?"),
 "Транспорт и логистика": (["IS.RRS.GOOD.MT.K6","IS.AIR.GOOD.MT.K1"],"sector-passports.html","Как менялись грузообороты отдельных видов транспорта?"),
 "Цифровая экономика": (["IT.NET.USER.ZS","IT.NET.BBND.P2"],"sector-passports.html","Как менялись доступ к интернету и широкополосные подключения?"),
 "Международная экономика": (["NE.EXP.GNFS.ZS","NE.IMP.GNFS.ZS"],"technology.html","Как менялись доли экспорта и импорта в ВВП?"),
 "Государство и институты": (["GC.TAX.TOTL.GD.ZS","NE.CON.GOVT.ZS"],"data-registry.html","Как менялись налоговые поступления и государственное потребление в долях ВВП?")
}
def literature_dossiers(literature,catalog,hashes):
    if set(hashes)!={"literature.json","data-registry.json"} or any(not re.fullmatch(r"[a-f0-9]{64}",v) for v in hashes.values()):raise ValueError("Invalid literature hashes")
    index={}
    for r in catalog:
        if r.get("group")=="wdi" and r.get("territory")=="Россия" and r.get("frequency")=="годовая":
            index.setdefault(r["code"],[]).append(r)
    papers=literature["articles"];seen=set();eligible=[]
    for p in sorted(papers,key=lambda r:(str(r.get("published") or ""),str(r.get("doi") or "")),reverse=True):
        doi=str(p.get("doi","")).strip().lower()
        if not re.fullmatch(r"10\.\d{4,9}/[^\s<>]+",doi) or len(doi)>300 or doi in seen:continue
        d=doc(p,"papers")
        if not d:continue
        seen.add(doi)
        topics=set(str(p.get("topics") or "").split(" · "))
        eligible.append((doi,d,topics))
    rows=[]
    for topic,(codes,href,question) in LITERATURE_ROUTES.items():
        matches=[(doi,d) for doi,d,topics in eligible if topic in topics]
        inputs=[]
        for code in codes:
            candidates=index.get(code,[])
            r=candidates[0] if len(candidates)==1 else None
            if r is None:
                inputs.append(dict(code=code,status="ambiguous" if candidates else "missing"));continue
            inputs.append(dict(code=code,id=r["id"],title=r["title"],unit=r["unit"],count=r["count"],last=r.get("last"),source=r["source"] if safe_url(r["source"]) else None,status="observed" if r["count"]>0 else "no_observations"))
        rows.append(dict(topic=topic,matched=len(matches),shown=min(5,len(matches)),papers=[dict(doi=doi,**d) for doi,d in matches[:5]],
            inputs=inputs,href=href,question=question,
            state="no_papers" if not matches else "check_inputs" if any(r["status"]!="observed" for r in inputs) else "review_full_text",
            checks=["Получить и прочитать полный текст; выписать точную формулировку гипотезы, выборку и метод.","Сверить территорию, периоды, определения и единицы с данными.","Заранее определить проверку и условия опровержения; не выводить причинность из тематической связи."]))
    return dict(schema=1,note=LITERATURE_NOTE,hashes=hashes,catalogue=len(papers),unique_valid=len(eligible),mapped_papers=sum(bool(topics&LITERATURE_ROUTES.keys()) for _,_,topics in eligible),rows=rows)
def validate_literature_dossiers(d):
    x=d["literature_dossiers"]
    if x["schema"]!=1 or x["note"]!=LITERATURE_NOTE or not 0<=x["mapped_papers"]<=x["unique_valid"]<=x["catalogue"] or set(x["hashes"])!={"literature.json","data-registry.json"} or any(not re.fullmatch(r"[a-f0-9]{64}",v) for v in x["hashes"].values()):raise ValueError("Invalid literature report")
    if [r["topic"] for r in x["rows"]]!=list(LITERATURE_ROUTES):raise ValueError("Invalid literature routes")
    for r in x["rows"]:
        codes,href,question=LITERATURE_ROUTES[r["topic"]]
        if r["href"]!=href or r["question"]!=question or r["shown"]!=len(r["papers"]) or r["shown"]!=min(5,r["matched"]) or not 0<=r["matched"]<=x["unique_valid"] or [a["code"] for a in r["inputs"]]!=codes:raise ValueError("Invalid literature topic")
        if len({a["doi"] for a in r["papers"]})!=r["shown"] or any(not re.fullmatch(r"10\.\d{4,9}/[^\s<>]+",a["doi"]) or not safe_url(a["url"]) or a["kind"]!="papers" for a in r["papers"]):raise ValueError("Invalid paper reference")
        if any(a["status"] not in ("observed","no_observations","missing","ambiguous") for a in r["inputs"]):raise ValueError("Invalid observation status")
    return True
def build(out,previous,stamp,refresh):
    if datetime.fromisoformat(stamp).tzinfo is None:raise ValueError("Invalid build time")
    memory=read(out,"economic-ai-memory.json");m=memory["latest"]
    discovery=read(out,"economic-ai-discovery.json");dr=discovery["rows"]
    ready=[r for r in dr.values() if r["values"] and r["status"] in ("ok","error")]
    forecast=read(out,"economic-ai-forecast-memory.json")
    from economic_ai_forecast_memory import validate as validate_forecast
    validate_forecast(forecast)
    revision_audit=forecast_revision_audit(forecast["rows"])
    fs=forecast["summary"]
    assessed=[r for r in fs if r["n"]>=10]
    # Diagnostics only: no tuning against the future evaluation set.
    flags=[{"code":r["code"],"horizon":r["horizon"],"n":r["n"],"mae":r["mae"],"naive_mae":r["naive_mae"],"unit":r["unit"],"action":"review_model" if r["mae"]>=r["naive_mae"] else "continue_evaluation"} for r in assessed if finite(r["mae"]) and finite(r["naive_mae"])]
    news=read(out,"archive.json");papers=read(out,"literature.json")["articles"]
    baseline=not m["initial"]
    old_news=set();old_papers=set()
    if baseline:
        old_news={r["url"] for r in read(previous,"archive.json")}
        old_papers={r["doi"] for r in read(previous,"literature.json")["articles"]}
    report_items=latest(news,"news",old_news)+latest(papers,"papers",old_papers)
    groups=Counter(r["group"] for r in read(out,"data-registry.json")["rows"] if r["count"]>0)
    agents=[
      agent("coverage","attention" if memory["backlog"] else "ok",{"series_with_values":sum(groups.values()),"groups":dict(groups),"catalogue_changes":m["changes"]["series"],"observation_changes":m["observation_changes"]},["data-registry.html","stat-revisions.html"]),
      agent("discovery","attention" if discovery["catalog_status"]=="error" else "ok" if ready else "waiting",{"candidates":len(dr),"available":len(ready),"observations":sum(len(r["values"]) for r in ready),"cached_after_error":sum(r["status"]=="error" for r in ready)},["economic-ai-discovery.json"]),
      agent("quality","attention" if memory["backlog"] or m["recent_rejected"] else "ok",{"freshness":m["freshness"],"backlog":len(memory["backlog"]),"recent_rejected":m["recent_rejected"]},["freshness.html","source-pipeline.html"],[{k:r.get(k) for k in ("id","title","state","next_check")} for r in memory["backlog"][:10]]),
      agent("research","ok" if news or papers else "waiting",{"news":m["changes"]["news"],"papers":m["changes"]["papers"],"baseline_available":baseline},["index.html","papers.html"],report_items),
      agent("forecast","attention" if any(r["action"]=="review_model" for r in flags) else "ok" if assessed else "waiting",{"frozen":len(forecast["rows"]),"scored":sum(r["first_actual"] is not None for r in forecast["rows"]),"adequate_sample_groups":len(assessed)},["forecast.html","economic-ai-forecast-memory.json"],flags[:30])]
    eurostat=read(out,"economic-eurostat-trade.json")
    agents[1]["metrics"]["eurostat"]=[dict(code=k,title=r["title"],status=r["status"],checked=r["checked"],success=r["success"],count=len(r["rows"]),latest=r["rows"][-1] if r["rows"] else None) for k,r in eurostat["series"].items()]
    agents[1]["metrics"]["eurostat_note"]=eurostat["note"]
    c=eurostat["comparison"]
    agents[1]["metrics"]["eurostat_comparison"]={**{k:c[k] for k in ("note","counts","retrieved","source_status")},"latest":c["rows"][-1] if c["rows"] else None}
    if c["counts"]["review"]:agents[1]["state"]="attention"
    agents[1]["links"].append("economic-eurostat-trade.json")
    if any(r["status"]=="error" for r in eurostat["series"].values()):agents[1]["state"]="attention"
    physical=read(out,"economic-ai-physical.json")
    agents[0]["metrics"]["physical"]={k:physical[k] for k in ("note","counts","rows","closed_year")}
    agents[0]["links"].append("economic-ai-physical.json")
    corporate=read(out,"economic-corporate-monitor.json")
    agents[2]["metrics"]["corporate"]={"note":corporate["note"],"rows":list(corporate["rows"].values()),"review":sum(r["review"] for r in corporate["rows"].values())}
    agents[2]["links"].append("economic-corporate-monitor.json")
    if any(r["review"] or r["status"] in ("error","blocked") for r in corporate["rows"].values()):agents[2]["state"]="attention"
    corporate_discovery=read(out,"economic-corporate-discovery.json")
    agents[1]["metrics"]["corporate_discovery"]={"note":corporate_discovery["note"],"sources":list(corporate_discovery["sources"].values()),"count":len(corporate_discovery["rows"]),"recent":sorted(corporate_discovery["rows"].values(),key=lambda r:(r["first_seen"],r["url"]),reverse=True)[:15]}
    agents[1]["links"].append("economic-corporate-discovery.json")
    if any(r["status"] in ("error","blocked") for r in corporate_discovery["sources"].values()):agents[1]["state"]="attention"
    pdf=read(out,"economic-corporate-pdf.json")
    agents[2]["metrics"]["corporate_pdf"]=pdf
    agents[2]["links"].append("economic-corporate-pdf.json")
    if pdf["status"] in ("error","blocked") or any(r["status"]!="match" for r in pdf["comparison"]):agents[2]["state"]="attention"
    review=read(out,"economic-corporate-review.json")
    agents[2]["metrics"]["corporate_review"]={"note":review["note"],"counts":review["counts"],"rows":[dict(id=k,**r) for k,r in review["rows"].items() if r["active"]]}
    agents[2]["links"].append("economic-corporate-review.json")
    if any(review["counts"].get(k,0) for k in ("review_difference","missing_archive","cached")):agents[2]["state"]="attention"
    comp=read(out,"economic-ai-comparability.json")
    agents[2]["metrics"]["comparability"]=comp
    agents[2]["links"].append("economic-ai-comparability.json")
    if comp["counts"]["unknown"]:agents[2]["state"]="attention"
    agents[4]["metrics"]["revision_audit"]=revision_audit
    tournament=read(out,"economic-ai-forecast-tournament.json")
    agents[4]["metrics"]["tournament"]={"frozen":len(tournament["rows"]),"scored":sum(r["actual"] is not None for r in tournament["rows"]),"candidates":sum(r["recommendation"] is not None for r in tournament["summary"])}
    agents[4]["links"].append("economic-ai-forecast-tournament.json")
    agents[4]["metrics"]["tournament_results"]=tournament["summary"]
    trials=read(out,"economic-ai-forecast-trials.json")["trials"]
    agents[4]["metrics"]["trials"]=[dict(code=r["code"],unit=r["unit"],horizon=r["horizon"],candidate=r["candidate"],selected=r["selected"],**r["result"]) for r in trials]
    agents[4]["links"].append("economic-ai-forecast-trials.json")
    search=read(out,"economic-search-audit.json")
    agents.append(agent("search","attention" if any(r["status"] in ("error","blocked") for r in search["sources"]) else "waiting" if any(r["status"]=="waiting" for r in search["sources"]) else "ok",{"counts":search["counts"],"terms":search["terms"],"index_bytes":search["index_bytes"],"baseline_available":search["baseline_available"],"abstracts":search["abstracts"]},["economic-search.html","economic-search-audit.json"],search["sources"]))
    diag=read(out,"economic-ai-diagnostics.json")
    signals=[r for r in diag["rows"] if r["status"]=="signal"]
    assessed=diag["counts"]["signal"]+diag["counts"]["ordinary"]
    agents.append(agent("diagnostics","attention" if signals else "ok" if assessed else "waiting",{"counts":diag["counts"],"closed_year":diag["closed_year"],"stale":sum(r["age"] is not None and r["age"]>1 for r in diag["rows"]),"note":diag["note"]},["diagnostics.html","economic-ai-diagnostics.json"],diag["rows"]))
    planning=read(out,"economic-ai-planning.json")
    agents.append(agent("planning","attention" if planning["counts"]["investigate"] else "waiting" if planning["counts"]["data_required"]+planning["counts"]["refresh_first"]+planning["counts"]["history_required"] else "ok",{"counts":planning["counts"],"note":planning["note"]},["planning-centre.html","economic-ai-planning.json"],planning["rows"]))
    data=dict(schema=1,built=stamp,mode="scheduled_refresh" if refresh else "offline_build",note=NOTE,agents=agents)
    data["literature_dossiers"]=literature_dossiers(read(out,"literature.json"),read(out,"data-registry.json")["rows"],{name:provenance.file_info(out/name)["sha256"] for name in ("literature.json","data-registry.json")})
    prior,baseline=prior_agent_report(previous,stamp)
    data['continuity']=continuity(agents,stamp,prior,baseline)
    data['research_queue']=research_queue(agents,data['continuity'])
    data['preflight']=preflight(out,data['research_queue'],stamp)
    data['preflight_history']=preflight_history(data,prior)
    data['signal_memory']=signal_memory(diag['rows'],prior)
    data['signal_dossiers']=signal_dossiers(agents,data['signal_memory'])
    import automatic_signals
    signals_archive=read(out,"automatic-signals.json")
    weekly=read(out,"weekly-signals.json")
    automatic_signals.quality(out,signals_archive,weekly)
    data['statistical_dossiers']=statistical_dossiers(signals_archive["builds"][0],weekly,read(out,"data-registry.json")["rows"])

    data["sector_dossiers"]=sector_dossiers(read(out,"sectors.json"),read(out,"price-data.json"),{name:provenance.file_info(out/name)["sha256"] for name in ("sectors.json","price-data.json")})
    validate(data)
    return data
# The statistical agent uses the automatic catalogue diagnostic, not inferred causes.
STATISTICAL_NOTE="Досье строятся по проверенным расчётам годовых разностей. Робастная оценка характеризует необычность относительно собственной истории ряда, не экономическую важность, причинность или вероятность кризиса."
def statistical_dossiers(batch,review,catalog):
    if batch["input_fingerprint"]!=review["current_fingerprint"]:raise ValueError("Incompatible weekly review")
    registry={r["id"]:r for r in catalog}
    if len(registry)!=len(catalog):raise ValueError("Duplicate catalogue record")
    events={r["id"]:r["kind"] for r in review["events"]}
    repeated={r["id"]:r["periods"] for r in review["recurring"]}
    rows=[]
    for w in sorted(batch["warnings"],key=lambda w:(-abs(w["score"]),w["id"])):
        r=registry.get(w["id"])
        if not r or any(w[k]!=r[k] for k in ("title","unit","frequency","source","group")) or batch["file_hashes"].get(w["source_file"])!=w["source_sha256"]:
            raise ValueError("Statistical evidence mismatch")
        if not finite(w["change"]) or not finite(w["score"]) or abs(w["score"])<3.5 or not finite(w["mad"]) or w["mad"]<=0 or not finite(w["median"]) or not 5<=w["n"]<=8:
            raise ValueError("Invalid signal evidence")
        if abs(w["score"]-.67448975*(w["change"]-w["median"])/w["mad"])>1e-8*max(1,abs(w["score"])):
            raise ValueError("Signal equation mismatch")
        source=w["source"] if safe_url(w["source"]) else None
        transition=events.get(w["id"],"no_baseline" if review["baseline"] is None else "not_compared")
        rows.append(dict(id=w["id"],title=w["title"],group=w["group"],unit=w["unit"],frequency=w["frequency"],
            period=w["period"],comparison=w["comparison"],change=w["change"],median=w["median"],mad=w["mad"],score=w["score"],history_n=w["n"],
            source=source,source_file=w["source_file"],source_sha256=w["source_sha256"],definition_fingerprint=w["definition_fingerprint"],
            transition=transition,recurring_periods=repeated.get(w["id"],[]),definition=str(r.get("method_definition") or "")[:500],
            caution=str(r.get("method_caution") or "")[:500],state="verify_source" if not source or transition in ("incompatible","unassessed","coverage_changed") else "review",
            checks=["Сверить значения обоих периодов с первичным рядом и единицей измерения.","Проверить изменения методики, пересмотры и пропуски.","Сопоставить с независимым источником при совпадении определений.","Проверить экономические гипотезы отдельно; сигнал сам по себе не устанавливает причину."]))
    states=batch["states"]
    return dict(schema=1,note=STATISTICAL_NOTE,built=batch["built"],input_fingerprint=batch["input_fingerprint"],scanned=batch["scanned"],
        scored=states.get("within",0)+states.get("unusual",0),unassessed=batch["scanned"]-states.get("within",0)-states.get("unusual",0),
        warnings=len(rows),baseline=review["baseline"],rows=rows)
def validate_statistical_dossiers(d):
    x=d["statistical_dossiers"]
    if x["schema"]!=1 or x["note"]!=STATISTICAL_NOTE or not re.fullmatch(r"[a-f0-9]{64}",x["input_fingerprint"]):raise ValueError("Invalid statistical agent schema")
    if x["scanned"]!=x["scored"]+x["unassessed"] or x["warnings"]!=len(x["rows"]) or not 0<=x["warnings"]<=x["scored"]<=x["scanned"]:raise ValueError("Invalid statistical agent counts")
    ids=set()
    for r in x["rows"]:
        if r["id"] in ids or r["state"] not in ("review","verify_source") or not finite(r["score"]) or abs(r["score"])<3.5 or not finite(r["mad"]) or r["mad"]<=0 or r["source"] is not None and not safe_url(r["source"]) or not re.fullmatch(r"[a-f0-9]{64}",r["source_sha256"]) or not re.fullmatch(r"[a-f0-9]{64}",r["definition_fingerprint"]):
            raise ValueError("Invalid statistical dossier")
        ids.add(r["id"])
    return True
# Structural evidence for every product group, not a current supplier network.
SECTOR_NOTE="Два раунда отечественных промежуточных затрат по балансу 2021: A и A². Коэффициенты показывают расчётные рубли выпуска на рубль конечного спроса, а не вероятность разрыва поставок, сроки или текущие мощности. Внутригрупповые связи включены; раунды не являются полным мультипликатором."
def sector_dossiers(balance,prices,hashes):
    names=balance["names"];n=len(names)
    if not 1<=n<=100 or any(not isinstance(x,str) or not x for x in names) or len(set(names))!=n:raise ValueError("Invalid product groups")
    def vector(v):return isinstance(v,list) and len(v)==n and all(finite(x) for x in v)
    def matrix(v):return isinstance(v,list) and len(v)==n and all(vector(r) for r in v)
    x=balance["output"];flows=balance["flows"]
    if not vector(x) or any(v<=0 for v in x) or not matrix(flows) or any(v<0 for r in flows for v in r):raise ValueError("Invalid domestic flows")
    if prices["year"]!=2021 or prices["names"]!=names or prices["output"]!=x or not matrix(prices["A"]) or not vector(prices["imported"]) or any(v<0 for v in prices["imported"]):raise ValueError("Incompatible price coefficients")
    A=[[flows[i][j]/x[j] for j in range(n)] for i in range(n)]
    if any(abs(A[i][j]-prices["A"][i][j])>1e-10*max(1,A[i][j]) for i in range(n) for j in range(n)):raise ValueError("Technical coefficients do not reconcile")
    if set(hashes)!={"sectors.json","price-data.json"} or any(not re.fullmatch(r"[a-f0-9]{64}",v) for v in hashes.values()):raise ValueError("Invalid sector source hashes")
    rows=[]
    for j,name in enumerate(names):
        direct=[A[i][j] for i in range(n)]
        indirect=[sum(A[i][k]*A[k][j] for k in range(n)) for i in range(n)]
        first=sum(direct);second=sum(indirect)
        upstream=[]
        for i in sorted(range(n),key=lambda i:(-indirect[i],i)):
            if indirect[i]<=0:continue
            via=sorted((dict(group=k,value=A[i][k]*A[k][j]) for k in range(n) if A[i][k]*A[k][j]>0),key=lambda r:(-r["value"],r["group"]))
            upstream.append(dict(group=i,direct=direct[i],second_round=indirect[i],top_paths=via[:3],other_paths=sum(r["value"] for r in via[3:])))
        # Sales exposure denominator excludes final demand. Never mix with purchase shares.
        sales=sum(flows[j])
        buyers=sorted((dict(group=k,flow=flows[j][k],share=flows[j][k]/sales) for k in range(n) if sales>0 and flows[j][k]>0),key=lambda r:(-r["flow"],r["group"]))
        suppliers=sorted((dict(group=i,coefficient=v,share=v/first) for i,v in enumerate(direct) if first>0 and v>0),key=lambda r:(-r["coefficient"],r["group"]))
        import_first=prices["imported"][j];import_second=sum(prices["imported"][i]*direct[i] for i in range(n))
        rows.append(dict(group=j,name=name,output_million=x[j],domestic_first=first,domestic_second=second,import_direct=import_first,import_via_first_round=import_second,
            suppliers=suppliers,buyers=buyers,upstream=upstream,sales_million=sales,
            checks=["Сверить актуальный выпуск и цены с первичными рядами.","Проверить возможность замены конкретных товаров и поставщиков.","Проверить мощности, импортные и трудовые ограничения в отдельной модели."]))
    return dict(schema=1,year=2021,note=SECTOR_NOTE,names=names,hashes=hashes,rows=rows)
def validate_sector_dossiers(d):
    x=d["sector_dossiers"];n=len(x["names"])
    if x["schema"]!=1 or x["year"]!=2021 or x["note"]!=SECTOR_NOTE or not n or len(x["rows"])!=n or set(x["hashes"])!={"sectors.json","price-data.json"} or any(not re.fullmatch(r"[a-f0-9]{64}",v) for v in x["hashes"].values()):raise ValueError("Invalid sector report")
    def close(a,b):return finite(a) and finite(b) and abs(a-b)<=1e-9*max(1,abs(a),abs(b))
    for j,r in enumerate(x["rows"]):
        if r["group"]!=j or r["name"]!=x["names"][j] or any(not finite(r[k]) or r[k]<0 for k in ("output_million","domestic_first","domestic_second","import_direct","import_via_first_round","sales_million")):raise ValueError("Invalid group result")
        if not close(sum(a["coefficient"] for a in r["suppliers"]),r["domestic_first"]) or not close(sum(a["flow"] for a in r["buyers"]),r["sales_million"]) or not close(sum(a["second_round"] for a in r["upstream"]),r["domestic_second"]):raise ValueError("Sector totals do not reconcile")
        for a in r["upstream"]:
            if not close(sum(p["value"] for p in a["top_paths"])+a["other_paths"],a["second_round"]):raise ValueError("Path totals do not reconcile")
        for key in ("suppliers","buyers","upstream"):
            groups=[a["group"] for a in r[key]]
            if len(groups)!=len(set(groups)) or any(type(i) is not int or not 0<=i<n for i in groups):raise ValueError("Invalid group links")
        if r["suppliers"] and not close(sum(a["share"] for a in r["suppliers"]),1) or r["buyers"] and not close(sum(a["share"] for a in r["buyers"]),1):raise ValueError("Invalid shares")
    return True
def validate(d):
    if d["schema"]!=1 or d["note"]!=NOTE or d["mode"] not in ("scheduled_refresh","offline_build") or datetime.fromisoformat(d["built"]).tzinfo is None:raise ValueError("Invalid agent report")
    if [r["id"] for r in d["agents"]]!=["coverage","discovery","quality","research","forecast","search","diagnostics","planning"]:raise ValueError("Agent registry")
    for a in d["agents"]:
        if a["state"] not in ("ok","attention","waiting") or not isinstance(a["metrics"],dict) or not isinstance(a["items"],list):raise ValueError("Agent result")
    if 'literature_dossiers' in d:validate_literature_dossiers(d)
    if 'continuity' in d:validate_continuity(d)
    if 'research_queue' in d:
        if 'continuity' not in d or d['research_queue']!=research_queue(d['agents'],d['continuity']):raise ValueError('Invalid research queue')
    if 'preflight' in d:validate_preflight(d)
    if 'preflight_history' in d:
        if 'preflight' not in d:raise ValueError('History without current check')
        validate_preflight_history(d)
    if 'signal_memory' in d:validate_signal_memory(d)
    if 'signal_dossiers' in d:
        if 'signal_memory' not in d or d['signal_dossiers']!=signal_dossiers(d['agents'],d['signal_memory']):raise ValueError('Invalid signal dossiers')
    if 'statistical_dossiers' in d:validate_statistical_dossiers(d)
    if 'sector_dossiers' in d:validate_sector_dossiers(d)
    for d in d["agents"][3]["items"]:
        if not safe_url(d["url"]) or d["kind"] not in ("news","papers"):raise ValueError("Unsafe document")
    return True
def publish(out,previous,stamp,refresh):
    data=build(out,previous,stamp,refresh)
    (out/FILE).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":")),encoding="utf-8")
    return data
