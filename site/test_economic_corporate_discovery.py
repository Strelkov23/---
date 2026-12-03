import unittest
from economic_corporate_discovery import *
STAMP="2026-11-27T15:00:00+00:00"
KEY="novatek"
TITLE="НОВАТЭК сообщил производственные показатели за 2025 год"
URL="https://www.novatek.ru/ru/press/releases/archive/index.php?id_4=7511"
class DiscoveryTests(unittest.TestCase):
    def test_extract(self):
        html=f'<a href="{URL}&amp;from_4=1">{TITLE}</a><a href="{URL}">{TITLE}</a>'
        rows=parse(KEY,html.encode(),"utf-8",STAMP)
        self.assertEqual(len(rows),1);self.assertEqual(rows[0]["url"],URL)
    def test_reject(self):
        for url in ("https://example.org/a","javascript:alert(1)",URL+"&redirect=evil",URL+"&id_4=12"):
            self.assertIsNone(candidate(KEY,url,TITLE,STAMP))
    def test_future(self):
        self.assertIsNone(candidate(KEY,URL,TITLE.replace("2025","2027"),STAMP))
    def test_rosatom(self):
        self.assertIsNotNone(candidate("rosatom","/1684.html","Ключевые результаты 2025",STAMP))
    def test_preserve(self):
        def loader(k,s):return [candidate(k,URL,TITLE,s)]
        d=advance(blank(),STAMP,True,loader)
        self.assertTrue(d["rows"][URL]["initial"])
        def fail(k,s):raise Blocked("blocked")
        d=advance(d,"2026-12-05T15:00:00+00:00",True,fail)
        self.assertIn(URL,d["rows"])
    def test_offline(self):
        d=advance(blank(),STAMP,False,lambda k,s:self.fail("network"))
        self.assertEqual(d["rows"],{})
    def test_empty(self):
        with self.assertRaises(ValueError):parse(KEY,b"<html>empty</html>","utf-8",STAMP)
class ProductionTests(unittest.TestCase):
    def fixture(self):
        import corporate_production as P
        data=[["DAP/MAP","4 545,0","4 592,0","4 567,7"],["NPK","2 463,8","3 038,5","3 513,9"],["NPS","806,9","640,1","640,6"],["APP","199,7","193,0","148,8"],["MCP","373,3","410,6","492,0"],["Итого","8 388,7","8 874,2","9 363,0"]]
        header='<tr><th>Показатель</th><th>2023</th><th>2024</th><th>2025</th><th>Изменение 2025/2024, %</th></tr>'
        table='<table>'+header+header+''.join('<tr>'+''.join('<td>'+v+'</td>' for v in row+["0,0"])+'</tr>' for row in data)+'</table>'
        return ('<h3>'+P.TITLE+'</h3>'+table+'<h3>Объем продаж, тыс. т</h3>'+table.replace("3 513,9","3 528,3")).encode()
    def test_display_header_before_body(self):
        import corporate_production as P
        raw=self.fixture()
        duplicate=b'<div class="b-table__sticky-head"><div><table><tr><th>2025</th></tr></table></div></div>'
        self.assertEqual(P.parse(raw.replace(b'<table>',duplicate+b'<table>')),P.parse(raw))

    def test_extract_and_scope(self):
        import corporate_production as P
        rows=P.parse(self.fixture())
        self.assertEqual(len(rows),18)
        self.assertEqual(next(r["value"] for r in rows if r["metric"]=="npk" and r["year"]==2025),3513.9)
        for raw in (self.fixture().replace(b"9 363,0",b"9 000,0",1),self.fixture().replace(b"<th>2024</th>",b"<th>2022</th>"),self.fixture().replace(P.TITLE.encode(),b"sales")):
            with self.assertRaises(ValueError):P.parse(raw)
    def test_cache_and_retry(self):
        import corporate_production as P
        rows=P.parse(self.fixture())
        d=P.advance(P.blank(),STAMP,True,lambda:("a"*64,rows))
        self.assertEqual(d["status"],"extracted")
        def fail():raise Blocked("blocked")
        d=P.advance(d,"2026-12-01T15:00:00+00:00",True,fail)
        self.assertEqual(d["status"],"extracted")
        d=P.advance(d,"2026-12-28T15:00:00+00:00",True,fail)
        self.assertEqual(d["status"],"blocked")
        self.assertEqual(d["rows"],rows)
        self.assertIn("сохранённая редакция",P.render(d))
class PolyusTests(unittest.TestCase):
    def fixture(self):
        return ('<h2>Основные показатели за 2025 год</h2><ul><li>Объем производства золота снизился на 16% год к году и составил 2 528,8 тыс. унций</li><li>Объем вскрыши в 2025 году достиг рекордного уровня 189 465 тыс. м<sup>3</sup></li><li>Общий объем реализации золота составил 2 535 тыс. унций</li><li>Капитальные затраты в 2025 году выросли на 73% в годовом сопоставлении и достигли рекордного уровня в $2 180 млн</li></ul><h2>Социальная ответственность, местные сообщества и персонал</h2>').encode()
    def test_exact_metrics(self):
        import corporate_polyus_production as P
        rows=P.parse(self.fixture())
        self.assertEqual({r["metric"]:r["value"] for r in rows},{"gold_output":2528.8,"overburden":189465,"capex":2180})
        self.assertEqual({r["year"] for r in rows},{2025})
        self.assertEqual(len({r["unit"] for r in rows}),3)
        with self.assertRaises(ValueError):P.parse(self.fixture().replace("производства золота".encode(),"реализации золота".encode()))
        with self.assertRaises(ValueError):P.parse(self.fixture().replace(b"2 528,8",b"0,0"))
    def test_preserve_cache(self):
        import corporate_polyus_production as P
        rows=P.parse(self.fixture())
        d=P.advance(P.blank(),STAMP,True,lambda:("a"*64,rows))
        self.assertEqual(d["status"],"extracted")
        def fail():raise Blocked("blocked")
        d=P.advance(d,"2026-12-28T15:00:00+00:00",True,fail)
        self.assertEqual(d["status"],"blocked")
        self.assertEqual(d["rows"],rows)
        self.assertIn("Сохранённая редакция",P.render(d))
if __name__=="__main__":unittest.main()

class ProductionRecoveryTests(unittest.TestCase):
    def test_caption_and_ambiguous_context(self):
        import corporate_production as P
        raw=ProductionTests().fixture()
        title=("<h3>"+P.TITLE+"</h3><table>").encode()
        alternate=raw.replace(title,("<table><caption>"+P.TITLE+"</caption>").encode(),1)
        self.assertEqual(P.parse(alternate),P.parse(raw))
        sales=raw.split(b"<table>",1)[1].split(b"</table>",1)[0]
        self.assertRaises(P.ParseError,P.parse,raw+("<h3>"+P.TITLE+"</h3><table>").encode()+sales+b"</table>")
    def test_retry_after_upgrade_only_once(self):
        import corporate_production as P
        old=P.blank();old.pop("parser_version")
        old.update(status="error",checked=STAMP,error="ValueError")
        calls=[]
        def fail():
            calls.append(1)
            raise P.ParseError("table_context_missing")
        d=P.advance(old,"2026-12-01T15:00:00+00:00",True,fail)
        self.assertEqual(d["parser_version"],P.PARSER_VERSION)
        self.assertEqual(d["error"],"table_context_missing")
        self.assertEqual(len(calls),1)
        P.advance(d,"2026-12-02T15:00:00+00:00",True,fail)
        self.assertEqual(len(calls),1)

class ProductionSignatureTests(unittest.TestCase):
    def test_auxiliary_table_and_legacy_parser_retry(self):
        import corporate_production as P
        raw=ProductionTests().fixture()
        aux=("<h3>"+P.TITLE+"</h3><table><tr><td>Показатель</td><td>2023</td></tr><tr><td>Прочее</td><td>10</td></tr></table>").encode()
        self.assertEqual(P.parse(aux+raw),P.parse(raw))
        old=P.blank();old.update(parser_version=2,status="error",checked=STAMP,error="table_ambiguous")
        d=P.advance(old,"2026-12-01T15:00:00+00:00",True,lambda:("a"*64,P.parse(raw)))
        self.assertEqual(d["status"],"extracted")
        self.assertEqual(d["parser_version"],P.PARSER_VERSION)

class DocumentaryReconciliationTests(unittest.TestCase):
    def test_exact_documentary_pairs_and_conflicts(self):
        import json
        from pathlib import Path
        import corporate_documentary_reconciliation as R
        import corporate_polyus_production as P
        groups=json.loads(Path(__file__).with_name("group-passports.json").read_text())
        d=P.blank()
        d.update(built=STAMP,checked=STAMP,success=STAMP,status="extracted",sha256="a"*64,rows=[
            dict(metric="gold_output",year=2025,unit="тыс. унций",value=2528.8),
            dict(metric="capex",year=2025,unit="млн долл. США",value=2180),
            dict(metric="overburden",year=2025,unit="тыс. м³",value=189465)])
        result=R.collect(d,groups,STAMP,{})
        self.assertEqual(len(result["rows"]),3)
        self.assertTrue(all(x["state"]=="matched_documentary" and x["delta"]==0 and x["admission"]=="not_admitted" for x in result["rows"]))
        d["rows"][0]["value"]=2529.0
        self.assertEqual(R.collect(d,groups,STAMP,{})["rows"][0]["state"],"review_difference")
        d["status"]="error"
        self.assertTrue(all(x["state"]=="cached" for x in R.collect(d,groups,STAMP,{})["rows"]))
        empty=P.blank();empty["built"]=STAMP
        self.assertTrue(all(x["state"]=="missing" for x in R.collect(empty,groups,STAMP,{})["rows"]))
        self.assertIn("не допуск",R.render(result))
