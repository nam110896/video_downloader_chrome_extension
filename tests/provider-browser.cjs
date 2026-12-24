// Real Chromium: official-offline service, protected player, resume and update.
// Every host name is mapped to this machine. No outside service is contacted.
const { chromium } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  https = require("https"),
  crypto = require("crypto"),
  assert = require("node:assert/strict"),
  { execFileSync } = require("child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vsd-provider-")),
  ext = dir + "/ext",
  source = path.resolve(__dirname, "../extension");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function install(change = {}) {
  fs.rmSync(ext, { recursive: true, force: true });
  fs.cpSync(source, ext, { recursive: true });
  const file = ext + "/worker.js";
  const s = fs.readFileSync(file, "utf8");
  // Isolated test copy only: allow the loopback fixture.
  assert(s.includes("!publicIP(d.ip)"));
  fs.writeFileSync(file, s.replace("!publicIP(d.ip)", "d.ip!=='127.0.0.1'"));
  const m = JSON.parse(fs.readFileSync(ext + "/manifest.json"));
  fs.writeFileSync(ext + "/manifest.json", JSON.stringify({ ...m, ...change }));
}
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
  ..."-loglevel error -f lavfi -i testsrc2=s=1280x720:r=10:d=6,noise=alls=40:allf=t -f lavfi -i anullsrc=d=6 -c:v libvpx-vp9 -deadline realtime -cpu-used 8 -b:v 6M -minrate 6M -maxrate 6M -c:a libopus -movflags +faststart".split(
    " ",
  ),
  dir + "/movie.mp4",
]);
const movie = fs.readFileSync(dir + "/movie.mp4");
const master =
  "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=1280x720\nv.m3u8";
const seen = [];
let etag = '"one"',
  drop = true,
  slow = false;
const server = https.createServer(
  {
    key: fs.readFileSync(dir + "/key.pem"),
    cert: fs.readFileSync(dir + "/cert.pem"),
  },
  (req, res) => {
    const u = new URL(req.url, "https://x");
    seen.push({
      host: req.headers.host.split(":")[0],
      path: req.url,
      headers: req.headers,
    });
    if (u.pathname === "/m.m3u8") {
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      return res.end(master);
    }
    if (u.pathname === "/outer") {
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      return res.end(
        `<title>Outer</title><iframe allow="encrypted-media" width=640 height=360 src="https://player.example.org:${server.address().port}/keys"></iframe>`,
      );
    }
    if (u.pathname !== "/movie.mp4") {
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      return res.end(
        "<title>Tên phim bí mật</title><video width=640 height=360></video><script>" +
          'fetch("/m.m3u8?token=SECRET");' +
          (u.pathname === "/file"
            ? 'document.querySelector("video").src="/movie.mp4";'
            : "") +
          (u.pathname === "/keys"
            ? `(async()=>{const a=await navigator.requestMediaKeySystemAccess("org.w3.clearkey",[{initDataTypes:["cenc"],videoCapabilities:[{contentType:'video/webm; codecs="vp8"'}]}]);
const v=document.querySelector("video");await v.setMediaKeys(await a.createMediaKeys());v.src=URL.createObjectURL(new MediaSource());document.title="ready"})().catch(e=>document.title=e.name+": "+e.message)`
            : "") +
          "</script>",
      );
    }
    // Chrome retries a few times by itself, so the rest stays unreachable.
    if (drop && req.headers["if-range"]) return res.destroy();
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const fresh = !req.headers["if-range"] || req.headers["if-range"] === etag;
    const from = range && fresh ? +range[1] : 0;
    const to =
      range && fresh && range[2]
        ? Math.min(+range[2], movie.length - 1)
        : movie.length - 1;
    res.writeHead(range && fresh ? 206 : 200, {
      "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes",
      ETag: etag,
      "Content-Length": to - from + 1,
      ...(range && fresh
        ? { "Content-Range": `bytes ${from}-${to}/${movie.length}` }
        : {}),
    });
    // Only the download asks without a Range or for the rest of the file.
    if (
      drop &&
      req.headers["sec-fetch-dest"] !== "video" &&
      to === movie.length - 1
    ) {
      res.write(movie.subarray(from, Math.floor(movie.length / 2)));
      return setTimeout(() => res.destroy(), 400);
    }
    if (slow && to === movie.length - 1) {
      res.write(movie.subarray(from, from + 100000));
      return void (async () => {
        while (slow) await wait(50);
        res.end(movie.subarray(from + 100000));
      })();
    }
    res.end(movie.subarray(from, to + 1));
  },
);
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const launch = async () => {
    const ctx = await chromium.launchPersistentContext(dir + "/profile", {
      channel: "chromium",
      executablePath: process.env.CHROMIUM || undefined,
      headless: true,
      acceptDownloads: true,
      ignoreHTTPSErrors: true,
      downloadsPath: dir + "/out",
      env: { ...process.env, LC_ALL: "C.UTF-8" },
      args: [
        "--no-sandbox",
        "--no-proxy-server",
        "--ignore-certificate-errors",
        "--host-resolver-rules=MAP * 127.0.0.1",
        "--disable-extensions-except=" + ext,
        "--load-extension=" + ext,
      ],
    });
    const sw =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
    await sw.evaluate(() => typeof detect);
    return [ctx, sw];
  };
  // Version 1.9.0 first, with settings the user changed.
  install({ version: "1.9.0" });
  let [ctx, sw] = await launch();
  const id = new URL(sw.url()).host;
  await sw.evaluate(() =>
    chrome.storage.local.set({ threads: 16, nameQuality: true, mkv: true }),
  );
  await ctx.close();
  install();
  [ctx, sw] = await launch();
  try {
    assert.equal(new URL(sw.url()).host, id);
    const kept = await sw.evaluate(async () => [
      chrome.runtime.getManifest().version,
      await chrome.storage.local.get(null),
    ]);
    assert.equal(kept[0], require("../package.json").version);
    assert.deepEqual(kept[1], { threads: 16, nameQuality: true, mkv: true });
    const open = async (host, page = "/") => {
      const p = await ctx.newPage();
      await p.goto("https://" + host + ":" + port + page);
      await p.waitForTimeout(700);
      for (const f of p.frames().filter((f) => f.url().endsWith("/keys")))
        await f.waitForFunction(() => /^ready|:/.test(document.title));
      const tab = await sw.evaluate(
        async (u) => (await chrome.tabs.query({})).find((t) => t.url === u),
        p.url(),
      );
      const ui = await ctx.newPage();
      const errors = [];
      ui.on("pageerror", (e) => errors.push(e.message));
      await ui.goto(sw.url().replace("worker.js", "index.html"));
      await ui.waitForFunction(
        () => document.querySelector("#version").textContent,
      );
      await ui.evaluate(async (t) => {
        tab = t;
        key = "tab" + t.id;
        await sync();
        await request("scan").catch(() => {});
        await sync();
      }, tab);
      return {
        p,
        tab,
        ui,
        errors,
        items: () =>
          sw.evaluate(
            async (k) => (await chrome.storage.session.get(k))[k]?.items || [],
            "tab" + tab.id,
          ),
      };
    };
    const code = (ui, action, item) =>
      ui.evaluate(
        ([a, i]) =>
          request(a, i, { quality: "auto" }).then(
            () => "ok",
            (e) => e.message,
          ),
        [action, item],
      );

    // 1. The official service: a guide only.
    const service = await open("www.netflix.com", "/watch/1");
    assert.deepEqual(await service.items(), []);
    assert.match(
      await service.ui.locator("#list").innerText(),
      /Netflix — tải offline trong ứng dụng được hỗ trợ/,
    );
    assert.equal(await service.ui.getByText("Tải MP4").count(), 0);
    assert(!(await service.ui.locator("#record").isVisible()));
    for (const action of ["scan", "analyze", "download", "subtitles"])
      assert.equal(
        await code(service.ui, action, { id: "x" }),
        "ERR_PROVIDER_OFFICIAL_OFFLINE_ONLY",
      );
    const recorder = await ctx.newPage();
    await recorder.goto(
      sw.url().replace("worker.js", "recorder.html#" + service.tab.id),
    );
    await recorder.waitForFunction(
      () => !document.getElementById("start").disabled,
    );
    await recorder.click("#start");
    await recorder.getByText(/ứng dụng chính thức/).waitFor({ timeout: 8000 });
    await recorder.close();
    const report = await service.ui.evaluate(async () => {
      await inspect();
      return reportText();
    });
    assert.match(report, /"provider": "netflix"/);
    for (const word of ["SECRET", "watch/1", "bí mật", "netflix.com", "m3u8"])
      assert(!report.includes(word), word);
    // The page asked for its own playlist once. The extension asked for nothing.
    assert.deepEqual(
      seen
        .filter(
          (r) => r.host.endsWith("netflix.com") && r.path !== "/favicon.ico",
        )
        .map((r) => r.path),
      ["/watch/1", "/m.m3u8?token=SECRET"],
    );
    const guide = await service.ui.evaluate(async () => {
      let url;
      chrome.tabs.create = async (o) => (url = o.url);
      await document.querySelector("article button").onclick();
      return url;
    });
    assert.equal(new URL(guide).origin, "https://help.netflix.com");

    // 2. Look-alike names are ordinary sites.
    for (const host of ["netflix.com.evil.example", "notnetflix.com"]) {
      const fake = await open(host);
      assert.deepEqual(
        (await fake.items()).map((x) => x.type),
        ["hls"],
      );
      assert(await fake.ui.getByText("Tải MP4", { exact: true }).isVisible());
      assert(await fake.ui.locator("#record").isVisible());
      assert.equal(
        (await fake.ui.evaluate(() => request("diagnose"))).provider,
        null,
      );
      await fake.ui.close();
      await fake.p.close();
    }

    // 3. A player that uses keys, playlist not proven: stop and say it is unconfirmed.
    const keys = await open("player.example.org", "/keys");
    assert.equal(await keys.p.title(), "ready");
    const [item] = await keys.items();
    assert.equal(item.guarded, true);
    assert.match(
      await keys.ui.locator("#list").innerText(),
      /chưa xác nhận DRM/,
    );
    assert.equal(await keys.ui.getByText("Tải MP4").count(), 0);
    assert.equal(
      await code(keys.ui, "download", item),
      "ERR_PROTECTION_UNCONFIRMED",
    );

    // The recorder must notice keys in a frame of another site too.
    const outer = await open("site.example.org", "/outer");
    await wait(500);
    const frames = await ctx.newPage();
    await frames.goto(
      sw.url().replace("worker.js", "recorder.html#" + outer.tab.id),
    );
    await frames.waitForFunction(
      () => !document.getElementById("start").disabled,
    );
    await frames.click("#start");
    await frames
      .locator("#error", { hasText: "Nội dung được bảo vệ." })
      .waitFor({ timeout: 8000 });
    await frames.close();

    // 4. A dropped MP4 continues with standard headers and ends byte-identical.
    const film = await open("cdn.example.org", "/file");
    const mp4 = (await film.items()).find((x) => x.type === "mp4");
    const job = (state) => async () => {
      for (let i = 0; i < 100; i++) {
        const j = await sw.evaluate(
          async (k) => (await chrome.storage.session.get(k))[k],
          "job:" + mp4.id,
        );
        if (j?.state === state) return j;
        await wait(100);
      }
      assert.fail("not " + state);
    };
    await code(film.ui, "download", mp4);
    const first = await job("failed")();
    drop = false;
    seen.length = 0;
    await film.ui.evaluate(() => sync());
    await film.ui
      .locator("article", { hasText: "MP4" })
      .getByText("Thử lại", { exact: true })
      .click();
    const second = await job("completed")();
    assert.equal(second.downloadId, first.downloadId);
    const rest = seen.find(
      (r) => r.path === "/movie.mp4" && r.headers["if-range"],
    );
    assert.equal(rest.headers["if-range"], '"one"');
    assert(Number(/bytes=(\d+)-/.exec(rest.headers.range)[1]) > 0);
    const [saved] = await sw.evaluate(
      (i) => chrome.downloads.search({ id: i }),
      second.downloadId,
    );
    const hash = (b) => crypto.createHash("sha256").update(b).digest("hex");
    assert.equal(hash(fs.readFileSync(saved.filename)), hash(movie));
    assert(!rest.headers.cookie && !rest.headers.authorization);

    // Pause and continue a download that Chrome does itself.
    slow = true;
    await code(film.ui, "download", mp4);
    const { downloadId } = await job("downloading")();
    const paused = () =>
      sw.evaluate(
        async (i) => (await chrome.downloads.search({ id: i }))[0].paused,
        downloadId,
      );
    assert.equal(await code(film.ui, "pause", mp4), "ok");
    assert.equal(await paused(), true);
    assert.equal(await code(film.ui, "resume", mp4), "ok");
    assert.equal(await paused(), false);
    slow = false;
    assert.equal((await job("completed")()).downloadId, downloadId);

    // 5. The file changed on the server: Chrome must not join two versions.
    drop = true;
    await code(film.ui, "download", mp4);
    await job("failed")();
    movie.fill(7, movie.length - 5000);
    etag = '"two"';
    drop = false;
    await code(film.ui, "download", mp4);
    const third = await job("completed")();
    const [again] = await sw.evaluate(
      (i) => chrome.downloads.search({ id: i }),
      third.downloadId,
    );
    assert.equal(hash(fs.readFileSync(again.filename)), hash(movie));
    for (const x of [service, keys, film]) assert.deepEqual(x.errors, []);
    console.log(
      "Browser: update keeps ID and settings, official service guide, look-alikes, protected player, safe resume OK",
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
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
