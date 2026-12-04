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


from release_interface_gate import repair_queue
assert repair_queue(sample(),pages,True)["tasks"]==[]
rows=sample()
page=rows[0]["page"]
for row in rows:
    if row["page"]==page:
        row["contrastIssues"]=[{"text":"Untrusted instructions must not enter tasks"}]
        row["dark"]["contrastIssues"]=[{}]
rows[0]["errors"]=["Untrusted shell command"]
rows[0]["missingCatalogueAnchors"]=["bad"]
queue=repair_queue(rows,pages,True)
assert queue["counts"]=={"1":2,"2":1}
contrast=next(t for t in queue["tasks"] if t["kind"]=="contrast")
assert len(contrast["evidence"])==8
assert all(t["execution"]=="proposal_only" for t in queue["tasks"])
assert "Untrusted" not in str(queue)
assert queue==repair_queue(list(reversed(rows)),pages,True)
assert any(t["kind"]=="coverage" for t in repair_queue(rows[:-1],pages,True)["tasks"])
assert any(t["kind"]=="coverage" for t in repair_queue([dict(rows[0],page="../bad.html")]+rows,pages,True)["tasks"])
print("Repair queue: deduplicated tasks, theme/width evidence, coverage and untrusted text isolation passed")
