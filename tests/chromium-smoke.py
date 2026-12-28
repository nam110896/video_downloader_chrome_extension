"""Actual Chromium MV3 smoke test, no external media or network.
Preseed synthetic observed records only to exercise the popup.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import json

ROOT=Path(__file__).resolve().parents[1]/"extension"
with TemporaryDirectory() as profile, sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(profile, executable_path="/usr/bin/chromium", headless=True,
        args=["--no-sandbox","--disable-dev-shm-usage",f"--disable-extensions-except={ROOT}",
              f"--load-extension={ROOT}","--disable-background-networking","--no-first-run"])
    errors=[]
    # Serve only a synthetic local-in-browser page. No external request gets a media file.
    def route(r):
        if r.request.url == "https://fixture.example.org/demo":
            r.fulfill(status=200,content_type="text/html",body="<html><title>Media fixture</title><body><video controls></video><h1>Media fixture</h1></body></html>")
        elif r.request.url.startswith(("http:","https:")):
            r.abort()
        else:
            r.continue_()
    ctx.route("**/*",route)
    page=ctx.new_page()
    page.goto("https://fixture.example.org/demo")
    worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=10000)
    eid=worker.url.split("/")[2]
    tab=worker.evaluate("async()=> (await chrome.tabs.query({url:'https://fixture.example.org/demo'}))[0].id")
    popup=ctx.new_page()
    popup.on("pageerror",lambda e: errors.append(str(e)))
    popup.goto(f"chrome-extension://{eid}/index.html#{tab}")
    popup.get_by_role("heading",name="Media fixture").wait_for(timeout=10000)
    popup.wait_for_timeout(400)
    rows=[
        dict(id="fixture-low",type="mp4",url="https://fixture.example.org/low.mp4",domain="fixture.example.org",frame=0,player={"width":854,"height":480,"duration":25,"area":100}),
        dict(id="fixture-high",type="mp4",url="https://fixture.example.org/high.mp4",domain="fixture.example.org",frame=0,player={"width":1920,"height":1080,"duration":25,"area":100}),
        dict(id="fixture-audio",type="m4a",url="https://fixture.example.org/sound.m4a",domain="fixture.example.org",frame=0),
        dict(id="fixture-hls",type="hls",url="https://fixture.example.org/master.m3u8",domain="fixture.example.org",frame=0,analysis={
            "variants":[
                {"id":"0","width":854,"height":480,"video":"H.264","bandwidth":1000000,"audio":"separate","label":"480p","playlistUrl":"https://fixture.example.org/480.m3u8"},
                {"id":"1","width":1280,"height":720,"video":"H.264","bandwidth":2200000,"audio":"separate","label":"720p","playlistUrl":"https://fixture.example.org/720.m3u8"},
            ],"tracks":[],"audios":[],"subtitles":[],"kind":"Master HLS","blocked":"",
        }),
    ]
    worker.evaluate("""async ([tab,items]) => chrome.storage.session.set({["tab"+tab]:{items,frames:{},segments:[],time:Date.now()}})""",[tab,rows])
    popup.get_by_text("1080p · MP4",exact=True).wait_for(timeout=10000)
    popup.get_by_text("Âm thanh (1)",exact=True).wait_for(timeout=10000)
    # Expand the other sources to see the HLS representations.
    more=popup.locator("details.more").filter(has_text="Nguồn khác")
    if more.count() and not more.first.evaluate("e=>e.open"): more.first.locator("summary").click()
    popup.get_by_text("Cao nhất công bố: 720p",exact=True).wait_for(timeout=10000)
    assert popup.locator(".quality-table .selected-quality").inner_text().startswith("1280 × 720")
    assert popup.get_by_role("button",name="Sao chép playlist đã chọn").count()==1
    assert popup.get_by_role("button",name="Ghép tệp").count()==0
    assert not errors,errors
    popup.screenshot(path=str(ROOT.parent/"popup-smoke.png"),full_page=True)
    # A blocked-provider page is fulfilled with a harmless synthetic document;
    # the popup must not scan sources or expose download controls for this tab.
    def fake_provider(r): r.fulfill(status=200,content_type="text/html",body="<title>Restricted playback fixture</title><video></video>")
    ctx.route("https://www.youtube.com/watch?v=synthetic_fixture",fake_provider)
    excluded=ctx.new_page();excluded.goto("https://www.youtube.com/watch?v=synthetic_fixture")
    excluded_id=worker.evaluate("async()=> (await chrome.tabs.query({url:'https://www.youtube.com/watch?v=synthetic_fixture'}))[0].id")
    restricted=ctx.new_page()
    restricted.on("pageerror",lambda e: errors.append(str(e)))
    restricted.goto(f"chrome-extension://{eid}/index.html#{excluded_id}")
    restricted.get_by_text("Restricted playback fixture",exact=True).wait_for(timeout=10000)
    assert restricted.get_by_text("Chỉ hiển thị thông tin trình phát đang xem.",exact=False).count()
    assert restricted.get_by_role("button",name="Tải tệp này").count()==0
    assert restricted.get_by_role("button",name="Ghi màn hình").is_hidden()
    assert not errors,errors
    print("Real Chromium popup: direct quality, HLS table, audio section, restricted page metadata and no page errors OK")
    ctx.close()
