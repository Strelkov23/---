import json,unittest
from datetime import datetime,timedelta
from urllib.error import HTTPError
import economic_doaj as D

STAMP="2026-12-02T09:00:00+00:00"
KEY="a"*32
def fixture():
    return {"id":KEY,"last_updated":"2026-11-30T12:00:00Z","bibjson":{"title":"Regional economic development","year":"2026","journal":{"title":"Test Journal"},"author":[{"name":"Author"}],"identifier":[{"type":"doi","id":"10.1234/TEST"}],"abstract":"Not copied"}}
def payload(row=None,page=1,total=90):
    return json.dumps({"page":page,"total":total,"results":[row or fixture()]}).encode()
class DOAJTests(unittest.TestCase):
    def test_metadata(self):
        rows,total,skipped=D.parse(payload(),"macro",1,STAMP)
        self.assertEqual(total,90);self.assertEqual(skipped,0)
        self.assertEqual(rows[KEY]["doi"],"10.1234/test")
        self.assertNotIn("abstract",rows[KEY]);self.assertEqual(rows[KEY]["topics"],["macro"])
        self.assertTrue(D.url("macro",1).startswith("https://doaj.org/api/search/articles/"))
    def test_daily_rotation_and_retention(self):
        d=D.blank();calls=[]
        def fetch(topic,page):calls.append((topic,page));return payload(page=page)
        D.advance(d,STAMP,False,fetch);self.assertFalse(calls)
        D.advance(d,STAMP,True,fetch);self.assertEqual(calls,[("macro",1),("planning",1),("finance",1)])
        D.advance(d,STAMP,True,fetch);self.assertEqual(len(calls),3)
        nextstamp=(datetime.fromisoformat(STAMP)+timedelta(days=1)).isoformat()
        D.advance(d,nextstamp,True,fetch)
        self.assertEqual(calls[-1],("regions",1))
        self.assertEqual(d["rows"][KEY]["topics"],["finance","industry","labor","macro","planning","regions"])
        self.assertEqual(d["cursors"]["macro"],2)
        denied_calls=[]
        def denied(*a):
            denied_calls.append(a)
            raise HTTPError("https://doaj.org/",429,"limited",{"Retry-After":"172800"},None)
        nextstamp=(datetime.fromisoformat(STAMP)+timedelta(days=2)).isoformat()
        D.advance(d,nextstamp,True,denied)
        self.assertEqual(d["checks"]["agriculture"]["status"],"deferred");self.assertEqual(len(d["rows"]),1)
        self.assertEqual(len(denied_calls),1)
        D.advance(d,(datetime.fromisoformat(STAMP)+timedelta(days=3)).isoformat(),True,fetch)
        self.assertEqual(len(calls),6)
        D.advance(d,(datetime.fromisoformat(STAMP)+timedelta(days=4)).isoformat(),True,fetch)
        self.assertEqual(calls[-3:],[("forecast",1),("value",1),("optimization",1)])
    def test_legacy_migration_and_new_topics(self):
        d=D.blank()
        d["cursors"]={k:1 for k in D.LEGACY_IDS}
        d["cursors"]["macro"]=5
        d["next_topic"]=7
        rows,_,_=D.parse(payload(),"macro",1,STAMP)
        d["rows"]=rows
        D.validate(d)
        D.advance(d,STAMP,False,lambda *a:self.fail("Unexpected network"))
        self.assertEqual(set(d["cursors"]),D.TOPIC_IDS)
        self.assertEqual(len(D.TOPICS),20)
        self.assertEqual(d["cursors"]["macro"],5)
        self.assertEqual(d["cursors"]["econometrics"],1)
        self.assertEqual(d["rows"],rows)
        self.assertEqual(d["next_topic"],7)
        self.assertEqual(D.MAX,12000)
        self.assertIn("price%20formation",D.url("value",1))
    def test_bad_metadata(self):
        r=fixture();r["bibjson"]["identifier"].append({"type":"doi","id":"10.1234/conflict"})
        with self.assertRaises(ValueError):D.parse(payload(r),"macro",1,STAMP)
        with self.assertRaises(ValueError):D.parse(payload(page=2),"macro",1,STAMP)
        r=fixture();r["bibjson"]["title"]="<script>alert(1)</script>"
        d=D.advance(D.blank(),STAMP,True,lambda *a:payload(r))
        self.assertNotIn("<script>",D.render(d))
    def test_validation(self):
        d=D.advance(D.blank(),STAMP,True,lambda *a:payload())
        d["rows"][KEY]["url"]="javascript:alert(1)"
        with self.assertRaises(ValueError):D.validate(d)
if __name__=="__main__":unittest.main()
