import unittest
from economic_external_research import *
STAMP="2026-11-27T15:00:00+00:00"
FEED=b'''<feed xmlns="http://www.w3.org/2005/Atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>1</o:totalResults><o:startIndex>0</o:startIndex><entry><id>http://arxiv.org/abs/2611.12345v1</id><title>Economic model</title><published>2026-11-25T00:00:00Z</published><updated>2026-11-25T00:00:00Z</updated><category term="econ.GN"/><author><name>Test Author</name></author></entry></feed>'''
class ResearchTests(unittest.TestCase):
    def test_import(self):
        d=advance(blank(),STAMP,True,lambda cat:FEED)
        self.assertEqual(validate(d),1)
        self.assertEqual(d["next_category"],1)
        self.assertEqual(d["rows"]["2611.12345"]["url"],"https://arxiv.org/abs/2611.12345")
    def test_incomplete(self):
        with self.assertRaises(ValueError):parse(FEED.replace(b">1<",b">2<"),CATS[0],STAMP)
    def test_category(self):
        with self.assertRaises(ValueError):parse(FEED,"econ.EM",STAMP)
    def test_xml(self):
        with self.assertRaises(ValueError):parse(b"<!DOCTYPE feed>"+FEED,CATS[0],STAMP)
    def test_failure_retains(self):
        d=advance(blank(),STAMP,True,lambda cat:FEED)
        def fail(cat):raise OSError()
        d=advance(d,"2026-11-29T15:00:00+00:00",True,fail)
        self.assertEqual(d["status"],"error")
        self.assertEqual(len(d["rows"]),1)
    def test_category_failure_does_not_starve_others(self):
        d=blank()
        def fail(cat):raise OSError()
        d=advance(d,STAMP,True,fail)
        self.assertEqual(d["next_category"],1)
        self.assertEqual(d["category_checks"][CATS[0]]["status"],"error")
        seen=[]
        def fetch(cat):
            seen.append(cat)
            return FEED.replace(b"econ.GN",cat.encode())
        d=advance(d,"2026-11-28T15:00:00+00:00",True,fetch)
        self.assertEqual(seen,[CATS[1]])
        self.assertEqual(d["category_checks"][CATS[1]]["count"],1)
        self.assertEqual(d["status"],"ok")
        self.assertEqual(d["next_category"],2)
    def test_topics_and_legacy_migration(self):
        d=advance(blank(),STAMP,True,lambda cat:FEED.replace(b"Economic model",b"Inflation and labour market"))
        row=d["rows"]["2611.12345"]
        self.assertEqual(row["topics"],["Макроэкономика и рост","Труд и доходы"])
        del row["topics"]
        del d["category_checks"]
        validate(d)
        d=advance(d,STAMP,False)
        self.assertEqual(d["rows"]["2611.12345"]["topics"],["Макроэкономика и рост","Труд и доходы"])
        self.assertEqual(d["category_checks"],{})
    def test_bad_category_state(self):
        d=advance(blank(),STAMP,True,lambda cat:FEED)
        d["category_checks"][CATS[0]]["count"]=51
        with self.assertRaises(ValueError):validate(d)
    def test_offline(self):
        def fail(cat):self.fail("Unexpected network")
        self.assertEqual(advance(blank(),STAMP,False,fail)["rows"],{})
if __name__=="__main__":unittest.main()
