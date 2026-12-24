const { chromium } = require("playwright"),
  fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
(async () => {
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "vsd-")),
    ext = dir + "/ext";
  fs.cpSync(path.resolve(__dirname, "../extension"), ext, { recursive: true });
  // Isolated test copy only. Permit the loopback fixture and suppress the OS save dialog.
  function patch(file, re, replace) {
    const p = ext + "/" + file,
      s = fs.readFileSync(p, "utf8");
    assert(re.test(s));
    fs.writeFileSync(p, s.replace(re, replace));
  }
  patch(
    "worker.js",
    /!publicIP\(d.ip\)/,
    "(!publicIP(d.ip)&&d.ip!=='127.0.0.1')",
  );
  patch(
    "worker.js",
    /u.hostname.endsWith\("\.local"\) \|\|[\s\S]*?test\(u.hostname\)/,
    'u.hostname.endsWith(".local")',
  );
  patch("downloads.js", /saveAs:\s*isSub\(x\) && !m\.batch/, "saveAs:false");
  const mp4 = require("child_process").execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=s=64x64:d=1",
    "-movflags",
    "frag_keyframe+empty_moov",
    "-f",
    "mp4",
    "-",
  ]);
  const webmPath = path.join(dir, "demo.webm");
  require("child_process").execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=s=320x180:r=1:d=125",
    "-c:v",
    "libvpx",
    "-threads",
    "1",
    webmPath,
  ]);
  const demo = fs.readFileSync(webmPath);
  const server = http.createServer((req, res) => {
    const p = req.url;
    console.log("fixture", p);
    if (p === "/phim/demo") {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        '<title>Demo</title><a href="/" class="btn3dsv active">DU</a><a href="/" class="btn3dsv">DU #2</a><a href="/" class="btn3dsv">HDX(ADS)</a><iframe width="500" height="320" src="/frame0"></iframe><script>const links=[...document.querySelectorAll("a")];links.forEach((a,i)=>a.onclick=e=>{e.preventDefault();links.forEach(l=>l.classList.remove("active"));a.classList.add("active");document.querySelector("iframe").src="/frame"+i})</script>',
      );
    }
    if (p.startsWith("/frame")) {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        '<video preload="auto" width="400" height="260" src="/movie' +
          p.slice(-1) +
          '.webm"></video><video hidden src="/ad.webm" preload="none"></video>',
      );
    }
    if (p.startsWith("/movie")) {
      res.setHeader("Content-Type", "video/webm");
      res.setHeader("Content-Length", demo.length);
      return res.end(demo);
    }
    if (p === "/" || p === "/player")
      res.setHeader("Content-Type", "text/html;charset=utf-8");
    if (p === "/")
      return res.end(
        '<iframe src="http://localhost:' +
          server.address().port +
          '/player"></iframe>',
      );
    if (p === "/player")
      return res.end(
        '<video style="width:640px;height:360px" preload="none" src="/clip?x=1"></video><video hidden src="/slow.mp4" preload="none"></video><script>for(const f of ["clip?x=1","clip?x=1","vi.vtt","a.m3u8","b.mpd","seg.ts","1.m4s","slow.mp4"])fetch("/"+f)</script>',
      );
    if (p.startsWith("/clip") || p === "/slow.mp4") {
      res.setHeader("Content-Type", "video/mp4");
      if (
        p === "/slow.mp4" &&
        !req.headers.range &&
        req.headers["sec-fetch-dest"] !== "empty"
      ) {
        res.write(mp4);
        return;
      }
      if (p === "/slow.mp4" && !req.headers.range) {
        res.write(mp4);
        return;
      }
      res.setHeader("Content-Length", mp4.length);
      return res.end(mp4);
    }
    if (p === "/a.m3u8")
      return res.end(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720\nlow.m3u8",
      );
    if (p === "/b.mpd")
      return res.end(
        '<MPD><Period><AdaptationSet contentType="video"><SegmentTemplate initialization="i.mp4" media="$Number$.m4s" duration="1"/><Representation id="7" height="1080"/></AdaptationSet></Period></MPD>',
      );
    if (p === "/vi.vtt")
      return res.end("WEBVTT\n\n00:00.012 --> 00:01.345\nThử nghiệm");
    res.end("ok");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  patch(
    "servers.js",
    /https:\/\/animevietsub\.zone/,
    "http://127.0.0.1:" + server.address().port,
  );
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(dir + "/profile", {
      channel: "chromium",
      executablePath: process.env.CHROMIUM || undefined,
      headless: true,
      acceptDownloads: true,
      downloadsPath: dir + "/out",
      args: [
        "--no-sandbox",
        "--disable-extensions-except=" + ext,
        "--load-extension=" + ext,
      ],
    });
    const sw =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
    ctx.on("console", (msg) =>
      console.log("console", msg.text().slice(0, 140)),
    );
    console.log(
      "worker",
      await sw.evaluate(() => [
        typeof detect,
        typeof handle,
        typeof scanPlayers,
        typeof onResponse,
        chrome.webRequest.onResponseStarted.hasListener(onResponse),
      ]),
    );
    const p = await ctx.newPage();
    p.on("pageerror", (e) => console.log("frame error", e.message));
    p.on("response", (r) =>
      console.log("received", r.status(), new URL(r.url()).pathname),
    );
    await p.goto("http://127.0.0.1:" + server.address().port);
    await p.waitForTimeout(1200);
    assert.equal(await p.frameLocator("iframe").locator("video").count(), 2);
    console.log(
      "worker context",
      await sw.evaluate(async () => [
        pending.size,
        storageFaults,
        Object.keys(await chrome.storage.session.get(null)),
        await chrome.permissions.getAll(),
      ]),
    );
    const data = await sw.evaluate(() => chrome.storage.session.get(null));
    const k = Object.keys(data).find((k) => data[k]?.items?.length),
      rows = data[k]?.items || [];
    console.log(rows.map((x) => x.type));
    assert.deepEqual(rows.map((x) => x.type).sort(), [
      "dash",
      "hls",
      "mp4",
      "mp4",
      "vtt",
    ]);
    assert(rows.every((x) => x.frame > 0) && rows.some((x) => x.vi));
    const errors = [];
    async function popup() {
      const ui = await ctx.newPage();
      ui.on("pageerror", (e) => errors.push(e.message));
      await ui.goto(sw.url().replace("worker.js", "index.html"));
      await ui.waitForFunction(
        () => document.querySelector("#version").textContent,
      );
      await ui.evaluate(async (k) => {
        key = k;
        tab = { id: +k.slice(3), title: "Demo" };
        await sync();
      }, k);
      return ui;
    }
    let ui = await popup();
    // The subtitle is listed inside the videos of its frame.
    assert.equal(await ui.locator("article").count(), 4);
    await ui.locator("#diagnostics").click();
    await ui.locator("#technical > summary").click();
    await ui.locator("#measure").click();
    await ui.waitForFunction(() => lastReport?.active === true);
    await p.waitForTimeout(1500);
    await ui.locator("#updateReport").click();
    await ui.waitForFunction(
      () => lastReport?.trace?.counts?.hls > 0,
      {},
      { timeout: 5000 },
    );
    const report = await ui.evaluate(() => lastReport);
    assert(
      report.messaging &&
        report.before &&
        report.registered &&
        report.storage &&
        report.network,
    );
    assert(
      report.trace.counts.requests >= 8 &&
        report.trace.counts.inFrame >= 5 &&
        report.trace.counts.dash >= 1 &&
        report.trace.counts.segment >= 2,
    );
    assert.equal(report.manifests, 2);
    assert(!JSON.stringify(report).includes("localhost"));
    console.log("Live dashboard OK", report.trace.counts);
    await ui.locator("#diagnostics").click();
    await ui.waitForFunction(
      () => !document.getElementById("diagnostics").disabled,
    );
    const refreshed = await ui.evaluate(() => items);
    rows.splice(0, rows.length, ...refreshed);
    await ui.locator("#refresh").click();
    await ui.waitForFunction(() => items.some((i) => i.player), null, {
      timeout: 6000,
    });
    const scan = await ui.evaluate(() => request("diagnose"));
    console.log("Frame scan", scan.scan);
    assert.equal(scan.scan.visible, 1);
    assert.equal(scan.scan.matched, 1);
    assert.equal(scan.scan.videos, 2);
    assert(!JSON.stringify(scan).includes("clip?"));
    const unfold = () =>
      ui.evaluate(() => {
        moreOpen = true;
        render();
      });
    await unfold();
    for (const [label, q] of [
      ["HLS", "720p"],
      ["DASH", "1080p"],
    ]) {
      const card = ui.locator("article").filter({ hasText: label });
      await card.getByText("Chọn chất lượng", { exact: true }).click();
      const quality = card.getByLabel("Chất lượng video");
      await quality.waitFor({ timeout: 4000 });
      assert(
        (await quality.locator("option").first().textContent()).includes(q),
      );
    }
    const card = (text) => ui.locator("article").filter({ hasText: text });
    // waitForFunction does not wait for an async predicate, so poll here.
    const status = async (name, state) => {
      const { id } = rows.find((x) => x.url.includes(name));
      let job;
      for (const end = Date.now() + 10000; Date.now() < end; ) {
        job = await ui.evaluate(
          async (k) => (await chrome.storage.session.get(k))[k],
          "job:" + id,
        );
        if (job?.state === state) return;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.fail(name + ": " + job?.state + " " + job?.error);
    };
    await card("slow.mp4").getByText("Tải MP4").click();
    await status("slow.mp4", "downloading");
    await ui.close();
    ui = await popup();
    await unfold();
    await card("slow.mp4").getByText("Hủy tải").click();
    await status("slow.mp4", "cancelled");
    await card("clip").getByText("Tải MP4").click();
    await status("clip", "completed");
    await ui.evaluate(() =>
      request(
        "download",
        items.find((x) => x.url.endsWith("vi.vtt")),
        { srt: true },
      ),
    );
    await status("vi.vtt", "completed");
    const downloads = await sw.evaluate(() =>
      chrome.downloads.search({ state: "complete" }),
    );
    const files = downloads.map((d) => ({
      id: d.id,
      bytes: d.bytesReceived,
      size: d.fileSize,
      mime: d.mime,
      exists: d.exists,
    }));
    console.log("Completed fixture downloads", mp4.length, files);
    const clip = downloads.find((d) => d.url.includes("/clip?"));
    assert(clip && clip.fileSize === mp4.length);
    const filesInProfile = fs
      .readdirSync(dir + "/out")
      .map((n) => path.join(dir, "out", n));
    const paths = [clip.filename, ...filesInProfile].filter(
      (f) => fs.existsSync(f) && fs.statSync(f).isFile(),
    );
    assert(
      paths.some((f) => fs.readFileSync(f).equals(mp4)),
      "MP4 bytes differ on disk",
    );
    console.log("MP4 exact bytes verified");
    const target = await ctx.newPage();
    await target.goto(
      "http://127.0.0.1:" + server.address().port + "/phim/demo",
    );
    const parent = await sw.evaluate(
      async () =>
        (await chrome.tabs.query({})).find((t) => t.url?.endsWith("/phim/demo"))
          .id,
    );
    const manager = await ctx.newPage();
    manager.on("pageerror", (e) => errors.push(e.message));
    await manager.goto(sw.url().replace("worker.js", "servers.html#" + parent));
    await manager.locator("#scanAll").click();
    await manager.waitForFunction(
      () => !document.getElementById("scanAll").disabled,
    );
    console.log(
      "Server results",
      await manager.locator("article small").allTextContents(),
    );
    assert.equal(await manager.locator("article input:enabled").count(), 3);
    for (const c of await manager.locator("article input").all())
      await c.check();
    await manager.locator("#saveAll").click();
    await manager.waitForFunction(
      () => document.getElementById("message").textContent.includes("Đã xử lý"),
      null,
      { timeout: 18000 },
    );
    console.log(
      "Server downloads",
      await manager.locator("article small").allTextContents(),
    );
    const batch = await sw.evaluate(async () =>
      (await chrome.downloads.search({ state: "complete" })).filter((d) =>
        d.url.includes("/movie"),
      ),
    );
    assert.equal(batch.length, 3);
    assert.equal(new Set(batch.map((d) => d.url)).size, 3);
    assert(batch.every((d) => d.fileSize === demo.length));
    console.log("Three independent servers OK");
    assert.deepEqual(errors, []);
    console.log(
      "Extension, iframe, popup, HLS, DASH, MP4, SRT and cancellation OK",
    );
  } finally {
    await ctx?.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
