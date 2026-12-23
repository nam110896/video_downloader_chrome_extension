// Linux integration, disposable profile and generated video with freedesktop test speech.
const { chromium } = require("playwright"),
  fs = require("fs"),
  assert = require("node:assert/strict"),
  path = require("path"),
  http = require("http"),
  { execFileSync: run, spawn } = require("child_process");
const tmp = fs.mkdtempSync("/tmp/rec-"),
  ext = tmp + "/extension",
  clip = tmp + "/clip.webm";
fs.cpSync("extension", ext, { recursive: true });
const manifest = require(ext + "/manifest.json");
manifest.commands = {
  _execute_action: { suggested_key: { default: "Alt+Shift+V" } },
};
fs.writeFileSync(ext + "/manifest.json", JSON.stringify(manifest));
run("ffmpeg", [
  "-loglevel",
  "error",
  "-f",
  "lavfi",
  "-i",
  "testsrc=size=1920x1080:rate=30",
  "-stream_loop",
  "-1",
  "-i",
  "/usr/share/sounds/freedesktop/stereo/audio-channel-front-center.oga",
  "-t",
  "12",
  "-c:v",
  "libvpx",
  "-pix_fmt",
  "yuv420p",
  "-threads",
  "4",
  "-deadline",
  "realtime",
  "-cpu-used",
  "8",
  "-c:a",
  "libopus",
  clip,
]);
const server = http.createServer((req, res) => {
  if (req.url === "/clip") {
    res.writeHead(200, {
      "Content-Type": "video/webm",
      "Content-Length": fs.statSync(clip).size,
    });
    fs.createReadStream(clip).pipe(res);
  } else
    res.end(
      '<title>Authorized fixture</title><style>body{margin:0}video{width:100%}</style><video loop autoplay src="/clip"></video>',
    );
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function peak() {
  const p = spawn("parec", [
    "--device=recordtest.monitor",
    "--format=s16le",
    "--latency-msec=50",
  ]);
  let max = 0,
    count = 0;
  p.stdout.on("data", (b) => {
    for (let i = 0; i + 1 < b.length; i += 2) {
      max = Math.max(max, Math.abs(b.readInt16LE(i)));
      count++;
    }
  });
  await wait(1800);
  p.kill();
  assert(count > 10000, "speaker monitor unavailable");
  return max;
}
function check(file, width, height) {
  const streams = JSON.parse(
    run("ffprobe", [
      "-v",
      "error",
      "-count_frames",
      "-show_entries",
      "stream=codec_name,width,height,nb_read_frames",
      "-of",
      "json",
      file,
    ]),
  ).streams;
  const audio = run("ffmpeg", [
    "-v",
    "error",
    "-i",
    file,
    "-map",
    "0:a:0",
    "-ac",
    "1",
    "-ar",
    "8000",
    "-f",
    "s16le",
    "-",
  ]);
  let max = 0;
  for (let i = 0; i < audio.length; i += 2)
    max = Math.max(max, Math.abs(audio.readInt16LE(i)));
  console.log(
    JSON.stringify({
      streams,
      max,
      audioSeconds: audio.length / 16000,
      bytes: fs.statSync(file).size,
    }),
  );
  assert(max > 100);
  const video = streams.find((s) => s.width);
  assert.equal(video.width, width);
  assert.equal(video.height, height);
  assert(+video.nb_read_frames > 2);
  return Number(video.nb_read_frames);
}
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const ctx = await chromium.launchPersistentContext(tmp + "/user", {
    headless: false,
    downloadsPath: tmp,
    ignoreDefaultArgs: ["--mute-audio"],
    viewport: { width: 1920, height: 1080 },
    args: [
      "--disable-extensions-except=" + ext,
      "--load-extension=" + ext,
      "--autoplay-policy=no-user-gesture-required",
      "--no-sandbox",
      "--disable-background-timer-throttling",
    ],
  });
  let ui;
  try {
    const worker =
      ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
    const tab = ctx.pages()[0];
    await tab.goto("http://127.0.0.1:" + server.address().port);
    await tab.bringToFront();
    await tab.waitForFunction(
      () => document.querySelector("video").currentTime > 0,
    );
    const baseline = await peak();
    console.log("speaker baseline", baseline);
    assert(baseline > 100);
    const id = await worker.evaluate(
      async () =>
        (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
    );
    run("xdotool", ["key", "alt+shift+v"]);
    await wait(800);
    ui = await ctx.newPage();
    ui.on("pageerror", (e) => console.log(e.message));
    await ui.goto(worker.url().replace("worker.js", "recorder.html#" + id));
    const status = () =>
      ui.evaluate(
        async () => (await chrome.runtime.sendMessage({ rec: "status" })).value,
      );
    async function until(expected) {
      for (let i = 0; i < 100; i++) {
        const s = await status();
        if (expected.includes(s.state)) {
          console.log(JSON.stringify(s));
          return s;
        }
        if (s.state === "error") throw Error(s.error);
        await wait(200);
      }
      throw Error(JSON.stringify(await status()));
    }
    const files = () =>
      worker.evaluate(async () =>
        (await chrome.downloads.search({ state: "complete" })).map(
          (d) => d.filename,
        ),
      );
    async function start(mode, height, fps) {
      await ui.selectOption("#mode", mode);
      await ui.selectOption("#quality", String(height));
      await ui.selectOption("#fps", String(fps));
      await ui.click("#start");
      await until(["recording"]);
    }
    await start("tab", 720, 30);
    assert(
      (await ui.evaluate(() => chrome.runtime.sendMessage({ rec: "start" })))
        .error,
    );
    const silent = await peak();
    console.log("speaker during capture", silent);
    assert.equal(silent, 0);
    await ui.click("#stop");
    await until(["saved"]);
    const first = (await files())[0];
    const originalFrames = check(first, 1280, 720);
    // Playwright uses GUIDs without suffixes. Confirm the container before
    // presenting the downloaded WebM as a local file to Companion.
    assert.match(
      run("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=format_name",
        first,
      ]).toString(),
      /webm/,
    );
    fs.copyFileSync(first, tmp + "/verified.webm");
    run("python3", [
      "-c",
      "import sys;sys.path.insert(0,'companion');from engine import convert_recording,Path;convert_recording(Path(sys.argv[1]),Path(sys.argv[2]),lambda *_:None,lambda:False)",
      tmp + "/verified.webm",
      tmp + "/converted.mp4",
    ]);
    const convertedFrames = check(tmp + "/converted.mp4", 1280, 720);
    assert(
      Math.abs(originalFrames - convertedFrames) <= 1,
      "MP4 frame count changed",
    );
    await start("tab", 0, 30);
    await wait(1300);
    await ui.click("#cancel");
    await until(["cancelled"]);
    assert.equal((await files()).length, 1);
    await start("element", 1080, 60);
    await wait(800);
    const elementPeak = await peak();
    console.log("speaker during element", elementPeak);
    assert.equal(elementPeak, 0);
    await ui.click("#stop");
    await until(["saved"]);
    check(
      (await files()).find((f) => f !== first),
      1920,
      1080,
    );
    await tab.evaluate(() => document.querySelector("video").pause());
    await ui.click("#start");
    assert.match((await until(["error"])).error, /video/);
    await tab.evaluate(() => document.querySelector("video").play());
    await ui.selectOption("#mode", "region");
    await ui.selectOption("#quality", "0");
    await ui.selectOption("#fps", "30");
    await ui.click("#choose");
    await tab.waitForSelector("canvas");
    await tab.mouse.move(100, 100);
    await tab.mouse.down();
    await tab.mouse.move(1060, 640);
    await tab.mouse.up();
    await ui.click("#start");
    const region = await until(["recording"]);
    assert.deepEqual(region.output, [960, 540]);
    await wait(2200);
    await tab.close();
    const partial = await until(["partial"]);
    assert.deepEqual(partial.output, [960, 540]);
    console.log("recording suite passed");
  } catch (e) {
    if (ui) console.log(await ui.locator("body").innerText());
    throw e;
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
    fs.rmSync(tmp, { force: true, recursive: true });
  });
