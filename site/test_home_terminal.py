import unittest
from pathlib import Path
from html.parser import HTMLParser
from collections import Counter

class HomeMarkup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=[]
        self.hrefs=[]
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if "id" in attrs:self.ids.append(attrs["id"])
        if tag=="a" and "href" in attrs:self.hrefs.append(attrs["href"])

class HomeTerminalTests(unittest.TestCase):
    def test_priority_and_preserved_routes(self):
        body=Path(__file__).with_name("home.html").read_text(encoding="utf-8")
        p=HomeMarkup();p.feed(body)
        for key in ("health","pulse-title","pulse-year","pulse-cards","pulse-chart","start-here","iv-evidence","iv-workspaces","filters","archive","monthly","stats","overview","model"):
            self.assertEqual(p.ids.count(key),1,key)
        self.assertLess(body.index('id="health"'),body.index('id="pulse-title"'))
        self.assertLess(body.index('id="pulse-title"'),body.index('id="start-here"'))
        self.assertLess(body.index('id="start-here"'),body.index('id="v-status-title"'))
        for href in ("analyst-cockpit.html","economic-search.html","freshness.html","scenario.html#development-planner","#pulse-title","#archive","#start-here","#iv-evidence"):
            self.assertIn(href,p.hrefs)
        self.assertEqual(body.count('src="iv-pulse.js"'),1)
        self.assertEqual(body.count("<!--DIRECTORY-->"),1)

    def test_home_task_shortcuts_and_status(self):
        body=Path(__file__).with_name("home.html").read_text(encoding="utf-8")
        p=HomeMarkup();p.feed(body)
        for key in ("home-live-title","home-open-ai","home-build-details","home-build-summary","home-build-errors"):
            self.assertEqual(p.ids.count(key),1,key)
        self.assertLess(body.index('id="home-live-title"'),body.index("<!--DIRECTORY-->"))
        for href in ("monitoring.html","economic-map.html","analyst-cockpit.html","quality-centre.html","cloud-research-drafts.html"):
            self.assertIn(href,p.hrefs)

if __name__=="__main__":unittest.main()
