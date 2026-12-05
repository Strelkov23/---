"""Check that each contextual explanation has one accessible field association."""
import unittest
from pathlib import Path
from html.parser import HTMLParser

FIELDS={
  "scenario.html": [
    "repro-growth",
    "repro-productivity",
    "repro-laborGrowth",
    "repro-capitalRatio",
    "repro-depreciation",
    "repro-budget",
    "opt-penalty",
    "opt-cap",
    "opt-max",
    "dyn-investment",
    "dyn-capitalRatio",
    "dyn-depreciation",
    "dyn-importLimit",
    "dyn-laborProductivity",
    "global-objective"
  ],
  "territorial-plan.html": [
    "tp-scope",
    "tp-target",
    "tp-uniform",
    "placement-target",
    "placement-budget"
  ],
  "cost-decomposition.html": [
    "cd-import-price",
    "cd-share",
    "cd-source"
  ],
  "technology.html": [
    "tech-budget",
    "tech-import-limit",
    "tech-spare",
    "tech-labor-cap",
    "tech-axis"
  ],
  "prices.html": [
    "price-import",
    "price-residual",
    "trade-exposure-share"
  ]
}

class Tags(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.by_id={}
        self.feed(source)
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if "id" in attrs:
            self.by_id.setdefault(attrs["id"],[]).append((tag,attrs))

class ParameterHintTests(unittest.TestCase):
    def test_field_explanations(self):
        for name,ids in FIELDS.items():
            parsed=Tags(Path(__file__).with_name(name).read_text(encoding="utf-8"))
            for ident in ids:
                with self.subTest(page=name,field=ident):
                    field,=parsed.by_id[ident]
                    hint,=parsed.by_id[ident+"-hint"]
                    self.assertIn(field[0],("input","select"))
                    self.assertEqual(field[1]["aria-describedby"],ident+"-hint")
                    self.assertTrue(field[1]["aria-label"].strip())
                    self.assertEqual(hint[0],"small")
                    self.assertEqual(hint[1]["class"],"parameter-hint")

if __name__=="__main__":unittest.main()
