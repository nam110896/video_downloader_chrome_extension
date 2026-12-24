// Real Chromium: qualities, an HTML <track> and an HLS subtitle saved to disk.
const { chromium } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  http = require("http"),
  assert = require("node:assert/strict");
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vsd-subs-")),
    ext = dir + "/ext";
  fs.cpSync(path.resolve(__dirname, "../extension"), ext, { recursive: true });
  // Isolated test copy only: allow the loopback fixture.
  function patch(file, from, to) {
    const s = fs.readFileSync(ext + "/" + file, "utf8");
    assert(s.includes(from), from);
    fs.writeFileSync(ext + "/" + file, s.replace(from, to));
  }
  patch("worker.js", "!publicIP(d.ip)", "d.ip!=='127.0.0.1'");
  fs.appendFileSync(ext + "/subtitles.js", "\npublicAddress = () => true;\n");
  const files = {
    "/": '<title>Phim thử</title><video width="640" height="360"><track kind="subtitles" srclang="en" label="English" src="/en.vtt"></video><script>fetch("/m.m3u8")</script>',
    "/m.m3u8":
      '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Tiếng Việt",LANGUAGE="vi",URI="vi.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=1280x720,FRAME-RATE=60,SUBTITLES="s"\n720.m3u8',
    "/vi.m3u8": "#EXTM3U\n#EXTINF:2,\nvi.vtt\n#EXT-X-ENDLIST",
    "/vi.vtt": "WEBVTT\n\n00:01.000 --> 00:02.500\nXin chào thế giới",
    "/en.vtt": "WEBVTT\n\n00:01.000 --> 00:02.500\nHello",
  };
  const server = http.createServer((req, res) => {
    const body = files[req.url];
    res.writeHead(body ? 200 : 404, {
      "Content-Type":
        req.url === "/"
          ? "text/html;charset=utf-8"
          : "text/plain;charset=utf-8",
    });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(dir + "/profile", {
      channel: "chromium",
      executablePath: process.env.CHROMIUM || undefined,
      headless: true,
      acceptDownloads: true,
      downloadsPath: dir + "/out",
      // Vietnamese file names need a UTF-8 locale on Linux.
      env: { ...process.env, LC_ALL: "C.UTF-8" },
      args: [
        "--no-sandbox",
        "--disable-extensions-except=" + ext,
        "--load-extension=" + ext,
      ],
    });
    const sw =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
    await sw.evaluate(() => typeof detect);
    // The Companion registers this ID without asking the user for it.
    const main = fs.readFileSync(
      path.resolve(__dirname, "../companion/main.py"),
      "utf8",
    );
    assert(main.includes("ORIGIN='" + new URL(".", sw.url()).href + "'"));
    let guide;
    for (const end = Date.now() + 8000; !guide && Date.now() < end; ) {
      guide = ctx.pages().find((x) => x.url().endsWith("/setup.html"));
      await new Promise((r) => setTimeout(r, 100));
    }
    // No Companion on this machine, so the page says how to connect one.
    await guide.locator("#result.error").waitFor({ timeout: 8000 });
    assert.match(
      await guide.locator("#result").innerText(),
      /Kết nối với Chrome/,
    );
    const p = await ctx.newPage();
    await p.goto("http://127.0.0.1:" + server.address().port);
    await p.waitForTimeout(1200);
    const key = await sw.evaluate(async () => {
      const all = await chrome.storage.session.get(null);
      return Object.keys(all).find((k) => all[k]?.items?.length);
    });
    assert(key);
    const ui = await ctx.newPage();
    const errors = [];
    ui.on("pageerror", (e) => errors.push(e.message));
    await ui.goto(sw.url().replace("worker.js", "index.html"));
    await ui.waitForFunction(
      () => document.querySelector("#version").textContent,
    );
    await ui.evaluate(async (k) => {
      key = k;
      tab = { id: +k.slice(3), title: "Phim thử" };
      await sync();
      await request("scan");
      await sync();
    }, key);
    const card = ui.locator("article").filter({ hasText: "HLS" }).first();
    await card.getByText("Chọn chất lượng", { exact: true }).click();
    await card.getByLabel("Chất lượng video").waitFor();
    assert.match(
      await card.getByLabel("Chất lượng video").innerText(),
      /720p60/,
    );
    await card.locator(".subs summary").click();
    const boxes = card.locator(".subs label input");
    assert.equal(await boxes.count(), 3);
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await card.getByText("Tải phụ đề", { exact: true }).click();
    await card
      .getByText(/Đã lưu phụ đề/)
      .nth(1)
      .waitFor({ timeout: 20000 });
    const saved = await sw.evaluate(() => chrome.downloads.search({}));
    const text = saved.map((d) => fs.readFileSync(d.filename, "utf8")).sort();
    assert.deepEqual(text, [
      "1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\n",
      "1\r\n00:00:01,000 --> 00:00:02,500\r\nXin chào thế giới\r\n",
    ]);
    assert.deepEqual(errors, []);
    console.log(
      "Browser: fixed ID, setup page, 720p60, <track> and HLS subtitles saved as SRT OK",
    );
  } finally {
    await ctx?.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
