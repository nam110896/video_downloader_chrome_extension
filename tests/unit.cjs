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
        listener = f;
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
  // Companion 1.6 closes without a reply because it does not know the new fields.
  const connect = chrome.runtime.connectNative;
  chrome.runtime.connectNative = () => {
    const port = connect();
    port.postMessage = () => queueMicrotask(nativeDisconnect);
    return port;
  };
  for (const [reply, code] of [
    [{ ok: true, progress: true }, "ERR_COMPANION_UPDATE"],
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
  chrome.runtime.sendNativeMessage = async () => ({ ok: true, turbo: true });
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
    assert.equal(code("HTTP " + n + " · x"), "ERR_ACCESS_DENIED");
  assert.equal(code("HTTP 404 · x"), "ERR_NETWORK");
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
const c = vm.createContext({ DOMParser: new JSDOM("").window.DOMParser });
vm.runInContext(fs.readFileSync("analysis.js", "utf8"), c);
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
