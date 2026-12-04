import unittest
import macro_audit as M
import research_hypothesis_rechecks as R
import research_hypotheses as H
STAMP="2026-12-02T09:00:00+00:00"
NEXT="2026-12-03T09:00:00+00:00"
HASHES={"research-hypotheses.json":"a"*64}
def fixture(last=100,source="https://example.org/wdi",active=True):
    # Alternating changes give positive MAD; a final jump triggers a signal.
    a,b,_=M.RULES["manufacturing"]
    values={str(y):float((y-2010)%2) for y in range(2010,2025)}
    values["2025"]=last
    data={a:{"values":values},b:{"values":{y:0 for y in values}}}
    catalog={a:{"source":source},b:{"source":source}}
    rows=[]
    for ident,rule in M.RULES.items():
        x=M.reproduce(data,rule,2025)
        rows.append(dict(x,id=ident,title=ident,unit="п.п.",codes=list(rule[:2]),formula=M.FORMULAS[rule[2]],sources=[catalog.get(k,{}).get("source") for k in rule[:2]]))
    d=dict(schema=1,built=STAMP,closed_year=2025,window=10,threshold=3.5,min_history=5,rows=rows)
    q=rows[0]
    h=dict(schema=1,template_version=H.VERSION,rows=[dict(id=q["id"],hypothesis=H.RULES[q["id"]][0],test_result="not_run",observation={k:q[k] for k in ("year","value","codes","unit","formula")})] if active else [])
    return h,d,data,catalog
class Rechecks(unittest.TestCase):
    def test_demographic_association(self):
        data={}
        catalog={}
        for code,unit in R.DEMOGRAPHIC_SERIES:
            catalog[code]={"unit":unit,"source":f"https://api.worldbank.org/v2/country/RUS/indicator/{code}?format=json&per_page=200"}
            data[code]={"unit":unit,"values":{}}
        older,working,labour=[data[code]["values"] for code,_ in R.DEMOGRAPHIC_SERIES]
        population=1000
        ratio=1
        for year in range(2000,2021):
            increase=year%3+1
            ratio+=increase
            population*=1+increase/100
            older[str(year)]=ratio/2
            working[str(year)]=50
            labour[str(year)]=population
        result=R.demographic_test(data,catalog,2015)
        self.assertEqual(len(result["pairs"]),15)
        self.assertAlmostEqual(result["r"],1)
        self.assertEqual(result["rank_association"]["n"],15)
        self.assertEqual(result["rank_association"]["state"],"calculated")
        self.assertEqual(result["sensitivity"]["tested"],15)
        self.assertAlmostEqual(result["sensitivity"]["minimum"],1)
        self.assertEqual(result["pairs"][-1]["year"],2015)
        self.assertEqual(R.demographic_test(data,catalog,2009)["state"],"short_series")
        del working["2004"]
        working["2010"]=0
        self.assertFalse({2004,2005,2010,2011} & {r["year"] for r in R.demographic_test(data,catalog,2015)["pairs"]})
        for year in labour:labour[year]=100
        self.assertEqual(R.demographic_test(data,catalog,2015)["state"],"constant_series")
        catalog["SL.TLF.TOTL.IN"]["unit"]="тыс. человек"
        self.assertEqual(R.demographic_test(data,catalog,2015)["state"],"source_mismatch")

    def test_association_sensitivity(self):
        pairs=[dict(year=2000+i,dependency_change=i,labour_growth_pct=2*i) for i in range(12)]
        result=R.association_sensitivity(pairs)
        self.assertEqual(result["state"],"calculated")
        self.assertEqual(result["tested"],12)
        self.assertAlmostEqual(result["minimum"],1)
        self.assertAlmostEqual(result["maximum"],1)
        self.assertEqual(R.association_sensitivity(pairs[:10])["state"],"short_series")
        outlier=[dict(year=2000+i,dependency_change=i,labour_growth_pct=i) for i in range(11)]
        outlier.append(dict(year=2011,dependency_change=100,labour_growth_pct=-100))
        result=R.association_sensitivity(outlier)
        self.assertLess(result["minimum"],0)
        self.assertAlmostEqual(result["maximum"],1)
        sparse=[dict(year=2000+i,dependency_change=0,labour_growth_pct=i) for i in range(11)]
        sparse.append(dict(year=2011,dependency_change=1,labour_growth_pct=20))
        result=R.association_sensitivity(sparse)
        self.assertEqual(result["state"],"partial")
        self.assertEqual(result["undefined"],1)
        self.assertEqual(result["tested"],11)
    def test_rank_association(self):
        self.assertEqual(R.average_ranks([3,1,1,4,3]),[3.5,1.5,1.5,5,3.5])
        pairs=[dict(dependency_change=i,labour_growth_pct=i**3) for i in range(12)]
        self.assertAlmostEqual(R.rank_association(pairs)["rho"],1)
        self.assertLess(R.association_sensitivity(pairs)["maximum"],1)
        reversed_pairs=[dict(dependency_change=i//2,labour_growth_pct=-(i//2)) for i in range(12)]
        self.assertAlmostEqual(R.rank_association(reversed_pairs)["rho"],-1)
        self.assertEqual(R.rank_association(pairs[:9])["state"],"short_series")
        constant=[dict(dependency_change=0,labour_growth_pct=i) for i in range(12)]
        self.assertIsNone(R.rank_association(constant)["rho"])
        self.assertEqual(R.rank_association(constant)["state"],"constant_series")
        with self.assertRaises(ValueError):R.average_ranks([float("nan"),1])
    def test_revision_and_disappearance(self):
        old=R.collect(R.blank(),*fixture(),STAMP,HASHES)
        self.assertEqual(len(old["rows"]),1)
        self.assertEqual(old["rows"][0]["state"],"retained")
        revised=R.collect(old,*fixture(90),NEXT,HASHES)
        self.assertEqual(revised["rows"][0]["state"],"revised_signal")
        self.assertEqual(revised["rows"][0]["original_value"],100)
        self.assertEqual(revised["rows"][0]["delta"],-10)
        ordinary=R.collect(revised,*fixture(1,active=False),NEXT,HASHES)
        self.assertEqual(ordinary["rows"][0]["state"],"no_longer_signal")
        self.assertEqual(ordinary["rows"][0]["causal_test"],"not_run")
        self.assertEqual(ordinary["rows"][0]["first_seen"],STAMP)
        self.assertIn("Повторные проверки",R.render(ordinary))
    def test_source_change_and_audit(self):
        old=R.collect(R.blank(),*fixture(),STAMP,HASHES)
        r=R.collect(old,*fixture(source="https://example.org/other"),NEXT,HASHES)
        self.assertEqual(r["rows"][0]["state"],"source_changed")
        h,d,data,catalog=fixture(active=False)
        d["rows"][0]["score"]=999
        r=R.collect(old,h,d,data,catalog,NEXT,HASHES)
        self.assertEqual(r["rows"][0]["state"],"unavailable")
    def test_missing_original_year(self):
        old=R.collect(R.blank(),*fixture(),STAMP,HASHES)
        h,d,data,catalog=fixture(active=False)
        for series in data.values():del series["values"]["2025"]
        for q in d["rows"]:
            q.update(M.reproduce(data,M.RULES[q["id"]],2025))
        r=R.collect(old,h,d,data,catalog,NEXT,HASHES)
        self.assertEqual(r["rows"][0]["state"],"unavailable")
        self.assertIsNone(r["rows"][0]["current_value"])
if __name__=="__main__":unittest.main()
