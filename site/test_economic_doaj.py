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
        D.advance(d,STAMP,True,fetch);self.assertEqual(calls,[("macro",1)])
        D.advance(d,STAMP,True,fetch);self.assertEqual(len(calls),1)
        nextstamp=(datetime.fromisoformat(STAMP)+timedelta(days=1)).isoformat()
        D.advance(d,nextstamp,True,fetch)
        self.assertEqual(calls[-1],("planning",1))
        self.assertEqual(d["rows"][KEY]["topics"],["macro","planning"])
        self.assertEqual(d["cursors"]["macro"],2)
        def denied(*a):raise HTTPError("https://doaj.org/",429,"limited",{},None)
        nextstamp=(datetime.fromisoformat(STAMP)+timedelta(days=2)).isoformat()
        D.advance(d,nextstamp,True,denied)
        self.assertEqual(d["checks"]["finance"]["status"],"deferred");self.assertEqual(len(d["rows"]),1)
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
