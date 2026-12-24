// Qualities, shared audio and subtitles. Every fixture here is written by hand.
const fs = require("fs"),
  vm = require("vm"),
  path = require("path"),
  assert = require("node:assert/strict"),
  { JSDOM } = require("jsdom");
const dir = path.join(__dirname, "../extension");
const plain = (v) => JSON.parse(JSON.stringify(v));

// 1. Pure functions.
const c = vm.createContext({
  Intl,
  URL,
  DOMParser: new JSDOM("").window.DOMParser,
});
for (const f of ["shared.js", "analysis.js", "subtitles.js"])
  vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), c);

const master = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="lo",NAME="Tiếng Việt",LANGUAGE="vi",DEFAULT=YES,URI="a-lo.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="hi",NAME="Tiếng Việt",LANGUAGE="vi",DEFAULT=YES,URI="a-hi.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="hi",NAME="English",LANGUAGE="en",URI="en-hi.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Tiếng Việt",LANGUAGE="vie",URI="sub/vi.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="English (auto-generated)",LANGUAGE="en",URI="sub/en.m3u8"
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="CC",INSTREAM-ID="CC1"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,FRAME-RATE=59.940,CODECS="avc1.64002a,mp4a.40.2",AUDIO="lo",SUBTITLES="s"
1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5100000,RESOLUTION=1920x1080,FRAME-RATE=59.940,CODECS="avc1.64002a,mp4a.40.2",AUDIO="hi",SUBTITLES="s"
1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720,FRAME-RATE=30,CODECS="vp09.00.40.08,mp4a.40.2",AUDIO="hi"

720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720,FRAME-RATE=30,CODECS="vp09.00.40.08,mp4a.40.2",AUDIO="hi"
https://backup.example.org/720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=854x480,CODECS="avc1.4d401f,mp4a.40.2"
480.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=360x640,CODECS="avc1.4d401f"
360.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=300000
low.m3u8`;
const h = plain(c.parseMedia("hls", master));
assert.deepEqual(
  h.variants.map((v) => [v.id, v.label, v.fps, v.codec, v.audio]),
  [
    ["1", "1080p60 · Full HD · H.264 · 5100 kb/s", 59.94, "h264", "separate"],
    ["2", "720p · HD · VP9 · 2000 kb/s", 30, "vp9", "separate"],
    ["4", "480p · Tiêu chuẩn · H.264 · 900 kb/s", 0, "h264", "embedded"],
    [
      "5",
      "360p · Trung bình · H.264 · 500 kb/s · không có tiếng",
      0,
      "h264",
      "none",
    ],
    ["6", "Video · 300 kb/s", 0, "unknown", "unknown"],
  ],
);
assert.deepEqual(
  plain(c.audioChoices(h.audios)).map((a) => [a.id, a.lang]),
  [
    ["0", "vi"],
    ["2", "en"],
  ],
);
assert.deepEqual(
  h.subtitles.map((s) => [s.lang, s.kind, s.uris[0]]),
  [
    ["vi", "UNKNOWN", "sub/vi.m3u8"],
    ["en", "AUTO_GENERATED_CAPTIONS", "sub/en.m3u8"],
  ],
);
// Without metadata nothing is invented.
const bare =
  "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\na.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2\nb.m3u8";
assert.deepEqual(
  plain(c.parseMedia("hls", bare)).variants.map((v) => [v.height, v.fps]),
  [
    [0, 0],
    [0, 0],
  ],
);
const T = '<SegmentTemplate media="$Number$.m4s" initialization="i.mp4"/>';
const mpd = plain(
  c.parseMedia(
    "dash",
    `<MPD><BaseURL>base/</BaseURL><Period>
<AdaptationSet mimeType="video/mp4" frameRate="60000/1001">${T}<Representation id="a" width="1920" height="1080" bandwidth="4000000" codecs="avc1.64002a"/><Representation id="b" width="1920" height="1080" bandwidth="4000000" codecs="avc1.64002a"/><Representation id="c" width="1280" height="720" frameRate="25" bandwidth="2000000" codecs="hvc1.1.6"/></AdaptationSet>
<AdaptationSet mimeType="audio/mp4" lang="vi">${T}<Representation id="v1" bandwidth="64000"/><Representation id="v2" bandwidth="128000"/></AdaptationSet>
<AdaptationSet mimeType="text/vtt" lang="vi"><Label>Thủ công</Label><Role value="subtitle"/><Representation id="s1"><BaseURL>vi.vtt</BaseURL></Representation></AdaptationSet>
<AdaptationSet mimeType="application/ttml+xml" lang="en"><Representation id="s2"><BaseURL>en.ttml</BaseURL></Representation></AdaptationSet>
<AdaptationSet contentType="text" mimeType="application/mp4" codecs="stpp" lang="ja">${T}<Representation id="s3"/></AdaptationSet>
</Period></MPD>`,
  ),
);
assert.deepEqual(
  mpd.variants.map((v) => [v.id, v.label, v.audio]),
  [
    ["a", "1080p60 · Full HD · H.264 · 4000 kb/s", "separate"],
    ["c", "720p · HD · HEVC · 2000 kb/s", "separate"],
  ],
);
assert.deepEqual(
  plain(c.audioChoices(mpd.audios)).map((a) => a.id),
  ["v2"],
);
assert.deepEqual(
  mpd.subtitles.map((s) => [s.format, s.lang, s.kind, !!s.disabled, s.uris]),
  [
    ["vtt", "vi", "MANUAL_CAPTIONS", false, ["base/", "vi.vtt"]],
    ["ttml", "en", "UNKNOWN", false, ["base/", "en.ttml"]],
    ["mp4", "ja", "UNKNOWN", true, ["base/"]],
  ],
);
assert.equal(c.trackKind("Tiếng Anh (bản dịch)"), "TRANSLATED_CAPTIONS");

const VTT = `WEBVTT - fixture

STYLE
::cue { color: red }

NOTE không phải lời thoại

1
00:01.123 --> 00:03.234 line:10%
<v.loud Nguyễn Văn A>Chào &lt;bạn&gt; &amp; <i>mọi người</i></v>
dòng hai

00:00:03.000 --> 00:00:04.005
<c.yellow>Chồng lên</c> câu trước

00:00:03.000 --> 00:00:04.005
<c.yellow>Chồng lên</c> câu trước

hỏng --> 00:09.000
mất mốc
`;
const v = c.parseSubtitle(VTT);
assert.equal(v.skipped, 1);
const cues = c.mergeCues(v.cues);
assert.equal(cues.length, 2);
const srt = c.exportCues(cues, "srt");
assert.equal(
  srt,
  "1\r\n00:00:01,123 --> 00:00:03,234\r\nNguyễn Văn A: Chào <bạn> & <i>mọi người</i>\r\ndòng hai\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,005\r\nChồng lên câu trước\r\n",
);
const vtt = c.exportCues(cues, "vtt", "vi");
assert.match(
  vtt,
  /^WEBVTT\nLanguage: vi\n\n00:00:01\.123 --> 00:00:03\.234\n<v Nguyễn Văn A>Chào &lt;bạn&gt; &amp; <i>mọi người<\/i>/,
);
assert.deepEqual(plain(c.parseSubtitle(vtt).cues), plain(cues));
const back = c.parseSubtitle(srt);
assert.equal(back.type, "srt");
assert.deepEqual(
  plain(back.cues).map((x) => [x.start, x.end]),
  plain(cues).map((x) => [x.start, x.end]),
);
assert.equal(
  c.exportCues(cues, "plain"),
  "Nguyễn Văn A: Chào <bạn> & mọi người\ndòng hai\r\nChồng lên câu trước\r\n",
);
assert.match(c.exportCues(cues, "timed"), /^\[00:00:01\.123\] Nguyễn/);
assert.match(
  c.exportCues(cues, "structured"),
  /Segment: 1\r\nStart: 00:00:01\.123\r\nEnd: 00:00:03\.234\r\nSpeaker: Nguyễn Văn A\r\nText: Chào[\s\S]*Segment: 2\r\nStart: [^\r]*\r\nEnd: [^\r]*\r\nText: Chồng/,
);
const json = JSON.parse(c.exportCues(cues, "json", "vi"));
assert.equal(json.language, "vi");
assert(!("speaker" in json.segments[1]));
const ttml = c.parseSubtitle(
  `<?xml version="1.0" encoding="utf-8"?><tt xmlns="http://www.w3.org/ns/ttml" ttp:frameRate="25" xml:lang="vi"><head><ttm:agent xml:id="s1" type="person"><ttm:name type="full">Lan</ttm:name></ttm:agent></head><body><div begin="10s"><p begin="00:00:01.250" end="00:00:02:05" ttm:agent="s1">Xin <span>chào</span><br/> hai &#x1EA1;</p><p begin="3s" dur="500ms">k</p><p begin="9s">thiếu mốc cuối</p></div></body></tt>`,
);
assert.deepEqual(plain(ttml.cues), [
  { start: 11250, end: 12200, text: "Xin chào\nhai ạ", speaker: "Lan" },
  { start: 13000, end: 13500, text: "k", speaker: "" },
]);
assert.equal(ttml.skipped, 1);
for (const bad of ["<html><body>x</body></html>", "", "#EXTM3U", '{"a":1}'])
  assert.throws(() => c.parseSubtitle(bad), /ERR_SUBTITLE_PARSE_FAILED/);
assert.throws(
  () => c.parseSubtitle('<!DOCTYPE x [<!ENTITY a "b">]><tt></tt>'),
  /ERR_SUBTITLE_PARSE_FAILED/,
);
assert.throws(() => c.toSrt(VTT), /CONVERSION_FAILED/);

// 2. The service worker, with a fake network and fake downloads.
const files = {
  "https://cdn.example.org/m.m3u8?token=SECRET": master,
  "https://cdn.example.org/sub/vi.m3u8":
    "#EXTM3U\n#EXTINF:2,\nvi0.vtt\n#EXTINF:2,\nvi1.vtt\n#EXT-X-ENDLIST",
  "https://cdn.example.org/sub/vi0.vtt":
    "WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:900000\n\n00:01.000 --> 00:03.000\nMột",
  "https://cdn.example.org/sub/vi1.vtt":
    "WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:1080000\n\n00:00.500 --> 00:01.500\nHai",
  "https://cdn.example.org/sub/en.m3u8": 403,
  "https://cdn.example.org/page.vtt": VTT,
  "https://cdn.example.org/fake.vtt": "<html>login</html>",
  "https://cdn.example.org/blank.vtt":
    "WEBVTT\n\n00:01.000 --> 00:02.000\n<i></i>",
};
const data = {},
  local = {},
  saved = [],
  fetched = [],
  native = [];
let listener,
  handler,
  breakSave = false,
  fromPort;
const event = { addListener() {}, hasListener: () => true };
const area = (box) => ({
  async get(k) {
    if (k && typeof k === "object" && !Array.isArray(k))
      return { ...k, ...box };
    return structuredClone(box);
  },
  async set(x) {
    Object.assign(box, structuredClone(x));
  },
  async remove(k) {
    delete box[k];
  },
});
const chrome = {
  storage: { session: area(data), local: area(local) },
  action: { async setBadgeText() {} },
  alarms: { onAlarm: event },
  runtime: {
    id: "local",
    getURL: (n) => n,
    onInstalled: event,
    onStartup: event,
    onMessage: { addListener: (f) => (listener = f) },
    connectNative: () => ({
      onMessage: { addListener: (f) => (fromPort = f) },
      onDisconnect: { addListener() {} },
      disconnect() {},
      postMessage(m) {
        native.push(m);
        queueMicrotask(() =>
          fromPort({
            ok: true,
            progress: true,
            oneClick: true,
            turbo: true,
            multi: true,
            control: true,
          }),
        );
      },
    }),
  },
  permissions: { contains: async () => true },
  tabs: {
    get: async () => ({ url: "https://site.example.org/x" }),
    onRemoved: event,
  },
  scripting: {
    executeScript: async () => [
      {
        frameId: 0,
        result: [
          {
            area: 9,
            url: "",
            blob: true,
            tracks: [
              {
                url: "https://cdn.example.org/page.vtt",
                lang: "vi",
                label: "Thủ công",
              },
              {
                url: "https://cdn.example.org/page.vtt",
                lang: "vi",
                label: "Thủ công",
              },
              { url: "http://192.168.1.1/a.vtt", lang: "en", label: "" },
              { url: "http://localhost/a.vtt", lang: "en", label: "" },
              { url: "file:///etc/a.vtt", lang: "en", label: "" },
            ],
          },
        ],
      },
    ],
  },
  downloads: {
    onChanged: event,
    async search({ id }) {
      return id ? [saved[id - 1]] : [];
    },
    async download(o) {
      const [head, body] = o.url.split(",");
      assert.match(
        head,
        /^data:(text\/plain|application\/json);charset=utf-8;base64$/,
      );
      const bytes = Buffer.from(body, "base64");
      saved.push({
        name: o.filename,
        text: bytes.toString("utf8"),
        state: breakSave ? "interrupted" : "complete",
        error: breakSave ? "FILE_NO_SPACE" : undefined,
        exists: true,
        fileSize: bytes.length,
      });
      return saved.length;
    },
  },
  webRequest: {
    onBeforeRequest: event,
    onErrorOccurred: event,
    onResponseStarted: {
      addListener: (f) => (handler = f),
      hasListener: () => true,
    },
  },
};
const ctx = vm.createContext({
  chrome,
  URL,
  Intl,
  btoa,
  crypto,
  setTimeout,
  clearTimeout,
  console: { ...console, warn() {} },
  AbortSignal,
  TextDecoder,
  TextEncoder,
  fetch: async (url, options) => {
    fetched.push(url);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    const body = files[url];
    return typeof body === "string"
      ? new Response(body)
      : new Response("", { status: body || 404 });
  },
  importScripts(...names) {
    for (const f of names)
      vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx);
  },
});
vm.runInContext(fs.readFileSync(path.join(dir, "worker.js"), "utf8"), ctx);
const msg = (action, id, options = {}) =>
  new Promise((res) =>
    listener(
      { action, id, tab: 5, title: "Phim thử: Tập 1", ...options },
      { url: "index.html", id: "local" },
      res,
    ),
  );
const seen = (url, type = "media", extra = []) =>
  handler({
    url,
    type,
    tabId: 5,
    frameId: 0,
    parentFrameId: -1,
    statusCode: 200,
    ip: "8.8.8.8",
    responseHeaders: extra,
  });
(async () => {
  seen("https://cdn.example.org/m.m3u8?token=SECRET");
  seen("https://cdn.example.org/fake.vtt", "media", [
    { name: "Content-Language", value: "ja" },
  ]);
  seen("https://cdn.example.org/blank.vtt");
  seen("https://cdn.example.org/x", "media", [
    { name: "Content-Type", value: "application/ttml+xml" },
  ]);
  await vm.runInContext("flushAll()", ctx);
  const items = () => data.tab5.items;
  const find = (t) => items().find((x) => x.url.includes(t));
  assert.deepEqual(
    items().map((x) => x.type),
    ["hls", "vtt", "vtt", "ttml"],
  );
  assert((await msg("scan")).ok);
  assert((await msg("scan")).ok);
  assert.equal(items().length, 5);
  assert.deepEqual(find("page.vtt").track, { lang: "vi", name: "Thủ công" });
  assert(!JSON.stringify(items()).includes("192.168"));
  const movie = find("m.m3u8").id;
  const before = fetched.length;
  assert((await msg("analyze", movie)).ok);
  assert.equal(fetched.length, before + 1);
  assert.equal(
    find("m.m3u8").analysis.subtitles[0].url,
    "https://cdn.example.org/sub/vi.m3u8",
  );

  // Only subtitles, two languages. One is refused and says so.
  const refs = [{ sub: 0 }, { sub: 1 }];
  const r = await msg("subtitles", movie, {
    subtitles: { refs, format: "srt" },
  });
  assert.deepEqual(plain(r.data), [
    {},
    { error: "ERR_SUBTITLE_ACCESS_DENIED" },
  ]);
  assert.equal(saved.at(-1).name, "Phim thử Tập 1_vi.srt");
  assert.equal(
    saved.at(-1).text,
    "1\r\n00:00:01,000 --> 00:00:03,000\r\nMột\r\n\r\n2\r\n00:00:02,500 --> 00:00:03,500\r\nHai\r\n",
  );
  assert.equal(data["subs:" + movie].state, "failed");
  assert.equal(native.length, 0);

  const one = async (ref, format) => {
    const res = await msg("subtitles", movie, {
      subtitles: { refs: [ref], format },
    });
    return res.ok ? res.data[0].error : res.error;
  };
  assert.equal(await one({ item: find("page.vtt").id }, "plain"), undefined);
  assert.equal(saved.at(-1).name, "Phim thử Tập 1_vi_transcript.txt");
  assert.match(saved.at(-1).text, /Nguyễn Văn A: Chào/);
  assert.equal(data["subs:" + movie].rows[0].skipped, 1);
  assert.equal(
    await one({ item: find("fake.vtt").id }, "srt"),
    "ERR_SUBTITLE_PARSE_FAILED",
  );
  assert.equal(
    await one({ item: find("blank.vtt").id }, "timed"),
    "ERR_TRANSCRIPT_NOT_FOUND",
  );
  assert.equal(await one({ sub: 9 }, "srt"), "ERR_SUBTITLE_NOT_FOUND");
  assert.equal(await one({ sub: 0 }, "exe"), "ERR_SUBTITLE_CONVERSION_FAILED");
  assert.equal(
    (await msg("subtitles", movie, { subtitles: { refs: [], format: "srt" } }))
      .error,
    "ERR_SUBTITLE_NOT_FOUND",
  );
  breakSave = true;
  assert.equal(await one({ sub: 0 }, "vtt"), "ERR_SUBTITLE_DOWNLOAD_FAILED");
  breakSave = false;

  // Subtitles are off by default, and on they come before the video.
  const count = saved.length;
  const finish = async () => {
    fromPort({ state: "downloading", progress: 1 });
    fromPort({
      mediaQuality: {
        phase: "verified",
        height: 720,
        width: 1280,
        audio: true,
        audioMode: "separate",
        converted: true,
        declared: 1080,
      },
    });
    for (const state of ["merging", "completed"])
      fromPort({ state, progress: 98 });
    await vm.runInContext("queue", ctx);
    vm.runInContext("ports.clear()", ctx);
  };
  assert((await msg("download", movie, { quality: "1" })).ok);
  assert.equal(saved.length, count);
  assert.deepEqual(
    [native.at(-1).quality, native.at(-1).audio, native.at(-1).container],
    ["1", "auto", "mp4"],
  );
  await finish();
  assert.equal(data["job:" + movie].mediaQuality.declared, 1080);
  local.mkv = true;
  assert(
    (
      await msg("download", movie, {
        quality: "2",
        audio: "2",
        subtitles: { refs, format: "vtt" },
      })
    ).ok,
  );
  assert.equal(saved.length, count + 1);
  assert.match(saved.at(-1).text, /^WEBVTT\nLanguage: vi/);
  assert.deepEqual(
    [native.at(-1).quality, native.at(-1).audio, native.at(-1).container],
    ["2", "2", "mkv"],
  );
  await finish();
  assert.equal(data["job:" + movie].state, "completed");
  assert.equal(
    (await msg("download", movie, { quality: "0" })).error,
    "ERR_QUALITY_NOT_FOUND",
  );
  assert.equal(
    (await msg("download", movie, { quality: "1", audio: "7" })).error,
    "ERR_AUDIO_NOT_FOUND",
  );
  // Old commands stay as they were.
  const report = JSON.stringify((await msg("diagnose")).data);
  for (const word of ["SECRET", "example.org", "Thủ công", "Phim thử"])
    assert(!report.includes(word), word);
  const subs = JSON.parse(report).subtitles;
  assert.deepEqual(
    subs.tracks.map((t) => [t.language, t.source, t.origin]),
    [
      ["vi", "hls", "UNKNOWN"],
      ["en", "hls", "AUTO_GENERATED_CAPTIONS"],
      ["ja", "vtt", "UNKNOWN"],
      [null, "vtt", "UNKNOWN"],
      [null, "ttml", "UNKNOWN"],
      ["vi", "vtt", "MANUAL_CAPTIONS"],
    ],
  );
  assert.equal(subs.exports[0].results[1].error, "ERR_SUBTITLE_ACCESS_DENIED");
  chrome.runtime.sendNativeMessage = async () => ({ ok: true, control: true });
  assert((await msg("merge")).ok);
  assert.deepEqual(plain(native.at(-1)), { action: "merge" });
  for (const [url, ok] of [
    ["https://cdn.example.org/a.vtt", true],
    ["https://8.8.8.8/a", true],
    ["https://[2606:4700::1111]/a", true],
    ["http://0x7f.1/a", false],
    ["http://[::1]/a", false],
    ["http://router/a", false],
    ["http://nas.local/a", false],
    ["https://u:p@example.org/a", false],
    ["data:text/vtt,WEBVTT", false],
  ])
    assert.equal(ctx.publicAddress(url), ok, url);
  console.log(
    "Qualities, shared audio, HLS/DASH/track subtitles, conversion, transcripts and redaction OK",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
