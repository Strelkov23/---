import unittest
import balance_audit as a
class BalanceAuditTests(unittest.TestCase):
    def fixture(self):
        rows=[dict(code="a",group=1,domestic_final_demand=100,import_ratio=.1,L1=1.2,L2=.3),dict(code="b",group=2,domestic_final_demand=200,import_ratio=.2,L1=.4,L2=1.1)]
        products={"a":{"output_mln":180},"b":{"output_mln":260}}
        m=dict(names=["A","B"],output=[180,260],demand=[100,200],imports=[20,50],effects=[[120,60],[40,220]],flows=[[30,50],[20,40]])
        return rows,products,m
    def test_exact(self):
        r=a.audit(*self.fixture())
        self.assertTrue(all(v["within"]==v["total"] for v in r["summary"].values()))
    def test_discrepancy(self):
        rows,p,m=self.fixture();m["effects"][0][1]=600
        r=a.audit(rows,p,m)
        self.assertEqual(r["summary"]["aggregation"]["within"],9)
        self.assertEqual(r["summary"]["aggregation"]["max_abs"],540)
    def test_invalid(self):
        rows,p,m=self.fixture();rows[0]["L1"]="NaN"
        with self.assertRaises(ValueError):a.audit(rows,p,m)
    def test_tolerance(self):
        self.assertTrue(a.check("x",100,101)["within"])
        self.assertFalse(a.check("x",100,102)["within"])

    def test_product_composition_bounds(self):
        import product_sensitivity as s
        rows=[dict(code="a",group=1,domestic_final_demand=100,L1=1.2,L2=.3,L3=.1),dict(code="b",group=1,domestic_final_demand=200,L1=.4,L2=1.5,L3=.1),dict(code="c",group=2,domestic_final_demand=50,L1=.2,L2=.6,L3=1.1)]
        m=dict(names=["A","B"],demand=[300,50],effects=[[520,10],[140,55]])
        d=s.calculate(rows,m)
        r=d["groups"][0]
        self.assertAlmostEqual(r["lower"],1.8)
        self.assertAlmostEqual(r["upper"],2.4)
        self.assertAlmostEqual(r["baseline_composition"],2.2)
        self.assertEqual(r["lower_product"],"a")
        self.assertEqual(r["upper_product"],"b")
        self.assertEqual(d["admission"],"conditional_experiment_only")
        self.assertIn("Чувствительность",s.render(d))
        rows[0]["domestic_final_demand"]=-100
        m["demand"][0]=100
        self.assertIsNone(s.calculate(rows,m)["groups"][0]["baseline_composition"])
        rows[0]["L1"]="NaN"
        with self.assertRaises(ValueError):s.calculate(rows,m)

    def test_product_labor_inputs(self):
        import product_labor as p
        rows,products,_=self.fixture()
        products=[dict(code=k,name=k,**v) for k,v in products.items()]
        d=p.create(rows,products)
        self.assertEqual(d["L"],[[1.2,.3],[.4,1.1]])
        self.assertEqual([x["output"] for x in d["products"]],[180,260])
        self.assertNotIn("hours",d["products"][0])
        with self.assertRaises(ValueError):p.create(rows,products[:1])
