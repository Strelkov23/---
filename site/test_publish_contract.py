"""Offline checks of the exact publication contract."""
import ast
import re
import unittest
from pathlib import Path

class PublishContractTests(unittest.TestCase):
    def test_hash_lists_match(self):
        path=Path(__file__).resolve().parents[1]/".github/workflows/publish.yml"
        source=path.read_text(encoding="utf-8")
        def names(key):
            found=re.findall(r"^\s*"+key+r"=(\[\"analyst-cockpit\.html\".*\])$",source,re.M)
            self.assertEqual(len(found),1,key)
            result=ast.literal_eval(found[0])
            self.assertEqual(len(result),len(set(result)))
            self.assertTrue(all(re.fullmatch(r"[a-zA-Z0-9_.-]+",n) for n in result))
            return set(result)
        generated=names("names")
        verified=names("expected_names")
        self.assertEqual(generated,verified)
        self.assertTrue({"style.css","interface.js","papers.html","literature.json","journal-evidence.json","literature-journals.csv","literature-years.csv","literature-topics.csv"}<=verified)

    def test_scientific_publication_assets(self):
        source=(Path(__file__).resolve().parents[1]/".github/workflows/publish.yml").read_text(encoding="utf-8")
        required={"research-projects.html","research-projects.js","research-experiments.js","research-synthesis-report.js","literature-evidence.js","experiment-replay.js","provenance.js","sector-ai-evidence.js","technology.html","technology.js","technology-appraisal.js","sector-investment.js","sector-policy.js","sector-fiscal.js","sector-credit.js","sector-integrated.js","report-builder.html","report-builder.js","data-registry.js","economic-search.html","economic-search.js","cloud-research-drafts.json","aggregate-leontief.js"}
        for key in ("names","expected_names"):
            found=re.findall(r"^\s*"+key+r"=(\[\"analyst-cockpit\.html\".*\])$",source,re.M)
            self.assertEqual(len(found),1,key)
            self.assertTrue(required<=set(ast.literal_eval(found[0])))
        pages=re.findall(r"^\s*assistant_pages=(\{[^\n]+\})$",source,re.M)
        self.assertEqual(len(pages),1)
        self.assertTrue({"research-projects.html","technology.html","report-builder.html","economic-search.html"}<=ast.literal_eval(pages[0]))

    def test_assistant_release_gate(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/".github/workflows/publish.yml").read_text(encoding="utf-8")
        self.assertIn("node test-global-economic-assistant.js",source)
        browser=source.index("python3 ../test_chat_release_browser.py")
        self.assertLess(browser,source.index("uses: actions/upload-pages-artifact@v3"))
        self.assertLess(browser,source.index("uses: actions/deploy-pages@v4"))
        required={"global-economic-assistant.js","economic-ai-page-context.js","economic-ai-scenario.js","economic-model-evidence.js","economic-ai-forecast-memory.js","development-public-scenarios.json","scenario.html","index.html","historical.html"}
        for key in ("names","expected_names"):
            found=re.findall(r"^\s*"+key+r"=(\[\"analyst-cockpit\.html\".*\])$",source,re.M)
            self.assertEqual(len(found),1,key)
            self.assertTrue(required<=set(ast.literal_eval(found[0])))
        self.assertTrue((root/"site/test_chat_release_browser.py").is_file())
        shell=(root/"site/shell.html").read_text(encoding="utf-8")
        for name in ("global-economic-assistant.js","economic-ai-page-context.js","economic-ai-scenario.js"):
            self.assertIn('src="'+name+'"',shell)

    def test_search_discovery(self):
        import tempfile
        import xml.etree.ElementTree as ET
        import search_discovery as seo
        self.assertEqual(seo.canonical("index.html"),seo.BASE)
        self.assertEqual(seo.canonical("historical.html"),seo.BASE+"historical.html")
        for invalid in ("../index.html","index.html?q=x","index.html#archive"):
            with self.assertRaises(ValueError):
                seo.canonical(invalid)
        home=seo.metadata("index.html","Экономика России","<h1>Главная</h1>")
        self.assertIn('rel="canonical" href="'+seo.BASE+'"',home["head"])
        self.assertIn('rel="icon"',home["head"])
        self.assertIn("ВВП",home["head"])
        private=seo.metadata("desk.html","Рабочий стол","")
        self.assertIn("noindex,follow",private["head"])
        self.assertIn("index,follow",seo.metadata("historical.html","История","")["head"])
        unsafe=seo.metadata("sample.html",'<script>"test"</script>', '<h1>Title</h1><p>Описание с &quot;кавычками&quot; и специальными символами.</p>')
        self.assertNotIn("<script>",unsafe["head"])
        self.assertIn("&quot;",unsafe["head"])
        with tempfile.TemporaryDirectory() as temp:
            out=Path(temp)
            for name in ("index.html","historical.html","desk.html","search.html","404.html"):
                (out/name).write_text("test",encoding="utf-8")
            seo.publish(out,["index.html","historical.html","desk.html","search.html","404.html","missing.html","index.html"])
            urls=[e.text for e in ET.parse(out/"sitemap.xml").getroot().findall(".//{"+seo.NS+"}loc")]
            self.assertEqual(urls,[seo.BASE,seo.BASE+"historical.html"])
            self.assertIn("Sitemap: "+seo.BASE+"sitemap.xml",(out/"robots.txt").read_text())
        shell=(Path(__file__).resolve().parent/"shell.html").read_text()
        self.assertIn("<!--SEO-->",shell)
        self.assertIn("<head>",shell)
        self.assertIn("</head>",shell)
        self.assertTrue((Path(__file__).resolve().parent/"favicon.svg").is_file())
        workflow=(Path(__file__).resolve().parents[1]/".github/workflows/publish.yml").read_text()
        self.assertEqual(workflow.count('"favicon.svg","sitemap.xml","robots.txt"'),2)

    def test_exact_planning_release_assets(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/".github/workflows/publish.yml").read_text(encoding="utf-8")
        required={"global-plan.js","global-plan-worker.js","dynamic-plan.js","resource-plan.js","labor-calibration.js","calibration-history.json","calibration-grid.json","sectors.json","economic-ai-agents.json"}
        lists=[]
        for key in ("names","expected_names"):
            found=re.findall(r"^\s*"+key+r"=(\[\"analyst-cockpit\.html\".*\])$",source,re.M)
            self.assertEqual(len(found),1,key)
            assets=ast.literal_eval(found[0])
            self.assertEqual(len(assets),len(set(assets)),key)
            self.assertTrue(required<=set(assets))
            lists.append(assets)
        self.assertEqual(lists[0],lists[1])
        self.assertLess(source.index("python3 ../test_global_browser.py"),source.index("uses: actions/upload-pages-artifact@v3"))
        self.assertLess(source.index("test \"$actual_source\" = \"$EXPECTED_SOURCE_REVISION\""),source.index('receipt=dict(schema=1,status="public_verified"'))
        
    def test_exact_ai_public_source_gate(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/".github/workflows/publish.yml").read_text(encoding="utf-8")
        self.assertIn("source_revision: ${{ steps.archive.outputs.source_revision }}",source)
        self.assertIn('source_revision=$(cat monitor/public/source-version.txt)',source)
        self.assertIn("EXPECTED_SOURCE_REVISION: ${{ needs.build.outputs.source_revision }}",source)
        verify=source.split("      - name: Verify public deployment",1)[1]
        self.assertIn('test "$actual_source" = "$EXPECTED_SOURCE_REVISION"',verify)
        pages=re.findall(r"^\s*assistant_pages=(\{[^\n]+\})$",verify,re.M)
        self.assertEqual(len(pages),1)
        self.assertTrue({"index.html","historical.html","papers.html","analyst-cockpit.html","scenario.html"}<=ast.literal_eval(pages[0]))
        self.assertIn('assert {"gea-toggle","gea-panel","gea-question","gea-model"}<=parser.ids',verify)
        self.assertIn('assert {"global-economic-assistant.js","economic-ai-page-context.js","economic-ai-scenario.js"}<=parser.scripts',verify)
        ci=(root/".github/workflows/validate.yml").read_text(encoding="utf-8")
        self.assertIn("pull_request:",ci)
        self.assertIn("python3 -m unittest -v test_probe_ai_public_release.py",ci)
        live=(root/".github/workflows/ai-live-probe.yml").read_text(encoding="utf-8")
        self.assertIn("EXPECTED_REVISION: ${{ inputs.revision }}",live)

if __name__=="__main__":
    unittest.main()
