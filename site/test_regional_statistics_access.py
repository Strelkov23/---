"""Check newly exposed regional archive series without network access."""
import unittest
from regional_statistics_access import SPECS,verify_series

class RegionalAccessTests(unittest.TestCase):
    def fixture(self,ident,value):
        spec=next(s for s in SPECS if s[0]==ident)
        _,title,unit,code,kind,source,_=spec
        data=dict(title=title,unit=unit,kind=kind,source=source,
                  values=[dict(region="Test region",year=2024,value=value)])
        meta={k:data[k] for k in ("title","unit","kind","source")}
        meta.update(code=code,file="regional-data/"+code+".json",
                    count=1,regions=1,first=2024,last=2024)
        return meta,data,spec

    def test_expanded_catalogue(self):
        self.assertEqual(len(SPECS),7)
        self.assertEqual(len({s[3] for s in SPECS}),7)
        for ident,value in (("UNEMP",5),("EMP",80),("AGRI",115),("RETAIL",100000)):
            with self.subTest(ident=ident):
                meta,data,spec=self.fixture(ident,value)
                self.assertEqual(verify_series(meta,data,spec,2025)["observations"],1)
                self.assertIsNone(spec[-1])
                data["unit"]="wrong"
                with self.assertRaises(ValueError):verify_series(meta,data,spec,2025)

    def test_rate_bounds_not_applied_to_indices(self):
        for ident in ("UNEMP","EMP"):
            meta,data,spec=self.fixture(ident,101)
            with self.assertRaises(ValueError):verify_series(meta,data,spec,2025)
        meta,data,spec=self.fixture("AGRI",185)
        self.assertEqual(verify_series(meta,data,spec,2025)["last"],2024)

    def test_duplicate_and_future(self):
        meta,data,spec=self.fixture("EMP",50)
        data["values"].append(dict(data["values"][0]))
        with self.assertRaises(ValueError):verify_series(meta,data,spec,2025)
        meta,data,spec=self.fixture("RETAIL",100)
        data["values"][0]["year"]=2026
        with self.assertRaises(ValueError):verify_series(meta,data,spec,2025)

if __name__=="__main__":unittest.main()
