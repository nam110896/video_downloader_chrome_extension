// Real Chromium: suggestions on made-up pages. Social host names are mapped to
// this machine, so no real social site is contacted.
const { workerOf } = require("./worker.cjs");
const { chromium } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  https = require("https"),
  assert = require("node:assert/strict"),
  { execFileSync } = require("child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vsd-discover-")),
  ext = dir + "/ext";
fs.cpSync(path.resolve(__dirname, "../extension"), ext, { recursive: true });
function patch(name, from, to) {
  const s = fs.readFileSync(ext + "/" + name, "utf8");
  assert(s.includes(from), name);
  fs.writeFileSync(ext + "/" + name, s.replace(from, to));
}
// Isolated test copy only: allow the loopback fixture and let the test see the button.
patch("worker.js", "!publicIP(d.ip)", "d.ip!=='127.0.0.1'");
patch("discover.js", 'mode: "closed"', 'mode: "open"');
execFileSync(
  "openssl",
  [
    ..."req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=fixture".split(" "),
    "-keyout",
    dir + "/key.pem",
    "-out",
    dir + "/cert.pem",
  ],
  { stdio: "ignore" },
);
// Open codecs, because Chromium builds without H.264 run this test too.
execFileSync("ffmpeg", [
  ..."-loglevel error -f lavfi -i testsrc2=s=640x360:r=10:d=20 -f lavfi -i anullsrc=d=20 -c:v libvpx -deadline realtime -cpu-used 8 -b:v 300k -c:a libopus".split(
    " ",
  ),
  dir + "/movie.webm",
]);
const movie = fs.readFileSync(dir + "/movie.webm");
const log = [];
const page = (body, title = "Trang mẫu") =>
  `<!doctype html><meta charset=utf-8><title>${title}</title><style>body{margin:0}video{width:640px;height:360px;display:block;background:#000}</style>
<script>
async function mse(v, list){ const m=new MediaSource(); v.src=URL.createObjectURL(m); await new Promise(r=>m.onsourceopen=r); await fetch(list);
 const b=m.addSourceBuffer('video/webm; codecs="vp8,opus"'); b.appendBuffer(await (await fetch("/movie.bin")).arrayBuffer()); await new Promise(r=>b.onupdateend=r); if (m.readyState === "open") m.endOfStream(); }
</script>${body}`;
const pages = {
  "/single": () =>
    page(
      '<div style="height:40px"></div><div><video muted src="/movie.webm?single"></video></div>',
    ),
  "/late": () => page("<div id=box></div>"),
  "/corner": () =>
    page(
      '<div style="position:relative;width:640px"><video muted src="/movie.webm?corner"></video><button id=own style="position:absolute;top:5px;right:5px;width:170px;height:40px">Menu</button></div>',
    ),
  "/small": () =>
    page(
      '<video muted style="width:150px;height:90px" src="/movie.webm?small"></video>',
    ),
  "/hls": () =>
    page(
      '<h1>Phim HLS</h1><video muted></video><script>mse(document.querySelector("video"),"/film/master.m3u8")</script>',
      "Phim HLS",
    ),
  "/own": () =>
    page(
      '<video muted></video><script>mse(document.querySelector("video"),"/film/videoplayback")</script>',
    ),
  "/dash": () =>
    page(
      '<video muted></video><script>mse(document.querySelector("video"),"/film/a.mpd")</script>',
    ),
  "/locked": () =>
    page(
      '<video muted></video><script>mse(document.querySelector("video"),"/film/locked.m3u8")</script>',
    ),
  "/keys": () =>
    page(`<video muted></video><script>(async()=>{const v=document.querySelector("video");const a=await navigator.requestMediaKeySystemAccess("org.w3.clearkey",[{initDataTypes:["webm"],videoCapabilities:[{contentType:'video/webm; codecs="vp8"'}]}]);
    await v.setMediaKeys(await a.createMediaKeys()); mse(v,"/film/master.m3u8")})()</script>`),
  "/outer": () =>
    page(
      '<div style="height:30px"></div><iframe width=700 height=400 allow="autoplay" src="https://player.example.org:PORT/single"></iframe>',
    ),
  // Cards are added while the user scrolls, and far ones are taken away.
  "/feed": () =>
    page(
      `<div id=feed role=feed></div><script>
    let n=0; const feed=document.getElementById("feed");
    function card(){ const i=++n, a=document.createElement("div"); a.setAttribute("role","article"); a.id="card"+i;
      a.innerHTML='<div data-ad-preview="message">Bài số '+i+'</div><div><video muted src="/movie.webm?card='+i+'"></video></div><p>Thích · Bình luận</p>';
      feed.append(a); while(feed.children.length>14) { const h=feed.firstChild.offsetHeight; feed.firstChild.remove(); scrollBy(0,-h);} }
    for(let i=0;i<6;i++)card();
    addEventListener("scroll",()=>{ if(scrollY+innerHeight>document.body.scrollHeight-900) for(let i=0;i<3;i++)card(); });
  </script>`,
      "(3) Facebook",
    ),
  "/tweets": () =>
    page(
      ["1870001112223334444", "1870009998887776666"]
        .map(
          (id) =>
            `<article><div data-testid=tweetText>Tin ${id.slice(-4)}</div><div><video muted poster="/thumb/${id}/img.jpg" data-l="/ext/${id}/pl/a.m3u8"></video></div></article>`,
        )
        .join("") +
        '<script>document.querySelectorAll("video").forEach(v=>mse(v,v.dataset.l))</script>',
    ),
};
const master = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="en",DEFAULT=YES,URI="en.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Tiếng Việt",LANGUAGE="vi",URI="vi.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Tiếng Việt",LANGUAGE="vi",URI="sub.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,FRAME-RATE=60,CODECS="avc1.640028,mp4a.40.2",AUDIO="a",SUBTITLES="s"
1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS="avc1.640028,mp4a.40.2",AUDIO="a",SUBTITLES="s"
720.m3u8
`;
const server = https.createServer(
  {
    key: fs.readFileSync(dir + "/key.pem"),
    cert: fs.readFileSync(dir + "/cert.pem"),
  },
  (req, res) => {
    const u = new URL(req.url, "https://x");
    log.push(req.headers.host.split(":")[0] + req.url);
    res.setHeader("Access-Control-Allow-Origin", "*");
    const send = (type, body) => {
      res.setHeader("Content-Type", type);
      res.end(body);
    };
    if (pages[u.pathname])
      return send(
        "text/html;charset=utf-8",
        pages[u.pathname]().replace("PORT", server.address().port),
      );
    if (u.pathname.endsWith("locked.m3u8"))
      return send(
        "application/vnd.apple.mpegurl",
        '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://k"\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST',
      );
    if (u.pathname.endsWith(".m3u8"))
      return send("application/vnd.apple.mpegurl", master);
    if (u.pathname.endsWith(".mpd"))
      return send(
        "application/dash+xml",
        '<MPD><Period><AdaptationSet contentType="video"><SegmentTemplate initialization="i.mp4" media="$Number$.m4s" duration="1"/><Representation id="7" width="1280" height="720"/></AdaptationSet></Period></MPD>',
      );
    if (u.pathname.endsWith("/videoplayback"))
      return send("application/vnd.yt-ump", "x");
    if (u.pathname === "/movie.bin")
      return send("application/octet-stream", movie);
    if (u.pathname !== "/movie.webm")
      return ((res.statusCode = 404), send("text/plain", "no"));
    const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const from = r ? +r[1] : 0,
      to = r && r[2] ? Math.min(+r[2], movie.length - 1) : movie.length - 1;
    res.writeHead(r ? 206 : 200, {
      "Content-Type": "video/webm",
      "Accept-Ranges": "bytes",
      "Content-Length": to - from + 1,
      ...(r ? { "Content-Range": `bytes ${from}-${to}/${movie.length}` } : {}),
    });
    // The file that the user saves arrives slowly, so it can be cancelled.
    if (!r && u.search === "?single")
      return void res.write(movie.subarray(0, 60000));
    res.end(movie.subarray(from, to + 1));
  },
);
const done = [];
const ok = (name) => done.push(name);
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const ctx = await chromium.launchPersistentContext(dir + "/profile", {
    channel: "chromium",
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    ignoreHTTPSErrors: true,
    acceptDownloads: true,
    downloadsPath: dir + "/out",
    viewport: { width: 1000, height: 760 },
    env: { ...process.env, LC_ALL: "C.UTF-8" },
    args: [
      "--no-sandbox",
      "--no-proxy-server",
      "--ignore-certificate-errors",
      "--autoplay-policy=no-user-gesture-required",
      "--host-resolver-rules=MAP * 127.0.0.1",
      "--disable-extensions-except=" + ext,
      "--load-extension=" + ext,
    ],
  });
  try {
    const sw = await workerOf(ctx);
    // The worker needs a moment before it has registered the page script.
    const ready = () =>
      sw
        .evaluate(
          async () =>
            (await chrome.scripting.getRegisteredContentScripts()).length,
        )
        .catch(() => 0);
    for (let i = 0; i < 80 && !(await ready()); i++)
      await new Promise((r) => setTimeout(r, 100));
    const errors = [];
    const open = async (route, host = "site.example.org") => {
      const p = await ctx.newPage();
      p.on("pageerror", (e) => errors.push(route + " " + e.message));
      p.on(
        "console",
        (m) =>
          m.type() === "error" &&
          !/404|favicon/.test(m.text()) &&
          errors.push(route + " " + m.text()),
      );
      await p.goto("https://" + host + ":" + port + route);
      p.tab = await sw.evaluate(
        async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id,
        p.url(),
      );
      return p;
    };
    const box = "vsd-suggestions div:not([hidden])";
    const none = async (p, ms = 1500) => {
      await p.waitForTimeout(ms);
      assert.equal(await p.locator(box).count(), 0);
    };
    const inside = async (p, video) =>
      p.evaluate(
        ([sel]) => {
          const v = document.querySelector(sel).getBoundingClientRect();
          return [
            ...document
              .querySelector("vsd-suggestions")
              .shadowRoot.querySelectorAll("div:not([hidden])"),
          ].filter((b) => {
            const r = b.getBoundingClientRect();
            return (
              r.left >= v.left &&
              r.right <= v.right &&
              r.top >= v.top &&
              r.bottom <= v.top + v.height / 2
            );
          }).length;
        },
        [video],
      );
    // Press the button and return the selector that opens.
    const press = async (p, button = p.locator(box + " .get").first()) => {
      await p.bringToFront();
      const next = ctx.waitForEvent("page", { timeout: 6000 });
      await button.click();
      const ui = await next;
      ui.on("pageerror", (e) => errors.push("popup " + e.message));
      await ui.waitForFunction(
        () => document.querySelector("article"),
        {},
        { timeout: 8000 },
      );
      return ui;
    };
    const badge = (p) =>
      sw.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), p.tab);

    // One HTML5 video: button near it, badge, selector, cancel.
    let p = await open("/single");
    await p.locator(box).waitFor({ timeout: 8000 });
    assert.equal(await inside(p, "video"), 1);
    assert.equal(await badge(p), "1");
    assert.equal(
      log.filter((x) => /site.*single$/.test(x) && x.includes("movie"))
        .length <= 3,
      true,
    );
    assert.equal(
      (await sw.evaluate(() => chrome.downloads.search({}))).length,
      0,
    );
    // A page cannot press it, and the layout is unchanged.
    const before = ctx.pages().length;
    await p.evaluate(() =>
      document
        .querySelector("vsd-suggestions")
        .shadowRoot.querySelector(".get")
        .click(),
    );
    await p.waitForTimeout(400);
    assert.equal(ctx.pages().length, before);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollHeight),
      760,
    );
    // The real popup opens. Playwright cannot drive it, so the rest of the test
    // uses the window that older Chrome versions get.
    await p.bringToFront();
    await p.locator(box + " .get").click();
    const popups = () =>
      sw.evaluate(
        async () =>
          (await chrome.runtime.getContexts({ contextTypes: ["POPUP"] }))
            .length,
      );
    for (let i = 0; i < 30 && !(await popups()); i++)
      await p.waitForTimeout(100);
    assert.equal(await popups(), 1);
    await sw.evaluate(() => {
      chrome.action.openPopup = async () => {
        throw Error("not available");
      };
    });
    let ui = await press(p);
    assert.match(await ui.locator("article").first().innerText(), /Tải được/);
    await ui.getByText("Tải WEBM", { exact: true }).click();
    await ui.getByText("Hủy tải", { exact: true }).click({ timeout: 8000 });
    await ui.getByText(/^Đã hủy/).waitFor({ timeout: 8000 });
    await ui.close().catch(() => {});
    ok("single video, badge, popup, selector, cancel");
    // Full screen, resize, close.
    await p.bringToFront();
    await p.evaluate(() =>
      document
        .querySelector("video")
        .addEventListener("dblclick", (e) => e.target.requestFullscreen()),
    );
    await p.locator("video").dblclick({ position: { x: 300, y: 250 } });
    await p.waitForFunction(
      (s) =>
        document.fullscreenElement &&
        !document
          .querySelector("vsd-suggestions")
          ?.shadowRoot.querySelector("div:not([hidden])"),
      box,
      { timeout: 5000 },
    );
    await p.evaluate(() => document.exitFullscreen());
    await p.locator(box).waitFor({ timeout: 5000 });
    await p.evaluate(
      () => (document.querySelector("video").style.marginLeft = "200px"),
    );
    await p.setViewportSize({ width: 960, height: 700 });
    await p.waitForTimeout(500);
    assert.equal(await inside(p, "video"), 1);
    await p.locator(box).hover();
    await p.locator(box + " .close").click();
    await none(p, 600);
    await p.close();
    ok("full screen, layout change, closing");

    // Videos that come later, leave, or are too small.
    p = await open("/late");
    await p.waitForTimeout(400);
    await p.evaluate(
      () =>
        (document.getElementById("box").innerHTML =
          '<div><video muted src="/movie.webm?late"></video></div>'),
    );
    await p.locator(box).waitFor({ timeout: 8000 });
    await p.evaluate(() => document.getElementById("box").replaceChildren());
    await p.waitForFunction(
      () => !document.querySelector("vsd-suggestions"),
      {},
      { timeout: 3000 },
    );
    await p.close();
    p = await open("/small");
    await none(p);
    await p.close();
    p = await open("/corner");
    await p.locator(box).waitFor({ timeout: 8000 });
    assert((await p.locator(box).boundingBox()).x < 100);
    await p.locator("#own").click({ timeout: 2000 });
    await p.close();
    ok("late, removed and small videos, page controls stay free");

    // Facebook-like feed with endless scrolling.
    p = await open("/feed", "www.facebook.com");
    await p.locator(box).first().waitFor({ timeout: 8000 });
    for (let i = 0; i < 25; i++) {
      await p.mouse.wheel(0, 700);
      await p.waitForTimeout(60);
    }
    await p.waitForTimeout(900);
    const feed = await p.evaluate(() => {
      const boxes = [
        ...document
          .querySelector("vsd-suggestions")
          .shadowRoot.querySelectorAll("div:not([hidden])"),
      ].map((b) => b.getBoundingClientRect());
      const videos = [...document.querySelectorAll("video")].map((v) => [
        v.closest("[role=article]").id,
        v.getBoundingClientRect(),
      ]);
      const owner = (b) =>
        videos
          .filter(
            ([, v]) =>
              b.left >= v.left &&
              b.right <= v.right &&
              b.top >= v.top &&
              b.bottom <= v.bottom,
          )
          .map(([id]) => id);
      return {
        owners: boxes.map(owner),
        cards: videos.length,
        last: videos.at(-1)[0],
      };
    });
    assert(Number(feed.last.slice(4)) > 14, JSON.stringify(feed));
    assert(
      feed.owners.length >= 1 &&
        feed.owners.length <= 4 &&
        feed.owners.every((o) => o.length === 1),
      JSON.stringify(feed),
    );
    assert.equal(new Set(feed.owners.flat()).size, feed.owners.length);
    const seen = await sw.evaluate(
      async (id) =>
        (await diagnostic({ action: "diagnose", tab: id })).discovery,
      p.tab,
    );
    assert.equal(seen.adapter, "facebook");
    assert.equal(seen.found, feed.cards);
    assert(seen.visible >= 1 && seen.states.includes("AVAILABLE"));
    assert(!/example|http|Bài số/.test(JSON.stringify(seen)));
    ui = await press(p);
    const name = await ui.locator("article strong").first().innerText();
    assert.equal(name, "Bài số " + feed.owners[0][0].slice(4));
    await ui.locator("#diagnostics").click();
    await ui.locator("#technical > summary").click();
    assert.match(
      await ui.locator("#metrics").innerText(),
      /www\.facebook\.com[\s\S]*Đang bật[\s\S]*facebook/,
    );
    assert(!(await ui.evaluate(() => reportText())).includes("facebook.com"));
    await ui.close().catch(() => {});
    await p.close();
    ok("feed: right card, no duplicates, removed cards, dashboard");

    // Two posts with streams: the id of the post decides.
    p = await open("/tweets", "x.com");
    await p.locator(box).first().waitFor({ timeout: 8000 });
    await p.waitForFunction(
      () =>
        document
          .querySelector("vsd-suggestions")
          ?.shadowRoot.querySelectorAll("div:not([hidden])").length === 2,
      {},
      { timeout: 5000 },
    );
    ui = await press(p, p.locator(box + " .get").last());
    const post = await ui.locator("article strong").first().innerText();
    const source = await ui.evaluate(
      () => items.find((x) => x.id === focused).url,
    );
    assert(
      source.includes(
        post === "Tin 4444" ? "1870001112223334444" : "1870009998887776666",
      ),
      post + source,
    );
    await ui.close().catch(() => {});
    await p.close();
    ok("streams of two posts are not mixed up");

    // HLS with separate audio. The playlist is read only after the click.
    await sw.evaluate(() =>
      chrome.storage.local.set({
        preferQuality: "720",
        preferAudio: "vi",
        preferSubs: "vi",
      }),
    );
    const reads = () =>
      log.filter((x) => x.endsWith("/film/master.m3u8")).length;
    const start = reads();
    p = await open("/hls");
    await p.locator(box).waitFor({ timeout: 8000 });
    await p.waitForTimeout(500);
    assert.equal(reads(), start + 1);
    ui = await press(p);
    await ui.getByLabel("Chất lượng video").waitFor({ timeout: 8000 });
    assert.equal(reads(), start + 2);
    const text = await ui.locator("article").first().innerText();
    assert.match(text, /Hình và tiếng riêng, sẽ tự ghép/);
    const labels = await ui
      .getByLabel("Chất lượng video")
      .locator("option")
      .allInnerTexts();
    assert(
      labels.length === 3 &&
        /1080p60/.test(labels[1]) &&
        /720p/.test(labels[2]),
      labels.join(),
    );
    assert.match(
      await ui
        .getByLabel("Chất lượng video")
        .locator("option:checked")
        .innerText(),
      /720p/,
    );
    assert.match(
      await ui.getByLabel("Track tiếng").locator("option:checked").innerText(),
      /Tiếng Việt/,
    );
    await ui.getByText("Phụ đề (1)").click();
    assert(await ui.locator(".subs input").first().isChecked());
    await ui.close().catch(() => {});
    await p.close();
    p = await open("/dash");
    await p.locator(box).waitFor({ timeout: 8000 });
    ui = await press(p);
    await ui.getByLabel("Chất lượng video").waitFor({ timeout: 8000 });
    await ui.close().catch(() => {});
    await p.close();
    ok("HLS and DASH qualities, audio, subtitles, wishes");

    // Protected media.
    p = await open("/keys");
    await none(p);
    await p.close();
    p = await open("/locked");
    await p.locator(box).waitFor({ timeout: 8000 });
    ui = await press(p);
    await ui
      .getByText(/ERR_DRM_PROTECTED/)
      .first()
      .waitFor({ timeout: 8000 });
    assert(await ui.getByText("Tải MP4", { exact: true }).isDisabled());
    await p.bringToFront();
    await none(p, 800);
    await ui.close().catch(() => {});
    await p.close();
    for (const host of ["www.youtube.com", "www.netflix.com"]) {
      p = await open("/hls", host);
      // YouTube works as any other site: an icon on the page and the popup.
      if (host === "www.youtube.com")
        await p.locator(box).waitFor({ timeout: 8000 });
      else await none(p, 1200);
      const list = await ctx.newPage();
      await list.goto(sw.url().replace("worker.js", "index.html#" + p.tab));
      await list.waitForFunction(() => document.querySelector("article"));
      assert.equal(
        await list.getByText("Tải MP4", { exact: true }).count(),
        host === "www.youtube.com" ? 1 : 0,
      );
      await list.close();
      await p.close();
    }
    // A page that plays only the site's own format: the popup says why there is
    // no source, instead of asking to wait and scan again.
    p = await open("/own", "www.youtube.com");
    await none(p, 800);
    const empty = await ctx.newPage();
    await empty.goto(sw.url().replace("worker.js", "index.html#" + p.tab));
    await empty.getByText("Trang không đưa ra link tải").waitFor();
    if (process.env.SHOTS) {
      await empty.setViewportSize({ width: 420, height: 420 });
      await empty.screenshot({ path: process.env.SHOTS + "/own.png" });
    }
    assert.equal(await empty.locator("article").count(), 0);
    await empty.close();
    await p.close();
    ok("protected players, YouTube and the official-only service");

    // A video in a frame of another site.
    p = await open("/outer");
    const frame = p.frameLocator("iframe");
    await frame.locator(box).waitFor({ timeout: 8000 });
    assert.equal(await p.locator("html > vsd-suggestions").count(), 0);
    ok("video in a frame");
    // Settings act at once on open pages.
    const set = (o) => sw.evaluate((o) => chrome.storage.local.set(o), o);
    const gone = () =>
      frame.locator(box).waitFor({ state: "detached", timeout: 4000 });
    const back = () => frame.locator(box).waitFor({ timeout: 4000 });
    for (const [off, on] of [
      [{ floating: false }, { floating: true }],
      [{ block: "example.org" }, { block: "" }],
      [{ smart: false }, { smart: true }],
      [{ minDuration: 60 }, { minDuration: 5 }],
    ]) {
      await set(off);
      await gone();
      await set(on);
      await back();
    }
    assert.equal(await badge(p), "1");
    await set({ badge: false });
    await p.waitForTimeout(300);
    assert.equal(await badge(p), "");
    // While the tab is recorded, the button is not in the picture.
    await sw.evaluate(
      (id) => chrome.storage.session.set({ recordTarget: { id } }),
      p.tab,
    );
    await gone();
    await sw.evaluate(() => chrome.storage.session.remove("recordTarget"));
    await back();
    await set({ smart: false });
    await p.waitForTimeout(300);
    const quiet = await open("/single");
    await none(quiet, 1000);
    assert.equal(
      (await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
        .length,
      0,
    );
    ok("settings, badge, recording and switching off");
    assert.deepEqual(errors, []);
    console.log("Discovery:\n- " + done.join("\n- "));
  } finally {
    await ctx.close();
  }
})()
  .catch((e) => {
    console.log("done:", done);
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
