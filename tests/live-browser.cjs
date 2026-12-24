// Local authorized HTTP fixture only; no production-site requests.
const { chromium } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  http = require("http"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vsd-live-")),
  ext = path.join(dir, "extension");
fs.cpSync("extension", ext, { recursive: true });
let worker = fs
  .readFileSync(ext + "/worker.js", "utf8")
  .replace(/!publicIP\(d.ip\)/, "(!publicIP(d.ip)&&d.ip!=='127.0.0.1')");
fs.writeFileSync(ext + "/worker.js", worker);
const seen = new Set();
const secrets = [
  "SECRET_PATH",
  "SECRET_SIGNATURE",
  "SECRET_USER",
  "SECRET_PASSWORD",
];
const token =
  "eyJhbGciOiJIUzI1NiJ9." +
  Buffer.from(JSON.stringify({ exp: 1900000000, sub: secrets[2] })).toString(
    "base64url",
  ) +
  "." +
  secrets[1];
const q = "?token=" + token + "&password=" + secrets[3];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (u.pathname === "/") {
    res.setHeader("Content-Type", "text/html");
    return res.end("<title>Diagnostic fixture</title>");
  }
  if (u.pathname.endsWith(".m3u8")) {
    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    if (u.pathname === "/denied.m3u8" || u.pathname === "/missing.m3u8") {
      res.statusCode = u.pathname === "/denied.m3u8" ? 401 : 404;
      return res.end("Fixture error");
    }
    if (seen.has(req.url)) {
      res.statusCode = 403;
      return res.end("Denied");
    }
    seen.add(req.url);
    return res.end("#EXTM3U\n#EXTINF:1,\nseg.ts\n#EXT-X-ENDLIST");
  }
  if (u.pathname !== "/seg.ts") {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain");
    return res.end("Not found");
  }
  res.statusCode = 206;
  res.setHeader("Content-Type", "video/mp2t");
  res.setHeader("Content-Range", "bytes 0-0/1");
  res.end("x");
});
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const ctx = await chromium.launchPersistentContext(dir + "/profile", {
    channel: "chromium",
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-extensions-except=" + ext,
      "--load-extension=" + ext,
    ],
  });
  try {
    const sw =
      ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
    const p = ctx.pages()[0];
    await p.goto("http://127.0.0.1:" + server.address().port);
    const id = await sw.evaluate(
      async () =>
        // The setup page can be the active tab by now.
        (await chrome.tabs.query({ url: "http://127.0.0.1/*" }))[0].id,
    );
    const playlist = "/" + secrets[0] + "/playlist.m3u8" + q;
    await p.evaluate(async (p) => {
      await fetch(p);
      await fetch("/seg.ts");
    }, playlist);
    await p.reload();
    await p.evaluate(async (p) => {
      await fetch(p + "&revision=2");
      await fetch("/denied.m3u8");
      await fetch("/missing.m3u8");
    }, playlist);
    const ui = await ctx.newPage();
    await ui.goto(sw.url().replace("worker.js", "index.html"));
    await ui.waitForFunction(
      () => document.querySelector("#version").textContent,
    );
    await ui.evaluate(async (id) => {
      tab = { id, title: "Fixture" };
      key = "tab" + id;
      await sync();
    }, id);
    await ui.waitForFunction(() => items.some((x) => x.type === "hls"));
    await ui.evaluate(async () => {
      try {
        await request(
          "analyze",
          items.find((x) => x.type === "hls"),
        );
      } catch {}
    });
    await ui.locator("#diagnostics").click();
    await ui.waitForFunction(
      () => lastReport?.live?.counts?.extension_playlist_403 === 1,
    );
    const dlPromise = ui.waitForEvent("download");
    await ui.locator("#exportReport").click();
    const dl = await dlPromise;
    assert(dl.suggestedFilename().endsWith(".txt"));
    const report = fs.readFileSync(await dl.path(), "utf8");
    for (const s of [...secrets, "127.0.0.1", token])
      assert(!report.includes(s), "Leaked fixture secret");
    const r = JSON.parse(report.slice(report.indexOf("\n\n") + 2)).live;
    assert.equal(r.counts.player_hls_200, 2);
    assert.equal(r.counts.player_segment_candidate_206, 1);
    assert.equal(r.counts.player_hls_401, 1);
    assert.equal(r.counts.player_hls_404, 1);
    assert.equal(r.counts.extension_playlist_403, 1);
    assert.equal(r.playlists[0].changes, 1);
    assert.equal(
      r.playlists[0].expiry,
      new Date(1900000000 * 1000).toISOString(),
    );
    await ui.locator("#diagnostics").click();
    const quick = ui.waitForEvent("download");
    await ui.evaluate(() => exportReport());
    assert((await quick).suggestedFilename().endsWith(".txt"));
    console.log(
      "Actual Chromium TXT export: two player HTTP 200, one segment HTTP 206, one extension HTTP 403, one URL change, redaction passed",
    );
  } finally {
    await ctx.close();
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    server.close();
    fs.rmSync(dir, { force: true, recursive: true });
  });
