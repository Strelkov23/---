"""Release gate: actual built pages, real DOM, mocked local LLM transport.
No model download, external research requests, or WebGPU quality claim.
Run against the existing offline-build HTTP server on port 8765.
"""
import os
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

MODEL = """export const prebuiltAppConfig={model_list:[{model_id:'Qwen2.5-1.5B-Instruct-q4f16_1-MLC'}]};
export async function CreateMLCEngine(id,opts){
 opts?.initProgressCallback?.({text:'Контрольная загрузка',progress:0.25});
 if(globalThis.__aiStartupMode==='pending') await new Promise(resolve=>{globalThis.__aiReleaseStartup=resolve;});
 return {interruptGenerate(){},async unload(){globalThis.__aiUnloadCount=(globalThis.__aiUnloadCount||0)+1;},chat:{completions:{async create({messages,stream}){
 if(globalThis.__aiGenerationMode==='device')throw Error('GPU device lost');
 if(globalThis.__aiGenerationMode==='stream-reject'&&stream)throw Error('stream rejected');
 if(globalThis.__aiGenerationMode==='stream-reject'&&!stream)return {choices:[{message:{content:'Ответ после восстановления'},finish_reason:'stop'}]};
 const context=messages.filter(m=>m.role==='user').map(m=>m.content).join(' | ');
 if(!stream && messages[0]?.content?.startsWith('Разложи задачу на 2–4')) return {choices:[{message:{content:JSON.stringify([{mode:'general',title:'Объяснение',query:'Объясни межотраслевой баланс'},{mode:'web',title:'Поиск',query:'Межотраслевой баланс статьи'}])}}]};
 if(!stream) return {choices:[{message:{content:'Тестовый ответ'}}]};
 return (async function*(){if(context.includes('Контроль обрыва ответа')){yield {choices:[{delta:{content:'Неполный контрольный текст'}}]};yield {choices:[{delta:{},finish_reason:'length'}]};return;}yield {choices:[{delta:{content:'Тест: '}}]};yield {choices:[{delta:{content:context}}]};})();
 }}}};
}"""

def mock_status(page):
    page.route(lambda url: url.startswith("https://") and url.endswith("/v1/status"),
               lambda route: route.fulfill(status=200, content_type="application/json",
                   headers={"Access-Control-Allow-Origin":"http://localhost:8765"},
                   body='{"status":"alive","inference":true,"catalog":false,"series":false}'))

def select_local(page):
    settings=page.locator("#gea-panel").get_by_text("Серверный режим ИИ",exact=True)
    choice=page.get_by_role("checkbox",name="Использовать сервер для общего чата")
    if not choice.is_visible():
        settings.click()
    choice.uncheck()
    assert not choice.is_checked()
    settings.click()

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROME_BIN") or None, headless=True,
                                    args=["--no-sandbox", "--disable-gpu"])
        for width in (1280, 390, 320):
            page = browser.new_page(viewport={"width":width,"height":844})
            mock_status(page)
            errors, external = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("request", lambda r: external.append(r.url) if
                    any(host in r.url for host in ("wikipedia.org", "api.crossref.org", "api.datacite.org", "europepmc.org")) else None)
            page.add_init_script("Object.defineProperty(navigator,'gpu',{value:{requestAdapter:async()=>window.__aiAdapterMissing?null:{}},configurable:true});")
            page.route("https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.86/+esm",
                       lambda route: route.fulfill(status=200,content_type="text/javascript",
                       headers={"Access-Control-Allow-Origin":"*"},body=MODEL))
            for route in ("index.html","historical.html","papers.html","analyst-cockpit.html"):
                page.goto("http://localhost:8765/"+route,wait_until="domcontentloaded")
                page.locator("#gea-toggle").click()
                assert page.get_by_role("log",name="Сообщения диалога").is_visible()
                assert page.locator('head link[rel="icon"]').get_attribute("href")=="favicon.svg"
                assert page.locator('head link[rel="canonical"]').get_attribute("href")=="https://strelkov23.github.io/---/"+("" if route=="index.html" else route)
                assert page.locator('head meta[name="description"]').get_attribute("content")
                assert not page.locator("#gea-question").is_disabled()
                assert page.get_by_role("button",name="Отправить сообщение",exact=True).is_visible()
                assert page.locator("#gea-question").evaluate("(e)=>e.nextElementSibling.classList.contains('gea-chat-actions')")
                assert page.locator(".gea-chat-actions #gea-model").is_visible()
                assert page.locator(".gea-chat-actions #gea-stop").is_visible()
                assert page.locator(".gea-chat-actions").evaluate("(e)=>e.nextElementSibling.id==='gea-status'")
                assert page.locator("#gea-panel").evaluate("(e)=>e.getBoundingClientRect().right<=innerWidth+2 && e.getBoundingClientRect().left>=-2")
                assert page.locator("#gea-panel").evaluate("(e)=>e.scrollWidth<=e.clientWidth+3"), (width,route,"panel overflow")
                assert page.locator(".gea-chat-toolbar").evaluate("(e)=>[...e.children].every(c=>c.getBoundingClientRect().right<=e.getBoundingClientRect().right+2)")
                assert page.locator(".gea-chat-actions").evaluate("(e)=>[...e.children].every(c=>c.getBoundingClientRect().right<=e.getBoundingClientRect().right+2)")
                examples=page.locator("#gea-quick-start")
                assert not examples.evaluate("(e)=>e.open")
                examples.locator("summary").click()
                before=page.locator(".gea-chat-scroll article").count()
                examples.locator("button").first.click()
                assert page.locator("#gea-question").input_value()=="Координация агентов: приоритеты"
                assert not examples.evaluate("(e)=>e.open")
                assert page.locator(".gea-chat-scroll article").count()==before
                assert page.locator("#gea-question").is_enabled()
                page.locator("#gea-question").fill("")
                page.locator("#gea-close").click()
            page.goto("http://localhost:8765/index.html",wait_until="domcontentloaded")
            page.locator("#gea-toggle").click()
            select_local(page)
            log = page.get_by_role("log",name="Сообщения диалога")
            chats = page.get_by_role("combobox",name="Выберите диалог")
            question = page.locator("#gea-question")
            send = page.get_by_role("button",name="Отправить сообщение",exact=True)
            question.fill("Проверка первого диалога")
            # First submission starts the AI without an extra load button.
            # A missing GPU must be visibly diagnosed and must not lock the chat.
            page.evaluate("window.__aiAdapterMissing=true")
            send.click()
            page.wait_for_function("!document.querySelector('#gea-question').disabled")
            assert "не обнаружил совместимое" in page.locator("#gea-status").inner_text(), (page.locator("#gea-status").inner_text(),errors,page.evaluate("({secure:isSecureContext,gpu:typeof navigator.gpu?.requestAdapter,missing:window.__aiAdapterMissing})"))
            startup=page.locator(".gea-model-startup")
            assert startup.is_visible()
            assert "ИИ не запущен" in startup.inner_text()
            assert question.input_value()=="Проверка первого диалога"
            # Cancel a pending engine download; late engines must be unloaded.
            page.evaluate("window.__aiAdapterMissing=false;window.__aiStartupMode='pending'")
            send.click()
            page.wait_for_function("typeof window.__aiReleaseStartup==='function' || !document.querySelector('#gea-question').disabled")
            assert page.evaluate("typeof window.__aiReleaseStartup==='function'"), (page.locator("#gea-status").inner_text(),errors)
            assert startup.get_by_role("progressbar").is_visible()
            assert startup.get_by_role("progressbar").get_attribute("value")=="0.25"
            assert page.locator("#gea-stop").is_enabled()
            page.locator("#gea-stop").click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Загрузка отменена') && !document.querySelector('#gea-question').disabled")
            assert page.locator("#gea-model").is_disabled()
            page.evaluate("window.__aiStartupMode='normal';window.__aiReleaseStartup()")
            page.wait_for_function("window.__aiUnloadCount===1 && !document.querySelector('#gea-model').disabled")
            assert question.input_value()=="Проверка первого диалога"
            send.click()
            page.wait_for_function("document.querySelector('.gea-chat-scroll').textContent.includes('Тест: Проверка первого диалога') && !document.querySelector('#gea-question').disabled")
            assert "Локальный замер: первый текст" not in log.inner_text()
            log.get_by_text("Подробнее об ответе",exact=True).click()
            assert "Локальный замер: первый текст" in log.inner_text()
            assert "симв." in log.inner_text()
            log.get_by_text("Подробнее об ответе",exact=True).click()
            # The mocked transport cannot establish model intelligence. The diagnostic
            # must report failed synthetic cases, not a misleading all-green result.
            page.get_by_text("Диагностика качества локальной модели",exact=True).click()
            quality = page.get_by_role("button",name="Проверить загруженную модель",exact=True)
            quality.click()
            page.wait_for_function("document.body.textContent.includes('0/9 · нужна проверка') && !document.querySelector('#gea-question').disabled")
            assert log.locator("article").count()==1
            assert not external,external
            page.get_by_text("Диагностика качества локальной модели",exact=True).click()

            question.fill("Уточнение")
            question.press("Enter")
            page.wait_for_function("document.querySelector('.gea-chat-scroll').textContent.includes('Тест: Проверка первого диалога | Уточнение') && !document.querySelector('#gea-question').disabled")
            assert log.locator("article").count()==2
            original=chats.input_value()
            page.get_by_role("checkbox",name="Сохранять историю чатов").check()
            page.get_by_role("button",name="Новый чат",exact=True).click()
            assert log.locator("article").count()==0
            question.fill("Независимый вопрос")
            send.click()
            page.wait_for_function("document.querySelector('.gea-chat-scroll').textContent.includes('Тест: Независимый вопрос') && !document.querySelector('#gea-question').disabled")
            assert "Проверка первого диалога" not in log.inner_text()
            chats.select_option(original)
            assert log.locator("article").count()==2
            page.locator("#gea-panel").get_by_text("Дополнительные инструменты",exact=True).click()
            page.get_by_role("button",name="Повторить последний вопрос",exact=True).click()
            assert question.input_value()=="Уточнение"
            # Explicit web search preview; no external request before confirmation.
            question.fill("PRIVATE_QUESTION")
            page.get_by_role("button",name="Интернет-поиск",exact=True).click()
            public=page.get_by_role("textbox",name="Публичный запрос",exact=True)
            # type=search may be exposed as searchbox, use the actual aria label.
            page.locator('[aria-label="Публичный запрос"]').fill("economic planning")
            page.get_by_role("button",name="Подготовить план",exact=True).click()
            assert page.get_by_role("button",name="Подтвердить и выполнить",exact=True).is_enabled()
            assert not external,external
            # Attachment picker is connected to the existing document reader.
            page.locator(".gea-chat-actions summary").click()
            with page.expect_file_chooser() as picker:
                page.get_by_role("button",name="Документ / фото",exact=True).click()
            assert not picker.value.is_multiple()
            page.reload(wait_until="domcontentloaded")
            page.locator("#gea-toggle").click()
            assert page.get_by_role("log",name="Сообщения диалога").locator("article").count()==2
            select_local(page)
            # A new browser context restored from persistent storage has no sessionStorage.
            restored=browser.new_context(viewport={"width":width,"height":844},storage_state=page.context.storage_state())
            restored_page=restored.new_page()
            mock_status(restored_page)
            restored_page.goto("http://localhost:8765/historical.html",wait_until="domcontentloaded")
            restored_page.locator("#gea-toggle").click()
            assert restored_page.get_by_role("checkbox",name="Сохранять историю чатов").is_checked()
            assert restored_page.get_by_role("log",name="Сообщения диалога").locator("article").count()==2
            assert restored_page.get_by_role("combobox",name="Выберите диалог").input_value()==original
            assert "Проверка первого диалога" in restored_page.get_by_role("log",name="Сообщения диалога").inner_text()
            restored_page.get_by_role("checkbox",name="Сохранять историю чатов").uncheck()
            restored_page.reload(wait_until="domcontentloaded")
            restored_page.locator("#gea-toggle").click()
            assert not restored_page.get_by_role("checkbox",name="Сохранять историю чатов").is_checked()
            assert restored_page.get_by_role("log",name="Сообщения диалога").locator("article").count()==0
            restored.close()
            # Automatic routing must preview the approved query and never send before consent.
            question = page.locator("#gea-question")
            question.fill("Найди в интернете историю науки")
            page.once("dialog", lambda dialog: dialog.dismiss())
            page.get_by_role("button",name="Отправить сообщение",exact=True).click()
            assert question.input_value()=="Найди в интернете историю науки"
            assert not external,external
            # A long transcript can be navigated with a visible return-to-latest control.
            page.locator("#gea-model").click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Модель загружена')")
            question.fill("Длинный учебный ответ " + "экономика " * 45)
            page.get_by_role("button",name="Отправить сообщение",exact=True).click()
            page.wait_for_function("document.querySelectorAll('.gea-chat-scroll article').length===3 && !document.querySelector('#gea-question').disabled")
            log = page.get_by_role("log",name="Сообщения диалога")
            assert log.evaluate("(e)=>e.scrollHeight>e.clientHeight+80")
            assert log.evaluate("(e)=>e.scrollWidth<=e.clientWidth+3"), (width,"long chat overflow")
            assert log.get_attribute("tabindex")=="0"
            log.evaluate("(e)=>{e.scrollTop=0;e.dispatchEvent(new Event('scroll'))}")
            jump=page.get_by_role("button",name="К последнему сообщению",exact=True)
            assert jump.is_visible()
            jump.click()
            assert log.evaluate("(e)=>e.scrollHeight-e.clientHeight-e.scrollTop<5")
            assert not jump.is_visible()
            # User-owned gateway: exact consent, no network on dismissal, safe results.
            gateway_requests=[]
            def gateway_route(route):
                gateway_requests.append(route.request.url)
                route.fulfill(status=200,content_type="application/json",
                              headers={"Access-Control-Allow-Origin":"*"},
                              body='{"results":[{"url":"https://science.org/history","title":"История науки","content":"Учебная справка"},{"url":"javascript:alert(1)","title":"invalid"}]}')
            page.route(lambda url: url.startswith("https://search.mydomain.org/search?"),gateway_route)
            page.get_by_text("Настроить веб-поиск через свой сервер",exact=True).click()
            page.get_by_role("textbox",name="HTTPS-адрес поискового сервера").fill("https://search.mydomain.org/search")
            page.get_by_role("button",name="Использовать веб-сервер",exact=True).click()
            question.fill("История науки")
            page.once("dialog",lambda dialog: dialog.dismiss())
            page.get_by_role("button",name="Отправить сообщение",exact=True).click()
            assert not gateway_requests,gateway_requests
            # Match the URL using a predicate: the literal ? in glob syntax is ambiguous.
            assert question.input_value()=="История науки"
            assert page.locator("#gea-question").is_enabled()
            page.once("dialog",lambda dialog: dialog.accept())
            page.get_by_role("button",name="Отправить сообщение",exact=True).click()
            page.wait_for_function("document.querySelectorAll('.gea-chat-scroll article').length===4 && !document.querySelector('#gea-question').disabled")
            assert "Найдены веб-страницы" in log.inner_text(), (page.locator("#gea-status").inner_text(), log.inner_text(), gateway_requests, errors)
            assert len(gateway_requests)==1,gateway_requests
            assert "format=json" in gateway_requests[0]
            assert "invalid" not in log.inner_text()
            assert log.locator("article").count()==4
            # Explicit page read, not automatic fetching of search hits.
            read_requests=[]
            def page_route(route):
                read_requests.append(route.request.url)
                route.fulfill(status=200,content_type="text/html; charset=utf-8",
                              headers={"Access-Control-Allow-Origin":"*"},
                              body="<script>hidden test 999</script><p>История науки: учебный материал для проверки содержания страницы, не проверенный научный факт.</p>")
            page.route("https://science.org/history",page_route)
            page.get_by_text("Прочитать выбранные веб-страницы",exact=True).click()
            page.get_by_role("checkbox",name="История науки",exact=True).check()
            page.once("dialog",lambda dialog: dialog.dismiss())
            page.get_by_role("button",name="Получить и проанализировать текст",exact=True).click()
            assert not read_requests,read_requests
            page.once("dialog",lambda dialog: dialog.accept())
            page.get_by_role("button",name="Получить и проанализировать текст",exact=True).click()
            page.wait_for_function("document.querySelectorAll('.gea-chat-scroll article').length===5 && !document.querySelector('#gea-question').disabled")
            assert read_requests==["https://science.org/history"],read_requests
            assert "Получены фрагменты выбранных страниц" in log.inner_text()
            assert "hidden test 999" not in log.text_content()
            # Multi-step search retains consent for every exact query and deduplicates results.
            question.fill("История науки")
            page.get_by_role("textbox",name="Дополнительные поисковые запросы").fill("История техники")
            page.once("dialog",lambda dialog: dialog.dismiss())
            page.get_by_role("button",name="Многоступенчатый веб-поиск",exact=True).click()
            assert len(gateway_requests)==1,gateway_requests
            page.once("dialog",lambda dialog: dialog.accept())
            page.get_by_role("button",name="Многоступенчатый веб-поиск",exact=True).click()
            page.wait_for_function("document.querySelectorAll('.gea-chat-scroll article').length===6 && !document.querySelector('#gea-question').disabled")
            assert "Многоступенчатый поиск завершён" in log.inner_text(), (page.locator("#gea-status").inner_text(), log.inner_text(), gateway_requests, errors)
            assert len(gateway_requests)==3,gateway_requests
            assert "1, 2" in log.text_content()
            # Memory is explicit and scoped to one thread. Task drafts never execute automatically.
            page.get_by_text("Память и контекст этого диалога",exact=True).click()
            memory=page.get_by_role("textbox",name="Заметки диалога")
            memory.fill("Память контрольного диалога")
            page.get_by_role("checkbox",name="Подбирать релевантные ранние сообщения").check()
            page.get_by_role("button",name="Сохранить настройки памяти",exact=True).click()
            question.fill("Объясни межотраслевой баланс")
            page.get_by_role("button",name="Проверить контекст следующего вопроса",exact=True).click()
            assert "заметки: включены" in page.locator("#gea-panel").inner_text()
            active_thread=chats.input_value()
            page.get_by_role("button",name="Новый чат",exact=True).click()
            assert memory.input_value()==""
            chats.select_option(active_thread)
            assert memory.input_value()=="Память контрольного диалога"
            question.fill("Подготовить исследование")
            page.locator("#gea-panel").get_by_text("Дополнительные инструменты",exact=True).click()
            page.get_by_role("button",name="Составить план задачи",exact=True).click()
            page.get_by_role("button",name="Подготовить шаг 2",exact=True).wait_for(state="visible")
            before=log.locator("article").count()
            page.get_by_role("button",name="Подготовить шаг 2",exact=True).click()
            assert question.input_value()=="Межотраслевой баланс статьи"
            assert log.locator("article").count()==before
            assert len(gateway_requests)==3 and not external
            page.get_by_role("button",name="Очистить заметки диалога",exact=True).click()
            assert memory.input_value()==""
            # Truncation must remain visible and must not enter future chat context.
            page.locator(".gea-chat-toolbar select").filter(has=page.locator("option[value='general']")).select_option("general")
            question.fill("Контроль обрыва ответа")
            send.click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Ответ неполный') && !document.querySelector('#gea-question').disabled")
            assert "Ответ требует уточнения или проверки" in log.locator("article").last.inner_text()
            assert "Ответ достиг лимита генерации" in log.locator("article").last.text_content()
            assert question.input_value()=="Контроль обрыва ответа"
            question.fill("Контроль нового сообщения")
            send.click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Готово') && !document.querySelector('#gea-question').disabled")
            last=log.locator("article").last.inner_text()
            assert "Контроль нового сообщения" in last and "Контроль обрыва ответа" not in last
            question.fill("Вычисли 2+2. Ответь только числом.")
            send.click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Ответ не соблюдает заданный формат') && !document.querySelector('#gea-question').disabled")
            assert "Модель не соблюла явно заданный формат ответа" in log.locator("article").last.text_content()
            assert question.input_value()=="Вычисли 2+2. Ответь только числом."
            assert len(gateway_requests)==3 and not external
            # A real-runtime-style stream failure must retry once locally.
            page.get_by_role("button",name="Новый чат",exact=True).click()
            page.evaluate("window.__aiGenerationMode='stream-reject'")
            question.fill("Проверка резервного ответа")
            send.click()
            page.wait_for_function("document.querySelector('.gea-chat-scroll').textContent.includes('Ответ после восстановления') && !document.querySelector('#gea-question').disabled")
            assert "Ответ после восстановления" in log.inner_text()
            assert not page.locator(".gea-model-startup").is_visible()
            # A lost device must not continue displaying ready or block recovery.
            page.evaluate("window.__aiGenerationMode='device'")
            question.fill("Проверка сбоя видеоустройства")
            send.click()
            page.wait_for_function("document.querySelector('#gea-model').textContent==='Перезапустить ИИ' && !document.querySelector('#gea-model').disabled")
            assert "Нужен перезапуск ИИ" in page.locator(".gea-model-startup").inner_text()
            assert "Видеоустройство не справилось" in log.inner_text()
            assert question.input_value()=="Проверка сбоя видеоустройства"
            page.evaluate("window.__aiGenerationMode='normal'")
            page.locator("#gea-model").click()
            page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Модель загружена')")
            assert question.input_value()=="Проверка сбоя видеоустройства"
            send.click()
            page.wait_for_function("document.querySelector('#gea-status').textContent==='Готово' && !document.querySelector('#gea-question').disabled")
            assert not page.locator(".gea-model-startup").is_visible()
            assert "Тест: Проверка резервного ответа | Проверка сбоя видеоустройства" in log.inner_text()
            assert not external,external
            assert not errors,errors
            print(f"Chat release browser regression passed: {width}",flush=True)
            page.close()
        # Server chat must work without WebGPU or any local model import.
        server_page = browser.new_page(viewport={"width":390,"height":844})
        mock_status(server_page)
        requests, imports, server_errors = [], [], []
        server_page.on("pageerror", lambda e: server_errors.append(str(e)))
        server_page.on("request", lambda r: imports.append(r.url) if "web-llm" in r.url else None)
        server_page.add_init_script("Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});")
        def serve_chat(route):
            headers={"Access-Control-Allow-Origin":"http://localhost:8765",
                     "Access-Control-Allow-Methods":"POST, OPTIONS",
                     "Access-Control-Allow-Headers":"Content-Type"}
            if route.request.method=="OPTIONS":
                route.fulfill(status=204,headers=headers)
                return
            requests.append(route.request.post_data_json)
            if len(requests)==2:
                route.fulfill(status=429,content_type="application/json",headers=headers,body='{"error":"daily_limit"}')
            elif len(requests)==4:
                route.fulfill(status=200,content_type="application/x-ndjson",headers=headers,
                              body='{"delta":"Частичный текст"}\n{"error":"model_unavailable"}\n')
            else:
                route.fulfill(status=200,content_type="application/x-ndjson",headers=headers,
                              body='{"delta":"Ответ "}\n{"delta":"сервера"}\n{"done":true,"finish_reason":"stop"}\n')
        server_page.route("https://ai.example.org/v1/chat",serve_chat)
        server_page.goto("http://localhost:8765/index.html",wait_until="domcontentloaded")
        server_page.locator("#gea-toggle").click()
        server_page.get_by_text("Серверный режим ИИ",exact=True).click()
        configured=server_page.locator('meta[name="economic-ai-server"]')
        if configured.count():
            assert server_page.get_by_role("checkbox",name="Использовать сервер для общего чата").is_checked()
            assert server_page.get_by_role("textbox",name="HTTPS-адрес сервера ИИ").input_value()==configured.get_attribute("content")
        server_page.get_by_role("textbox",name="HTTPS-адрес сервера ИИ").fill("https://ai.example.org/v1/chat")
        server_page.get_by_role("checkbox",name="Использовать сервер для общего чата").check()
        server_page.locator(".gea-chat-toolbar select").filter(has=server_page.locator("option[value='general']")).select_option("general")
        question=server_page.locator("#gea-question")
        send=server_page.get_by_role("button",name="Отправить сообщение",exact=True)
        question.fill("Первый серверный вопрос")
        server_page.once("dialog",lambda dialog: dialog.dismiss())
        send.click()
        server_page.wait_for_function("!document.querySelector('#gea-question').disabled")
        assert not requests and question.input_value()=="Первый серверный вопрос"
        dialogs=[]
        def accept_chat_dialog(dialog):
            dialogs.append(dialog.message)
            dialog.accept()
        server_page.on("dialog",accept_chat_dialog)
        send.click()
        server_page.wait_for_function("!document.querySelector('#gea-question').disabled")
        assert "Ответ сервера" in server_page.locator(".gea-chat-scroll").text_content(), (server_page.locator("#gea-status").inner_text(),dialogs,requests,server_errors)
        assert len(dialogs)==1 and server_page.locator("#gea-consent-general").is_checked()
        assert requests[0]["stream"] is True
        assert requests[0]["messages"]==[{"role":"user","content":"Первый серверный вопрос"}]
        question.fill("Второй серверный вопрос")
        send.click()
        server_page.wait_for_function("document.querySelector('#gea-status').textContent.includes('Дневной лимит облачного ИИ исчерпан') && !document.querySelector('#gea-question').disabled")
        fallback=server_page.locator("#gea-quota-search")
        assert fallback.is_visible()
        assert "economic-search.html?q=" in fallback.get_attribute("href")
        assert len(requests)==2 # No silent retry or local model download.
        assert not imports,imports
        assert len(dialogs)==1,dialogs
        assert requests[1]["messages"]==[{"role":"user","content":"Второй серверный вопрос"}]
        assert question.input_value()=="Второй серверный вопрос"
        history_opt=server_page.get_by_role("checkbox",name="Учитывать предыдущие сообщения этого диалога (до 3 пар)")
        assert not history_opt.is_checked()
        history_opt.check()
        question.fill("Третий серверный вопрос")
        send.click()
        server_page.wait_for_function("document.querySelector('#gea-status').textContent==='Готово' && !document.querySelector('#gea-question').disabled")
        assert len(dialogs)==2,dialogs
        assert server_page.locator("#gea-quota-search").count()==0
        assert requests[2]["messages"][0]["role"]=="system"
        assert requests[2]["messages"][1:]==[
            {"role":"user","content":"Первый серверный вопрос"},
            {"role":"assistant","content":"Ответ сервера"},
            {"role":"user","content":"Третий серверный вопрос"}]
        server_page.get_by_role("button",name="Новый чат",exact=True).click()
        assert not history_opt.is_checked()
        question.fill("Проверка прерывания потока")
        send.click()
        server_page.wait_for_function("document.querySelector('#gea-status').textContent==='Ответ требует проверки.' && !document.querySelector('#gea-question').disabled")
        assert len(dialogs)==2,dialogs
        assert "Частичный текст" in server_page.locator(".gea-chat-scroll").text_content()
        assert "Передача прервалась" in server_page.locator(".gea-chat-scroll").text_content()
        server_page.reload(wait_until="domcontentloaded")
        server_page.locator("#gea-toggle").click()
        server_page.get_by_text("Серверный режим ИИ",exact=True).click()
        address=server_page.get_by_role("textbox",name="HTTPS-адрес сервера ИИ")
        address.fill("https://ai.example.org/v1/chat")
        assert server_page.locator("#gea-consent-general").is_checked()
        assert not server_page.locator("#gea-consent-archive").is_checked()
        address.fill("https://other.example.org/v1/chat")
        assert not server_page.locator("#gea-consent-general").is_checked()
        address.fill("https://ai.example.org/v1/chat")
        assert server_page.locator("#gea-consent-general").is_checked()
        server_page.locator("#gea-consent-general").uncheck()
        assert not server_page.locator("#gea-consent-general").is_checked()
        assert server_page.evaluate("localStorage.getItem('economics-ai-chat-consent-v1')===null")
        assert not imports and not server_errors,(imports,server_errors)
        server_page.close()
        print("Server chat browser regression passed",flush=True)
        research=browser.new_page(viewport={"width":390,"height":844},accept_downloads=True)
        mock_status(research)
        research_errors, research_requests=[],[]
        research.on("pageerror",lambda e:research_errors.append(str(e)))
        research.on("dialog",lambda d:d.accept())
        def serve_evidence(route):
            headers={"Access-Control-Allow-Origin":"http://localhost:8765","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type"}
            if route.request.method=="OPTIONS":
                route.fulfill(status=204,headers=headers)
                return
            research_requests.append(route.request.post_data_json)
            if len(research_requests)==2:
                route.fulfill(status=429,content_type="application/json",headers=headers,body='{"error":"daily_limit"}')
                return
            body={"choices":[{"message":{"content":"Выпуск 100 млн руб. [knowledge-1]"},"finish_reason":"length"}]}
            route.fulfill(status=200,content_type="application/json",headers=headers,body=json.dumps(body))
        research.route("https://ai.example.org/v1/chat",serve_evidence)
        research.goto("http://localhost:8765/research-projects.html",wait_until="load")
        research.locator("#gea-toggle").click()
        research.get_by_text("Серверный режим ИИ",exact=True).click()
        research.get_by_role("textbox",name="HTTPS-адрес сервера ИИ").fill("https://ai.example.org/v1/chat")
        packet={"kind":"research-draft","fingerprint":"a"*64,"cards":[{"id":"knowledge-1","title":"Выпуск","description":"100 млн руб.","limit":"Сценарий","href":"scenario.html"}],"total":1,"eligible":1,"question":"Проверка выпуска"}
        research.evaluate("(p)=>document.dispatchEvent(new CustomEvent('economic-model-evidence',{detail:p,cancelable:true}))",packet)
        research.locator("#gea-model-send").click()
        research.wait_for_function("document.querySelector('#gea-model-audit')?.textContent.includes('Ответ неполный')")
        assert research.locator("#gea-model-audit").get_attribute("open") is not None
        with research.expect_download() as downloaded:
            research.locator("#gea-model-download").click()
        exported=Path(downloaded.value.path()).read_text()
        assert "Ответ неполный" in exported and "Требуется проверка" in exported and packet["fingerprint"] in exported and "[knowledge-1]" in exported
        assert len(research_requests)==1
        research.locator("#gea-model-send").click()
        research.wait_for_function("document.querySelector('#gea-model-output').textContent.includes('Дневной лимит облачного ИИ исчерпан') && !document.querySelector('#gea-question').disabled")
        assert len(research_requests)==2
        assert "Материалы сохранены" in research.locator("#gea-model-output").inner_text()
        assert research.locator("#gea-model-preview").is_visible()
        research.locator("#gea-model-local-summary").click()
        assert "100 млн руб." in research.locator("#gea-model-output").inner_text()
        assert len(research_requests)==2
        research.evaluate("document.dispatchEvent(new CustomEvent('economic-model-invalidate',{detail:{kind:'research-draft'}}))")
        assert not research.locator("#gea-model-evidence").is_visible()
        assert research.locator("#gea-model-download").count()==0
        research.locator("#gea-model-send").evaluate("(el)=>el.click()")
        assert len(research_requests)==2
        assert not research_errors,research_errors
        research.close()
        print("Scientific draft audit, export and invalidation browser regression passed",flush=True)
        planner=browser.new_page(viewport={"width":390,"height":844})
        mock_status(planner)
        planning_errors,planning_external=[],[]
        planner.on("pageerror",lambda e:planning_errors.append(str(e)))
        planner.on("request",lambda r:planning_external.append(r.url) if r.method=="POST" or "web-llm" in r.url else None)
        planner.goto("http://localhost:8765/index.html",wait_until="load")
        planner.locator("#gea-toggle").click()
        request="Составь сценарий развития России на 5 лет с ростом ВВП 4%"
        planner.locator("#gea-question").fill(request)
        planner.get_by_role("button",name="Отправить сообщение",exact=True).click()
        planner.wait_for_function("document.querySelector('#gea-status').textContent==='Сценарии рассчитаны.'",timeout=60000)
        log=planner.get_by_role("log",name="Сообщения диалога")
        assert "Целевой: рост 4%" in log.inner_text()
        assert "инвестиционный разрыв" in log.inner_text()
        assert "Не прогноз." in log.inner_text()
        assert "Отраслевой стресс-тест (баланс 2021 г.)" in log.inner_text()
        assert "Стресс-тест федерального бюджета (база" in log.inner_text()
        assert "результаты не суммируются" in log.inner_text()
        assert "Продуктовые мощности" in log.inner_text()
        assert "Территориальный расчёт" in log.inner_text()
        assert "Предприятия:" in log.inner_text()
        assert "Сводка ограничений" in log.inner_text()
        assert "При прежних макроресурсах" in log.inner_text()
        assert "не снимают отраслевые" in log.inner_text()
        log.get_by_role("button",name="Объяснить сценарий с ИИ",exact=True).click()
        assert "Подготовлено к передаче: 5 из 5" in planner.locator("#gea-model-preview").inner_text()
        assert "Исходная цель и макроэкономика" in planner.locator("#gea-model-preview").inner_text()
        assert "Условные макроальтернативы" in planner.locator("#gea-model-preview").inner_text()
        assert not planning_external,planning_external
        planner.locator("#gea-model-discard").click()
        assert not planner.locator("#gea-model-evidence").is_visible()
        log.get_by_text("Исследовательские задачи",exact=False).click()
        assert log.get_by_role("button",name="Найти материалы: Предприятия и поставки",exact=True).is_visible()
        assert log.get_by_role("button",name="Выполнить все исследования по архиву",exact=True).is_enabled()
        log.get_by_role("button",name="Выполнить все исследования по архиву",exact=True).click()
        planner.wait_for_function("document.querySelector('#gea-status').textContent==='Исследование по архиву завершено.'",timeout=60000)
        batch=planner.locator("#gea-development-research-results")
        assert "Поиск завершён." in batch.inner_text()
        assert "Предприятия и поставки" in batch.inner_text()
        assert "Отпечаток архива:" in batch.inner_text()
        assert "Уникальных источников:" in batch.inner_text()
        assert "Допущено в расчёты: 0" in batch.inner_text()
        with planner.expect_download() as register_download:
            batch.get_by_role("button",name="Скачать реестр материалов",exact=True).click()
        register=json.loads(Path(register_download.value.path()).read_text())
        assert register["kind"]=="scenario_research_register" and register["planningEligibleCount"]==0
        assert register["uniqueSources"]==len({r["href"] for r in register["sources"]})
        assert not planning_external,planning_external
        link=log.get_by_role("link",name="Открыть полный расчёт",exact=True)
        assert link.is_visible()
        planner.locator("#gea-question").fill("А с ростом ВВП 5%?")
        planner.get_by_role("button",name="Отправить сообщение",exact=True).click()
        planner.wait_for_function("document.querySelector('#gea-status').textContent==='Сценарии рассчитаны.'",timeout=60000)
        assert "Целевой: рост 5%" in log.inner_text()
        assert log.get_by_role("link",name="Открыть полный расчёт",exact=True).count()==2
        log.get_by_role("link",name="Открыть полный расчёт",exact=True).last.click()
        planner.wait_for_url("**/scenario.html?dev-plan=**")
        planner.wait_for_function("!document.querySelector('#dev-plan-download').disabled",timeout=60000)
        assert "на 5 лет с ростом ВВП 5%" in planner.locator("#dev-plan-question").input_value()
        assert not planning_errors and not planning_external,(planning_errors,planning_external)
        planner.close()
        print("Direct macro scenario preview and full calculation navigation passed",flush=True)
        browser.close()

if __name__=="__main__":
    main()
