"""Explicit live smoke test: one synthetic public scenario, at most one inference POST.
A transport success is not an economic accuracy or feasibility certification.
"""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlencode
from playwright.sync_api import sync_playwright

BASE="https://strelkov23.github.io/---/"
CLOUD="https://economic-review-ai.talekseevic46.workers.dev/v1/chat"
REPORT=Path("gosplan-live-cloud-report.json")

def main():
    result={"test":"published_scenario_to_cloud","inference_posts":0,"response_rendered":False,"quality_certified":False}
    errors=[]
    page=None
    stage="browser_start"
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN") or None,args=["--no-sandbox","--disable-dev-shm-usage"])
            context=browser.new_context(viewport={"width":1440,"height":900},accept_downloads=True,service_workers="block")
            page=context.new_page()
            page.on("pageerror",lambda e:errors.append(type(e).__name__))
            def guard(route):
                req=route.request
                if req.url==CLOUD and req.method=="POST":
                    if result["inference_posts"]>=1:
                        route.abort();return
                    try:
                        body=req.post_data_json
                        messages=body["messages"]
                        assert [m["role"] for m in messages]==["system","user"]
                        public=json.loads(messages[1]["content"])
                        assert set(public)=={"question","archiveMaterials"}
                        cards=public["archiveMaterials"]
                        assert [card["id"] for card in cards]==["knowledge-"+str(i) for i in range(1,6)]
                        assert all(set(card)=={"id","title","description","limit"} and card["limit"] for card in cards)
                        assert "Сценарии развития России" in cards[0]["title"]
                        assert "Интерпретируй только переданные результаты" in public["question"]
                        assert 0<body["max_tokens"]<=620
                    except Exception:
                        result["payload_rejected"]=True
                        route.abort();return
                    result["inference_posts"]+=1
                    result["public_context_present"]=True
                    route.continue_()
                elif req.url in (CLOUD,CLOUD.replace("/v1/chat","/v1/status")) and req.method in ("GET","OPTIONS"):
                    route.continue_()
                elif req.url.startswith(BASE) and req.method=="GET":
                    route.continue_()
                else:
                    route.abort()
            context.route("**/*",guard)
            stage="navigation"
            command="Сценарии развития России на 5 лет с ростом ВВП 4%"
            page.goto(BASE+"scenario.html?"+urlencode({"dev-plan":command})+"#development-planner",wait_until="load",timeout=60000)
            status=page.request.get(BASE+"source-version.txt",timeout=15000)
            revision=status.text().strip()
            assert status.ok and re.fullmatch("[a-f0-9]{40}",revision)
            result["published_revision"]=revision
            stage="scenario_calculation"
            page.wait_for_function("!document.querySelector('#dev-plan-download').disabled",timeout=90000)
            result["scenario_calculated"]=True
            stage="evidence_button"
            button=page.locator("#dev-plan-download-ai")
            button.wait_for(state="visible",timeout=20000)
            page.wait_for_function("!document.querySelector('#dev-plan-download-ai').disabled",timeout=20000)
            # Keyboard activation is also a real accessible browser interaction.
            # Avoid flaky pointer scrolling over long mobile result tables.
            button.focus(timeout=10000)
            assert button.evaluate("(e)=>document.activeElement===e")
            button.press("Enter",timeout=10000)
            stage="evidence_preview"
            result["evidence_button_status"]=page.locator("#dev-plan-status").inner_text(timeout=5000)[:500]
            result["assistant_shell_present"]=page.locator("#gea-panel").count()==1
            result["evidence_preview_present"]=page.locator("#gea-model-preview").count()==1
            result["assistant_open"]=page.locator("#gea-panel").is_visible()
            result["page_error_count"]=len(errors)
            assert result["evidence_preview_present"], "Assistant initialization did not create evidence preview"
            preview=page.locator("#gea-model-preview")
            assert preview.is_visible(), "Evidence preparation was rejected; see scenario status"
            assert "Сценарии развития России" in preview.inner_text()
            assert "Подготовлено к передаче: 5 из 5" in preview.inner_text()
            result["evidence_cards_verified"]=True
            stage="endpoint_configuration"
            configured=page.locator('meta[name="economic-ai-server"]')
            assert configured.count()==1, "No configured cloud endpoint in published HTML"
            assert configured.get_attribute("content")==CLOUD
            # The address belongs to a collapsed settings disclosure. Read the actual
            # input regardless of visibility instead of a role selector excluding it.
            address=page.locator('input[aria-label="HTTPS-адрес сервера ИИ"]')
            assert address.count()==1 and address.input_value()==CLOUD
            result["configured_endpoint_verified"]=True
            stage="cloud_request"
            dialogs=[]
            def approve(dialog):
                msg=dialog.message
                permitted=dialog.type=="confirm" and "Передать 5 из 5 карточек" in msg and CLOUD in msg
                dialogs.append(permitted)
                if permitted:dialog.accept()
                else:dialog.dismiss()
            page.on("dialog",approve)
            page.locator("#gea-model-send").focus(timeout=10000)
            page.locator("#gea-model-send").press("Enter",timeout=15000)
            stage="cloud_response"
            page.wait_for_function("!document.querySelector('#gea-question').disabled",timeout=100000)
            output=page.locator("#gea-model-output")
            result["consent_verified"]=dialogs==[True]
            result["response_rendered"]=output.locator("strong").count()>0 and output.locator("#gea-model-audit").count()==1
            result["audit_visible"]=output.locator("#gea-model-audit").count()==1
            result["audit_summary"]=output.locator("#gea-model-audit summary").inner_text() if result["audit_visible"] else None
            result["page_error_count"]=len(errors)
            assert result["inference_posts"]==1 and result["consent_verified"] and result["response_rendered"] and not errors
            browser.close()
    except Exception as exc:
        result["failure_type"]=type(exc).__name__
        result["failure_stage"]=stage
    result["passed"]=result["inference_posts"]==1 and result["response_rendered"] and result.get("consent_verified") is True and "failure_type" not in result
    REPORT.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    print(REPORT.read_text(encoding="utf-8"))
    return 0 if result["passed"] else 1

if __name__=="__main__":
    raise SystemExit(main())
