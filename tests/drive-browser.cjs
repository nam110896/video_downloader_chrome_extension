// Real Chromium with the real Companion. Google and Facebook host names are
// mapped to this machine, so no real service is contacted.
const { workerOf } = require("./worker.cjs");
const { chromium } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  https = require("https"),
  assert = require("node:assert/strict"),
  { execFileSync } = require("child_process");
const root = path.resolve(__dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vsd-drive-")),
  ext = dir + "/ext",
  out = dir + "/out",
  profile = dir + "/profile";
fs.cpSync(root + "/extension", ext, { recursive: true });
fs.mkdirSync(out);
fs.mkdirSync(profile + "/Default", { recursive: true });
fs.writeFileSync(
  profile + "/Default/Preferences",
  JSON.stringify({
    download: { default_directory: out, prompt_for_download: false },
  }),
);
const worker = fs.readFileSync(ext + "/worker.js", "utf8");
assert(worker.includes("!publicIP(d.ip)"));
// Isolated test copy only: allow the loopback fixture.
fs.writeFileSync(
  ext + "/worker.js",
  worker.replace("!publicIP(d.ip)", "d.ip!=='127.0.0.1'"),
);
// Let the test see the icon on the page.
const pageScript = fs.readFileSync(ext + "/discover.js", "utf8");
assert(pageScript.includes('mode: "closed"'));
fs.writeFileSync(
  ext + "/discover.js",
  pageScript.replace('mode: "closed"', 'mode: "open"'),
);
// The Companion as Chrome starts it.
const NAME = "com.vsd.downloader",
  ORIGIN = "chrome-extension://cbblclpbkjhklelfkfdakfafeghojgll/";
fs.cpSync(root + "/companion", dir + "/companion", { recursive: true });
fs.writeFileSync(
  dir + "/companion/" + NAME + ".json",
  JSON.stringify({ allowed_origins: [ORIGIN] }),
);
fs.writeFileSync(
  dir + "/host.sh",
  `#!/bin/sh\nexport QT_QPA_PLATFORM=offscreen\nexec ${process.env.PYTHON || "python3"} ${dir}/companion/main.py "$@"\n`,
  { mode: 0o755 },
);
const native = profile + "/NativeMessagingHosts/" + NAME + ".json";
fs.mkdirSync(path.dirname(native));
const connect = () =>
  fs.writeFileSync(
    native,
    JSON.stringify({
      name: NAME,
      description: "test",
      type: "stdio",
      path: dir + "/host.sh",
      allowed_origins: [ORIGIN],
    }),
  );
connect();
const make = (name, args) => {
  execFileSync("ffmpeg", [
    ...("-loglevel error " + args).split(" "),
    dir + "/" + name,
  ]);
  return fs.readFileSync(dir + "/" + name);
};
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
const files = {
  // Large enough for several parts.
  137: make(
    "v.mp4",
    "-f lavfi -i testsrc2=s=1920x1080:r=10:d=4,noise=alls=60:allf=t -c:v libx264 -preset ultrafast -b:v 40M -minrate 40M",
  ),
  140: make("a.m4a", "-f lavfi -i sine=d=4 -c:a aac"),
  22: make(
    "b.mp4",
    "-f lavfi -i testsrc2=s=1280x720:r=10:d=4 -f lavfi -i sine=d=4 -c:v libx264 -preset ultrafast -c:a aac",
  ),
  // One Facebook video as its player reads it: picture and sound apart.
  clipv: make(
    "clipv.mp4",
    "-f lavfi -i testsrc2=s=640x360:r=10:d=8 -c:v libx264 -preset ultrafast -movflags +dash+global_sidx -frag_duration 1000000",
  ),
  clipa: make(
    "clipa.mp4",
    "-f lavfi -i sine=d=8 -c:a aac -movflags +dash+global_sidx -frag_duration 1000000",
  ),
  clip: make(
    "clip.webm",
    "-f lavfi -i testsrc2=s=640x360:r=10:d=8 -c:v libvpx -deadline realtime -cpu-used 8",
  ),
  fb: make(
    "c.webm",
    "-f lavfi -i testsrc2=s=640x360:r=10:d=12 -f lavfi -i sine=d=12 -c:v libvpx -deadline realtime -cpu-used 8 -c:a libopus",
  ),
};
assert(files[137].length > 9e6, "fixture too small");
const mode = { slow: false, refuse: false };
const log = [];
const OPEN = "1OpenFileForTheTest0000000001",
  LOCKED = "1LockedFileForTheTest00000001",
  ODD = "1OddAnswerFileForTheTest00001",
  UNSHARED = "1UnsharedFileForTheTest000001",
  LATE = "1LateAnswerFileForTheTest0001";
const media = (id, itag, size) =>
  `https://rr1---sn-t.c.drive.google.com/videoplayback?id=${id}&itag=${itag}&expire=4000000000&sig=KEEP%2BME` +
  (size ? "&clen=" + files[itag].length : "");
const playback = (id) =>
  JSON.stringify({
    mediaMetadata: { title: "Bài giảng 1.mp4" },
    mediaStreamingData: {
      serializedHouseBrandPlayerResponse: JSON.stringify({
        streamingData: {
          formats: [
            {
              itag: 22,
              url: media(id, 22),
              mimeType: 'video/mp4; codecs="avc1.64001F, mp4a.40.2"',
              width: 1280,
              height: 720,
            },
          ],
          adaptiveFormats: [
            {
              itag: 137,
              url: media(id, 137, true),
              mimeType: 'video/mp4; codecs="avc1.640028"',
              width: 1920,
              height: 1080,
              contentLength: String(files[137].length),
            },
            {
              itag: 140,
              url: media(id, 140, true),
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              contentLength: String(files[140].length),
            },
          ],
        },
      }),
    },
  });
const fb = (name, v) =>
  `https://video-a.xx.fbcdn.net/v/${name}.mp4?efg=` +
  encodeURIComponent(Buffer.from(JSON.stringify(v)).toString("base64"));
const posts = [
  ["Lan Nguyễn", "Cách nấu phở bò", "1111111111111"],
  ["Minh Trần", "Sửa xe đạp", "2222222222222"],
];
const facebook = `<!doctype html><meta charset=utf-8><title>(3) Facebook</title><style>video{width:500px;height:281px;display:block}</style>${posts
  .map(
    ([who, text, id], i) =>
      `<div role=article><h3><a href="/u">${who}</a></h3><div data-ad-preview=message>${text}</div><a href="/watch/?v=${id}">x</a><video muted src="${fb("p" + i, { video_id: id, duration_s: 12, vencode_tag: "progressive_h264-basic-gen2_720p" })}"></video></div>`,
  )
  .join("")}<script>
  fetch("${fb("sound", { video_id: posts[0][2], duration_s: 12, vencode_tag: "dash_ln_heaac_vbr3_audio" })}");
  fetch("${fb("lost", { video_id: "3333333339876", duration_s: 75, vencode_tag: "dash_h264_1080p" })}&bytestart=0&byteend=99");</script>`;
const track = (name, tag) =>
  fb(name, { video_id: "4444444445595", duration_s: 8.1, vencode_tag: tag }) +
  "&oh=KEEP%2BME&oe=7FFFFFFF";
const clip = [
  track("clipv", "dash_h264-basic-gen2_360p"),
  track("clipa", "dash_ln_heaac_vbr3_audio"),
];
// The player reads both files in pieces and shows them through a blob.
const reel = `<!doctype html><meta charset=utf-8><title>Facebook</title><style>video{width:500px;height:281px;display:block}</style>
  <div role=article><h3><a href="/u">Triệu Nhung</a></h3><div data-ad-preview=message>Bướm và hoa</div><video muted></video></div><script>(async()=>{
  for (const u of ${JSON.stringify(clip)}) for (const r of ["&bytestart=0&byteend=899","&bytestart=900&byteend=4000"]) await fetch(u+r);
  const v=document.querySelector("video"),m=new MediaSource();v.src=URL.createObjectURL(m);await new Promise(r=>m.onsourceopen=r);
  const b=m.addSourceBuffer('video/webm; codecs="vp8"');b.appendBuffer(await (await fetch("/clip.bin")).arrayBuffer());await new Promise(r=>b.onupdateend=r);m.endOfStream();})()</script>`;
const server = https.createServer(
  {
    key: fs.readFileSync(dir + "/key.pem"),
    cert: fs.readFileSync(dir + "/cert.pem"),
  },
  (req, res) => {
    const host = req.headers.host.split(":")[0];
    const u = new URL(req.url, "https://" + host);
    log.push({ host, url: u.href, range: req.headers.range || "" });
    res.setHeader(
      "Access-Control-Allow-Origin",
      req.headers.origin || "https://drive.google.com",
    );
    res.setHeader("Access-Control-Allow-Credentials", "true");
    const send = (type, body, status = 200) => {
      res.writeHead(status, { "Content-Type": type });
      res.end(body);
    };
    const ranged = (data, type) => {
      const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
      const from = r ? +r[1] : 0,
        to = r && r[2] ? Math.min(+r[2], data.length - 1) : data.length - 1;
      res.writeHead(r ? 206 : 200, {
        "Content-Type": type,
        "Content-Length": to - from + 1,
        ...(r ? { "Content-Range": `bytes ${from}-${to}/${data.length}` } : {}),
      });
      const body = data.subarray(from, to + 1);
      if (!mode.slow) return res.end(body);
      res.write(body.subarray(0, 1000));
    };
    if (u.pathname === "/clip.bin")
      return send("application/octet-stream", files.clip);
    if (host === "www.facebook.com")
      return send(
        "text/html;charset=utf-8",
        u.pathname === "/clip" ? reel : facebook,
      );
    const half = u.pathname.match(/(clip[va])\.mp4$/)?.[1];
    if (half) {
      const type = half === "clipa" ? "audio/mp4" : "video/mp4";
      const [from, to] = ["bytestart", "byteend"].map((k) =>
        Number(u.searchParams.get(k)),
      );
      if (to) return send(type, files[half].subarray(from, to + 1));
      return ranged(files[half], type);
    }
    if (host.endsWith("fbcdn.net")) return ranged(files.fb, "video/mp4");
    if (host === "workspacevideo-pa.clients6.google.com")
      return send(
        "application/json; charset=UTF-8",
        playback(u.pathname.split("/")[4]),
      );
    if (u.pathname === "/videoplayback") {
      if (mode.refuse && req.headers.range !== "bytes=0-4194303")
        return send("text/plain", "no", 403);
      return ranged(files[u.searchParams.get("itag")], "video/mp4");
    }
    if (u.pathname.startsWith("/file/d/"))
      return send(
        "text/html;charset=utf-8",
        `<!doctype html><meta charset=utf-8><title>Bài giảng 1.mp4 - Google Drive</title><script>
        const x=new XMLHttpRequest();x.open("GET","https://workspacevideo-pa.clients6.google.com/v1/drive/media/${u.pathname.split("/")[3]}/playback?key=k");x.withCredentials=true;x.onload=()=>document.title+=" ";x.send()</script>`,
      );
    const asks = u.pathname === "/uc" && u.searchParams.get("id");
    // A refusal without a reason, until the server is well again.
    if (asks === ODD && !mode.well) return send("text/html", "no", 403);
    if (asks === UNSHARED)
      return send("text/html", "<title>You need access</title>", 403);
    if (asks === LATE || asks === ODD) {
      const reply = () => {
        res.setHeader("Content-Disposition", 'attachment; filename="x.mp4"');
        ranged(files[22], "video/mp4");
      };
      if (asks === ODD) return reply();
      return void setTimeout(reply, 6000);
    }
    if (u.pathname === "/uc")
      return u.searchParams.get("id") === OPEN
        ? send(
            "text/html;charset=utf-8",
            `<span class="uc-name-size"><a href="#">Bài giảng 1.mp4</a> (1.5G)</span><form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="${OPEN}"><input type="hidden" name="confirm" value="t"></form>`,
          )
        : send(
            "text/html;charset=utf-8",
            '<p class="uc-error-subcaption">The owner has disabled downloads</p>',
            403,
          );
    if (host === "drive.usercontent.google.com") {
      res.setHeader("Content-Disposition", 'attachment; filename="x.mp4"');
      return ranged(files[22], "video/mp4");
    }
    send("text/plain", "no", 404);
  },
);
const done = [];
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    ignoreHTTPSErrors: true,
    viewport: { width: 900, height: 760 },
    env: { ...process.env, LC_ALL: "C.UTF-8" },
    args: [
      "--no-sandbox",
      "--no-proxy-server",
      "--ignore-certificate-errors",
      "--autoplay-policy=no-user-gesture-required",
      "--host-resolver-rules=MAP * 127.0.0.1:" + server.address().port,
      "--disable-extensions-except=" + ext,
      "--load-extension=" + ext,
    ],
  });
  try {
    const sw = await workerOf(ctx);
    // Let Chrome name the files itself, as it does for a user.
    const control = await ctx.newCDPSession(ctx.pages()[0]);
    await control.send("Browser.setDownloadBehavior", { behavior: "default" });
    const errors = [];
    const open = async (url, wait = 1200) => {
      const p = await ctx.newPage();
      await p.goto(url);
      await p.waitForTimeout(wait);
      const id = await sw.evaluate(
        async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id,
        p.url(),
      );
      const ui = await ctx.newPage();
      ui.on("pageerror", (e) => errors.push(e.message));
      await ui.addInitScript(() => {
        window.copied = [];
        navigator.clipboard.writeText = async (t) => void copied.push(t);
      });
      await ui.goto(ORIGIN + "index.html#" + id);
      await ui.locator("article").first().waitFor({ timeout: 8000 });
      return { p, ui, id };
    };
    const saved = () => fs.readdirSync(out).sort();
    const probe = (name) =>
      JSON.parse(
        execFileSync("ffprobe", [
          ..."-v error -show_entries stream=codec_type,width,height -of json".split(
            " ",
          ),
          out + "/" + name,
        ]),
      ).streams;

    // An open file: the original, each quality, and the sound.
    const a = await open(`https://drive.google.com/file/d/${OPEN}/view`);
    const pick = a.ui.getByLabel("Chất lượng video");
    await a.ui.getByText(/chưa quét virus/).waitFor({ timeout: 8000 });
    const names = await pick.locator("option").allInnerTexts();
    assert.equal(names.length, 4);
    assert.match(names[0], /^Tệp gốc · 1536\.00 MB · đủ hình và tiếng$/);
    assert.match(names[1], /^1080p · Full HD · H\.264 · tự ghép tiếng · /);
    assert.match(names[2], /^720p · HD/);
    assert.match(names[3], /^Chỉ tiếng · M4A/);
    assert.match(
      await a.ui.locator("article strong").first().innerText(),
      /^Bài giảng 1\.mp4$/,
    );
    await a.ui.getByText("Copy link", { exact: true }).click();
    await pick.selectOption("v137");
    await a.ui.getByText("Copy link", { exact: true }).click();
    assert.deepEqual(await a.ui.evaluate(() => copied), [
      "https://drive.google.com/uc?export=download&id=" + OPEN,
      [media(OPEN, 137, true), media(OPEN, 140, true)].join("\n"),
    ]);
    assert.equal(log.filter((r) => /videoplayback/.test(r.url)).length, 0);
    done.push("Drive list");
    // Picture and sound in parts, merged by the Companion.
    await a.ui.getByText("Tải video", { exact: true }).click();
    await a.ui.getByText(/^✓ Đã tải xong/).waitFor({ timeout: 40000 });
    assert.match(
      await a.ui.locator("article").first().innerText(),
      /Đã ghép hình \+ tiếng vào MP4/,
    );
    for (let i = 0; i < 40 && saved().length !== 1; i++)
      await a.ui.waitForTimeout(100);
    assert.deepEqual(saved(), ["Bài giảng 1.mp4"]);
    assert.deepEqual(
      probe("Bài giảng 1.mp4").map((s) => [s.codec_type, s.height]),
      [
        ["video", 1080],
        ["audio", undefined],
      ],
    );
    const parts = log.filter((r) => /videoplayback/.test(r.url));
    assert(parts.length >= 4 && parts.every((r) => /^bytes=\d/.test(r.range)));
    assert.deepEqual(
      [...new Set(parts.map((r) => r.url))].sort(),
      [media(OPEN, 137, true), media(OPEN, 140, true)].sort(),
    );
    done.push("parts and merge");
    // One file whose size Google did not say.
    await pick.selectOption("v22");
    await a.ui.getByText("Tải lại", { exact: true }).click();
    const file = "Bài giảng 1 (1).mp4";
    for (let i = 0; i < 100 && !saved().includes(file); i++)
      await a.ui.waitForTimeout(100);
    assert(fs.readFileSync(out + "/" + file).equals(files[22]));
    await a.ui.getByText("Tải lại", { exact: true }).waitFor();
    // The original file, through the official page.
    await pick.selectOption("original");
    await a.ui.getByText("Tải lại", { exact: true }).click();
    for (let i = 0; i < 100 && saved().length < 3; i++)
      await a.ui.waitForTimeout(100);
    assert(
      fs.readFileSync(out + "/Bài giảng 1 (2).mp4").equals(files[22]),
      "original",
    );
    await a.ui.getByText("Tải lại", { exact: true }).waitFor();
    done.push("single file and original");
    // Cancel, then a server that refuses the later parts.
    mode.slow = true;
    await pick.selectOption("v137");
    await a.ui.getByText("Tải lại", { exact: true }).click();
    await a.ui.getByText("Hủy tải", { exact: true }).click();
    await a.ui.getByText("Đã hủy", { exact: true }).waitFor({ timeout: 8000 });
    mode.slow = false;
    mode.refuse = true;
    await a.ui.getByText("Thử lại", { exact: true }).click();
    await a.ui.getByText(/ERR_DRIVE_LINK/).waitFor({ timeout: 15000 });
    mode.refuse = false;
    assert.equal(saved().length, 3);
    done.push("cancel and refusal");
    // Without the Companion both files stay, with names that it can pair later.
    fs.rmSync(native);
    await a.ui.getByText("Thử lại", { exact: true }).click();
    await a.ui
      .getByText(/Đã lưu hai tệp hình và tiếng riêng/)
      .waitFor({ timeout: 40000 });
    assert.deepEqual(
      saved().filter((n) => /audio|video/.test(n)),
      ["Bài giảng 1.audio.m4a", "Bài giảng 1.video1080p.mp4"],
    );
    connect();
    done.push("without Companion");

    // The owner switched downloads off.
    const b = await open(`https://drive.google.com/file/d/${LOCKED}/view`);
    await b.ui.getByText(/Google xác nhận tệp bị giới hạn quyền tải/).waitFor({ timeout: 8000 });
    await b.ui.getByText(/Google: The owner has disabled/).waitFor();
    assert.equal(
      await b.ui.locator("#list button", { hasText: "Tải video" }).isDisabled(),
      true,
    );
    const code = await b.ui.evaluate(() =>
      request("download", items[0], { quality: "v137" }).catch(
        (e) => e.message,
      ),
    );
    assert.equal(code, "ERR_DRIVE_DENIED");
    done.push("locked file");

    // An unclear refusal is not called the choice of the owner.
    const o = await open(`https://drive.google.com/file/d/${ODD}/view`);
    const save = o.ui.locator("#list").getByText("Tải video", { exact: true });
    await o.ui.getByText(/Chưa rõ quyền tải.*ERR_DRIVE_UNKNOWN/).waitFor();
    await o.ui.getByText("Google: HTTP 403").waitFor();
    await o.ui.getByText(/Thông tin tìm thấy: .*1080p, 720p, tiếng/).waitFor();
    assert(await save.isDisabled());
    assert(!/Google xác nhận tệp bị giới hạn quyền tải/.test(await o.ui.locator("#list").innerText()));
    if (process.env.SHOT) await o.ui.screenshot({ path: process.env.SHOT });
    mode.well = true;
    await o.ui.getByText("Kiểm tra lại", { exact: true }).click();
    await o.ui.getByLabel("Chất lượng video").waitFor();
    assert(await save.isEnabled());
    // Not shared with this account.
    const n = await open(`https://drive.google.com/file/d/${UNSHARED}/view`);
    await n.ui.getByText(/chưa được chia sẻ.*ERR_DRIVE_ACCESS/).waitFor();
    // The answer takes a while: the button waits for it.
    const l = await open(`https://drive.google.com/file/d/${LATE}/view`);
    const wait = l.ui.locator("#list").getByText("Tải video", { exact: true });
    await l.ui.getByText(/Đang hỏi Google/).waitFor();
    assert(await wait.isDisabled());
    await l.ui.getByLabel("Chất lượng video").waitFor({ timeout: 12000 });
    assert(await wait.isEnabled());
    done.push("unknown, not shared and late answers");

    // Facebook: which post each source belongs to, and a preview.
    const c = await open("https://www.facebook.com/", 2500);
    await c.ui.waitForFunction(
      () => items.length === 4 && names["1111111111111"],
    );
    const heads = await c.ui.evaluate(() =>
      items.map((x) => titleOf(x)).sort(),
    );
    assert.deepEqual(heads, [
      "Lan Nguyễn - Cách nấu phở bò",
      "Lan Nguyễn - Cách nấu phở bò",
      "Minh Trần - Sửa xe đạp",
      "Video Facebook - 1 phút 15 giây - 9876",
    ]);
    await c.ui.evaluate(() => {
      moreOpen = true;
      render();
    });
    const text = await c.ui.locator("#list").innerText();
    for (const re of [/Chỉ có tiếng/, /Chỉ có hình, không tiếng/, /720|640/])
      assert.match(text, re);
    const card = c.ui.locator("article").first();
    await card.getByText("Xem thử", { exact: true }).click();
    await c.ui.waitForFunction(
      () => document.querySelector("article video")?.currentTime > 0.2,
      {},
      { timeout: 8000 },
    );
    await c.ui.evaluate(() => render());
    await c.ui.waitForFunction(
      () => !document.querySelector("article video").paused,
    );
    if (process.env.SHOTS)
      await c.ui.screenshot({ path: process.env.SHOTS + "/fb.png" });
    await card.getByText("Đóng xem thử", { exact: true }).click();
    assert.equal(await c.ui.locator("video").count(), 0);
    assert(await c.ui.evaluate(() => items.every((x) => !inParts(x))));
    done.push("Facebook names and preview");

    // A video that the player reads in pieces: one icon, one whole file.
    const d = await open("https://www.facebook.com/clip", 2500);
    const icon = d.p.locator("vsd-suggestions div:not([hidden])");
    await icon.waitFor({ timeout: 8000 });
    const place = await d.p.evaluate(() => {
      const v = document.querySelector("video").getBoundingClientRect();
      const b = document
        .querySelector("vsd-suggestions")
        .shadowRoot.querySelector("div")
        .getBoundingClientRect();
      return [v.right - b.right, b.top - v.top, b.width, b.height].map(
        Math.round,
      );
    });
    assert.deepEqual(place, [10, 10, 40, 40]);
    assert(await icon.locator(".text").isHidden());
    await icon.hover();
    await icon.getByText("Tải video · Triệu Nhung - Bướm và hoa").waitFor();
    if (process.env.SHOTS)
      await d.p.screenshot({ path: process.env.SHOTS + "/icon.png" });
    await d.ui.waitForFunction(() => items.length === 2);
    assert.deepEqual(
      (await d.ui.evaluate(() => items.map((x) => x.url))).sort(),
      [...clip].sort(),
    );
    const post = d.ui.locator("article").first();
    await post.getByText(/Hình và tiếng riêng, sẽ tự ghép/).waitFor();
    const earlier = saved();
    await post.getByRole("button", { name: /^Tải MP4$/ }).click();
    await d.ui.getByText(/^✓ Đã tải xong/).waitFor({ timeout: 40000 });
    const made = "Triệu Nhung - Bướm và hoa.mp4";
    for (let i = 0; i < 50 && saved().length !== earlier.length + 1; i++)
      await d.ui.waitForTimeout(100);
    assert.deepEqual(
      saved().filter((n) => !earlier.includes(n)),
      [made],
    );
    assert.deepEqual(
      probe(made).map((s) => [s.codec_type, s.height]),
      [
        ["video", 360],
        ["audio", undefined],
      ],
    );
    // Every frame can be read, not only the header.
    execFileSync("ffmpeg", [
      ..."-v error -xerror -i".split(" "),
      out + "/" + made,
      ..."-f null -".split(" "),
    ]);
    await d.p.bringToFront();
    await icon.hover();
    await icon.getByText(/^Đã tải xong · Triệu Nhung/).waitFor();
    // A piece alone is refused instead of saved as a broken file.
    const broken = await d.ui.evaluate(
      (u) => checkVideo(u).catch((e) => e.message),
      `${clip[0]}&bytestart=${files.clipv.indexOf("moof") - 4}&byteend=${files.clipv.length - 1}`,
    );
    assert.equal(broken, "ERR_ONLY_A_PIECE");
    done.push("Facebook video in pieces, icon and merge");

    // The list of links, from Settings and from the guide.
    const take = async (page, press) => {
      const before = saved();
      await press();
      let name;
      for (let i = 0; i < 80 && !name; i++) {
        await page.waitForTimeout(100);
        name = saved().find(
          (n) => /^VSD-Links.*\.txt$/.test(n) && !before.includes(n),
        );
      }
      return fs.readFileSync(out + "/" + name, "utf8");
    };
    await c.ui.click("#settings");
    if (process.env.SHOTS) {
      await a.ui.setViewportSize({ width: 440, height: 600 });
      await a.ui.screenshot({ path: process.env.SHOTS + "/drive.png" });
      await c.ui.screenshot({ path: process.env.SHOTS + "/settings.png" });
    }
    const list = await take(c.ui, () => c.ui.click("#saveLinks"));
    assert(list.indexOf("facebook.com") < list.indexOf("drive.google.com"));
    assert(list.includes("Tên: Minh Trần - Sửa xe đạp"));
    assert(list.includes("Link: " + media(OPEN, 137, true)));
    assert(!list.includes("videoplayback?id=" + LOCKED));
    const guide = await ctx.newPage();
    await guide.goto(ORIGIN + "setup.html");
    const again = await take(guide, () => guide.click("#saveLinks"));
    assert(again.includes("Link: " + media(OPEN, 137, true)));
    await guide.getByText(/^Đã lưu \d+ link/).waitFor();
    // The error report still has no address.
    const report = await a.ui.evaluate(async () => {
      await inspect();
      return reportText();
    });
    for (const word of ["videoplayback", "KEEP", OPEN, "Bài giảng"])
      assert(!report.includes(word), word);
    done.push("link list");
    assert.deepEqual(errors, []);
    assert.equal(
      await sw.evaluate(
        () => typeof transfers.size === "number" && transfers.size,
      ),
      0,
    );
    console.log("Browser: " + done.join(", ") + " OK");
  } catch (e) {
    console.error(
      "Passed: " + done.join(", "),
      "\nFiles:",
      fs.readdirSync(out),
    );
    throw e;
  } finally {
    await ctx.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
