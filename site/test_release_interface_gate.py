"""Synthetic regressions for fail-closed full interface acceptance."""
from copy import deepcopy
from release_interface_gate import verify, WIDTHS, CRITICAL_ROUTES

pages=CRITICAL_ROUTES | {"extra.html"}
def sample():
    rows=[]
    for page in sorted(pages):
        for width in WIDTHS:
            layout={"browserWidth":width,"viewport":width,"documentWidth":width,"uncontainedTables":0,"contrastIssues":[],
                    "outside":[],"mainCount":1,"lang":"ru"}
            rows.append({"page":page,"width":width,"errors":[],**layout,"dark":dict(layout)})
    return rows

good=sample()
assert not verify(good,pages,True)["errors"]
for label,change in (
    ("Missing measurement",lambda r:r.pop()),
    ("Invalid measurement row",lambda r:r.__setitem__(0,None)),
    ("Invalid measurement identity",lambda r:r[0].update(width=[])),
    ("browser width does not match",lambda r:r[0].update(browserWidth=1440)),
    ("viewport does not match",lambda r:r[0].update(viewport=100,documentWidth=100)),
    ("browser width does not match",lambda r:r[0]["dark"].pop("browserWidth")),
    ("contrast violations",lambda r:r[0].update(contrastIssues=[{}])),
    ("contrast violations",lambda r:r[0]["dark"].update(contrastIssues=[{}])),
    ("missing contrast evidence",lambda r:r[0].pop("contrastIssues")),
    ("missing contrast evidence",lambda r:r[0]["dark"].update(contrastIssues=None)),
    ("table or control outside",lambda r:r[0].update(uncontainedTables=False)),
    ("missing Russian document structure",lambda r:r[0].update(mainCount=True)),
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
scrollbar=sample()
scrollbar[0]["viewport"]-=15
scrollbar[0]["documentWidth"]-=15
assert not verify(scrollbar,pages,True)["errors"]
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

rows=sample()
rows[0]["dark"].pop("browserWidth")
assert any(t["kind"]=="coverage" and {"width":rows[0]["width"],"theme":"dark"} in t["evidence"] for t in repair_queue(rows,pages,True)["tasks"])
assert any(t["kind"]=="coverage" for t in repair_queue([None]+sample(),pages,True)["tasks"])
