"""Chromium layout audit of generated pages; screenshots and machine-readable findings."""
import json, os, sys
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
from playwright.sync_api import sync_playwright, TimeoutError as BrowserTimeout

ROOT=sys.argv[1] if len(sys.argv)>1 else "http://localhost:8765/"
OUT=Path(sys.argv[2] if len(sys.argv)>2 else "/tmp/layout-audit")
OUT.mkdir(parents=True,exist_ok=True)
PAGES=["banks.html","company-atlas.html","index.html","monitoring.html","data-centre.html","sectors.html","analysis-centre.html","research-centre.html","quality-centre.html","freshness.html","stat-revisions.html","statistics.html","national.html","historical.html","economic-map.html","regional-manufacturing.html","news-map.html","facility-map.html","district-map.html","search.html","glossary.html","industrial.html","sector-passports.html","compare.html","diagnostics.html","scenario.html","atlas.html","papers.html","desk.html","methodology.html","links.html","laws.html","week.html","programmes.html","budget-diagnostics.html","programme-evidence.html","labor.html","prices.html","technology.html","forecast.html","capital.html","data-registry.html","method-passports.html","reproducibility.html","index-builder.html","report-builder.html","finance.html","financial-state.html","cost-structure.html","food-balance.html"]
from navigation import search_entries
CATALOGUE=search_entries()
PAGES=list(dict.fromkeys(PAGES+[r["href"].split("#",1)[0] for r in CATALOGUE]))
ANCHORS={}
for entry in CATALOGUE:
    route,separator,anchor=entry["href"].partition("#")
    if separator and anchor:
        ANCHORS.setdefault(route,set()).add(unquote(anchor))
from release_interface_gate import CRITICAL_ROUTES
PAGES=list(dict.fromkeys(PAGES+sorted(CRITICAL_ROUTES)))
AUDIT=r"""() => {
 const root=document.documentElement;
 const isVisible=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'};
 const tables=[...document.querySelectorAll('main table')].filter(isVisible);
 const uncontained=tables.filter(t=>!t.closest('.atlas-table,.table-scroll,#month-list,#stat-list,#pair-table')).length;
 const outside=[...document.querySelectorAll('main h1, main h2, main h3, main button, main label, main article, .primary-nav a, .section-nav')]
   .filter(isVisible).filter(e=>!e.closest('.atlas-table,.table-scroll,.regional-figure-scroll')&&(e.getBoundingClientRect().right>root.clientWidth+3||e.getBoundingClientRect().left< -3))
   .slice(0,10).map(e=>({tag:e.tagName,text:e.textContent.trim().slice(0,90)}));
 const overflowCandidates=[...document.querySelectorAll('main *')].filter(isVisible).filter(e=>!e.closest('.atlas-table,.table-scroll,.regional-figure-scroll')&&e.getBoundingClientRect().right>root.clientWidth+3).slice(0,15).map(e=>({tag:e.tagName,id:e.id,className:typeof e.className==='string'?e.className:'svg',right:Math.round(e.getBoundingClientRect().right)}));
 const svgIssues=[];
 for(const svg of document.querySelectorAll('main svg[viewBox]')){
  if(!isVisible(svg))continue;
  const vb=svg.viewBox.baseVal;
  const labels=[...svg.querySelectorAll('text')].map(e=>{const b=e.getBBox();return {t:e.textContent.trim().slice(0,100),x:b.x,y:b.y,w:b.width,h:b.height}});
  for(const l of labels)if(l.x<vb.x-2||l.y<vb.y-2||l.x+l.w>vb.x+vb.width+2||l.y+l.h>vb.y+vb.height+2)svgIssues.push({kind:'outside SVG',chart:svg.getAttribute('aria-label'),text:l.t});
  for(let i=0;i<labels.length;i++)for(let j=i+1;j<labels.length;j++){
   const a=labels[i],b=labels[j],w=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x),h=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
   if(w>3&&h>Math.min(a.h,b.h)*.5)svgIssues.push({kind:'overlapping labels',chart:svg.getAttribute('aria-label'),texts:[a.t,b.t]});
  }
 }
 const controls=[...document.querySelectorAll("main input:not([type=hidden]),main select,main textarea,main button")].filter(isVisible);
 const unnamed=controls.filter(e=>!e.getAttribute("aria-label")&&!e.getAttribute("aria-labelledby")&&!e.labels?.length&&!((e.tagName==="BUTTON")&&e.textContent.trim())&&!((e.type==="submit"||e.type==="button"||e.type==="reset")&&e.value)).map(e=>({tag:e.tagName,id:e.id,type:e.type}));
 // Target the cards and queue where inherited pale text previously landed on white surfaces.
 const contrastIssues=[];
 const rgb=s=>{const m=s.match(/^rgba?\(([^)]+)\)$/);if(!m)return null;const p=m[1].split(',').map(Number);return p.length>=3&&p.every(Number.isFinite)?p:null};
 const lum=p=>p.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 // Composite translucent solid surfaces from the page canvas up to the text.
 const over=(fg,bg)=>{const a=fg.length===4?fg[3]:1;return fg.slice(0,3).map((v,i)=>v*a+bg[i]*(1-a))};
 const background=e=>{
  const layers=[];
  for(let n=e;n;n=n.parentElement){
   const bg=rgb(getComputedStyle(n).backgroundColor);
   if(bg){layers.push(bg);if(bg.length===3||bg[3]===1)break}
  }
  return layers.reverse().reduce((base,layer)=>over(layer,base),[255,255,255]);
 };
 for(const e of document.querySelectorAll('#ac-autonomy .ac-auto-card :is(h3,strong,p,small,a,span),#arq-rows :is(td,th,strong,p,a,span),.ac-command a :is(b,small),.hub-grid article :is(h2,a,p),.hub-filter label')){
  if(!isVisible(e)||!e.textContent.trim())continue;
  const fg=rgb(getComputedStyle(e).color);if(!fg)continue;
  const bg=background(e),f=lum(over(fg,bg)),b=lum(bg),ratio=(Math.max(f,b)+.05)/(Math.min(f,b)+.05);
  if(ratio<4.5)contrastIssues.push({text:e.textContent.trim().slice(0,80),tag:e.tagName,id:e.id,foreground:fg,background:bg.map(Math.round),ratio:Math.round(ratio*100)/100});
 }
 return {contrastIssues,unnamedControls:unnamed,lang:root.lang,mainCount:document.querySelectorAll("main").length,browserWidth:window.innerWidth,viewport:root.clientWidth,documentWidth:root.scrollWidth,uncontainedTables:uncontained,outside,overflowCandidates,svgIssues:svgIssues.slice(0,40)};
}"""
def verify_contrast_probe(browser):
    """Check that the audit detects a pale overlay and accepts a dark solid surface."""
    page=browser.new_page()
    try:
        page.set_content("""<main id="ac-autonomy" style="background:#000">
        <article class="ac-auto-card" style="background:rgba(255,255,255,.9)">
        <p id="bad-overlay" style="color:white">Unreadable overlay</p></article>
        <article class="ac-auto-card" style="background:#172b3b">
        <p id="good-solid" style="color:white">Readable surface</p>
        <p id="bad-alpha" style="color:rgba(255,255,255,.1)">Unreadable text</p></article>
        </main>""")
        found={issue["id"] for issue in page.evaluate(AUDIT)["contrastIssues"]}
        expected={"bad-overlay","bad-alpha"}
        if found!=expected:
            raise RuntimeError(f"Contrast probe regression: {found} != {expected}")
    finally:
        page.close()

def check_catalogue_anchors(page, path):
    """Report links to missing sections, separately from visual/layout findings."""
    return page.evaluate(
        "(ids) => ids.filter(id => !document.getElementById(id) && "
        "!Array.from(document.getElementsByName(id)).some(e => e.tagName === 'A'))",
        sorted(ANCHORS.get(path, ())),
    )

def verify_module_navigation(page):
    """Exercise a real catalogue filter and click into a local data module."""
    query=page.locator("#hub-query")
    cards=page.locator("#hub-tools article")
    query.wait_for(state="visible",timeout=5000)
    count=cards.count()
    if not count:
        raise RuntimeError("Data centre has no catalogue cards")
    # Exercise the actual compact entry first, then the explicit full catalogue.
    quick=page.locator("#hub-quick")
    all_tools=page.locator("#hub-all")
    quick.wait_for(state="visible",timeout=5000)
    quick.click()
    if page.locator('#hub-tools article:visible').count()!=min(3,count):
        raise RuntimeError("Compact catalogue should show three starting tools")
    all_tools.click()
    page.wait_for_function(
        "(n) => Array.from(document.querySelectorAll('#hub-tools article'))"
        ".filter(e => e.getClientRects().length > 0).length === n",arg=count,timeout=5000)
    if not page.evaluate("document.documentElement.scrollWidth <= innerWidth+2"):
        raise RuntimeError("Expanded catalogue overflows viewport")
    query.fill("zz_no_such_economic_tool_378_zz")
    page.wait_for_function(
        "() => Array.from(document.querySelectorAll('#hub-tools article'))"
        ".every(e => e.getClientRects().length === 0)",timeout=5000)
    query.fill("")
    page.wait_for_function(
        "(n) => Array.from(document.querySelectorAll('#hub-tools article'))"
        ".filter(e => e.getClientRects().length > 0).length === n",arg=count,timeout=5000)
    link=page.locator('#hub-tools article h2 a[href="data-registry.html"]')
    if link.count()!=1:
        raise RuntimeError("Expected one catalogue link to data registry")
    destination=urljoin(page.url,link.get_attribute("href"))
    with page.expect_navigation(wait_until="domcontentloaded",timeout=15000) as navigation:
        link.click(timeout=5000)
    response=navigation.value
    if not response or not response.ok or urlsplit(page.url).path!=urlsplit(destination).path:
        raise RuntimeError("Data registry navigation did not reach expected module")
    page.locator("main h1").wait_for(state="visible",timeout=5000)
    return {"filter_hides_all":True,"clear_restores":count,"destination":"data-registry.html"}

def run():
    report=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/usr/bin/google-chrome"),args=["--no-sandbox","--disable-dev-shm-usage"])
        browser_version=browser.version
        verify_contrast_probe(browser)
        for width,height in ((320,800),(390,844),(768,1024),(1440,900)):
            context=browser.new_context(viewport={"width":width,"height":height},device_scale_factor=1)
            for path in PAGES:
                page=context.new_page();errors=[]
                page.on("pageerror",lambda error:errors.append(str(error)))
                record={"page":path,"width":width,"errors":errors}
                try:
                    response=page.goto(ROOT.rstrip("/")+"/"+path,wait_until="load",timeout=20000)
                    if not response or not response.ok:raise RuntimeError("HTTP "+str(response.status if response else "unknown"))
                    try:page.wait_for_load_state("networkidle",timeout=10000)
                    except BrowserTimeout:record["network_warning"]="network did not become idle"
                    page.evaluate("document.fonts.ready")
                    page.wait_for_timeout(150)
                    record.update(page.evaluate(AUDIT))
                    record["missingCatalogueAnchors"]=check_catalogue_anchors(page,path)
                    if os.environ.get("AUDIT_BOTH_THEMES")=="1" and page.locator("#theme-mode").count()==1:
                        page.locator("#theme-mode").select_option("dark")
                        page.wait_for_function("document.documentElement.dataset.theme==='dark'")
                        record["dark"]=page.evaluate(AUDIT)
                        if path=="analysis-centre.html" or record["dark"].get("contrastIssues"):
                            page.screenshot(path=str(OUT/f"{width}-{path.replace('.html','')}-dark.png"),full_page=False,timeout=12000)
                        page.locator("#theme-mode").select_option("light")
                    if path in ("index.html","historical.html","scenario.html","sector-passports.html","regional-manufacturing.html","papers.html","analysis-centre.html") or record.get("outside") or errors or record.get("svgIssues") or record.get("contrastIssues"):
                        page.screenshot(path=str(OUT/f"{width}-{path.replace('.html','')}.png"),full_page=False,timeout=12000)
                    if path=="data-centre.html":
                        record["moduleNavigation"]=verify_module_navigation(page)
                except Exception as err:record["audit_error"]=str(err)
                finally:page.close()
                report.append(record)
            context.close()
        browser.close()
    (OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    # These workflows serve the built public folder locally. Bind the report
    # to that folder, not a purported remote deployment.
    if urlsplit(ROOT).hostname in ("localhost","127.0.0.1") and (Path.cwd()/"data-manifest.json").is_file():
        from interface_audit_receipt import publish as publish_receipt
        receipt=publish_receipt(OUT,Path.cwd(),Path(__file__),browser_version,os.environ.get("AUDIT_BOTH_THEMES")=="1")
        print(json.dumps({"audit_receipt":receipt},ensure_ascii=False))
    from release_interface_gate import repair_queue
    queue=repair_queue(report,PAGES,os.environ.get("AUDIT_BOTH_THEMES")=="1")
    (OUT/"repair-queue.json").write_text(json.dumps(queue,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({"repair_tasks":queue["counts"]},ensure_ascii=False))
    hard=[r for r in report if r.get("audit_error") or r["errors"] or r.get("documentWidth",0)>r.get("viewport",0)+3 or r.get("uncontainedTables",0) or r.get("outside") or r.get("contrastIssues")]
    dark=[r for r in report if r.get("dark") and (r["dark"]["documentWidth"]>r["dark"]["viewport"]+3 or r["dark"]["uncontainedTables"] or r["dark"]["outside"] or r["dark"].get("contrastIssues"))]
    svg=[r for r in report if r.get("svgIssues")]
    print(json.dumps({"unnamed_control_pages":sum(bool(r.get("unnamedControls")) for r in report),"dark_layout_errors":len(dark),"contrast_failure_pages":sum(bool(r.get("contrastIssues") or r.get("dark",{}).get("contrastIssues")) for r in report)},ensure_ascii=False))
    hard.extend(r for r in dark if r not in hard)
    anchor_warnings=[{"page":r["page"],"width":r["width"],"missing":r["missingCatalogueAnchors"]} for r in report if r.get("missingCatalogueAnchors")]
    print(json.dumps({"catalogue_anchor_warnings":anchor_warnings,"navigation_passes":sum(bool(r.get("moduleNavigation")) for r in report)},ensure_ascii=False))
    print(json.dumps({"pages":len(report),"layout_errors":len(hard),"pages_with_svg_warnings":len(svg),"report":str(OUT/"report.json")},ensure_ascii=False))
    for r in hard:print(json.dumps(r,ensure_ascii=False))
    # SVG warnings are retained for detailed review; page overflow and JS failures are release blockers.
    if hard:raise SystemExit("Layout audit failed")
if __name__=="__main__":run()
