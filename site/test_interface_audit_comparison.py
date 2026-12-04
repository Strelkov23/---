import unittest
from copy import deepcopy
from interface_audit_comparison import compare, WIDTHS, CRITICAL_ROUTES
PAGES=CRITICAL_ROUTES|{"data-centre.html","extra.html"}

def sample():
    rows=[]
    for page in sorted(PAGES):
        for w in WIDTHS:
            d=dict(viewport=w,documentWidth=w,uncontainedTables=0,outside=[],contrastIssues=[],mainCount=1,lang="ru",unnamedControls=[],svgIssues=[])
            row=dict(page=page,width=w,errors=[],missingCatalogueAnchors=[],**d,dark=deepcopy(d))
            if page=="data-centre.html":row["moduleNavigation"]=dict(filter_hides_all=True,clear_restores=5,destination="data-registry.html")
            rows.append(row)
    return rows

class RegressionComparison(unittest.TestCase):
    def test_clean(self):
        r=compare(sample(),sample(),PAGES)
        self.assertTrue(r["accepted"])
        self.assertEqual(r["measurements"],len(PAGES)*8)
        self.assertEqual(r["changes"],[])
    def test_regression_and_improvement(self):
        a,b=sample(),sample()
        a[0]["contrastIssues"]=[{}]
        b[0]["dark"]["documentWidth"]+=10
        result=compare(a,b,PAGES)
        self.assertFalse(result["accepted"])
        self.assertEqual(result["blocking_regressions"],1)
        self.assertEqual({x["direction"] for x in result["changes"]},{"improved","regressed"})
        self.assertTrue(compare(a,sample(),PAGES)["accepted"])
    def test_persistent_and_warning(self):
        a=sample();a[0]["contrastIssues"]=[{}]
        self.assertFalse(compare(a,a,PAGES)["accepted"])
        b=sample();b[0]["svgIssues"]=[{}]
        self.assertTrue(compare(sample(),b,PAGES)["accepted"])
        self.assertEqual(compare(sample(),b,PAGES)["changes"][0]["blocking"],False)
    def test_incomplete(self):
        for change in (lambda r:r.pop(),lambda r:r.append(r[0]),lambda r:r[0].pop("dark"),lambda r:r[0]["dark"].pop("contrastIssues"),lambda r:r[0].update(audit_error="timeout"),lambda r:r.__setitem__(0,None)):
            bad=sample();change(bad)
            with self.assertRaises(ValueError):compare(sample(),bad,PAGES)
    def test_navigation(self):
        b=sample()
        next(r for r in b if r["page"]=="data-centre.html").pop("moduleNavigation")
        self.assertEqual(compare(sample(),b,PAGES)["blocking_regressions"],1)
if __name__=="__main__":unittest.main()
