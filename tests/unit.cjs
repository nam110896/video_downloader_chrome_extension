const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert/strict");
process.chdir(__dirname + "/../extension");
let nativeMessages = [],
  nativeHandler,
  nativeDisconnect,
  directOptions;
let data = {},
  handler,
  listener,
  download,
  changed,
  removed;
let handlers = [];
const event = {
    addListener() {},
    hasListener() {
      return true;
    },
  },
  store = {
    async get(k) {
      return typeof k === "object" && k && !Array.isArray(k)
        ? k
        : structuredClone(data);
    },
    async set(x) {
      Object.assign(data, x);
    },
    async remove(k) {
      delete data[k];
    },
  };
const chrome = {
  storage: { session: store, local: store },
  action: { async setBadgeText() {} },
  alarms: { onAlarm: event },
  runtime: {
    onInstalled: event,
    onStartup: event,
    onMessage: {
      addListener(f) {
        handlers.push(f);
      },
    },
    id: "local",
    getURL: (n) => n,
    connectNative() {
      return {
        onMessage: {
          addListener(f) {
            nativeHandler = f;
          },
        },
        onDisconnect: {
          addListener(f) {
            nativeDisconnect = f;
          },
        },
        postMessage(m) {
          nativeMessages.push(m);
          queueMicrotask(() =>
            nativeHandler({
              ok: true,
              progress: true,
              oneClick: true,
              turbo: true,
              multi: true,
              control: true,
            }),
          );
        },
        disconnect() {
          nativeDisconnect?.();
        },
      };
    },
  },
  permissions: { contains: async () => true },
  tabs: {
    get: async () => ({ url: "https://site.example.org/secret" }),
    onRemoved: {
      addListener(f) {
        removed = f;
      },
    },
  },
  downloads: {
    onChanged: {
      addListener(f) {
        changed = f;
      },
    },
    async search(q) {
      return q.id ? [download] : [];
    },
    async download(options) {
      directOptions = options;
      download = { id: 23, state: "in_progress" };
      return 23;
    },
    async cancel() {
      download.state = "interrupted";
      download.error = "USER_CANCELED";
    },
  },
  webRequest: {
    onBeforeRequest: event,
    onErrorOccurred: event,
    onResponseStarted: {
      hasListener(fn) {
        return fn === handler;
      },
      addListener(fn) {
        handler = fn;
      },
    },
  },
};
function boot() {
  handlers = [];
  const ctx = vm.createContext({
    chrome,
    URL,
    crypto,
    setTimeout,
    clearTimeout,
    console,
    AbortSignal,
    TextDecoder,
    TextEncoder,
    fetch: async (url) =>
      new Response(
        url.includes("m3u8")
          ? "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nlow.m3u8"
          : "video",
      ),
    importScripts(...files) {
      for (const f of files) vm.runInContext(fs.readFileSync(f, "utf8"), ctx);
    },
  });
  vm.runInContext(fs.readFileSync("worker.js", "utf8"), ctx);
  listener = (m, s, reply) => {
    for (const f of handlers) if (f(m, s, reply)) return true;
    return false;
  };
  return ctx;
}
(async () => {
  let ctx = boot();
  function send(file, type = "media", mime = "", ip = "8.8.8.8") {
    handler({
      url: "https://cdn.example.org/" + file,
      frameId: 3,
      parentFrameId: 0,
      tabId: 5,
      statusCode: 200,
      type,
      ip,
      responseHeaders: [{ name: "Content-Type", value: mime }],
    });
  }
  send("player", "sub_frame");
  send("clip?t=a", "media", "video/mp4");
  send("clip?t=a", "media", "video/mp4");
  for (const f of ["vi.vtt", "a.mpd", "b.m3u8", "abc.ts", "123.m4s"]) send(f);
  send("private.mp4", "media", "", "127.0.0.1");
  await vm.runInContext("flushAll()", ctx);
  assert.deepEqual(
    [...data.tab5.items].map((x) => x.type),
    ["mp4", "vtt", "dash", "hls"],
  );
  assert(
    data.tab5.items[1].vi &&
      data.tab5.items[0].iframe.endsWith("cdn.example.org"),
  );
  ctx = boot();
  send("more.webm");
  await vm.runInContext("flushAll()", ctx);
  assert.equal(data.tab5.items.length, 5);
  const msg = (action, id, options = {}) =>
    new Promise((res) =>
      listener(
        { action, id, tab: 5, ...options },
        { url: "index.html", id: "local" },
        res,
      ),
    );
  send("low.m3u8");
  for (let i = 0; i < 1000; i++) send(i + ".ts");
  await vm.runInContext("flushAll()", ctx);
  assert.equal(data.tab5.segments.length, 1);
  // Removed providers cannot be detected, including media from an embedded provider.
  for (const [url, initiator] of [
    ["https://manifest.googlevideo.com/test.m3u8", "https://example.org"],
    ["https://cdn.example.org/video.mp4", "https://www.youtube.com"],
    ["https://cdn.example.org/video.mp4", "https://drive.google.com"],
    ["https://drive.usercontent.google.com/foo.mp4", "https://example.org"],
  ])
    assert.equal(
      ctx.detect({
        url,
        initiator,
        type: "media",
        statusCode: 200,
        ip: "8.8.8.8",
        tabId: 6,
        frameId: 0,
        responseHeaders: [{ name: "Content-Type", value: "video/mp4" }],
      }),
      "provider",
    );
  // Stale storage from a previous release cannot initiate a new download.
  data.tab5.items.push({
    id: "retired",
    type: "mp4",
    url: "https://a.googlevideo.com/test.mp4",
  });
  assert.equal(
    (await msg("download", "retired", { quality: "auto" })).error,
    "ERR_PROVIDER_UNAVAILABLE",
  );
  assert.equal(ctx.errorCategory("ERR_PROVIDER_UNAVAILABLE"), "media");
  data.tab5.items = data.tab5.items.filter((x) => x.id !== "retired");
  // Cross-origin embed on the host pattern supplied by the user. The URL,
  // IP and response are synthetic, so no actual site or content is fetched.
  const fixture = {
    tabId: 12,
    frameId: 1,
    parentFrameId: 0,
    statusCode: 200,
    ip: "8.8.8.8",
    initiator: "https://tvphim.buzz",
    responseHeaders: [{ name: "Content-Type", value: "text/html" }],
  };
  assert.equal(
    ctx.detect({
      ...fixture,
      url: "https://embed11.streamc.xyz/fixture",
      type: "sub_frame",
    }),
    "html",
  );
  assert.equal(
    ctx.detect({
      ...fixture,
      initiator: "https://embed11.streamc.xyz",
      url: "https://embed11.streamc.xyz/test-fixture.m3u8",
      type: "xmlhttprequest",
      responseHeaders: [
        { name: "Content-Type", value: "application/vnd.apple.mpegurl" },
      ],
    }),
    "hls",
  );
  await vm.runInContext("flushAll()", ctx);
  assert.equal(data.tab12.items[0].iframe, "https://embed11.streamc.xyz");
  assert.equal(data.tab12.items[0].type, "hls");
  const master = data.tab5.items.find((x) => x.type === "hls");
  const movie = "Đấu Phá Thương Khung Phần 5-6 Tập 219 Thuyết Minh";
  assert(
    (await msg("download", master.id, { quality: "auto", title: movie })).ok,
  );
  assert.equal(nativeMessages.at(-1).quality, "auto");
  assert.equal(nativeMessages.at(-1).title, movie);
  assert(
    !(await msg("download", master.id, { quality: "auto", title: movie })).ok,
  );
  nativeHandler({
    mediaQuality: { phase: "advertised", width: 1920, height: 1080 },
  });
  assert.equal(nativeMessages.at(-1).threads, "8");
  assert.equal(nativeMessages.at(-1).naming, "title");
  nativeHandler({
    state: "downloading",
    progress: 50,
    stats: { speed: 2097152, eta: 75, done: 5, total: 10, threads: 99 },
  });
  await vm.runInContext("queue", ctx);
  assert.deepEqual(
    { ...data["job:" + master.id].stats },
    {
      speed: 2097152,
      eta: 75,
      done: 5,
      total: 10,
      threads: 0,
      resumed: 0,
      paused: false,
    },
  );
  nativeHandler({
    mediaQuality: { phase: "verified", width: 1920, height: 1080 },
  });
  nativeHandler({ state: "completed", progress: 100 });
  nativeDisconnect();
  await vm.runInContext("queue", ctx);
  assert.equal(data["job:" + master.id].mediaQuality.height, 1080);
  assert.equal(data["job:" + master.id].state, "completed");
  assert.equal(data["job:" + master.id].stats, null);
  // Structured Companion failure: only allowlisted fields survive.
  const job = () => data["job:" + master.id];
  const native = async (quality = "auto") => {
    assert((await msg("download", master.id, { quality, title: movie })).ok);
  };
  await native();
  for (const [step, status, extra] of [
    ["classify", "started"],
    ["classify", "ok", { kind: "master" }],
    ["video", "ok", { height: 1080, url: "https://SECRET.example/x" }],
    ["download", "started", { parts: 20 }],
  ])
    nativeHandler({ step: { step, status, ...extra } });
  nativeHandler({
    state: "downloading",
    progress: 40,
    stats: {
      speed: 1,
      done: 14,
      total: 20,
      threads: 8,
      tracks: [
        [4, 10],
        [10, 10],
      ],
    },
  });
  await vm.runInContext("queue", ctx);
  assert.equal(job().tracks.video.state, "downloading");
  assert.equal(job().tracks.audio.state, "downloaded");
  nativeHandler({
    step: { step: "download", status: "failed", code: "ERR_VIDEO_DOWNLOAD" },
  });
  nativeHandler({
    state: "failed",
    error: {
      code: "ERR_VIDEO_DOWNLOAD",
      stage: "segment",
      track: "video",
      status: 404,
      part: 5,
      reason: "https://SECRET.example/?token=SECRET",
      url: "https://SECRET.example",
    },
  });
  nativeDisconnect();
  await vm.runInContext("queue", ctx);
  assert.equal(job().error, "ERR_VIDEO_DOWNLOAD");
  assert.deepEqual(JSON.parse(JSON.stringify(job().failure)), {
    track: "video",
    stage: "segment",
    code: "ERR_VIDEO_DOWNLOAD",
    status: 404,
    part: 5,
  });
  assert.equal(job().tracks.video.state, "failed");
  assert.equal(job().tracks.audio.state, "downloaded");
  const exported = (await msg("diagnose")).data.tasks[0];
  assert.equal(exported.backend, "companion");
  assert.equal(exported.protocol, "hls");
  assert.deepEqual(
    [...exported.steps].map((s) => [s.stage, s.name, s.status]),
    [
      [1, "detected", "ok"],
      [2, "classify", "ok"],
      [4, "video", "ok"],
      [6, "backend", "ok"],
      [7, "download", "failed"],
    ],
  );
  assert(!JSON.stringify([exported, job()]).includes("SECRET"));
  // The Companion disappears in the middle of a merge.
  await native();
  nativeHandler({ step: { step: "mux", status: "started" } });
  for (const state of ["downloading", "verifying", "merging"])
    nativeHandler({ state, progress: 96 });
  await vm.runInContext("queue", ctx);
  assert.equal(job().state, "merging");
  nativeDisconnect();
  await vm.runInContext("queue", ctx);
  assert.equal(job().error, "ERR_COMPANION_DISCONNECTED");
  assert.equal(job().steps.at(-1).status, "failed");
  assert.equal((await msg("diagnose")).data.tasks[0].companion, "disconnected");
  // A Companion without details keeps the general code.
  await native();
  nativeHandler({ state: "failed" });
  nativeDisconnect();
  await vm.runInContext("queue", ctx);
  assert.equal(job().error, "ERR_DOWNLOAD_FAILED");
  const sent = nativeMessages.length;
  assert.equal(
    (await msg("download", master.id, { quality: "7" })).error,
    "ERR_QUALITY_NOT_FOUND",
  );
  assert.equal(nativeMessages.length, sent);
  await native();
  for (const state of ["verifying", "merging", "verifying_output", "completed"])
    nativeHandler({ state, progress: 98 });
  nativeDisconnect();
  await vm.runInContext("queue", ctx);
  assert.equal(job().state, "completed");
  // Companion 1.6 closes without a reply because it does not know the new fields.
  const connect = chrome.runtime.connectNative;
  chrome.runtime.connectNative = () => {
    const port = connect();
    port.postMessage = () => queueMicrotask(nativeDisconnect);
    return port;
  };
  for (const [reply, code] of [
    [{ ok: true, progress: true }, "ERR_COMPANION_UPDATE"],
    [{ ok: true, turbo: true }, "ERR_COMPANION_UPDATE"],
    [{ ok: true, multi: true }, "ERR_COMPANION_UPDATE"],
    [null, "ERR_COMPANION_DISCONNECTED"],
  ]) {
    chrome.runtime.sendNativeMessage = async () => {
      if (!reply) throw Error("not found");
      return reply;
    };
    const r = await msg("download", master.id, { quality: "auto" });
    assert.equal(r.error, code);
    assert.equal((await msg("ping")).error, code);
  }
  chrome.runtime.connectNative = connect;
  chrome.runtime.sendNativeMessage = async () => ({
    ok: true,
    turbo: true,
    multi: true,
    control: true,
  });
  assert((await msg("ping")).ok);
  assert((await msg("analyze", master.id)).ok);
  const tracks = vm.runInContext(
    `parseMedia("hls","#EXTM3U\\n#EXT-X-STREAM-INF:BANDWIDTH=1800000,RESOLUTION=1280x720\\nlow.m3u8\\n#EXT-X-STREAM-INF:BANDWIDTH=1700000,RESOLUTION=1920x1080\\nhigh.m3u8")`,
    ctx,
  );
  assert.equal(tracks.variants[1].height, 1080);
  assert.equal(
    vm.runInContext(
      "bestVariant([{id:'0',height:720,bandwidth:200},{id:'1',height:1080,bandwidth:100},{id:'2',height:2160,disabled:true}]).id",
      ctx,
    ),
    "1",
  );
  assert.equal(data.tab5.items.at(-1).group, master.id);
  const id = data.tab5.items[0].id;
  assert((await msg("download", id, { title: movie })).ok);
  assert.equal(directOptions.filename, movie + ".mp4");
  assert.equal(directOptions.saveAs, false);
  assert.equal(data["job:" + id].state, "downloading");
  ctx = boot();
  assert(!(await msg("download", id)).ok);
  assert((await msg("cancel", id)).ok);
  await msg("sync");
  assert.equal(data["job:" + id].state, "cancelled");
  await msg("download", id);
  Object.assign(download, { state: "complete", exists: true, fileSize: 0 });
  await msg("sync");
  assert.equal(data["job:" + id].state, "failed");
  assert.equal(data["job:" + id].error, "ERR_OUTPUT_INVALID");
  for (const [end, code] of [
    [
      {
        state: "interrupted",
        error: "NETWORK_FAILED",
        bytesReceived: 7,
        totalBytes: 90,
      },
      "ERR_CHROME_DOWNLOAD_INTERRUPTED",
    ],
    [{ state: "interrupted", error: "SERVER_FORBIDDEN" }, "ERR_HTTP_403"],
    [{ state: "interrupted", error: "FILE_NO_SPACE" }, "ERR_DISK_FULL"],
    [
      { state: "interrupted", error: "SECRET" },
      "ERR_CHROME_DOWNLOAD_INTERRUPTED",
    ],
    [{ state: "complete", exists: false, fileSize: 9 }, "ERR_OUTPUT_NOT_FOUND"],
  ]) {
    await msg("download", id);
    Object.assign(download, end);
    await msg("sync");
    const j = data["job:" + id];
    assert.deepEqual([j.state, j.error], ["failed", code]);
    assert.equal(
      j.failure.chrome,
      end.error === "SECRET" ? undefined : end.error,
    );
  }
  await msg("download", id);
  Object.assign(download, { state: "complete", exists: true, fileSize: 50 });
  changed({ id: 23, state: { current: "complete" } });
  await msg("sync");
  assert.equal(data["job:" + id].state, "completed");
  assert.throws(() =>
    vm.runInContext("transition({state:'completed'},'merging')", ctx),
  );
  send("discard.mp4");
  send("home", "main_frame");
  await vm.runInContext("flushAll()", ctx);
  assert.equal(data.tab5, undefined);
  const first = await msg("traceStart");
  assert.equal(first.data.registered, true);
  assert.equal(first.data.storage, true);
  vm.runInContext("beforeRequest({tabId:5})", ctx);
  send("movie?auth=SECRET", "sub_frame", "video/mp4");
  send("movie2", "media", "video/mp4", "2001:4860:4860::8888");
  send("unknown", "media", "application/octet-stream");
  send("missing", "media", "video/mp4", "");
  send("deny.mp4", "media", "video/mp4", "10.0.0.1");
  send("playlist", "xmlhttprequest", "application/vnd.apple.mpegurl");
  send("map", "xmlhttprequest", "application/dash+xml");
  const report = (await msg("diagnose")).data;
  assert.equal(report.sources, 5);
  assert.equal(report.pendingIP, 1);
  assert.equal(report.manifests, 2);
  assert.equal(report.trace.counts.requests, 1);
  assert.equal(report.trace.counts.responses, 7);
  assert.equal(report.trace.counts.filtered, 2);
  assert.equal(report.trace.counts.unknown, 1);
  assert(!JSON.stringify(report).includes("SECRET"));
  assert(!JSON.stringify(report).includes("example.org"));
  const missing = data.tab5.items.find((x) => x.unverified);
  assert.equal((await msg("download", missing.id)).ok, false);
  await vm.runInContext("saveTrace()", ctx);
  ctx = boot();
  assert.equal((await msg("diagnose")).data.trace.counts.restarts, 1);
  const save = store.set;
  store.set = async () => {
    throw Error("quota");
  };
  assert.equal((await msg("diagnose")).data.storage, false);
  store.set = save;
  const row = (name) => data.tab5.items.find((x) => x.url.endsWith(name));
  send("cached", "media", "video/mp4");
  send("cached", "media", "video/mp4", "");
  await vm.runInContext("flushAll()", ctx);
  assert.equal(row("/cached").unverified, false);
  send("cached", "media", "video/mp4", "");
  await vm.runInContext("flushAll()", ctx);
  assert.equal(row("/cached").unverified, false);
  assert.equal(row("/missing").unverified, true);
  send("missing", "media", "video/mp4");
  await vm.runInContext("flushAll()", ctx);
  assert.equal(row("/missing").unverified, false);
  for (const ip of [
    "2001:4860:4860::8888",
    "2606:4700::1111",
    "2A00:1450::1",
    "2001:200::1",
    "3fff:1000::1",
    "8.8.8.8",
  ])
    assert(ctx.publicIP(ip), ip);
  for (const ip of [
    "2001::1",
    "2001:0:1::1",
    "2001:1ff::1",
    "2001:db8::1",
    "2001:0DB8::1",
    "2002::1",
    "3fff::1",
    "3fff:fff::1",
    "fc00::1",
    "fe80::1",
    "::1",
    "::ffff:127.0.0.1",
    "127.0.0.1",
    "",
  ])
    assert(!ctx.publicIP(ip), ip);
  const code = (text) =>
    vm.runInContext("problem(Error(" + JSON.stringify(text) + "))", ctx);
  for (const n of [401, 403])
    assert.equal(code("HTTP " + n + " · x"), "ERR_HTTP_" + n);
  assert.equal(code("HTTP 404 · x"), "ERR_HTTP_404");
  assert.equal((await msg("traceClear")).data.trace, null);
  console.log(
    "Diagnostics, IPv6, iframe response, missing IP, worker restore, redaction and storage failure OK",
  );
  send("new.mp4");
  removed(5);
  await vm.runInContext("flushAll()", ctx);
  assert.equal(data.tab5, undefined);
  console.log(
    "Stream groups, navigation, close, retry, cancel, restore, output check OK",
  );
  console.log("Detector, MIME, iframe, session restart, dedup, private IP OK");
})();
const { JSDOM } = require("jsdom");
const c = vm.createContext({ Intl, DOMParser: new JSDOM("").window.DOMParser });
for (const f of ["analysis.js", "subtitles.js"])
  vm.runInContext(fs.readFileSync(f, "utf8"), c);
assert.match(
  c.parseMedia(
    "hls",
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720\nv.m3u8",
  ).variants[0].label,
  /720p/,
);
assert.throws(() => c.parseMedia("hls", "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128"));
assert.throws(() => c.parseMedia("dash", "<MPD><ContentProtection/></MPD>"));
const d = c.parseMedia(
  "dash",
  '<MPD><AdaptationSet contentType="video"><Representation id="7" height="1080"/></AdaptationSet><AdaptationSet contentType="audio"><Representation id="8"/></AdaptationSet></MPD>',
);
assert.equal(d.variants[0].id, "7");
assert.match(d.tracks[0], /audio/);
assert.equal(
  c.toSrt("WEBVTT\n\n00:01.123 --> 00:03.234\nChào bạn"),
  "1\r\n00:00:01,123 --> 00:00:03,234\r\nChào bạn\r\n",
);
const hls = (tag) =>
  c.parseMedia("hls", "#EXTM3U\n" + tag + "\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST")
    .blocked;
assert.equal(hls("#EXT-X-DISCONTINUITY-SEQUENCE:0"), "");
assert.deepEqual(
  [
    ...c.parseMedia(
      "hls",
      '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Tiếng Việt, 2.0",URI="https://x.example.org/expire,ip/a.m3u8"\n#EXT-X-STREAM-INF:CODECS="avc1.640028,mp4a.40.2",RESOLUTION=1920x1080,AUDIO="a"\nv.m3u8',
    ).children,
  ],
  ["https://x.example.org/expire,ip/a.m3u8", "v.m3u8"],
);
for (const tag of [
  "DISCONTINUITY",
  "BYTERANGE:10@0",
  "GAP",
  "PART:DURATION=1",
  "PART-INF:PART-TARGET=1",
  "PRELOAD-HINT:TYPE=PART",
  'MAP:URI="i.mp4",BYTERANGE="9@0"',
])
  assert.match(hls("#EXT-X-" + tag), /Chưa hỗ trợ/, tag);
const T = '<SegmentTemplate media="$Number$.m4s" initialization="i.mp4"/>';
const dash = (video, audio) =>
  c.parseMedia(
    "dash",
    '<MPD><Period><AdaptationSet contentType="video">' +
      video +
      '<Representation id="1" height="720"/></AdaptationSet><AdaptationSet contentType="audio">' +
      audio +
      '<Representation id="2"/></AdaptationSet></Period></MPD>',
  );
assert.equal(dash(T, T).blocked, "");
assert.match(dash(T, "").blocked, /Âm thanh DASH/);
assert(dash("", T).blocked && dash("", T).variants[0].disabled);
console.log("HLS DASH DRM VTT OK");
