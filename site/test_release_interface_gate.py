"""Synthetic regressions for fail-closed full interface acceptance."""
from copy import deepcopy
from release_interface_gate import verify, WIDTHS, CRITICAL_ROUTES

pages=CRITICAL_ROUTES | {"extra.html"}
def sample():
    rows=[]
    for page in sorted(pages):
        for width in WIDTHS:
            layout={"viewport":width,"documentWidth":width,"uncontainedTables":0,
                    "outside":[],"mainCount":1,"lang":"ru"}
            rows.append({"page":page,"width":width,"errors":[],**layout,"dark":dict(layout)})
    return rows

good=sample()
assert not verify(good,pages,True)["errors"]
for label,change in (
    ("Missing measurement",lambda r:r.pop()),
    ("Duplicate measurement",lambda r:r.append(deepcopy(r[0]))),
    ("Unexpected measurement",lambda r:r[0].update(page="not-a-route.html")),
    ("Browser error",lambda r:r[0].update(errors=["JS error"])),
    ("horizontal overflow",lambda r:r[0].update(documentWidth=2000)),
    ("Missing dark theme",lambda r:r[0].pop("dark")),
    ("horizontal overflow",lambda r:r[0]["dark"].update(documentWidth=2000)),
    ("no layout measurements",lambda r:r[0].pop("viewport")),
    ("missing Russian document structure",lambda r:r[0].update(mainCount=0)),
    ("table or control outside",lambda r:r[0].update(uncontainedTables=1)),
):
    rows=sample()
    change(rows)
    errors=verify(rows,pages,True)["errors"]
    assert any(label in e for e in errors),(label,errors)
print("Full interface gate: incomplete coverage, browser errors and light/dark overflow rejected")
