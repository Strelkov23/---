import json,unittest
from datetime import datetime,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import economic_imf_reference as I
import provenance
STAMP="2026-12-02T09:00:00+00:00"
def payload(code,country="RUS",values=None):
    return json.dumps({"values":{code:{country:values if values is not None else {"1990":1,"1991":-2,"2023":None,"2025":3,"2026":5,"2027":7}}}}).encode()
class IMFReferenceTests(unittest.TestCase):
    def test_closed_years_and_nulls(self):
        self.assertEqual(I.parse(payload("NGDP_RPCH"),"NGDP_RPCH",STAMP),[{"year":1991,"value":-2},{"year":2025,"value":3}])
    def test_wrong_identity(self):
        with self.assertRaises(ValueError):I.parse(payload("NGDP_RPCH","USA"),"NGDP_RPCH",STAMP)
        with self.assertRaises(ValueError):I.parse(payload("LUR"),"NGDP_RPCH",STAMP)
        with self.assertRaises(ValueError):I.parse(payload("NGDP_RPCH",values={"2025":True}),"NGDP_RPCH",STAMP)
        with self.assertRaises(ValueError):I.parse(payload("NGDP_RPCH",values={"2026":1}),"NGDP_RPCH",STAMP)
    def test_daily_rotation_and_retained_values(self):
        d=I.blank();calls=[]
        def fetch(code):
            calls.append(code);return payload(code)
        I.advance(d,STAMP,False,fetch);self.assertEqual(calls,[])
        I.advance(d,STAMP,True,fetch);self.assertEqual(calls,["NGDP_RPCH"])
        I.advance(d,STAMP,True,fetch);self.assertEqual(len(calls),1)
        now=datetime.fromisoformat(STAMP)
        for k in range(1,len(I.CODES)):
            I.advance(d,(now+timedelta(days=k)).isoformat(),True,fetch)
        old=d["series"]["NGDP_RPCH"]["rows"][:]
        def fail(code):raise OSError()
        I.advance(d,(now+timedelta(days=len(I.CODES))).isoformat(),True,fail)
        self.assertEqual(d["series"]["NGDP_RPCH"]["status"],"error")
        self.assertEqual(d["series"]["NGDP_RPCH"]["rows"],old)
        self.assertEqual(d["series"]["NGDP_RPCH"]["success"],STAMP)
        self.assertIn("может быть оценкой МВФ",I.render(d))
    def test_archive_validation(self):
        d=I.advance(I.blank(),STAMP,True,payload)
        d["series"]["NGDP_RPCH"]["rows"].append({"year":2026,"value":9})
        with self.assertRaises(ValueError):I.validate(d)
    def test_retention_manifest(self):
        with TemporaryDirectory() as tmp:
            p=Path(tmp);old=p/"old";old.mkdir();out=p/"out";out.mkdir()
            d=I.advance(I.blank(),STAMP,True,payload)
            (old/I.FILE).write_text(json.dumps(d,ensure_ascii=False),encoding="utf-8")
            (old/"data-manifest.json").write_text(json.dumps({"files":{I.FILE:provenance.file_info(old/I.FILE)}}))
            self.assertEqual(I.publish(out,old,STAMP,False)["series"],d["series"])
            (old/I.FILE).write_text("{}")
            with self.assertRaises(ValueError):I.publish(out,old,STAMP,False)
if __name__=="__main__":unittest.main()
