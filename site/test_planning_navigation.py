import unittest
from pathlib import Path
from html.parser import HTMLParser
from collections import Counter

class Markup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=Counter()
        self.targets=[]
        self.index=False
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        ident=attrs.get("id")
        if ident:self.ids[ident]+=1
        if tag=="nav" and ident=="v-section-index":self.index=True
        if self.index and tag=="a":self.targets.append(attrs.get("href"))
    def handle_endtag(self,tag):
        if tag=="nav":self.index=False

class PlanningNavigationTests(unittest.TestCase):
    def test_stage_links(self):
        for name,count,old in (
            ("planning-centre.html",4,("modeling-agent","model-executor","ma-task","mx-model","mx-result")),
            ("plan-feasibility.html",5,("pf-checks","pf-export","pf-resource-package")),
            ("horizon-feasibility.html",9,("hf-results","hf-needs-results","hf-calendar-results","hf-resource-results","hf-resource-export")),
        ):
            with self.subTest(page=name):
                body=Path(__file__).with_name(name).read_text(encoding="utf-8")
                p=Markup();p.feed(body)
                self.assertEqual(p.ids["v-section-index"],1)
                self.assertEqual(len(p.targets),count)
                self.assertEqual(len(set(p.targets)),count)
                for target in p.targets:
                    self.assertTrue(target.startswith("#"))
                    self.assertEqual(p.ids[target[1:]],1,target)
                for ident in old:self.assertEqual(p.ids[ident],1,ident)
                self.assertTrue(all(v==1 for v in p.ids.values()))
if __name__=="__main__":unittest.main()
