import unittest
from html.parser import HTMLParser
from urllib.parse import urlsplit
import navigation as n
class NavTests(unittest.TestCase):
    def test_sections_and_legacy(self):
        self.assertEqual(len(n.GROUPS),6)
        self.assertEqual(len({g[0] for g in n.GROUPS}),6)
        destinations={h for g in n.GROUPS for h,_,_ in g[3]}
        for h in ("week.html","desk.html","compare.html","index.html#archive","laws.html","atlas.html","sector-passports.html","industrial.html","statistics.html","national.html","historical.html","diagnostics.html","scenario.html","papers.html","directory.html","index.html#model","sources.html","links.html","methodology.html"):
            self.assertIn(h,destinations)
        self.assertIn('aria-current="page">Статистика',n.primary("historical.html"))
        self.assertIn('aria-current="page">Регионы и история',n.secondary("historical.html"))
        self.assertIn('aria-current="page">Карта России',n.primary("economic-map.html"))
        self.assertIn("section-more",n.secondary("scenario.html"))
        self.assertIn('aria-current="page">Многовариантные сценарии',n.secondary("scenario.html"))
        self.assertIn("Отрасли",n.secondary("sector-1.html"))
        self.assertIn("Статистика",n.secondary("indicator-TEST.html"))
    def test_public_navigation_keeps_all_routes(self):
        class Routes(HTMLParser):
            def __init__(self,source):
                super().__init__()
                self.links=[]
                self.feed(source)
            def handle_starttag(self,tag,attrs):
                if tag=="a":self.links.append(dict(attrs))
        expected={"index.html","economic-map.html","analyst-cockpit.html","economic-search.html","search.html","planning-centre.html"}|{g[0]+".html" for g in n.GROUPS}
        for page in ("index.html","historical.html","analyst-cockpit.html","search.html","scenario.html","planning-centre.html"):
            source=n.primary(page)
            links=Routes(source).links
            self.assertEqual(len(links),len(expected))
            self.assertEqual({a["href"] for a in links},expected)
            self.assertEqual(sum(a.get("aria-current")=="page" for a in links),1)
            self.assertIn('<summary>Все разделы</summary>',source)
            self.assertIn('class="public-nav-more"',source)
    def test_monitoring_map_and_calculation_guides(self):
        from pathlib import Path
        pages={}
        n.publish(lambda name,body:pages.update({name:body}))
        body=pages["monitoring.html"]
        self.assertEqual(body.count('id="news-geo-map"'),1)
        self.assertEqual(body.count('src="news-map.js"'),1)
        self.assertLess(body.index('id="news-geo-map"'),body.index('id="hub-tools"'))
        self.assertIn('href="monitoring.html">Мониторинг',n.primary("index.html").split('<details')[0])
        self.assertIn('aria-current="page">Мониторинг',n.primary("news-map.html"))
        glossary=Path(__file__).with_name("glossary.html").read_text(encoding="utf-8")
        methodology=Path(__file__).with_name("methodology.html").read_text(encoding="utf-8")
        for name,ids in (("horizon-feasibility.html",("hf-years","hf-lag","hf-spare","hf-capital","hf-depreciation","hf-total-budget")),("plan-feasibility.html",("pf-budget","pf-import","pf-labor-limit","pf-labor-productivity"))):
            source=Path(__file__).with_name(name).read_text(encoding="utf-8")
            for ident in ids:
                self.assertEqual(source.count('id="'+ident+'-hint"'),1)
                self.assertIn('aria-describedby="'+ident+'-hint"',source)
        self.assertEqual(len(n.CALC_GUIDES),22)
        self.assertEqual(glossary.count('data-category='),50)
        for page,(term,method,_,_) in n.CALC_GUIDES.items():
            self.assertIn('id="'+term+'"',glossary)
            self.assertIn('id="'+method+'"',methodology)
            self.assertIn("Условный пример",n.guide(page))
    def test_header_tool_search_contract(self):
        from pathlib import Path
        class Header(HTMLParser):
            def __init__(self, source):
                super().__init__()
                self.active=False
                self.form={}
                self.fields={}
                self.labels=[]
                self.buttons=[]
                self.feed(source)
            def handle_starttag(self, tag, attrs):
                attrs=dict(attrs)
                if tag=="form" and attrs.get("id")=="header-tool-search":
                    self.active=True
                    self.form=attrs
                elif self.active and tag=="input":self.fields[attrs.get("name")]=attrs
                elif self.active and tag=="label":self.labels.append(attrs)
                elif self.active and tag=="button":self.buttons.append(attrs)
            def handle_endtag(self, tag):
                if tag=="form":self.active=False
        body=Path(__file__).with_name("shell.html").read_text(encoding="utf-8")
        h=Header(body)
        self.assertEqual(h.form.get("action"),"search.html")
        self.assertEqual(h.form.get("method"),"get")
        self.assertEqual(h.form.get("role"),"search")
        self.assertEqual(h.fields["q"]["type"],"search")
        self.assertIn("required",h.fields["q"])
        self.assertEqual(h.labels[0]["for"],h.fields["q"]["id"])
        self.assertEqual(h.fields["site-search-scope"]["value"],"tools")
        self.assertIn("disabled",h.fields["snapshot"])
        self.assertEqual(h.buttons[0]["type"],"submit")
        self.assertGreater(body.index('id="header-tool-search"'),body.index("</nav>"))
    def test_search_entries(self):
        rows=n.search_entries()
        self.assertEqual(len(rows),len({r["href"] for r in rows}))
        self.assertIn("economic-map.html",{r["href"] for r in rows})
        self.assertIn("news-map.html",{r["href"] for r in rows})
        for href in ("economic-map.html#geo-dashboard","historical.html#enterprise-diagnostics","regional-manufacturing.html#rm-concentration","regional-manufacturing.html#rm-structural-change"):
            self.assertIn(href,{r["href"] for r in rows})
        self.assertIn('aria-current="page">Поиск',n.primary("search.html"))
    def test_guides(self):
        self.assertIn("glossary.html#scenario",n.guide("scenario.html"))
        self.assertIn("methodology.html#global-plan-method",n.guide("scenario.html"))
        self.assertEqual(n.guide("unknown.html"),"")
    def test_section_index(self):
        self.assertEqual(len(n.SECTION_INDEX),6)
        for page,tasks in n.SECTION_INDEX.items():
            body='<section class="mast"><h1>Title</h1></section>'+''.join('<div id="'+target+'"></div>' for target,_ in tasks)
            result=n.section_index(page,body)
            self.assertEqual(result.count('id="v-section-index"'),1)
            self.assertTrue(all('href="#'+target+'"' in result for target,_ in tasks))
            with self.assertRaises(ValueError):n.section_index(page,'<section></section>')
            with self.assertRaises(ValueError):n.section_index(page,body+'<div id="'+tasks[0][0]+'"></div>')
        self.assertEqual(n.section_index("unknown.html","plain"),"plain")
    def test_task_queries(self):
        rows={r["href"]:r for r in n.search_entries()}
        self.assertEqual(len(n.TASK_QUERIES),22)
        for href in ("statistical-discovery.html","open-research.html","automatic-scenarios.html","research-hypotheses.html","cloud-research-drafts.html"):
            self.assertIn(href,n.TASK_QUERIES)
            self.assertIn(href,rows)
            self.assertTrue(n.secondary(href))
        for href,queries in n.TASK_QUERIES.items():
            self.assertIn(href,rows)
            self.assertEqual(rows[href]["questions"],list(queries))
            self.assertTrue(all(q.strip() for q in queries))
    def test_task_guides(self):
        self.assertEqual(len(n.TASK_GUIDES),10)
        destinations={r["href"] for r in n.search_entries()}
        for page,row in n.TASK_GUIDES.items():
            self.assertIn(page,destinations)
            self.assertIn(row[4],destinations)
            result=n.guide(page)
            self.assertIn('class="page-guide v-task-guide"',result)
            self.assertIn("<details open>",result)
            self.assertEqual(result.count("<dt>"),4)
            for title in ("Для чего","Что сделать","Как читать результат","Ограничения"):
                self.assertIn(title,result)
            self.assertIn('href="'+row[4]+'"',result)
        self.assertEqual(n.task_guide("unknown.html"),"")
    def test_featured_routes(self):
        for g in n.GROUPS:
            ordered=n.ordered_items(g)
            self.assertEqual(len(ordered),len(g[3]))
            self.assertEqual(set(ordered),set(g[3]))
            self.assertEqual(tuple(x[0] for x in ordered[:3]),n.QUICK[g[0]])
        p=n.primary("analyst-cockpit.html")
        self.assertIn('aria-current="page">Кабинет аналитика',p)
        self.assertEqual(p.count('aria-current="page"'),1)
        self.assertIn('href="analyst-cockpit.html"',n.secondary("diagnostics.html").split('<details')[0])
        pages={}
        n.publish(lambda name,body:pages.update({name:body}))
        body=pages["analysis-centre.html"]
        self.assertEqual(body.count("Быстрый старт"),3)
        self.assertIn('data-task-terms="как изменение спроса повлияет на выпуск',body)
        self.assertLess(body.index('href="analyst-cockpit.html"'),body.index('href="iv-lab.html"'))
    def test_hubs(self):
        pages={}
        n.publish(lambda name,body:pages.update({name:body}))
        self.assertEqual(len(pages),6)
        for key,label,_,items in n.GROUPS:
            self.assertIn("<h1>"+label+"</h1>",pages[key+".html"])
            self.assertIn('id="hub-query"',pages[key+".html"])
            self.assertIn('id="hub-tools"',pages[key+".html"])
            for href,_,_ in items:self.assertIn('href="'+href+'"',pages[key+".html"])
    def test_atlas_task_navigation(self):
        for page,(_,tasks) in n.ATLAS_TASKS.items():
            body='<section class="mast"><h1>Title</h1></section>'+''.join('<section id="'+key+'"><h2>Target</h2></section>' for key,_,_ in tasks)
            result=n.atlas_tools(page,body)
            self.assertIn('id="atlas-tools"',result)
            self.assertEqual(result.count('class="atlas-task"'),len(tasks))
            self.assertTrue(all('href="#'+key+'"' in result for key,_,_ in tasks))
            with self.assertRaises(ValueError):n.atlas_tools(page,'<section class="mast"><h1>Title</h1></section>')
        self.assertEqual(n.atlas_tools("index.html","plain"),"plain")
if __name__=="__main__":unittest.main()
