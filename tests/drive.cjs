// Google Drive answers, choices, link list and Facebook names, without a browser.
const fs = require("fs"),
  vm = require("vm"),
  path = require("path"),
  assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "../extension") + "/";
const ctx = vm.createContext({
  URL,
  URLSearchParams,
  TextDecoder,
  AbortSignal,
  atob,
  console,
  setTimeout,
  chrome: {
    runtime: {
      getManifest: () => ({ version: "9.9.9" }),
      onMessage: { addListener() {} },
    },
  },
});
for (const f of "shared provider analysis subtitles tasks adapters drive-formats drive links".split(
  " ",
))
  vm.runInContext(fs.readFileSync(dir + f + ".js", "utf8"), ctx);
ctx.input = null;
const call = (code, input) => {
  ctx.input = input;
  const r = vm.runInContext(code, ctx);
  return r === undefined ? r : JSON.parse(JSON.stringify(r));
};
const media = (itag, more = "") =>
  `https://rr1---sn-abc.c.drive.google.com/videoplayback?id=f&itag=${itag}&expire=4000000000&sig=S${more}`;
const f = (itag, mimeType, more = {}) => ({
  itag,
  url: media(itag),
  mimeType,
  ...more,
});
const AVC = 'video/mp4; codecs="avc1.640028"',
  BOTH = 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
  AAC = 'audio/mp4; codecs="mp4a.40.2"';
const brand = JSON.stringify({
  streamingData: {
    formats: [
      f(18, BOTH, { width: 640, height: 360, approxDurationMs: "61000" }),
      f(22, BOTH, { width: 1280, height: 720 }),
    ],
    adaptiveFormats: [
      f(137, AVC, { width: 1920, height: 1080, fps: 30, contentLength: "900" }),
      f(136, AVC, { width: 1280, height: 720, contentLength: "500" }),
      f(140, AAC, { contentLength: "100" }),
      f(251, 'audio/webm; codecs="opus"', { contentLength: "90" }),
      { itag: 299, signatureCipher: "s=1" },
      { itag: 135, url: "https://evil.example.org/videoplayback?itag=135" },
      { itag: 134, url: media(134).replace("https", "http") },
    ],
  },
});
const first = call(
  "parsePlayback(input)",
  ")]}'\n" +
    JSON.stringify({
      mediaStreamingData: { serializedHouseBrandPlayerResponse: brand },
      mediaMetadata: { title: "Bài 1.mp4" },
    }),
);
assert.equal(first.title, "Bài 1.mp4");
assert.equal(first.duration, 61);
assert.deepEqual(
  first.streams.map((s) => [s.itag, s.kind, s.height, s.size, s.ext]),
  [
    [18, "av", 360, 0, "mp4"],
    [22, "av", 720, 0, "mp4"],
    [137, "video", 1080, 900, "mp4"],
    [136, "video", 720, 500, "mp4"],
    [140, "audio", 0, 100, "m4a"],
    [251, "audio", 0, 90, "weba"],
  ],
);
assert.equal(first.streams[2].url, media(137), "the address is never changed");
// The second shape that Google uses.
const second = call(
  "parsePlayback(input)",
  JSON.stringify({
    mediaMetadata: { title: "B.mkv", duration: "184.680s" },
    mediaStreamingData: {
      formatStreamingData: {
        progressiveTranscodes: [
          { itag: 18, url: media(18), transcodeMetadata: { height: 360 } },
        ],
        adaptiveTranscodes: [
          {
            itag: 137,
            url: media(137),
            transcodeMetadata: {
              mimeType: "video/mp4",
              width: 1920,
              height: 1080,
              contentLength: "900",
              videoCodecString: "avc1.640028",
            },
          },
          {
            itag: 140,
            url: media(140),
            transcodeMetadata: {
              mimeType: "audio/mp4",
              audioCodecString: "mp4a.40.2",
            },
          },
        ],
      },
    },
  }),
);
assert.deepEqual(
  [second.duration, second.streams.map((s) => s.kind)],
  [185, ["av", "video", "audio"]],
);
assert.deepEqual(call("parsePlayback('{}')").streams, []);
// One row for each height. Ready files win, a pair takes the matching sound.
const rows = call("driveChoices(input)", first.streams);
assert.deepEqual(
  rows.map((c) => [c.id, c.parts.map((p) => p.itag), c.size]),
  [
    ["v137", [137, 140], 1000],
    ["v22", [22], 0],
    ["v18", [18], 0],
    ["audio", [140], 100],
  ],
);
assert.match(rows[0].label, /^1080p · Full HD · H\.264 · tự ghép tiếng$/);
assert.match(
  call(
    "driveChoices(input)",
    first.streams.filter((s) => s.itag === 137),
  )[0].label,
  /không có tiếng/,
);

// The answers of the official download page.
const page = (html) =>
  call("readDrivePage(input,'https://drive.usercontent.google.com/x')", html);
const form = (action) =>
  `<span class="uc-name-size"><a href="/open?id=1">B&#224;i &amp; 1.mp4</a> (1.5G)</span>
  <form id="download-form" action="${action}" method="get"><input type="submit" value="x"/><input type="hidden" name="id" value="ID1"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="u-1"></form>`;
const big = page(form("https://drive.usercontent.google.com/download"));
assert.deepEqual(big, {
  name: "Bài & 1.mp4",
  size: 1610612736,
  state: "open",
  url: "https://drive.usercontent.google.com/download?id=ID1&confirm=t&uuid=u-1",
  unscanned: true,
});
assert.equal(page(form("https://evil.example.org/x")).state, "denied");
assert.equal(
  page("<title>Google Drive - Quota exceeded</title>").state,
  "quota",
);
const locked = page(
  '<p class="uc-error-caption">Sorry</p><p class="uc-error-subcaption">The owner <b>hasn\'t</b> given you permission</p>',
);
assert.deepEqual(
  [locked.state, locked.note],
  ["denied", "Sorry The owner hasn't given you permission"],
);
assert.equal(
  call("headerName(input)", "attachment; filename*=UTF-8''B%C3%A0i.mp4"),
  "Bài.mp4",
);

// Facebook: the address says which video, how long and which track.
const tag = (v) =>
  "https://video-a.xx.fbcdn.net/o1/v/t2/f2/m366/a.mp4?efg=" +
  encodeURIComponent(Buffer.from(JSON.stringify(v)).toString("base64")) +
  "&oe=69800000";
const facts = (v) => call("mediaTag(input)", tag(v));
assert.deepEqual(
  facts({
    vencode_tag: "dash_h264-basic-gen2_720p",
    video_id: "1234567890123",
    duration_s: 31,
  }),
  { video: "1234567890123", seconds: 31, lines: 720, part: "video" },
);
assert.equal(
  facts({ vencode_tag: "dash_ln_heaac_vbr3_audio" }).part,
  "audio",
);
assert.deepEqual(
  facts({ vencode_tag: "xpv_progressive.FACEBOOK..C3.360.sve_sd" }),
  { video: "", seconds: 0, lines: 360, part: "" },
);
assert.equal(
  call("mediaTag(input)", "https://a.fbcdn.net/a.mp4?efg=broken"),
  null,
);
assert.equal(
  call("mediaTag(input)", "https://cdn.example.org/a.mp4?efg=e30="),
  null,
);

// The TXT list.
const drive = (access) => ({
  type: "drive",
  url: "https://drive.google.com/file/d/ID1/view",
  name: "Bài 1.mp4",
  drive: { id: "ID1", duration: 61, streams: first.streams },
  access,
});
const list = (items, names = {}) =>
  call("linkList([input])", {
    page: "https://site.example.org/",
    title: "Trang\nmẫu",
    items,
    names,
  });
const open = list([drive({ state: "open", size: 5 })]);
assert.equal(open.count, 7);
for (const s of first.streams) assert(open.text.includes("Link: " + s.url));
assert.match(open.text, /Chất lượng: 1080p/);
assert.match(open.text, /TRANG: Trang mẫu/);
for (const state of ["denied", "quota", "login", undefined]) {
  const shut = list([
    drive(state && { state }),
    { type: "mp4", url: media(22) },
  ]);
  assert.equal(shut.count, 1);
  assert(!/videoplayback|export=download/.test(shut.text), state);
}
const mixed = list(
  [
    {
      type: "mp4",
      url: tag({ video_id: "1234567890123", duration_s: 31 }),
      size: 9,
    },
    { type: "hls", url: "https://a.example.org/m.m3u8" },
    { type: "mp4", url: "https://a.example.org/no.mp4", unverified: true },
    { type: "hls", url: "https://a.example.org/no.m3u8", blockedByPlayer: 1 },
  ],
  { 1234567890123: "Lan - Nấu phở" },
);
assert.equal(mixed.count, 2);
assert.match(mixed.text, /Tên: Lan - Nấu phở/);
assert.match(mixed.text, /Hết hạn: /);
assert.match(mixed.text, /Companion \(playlist HLS\)/);
assert(!mixed.text.includes("no.m"));
assert.match(list([]).text, /Chưa có link/);
console.log("Drive formats, permission page, link list, Facebook tags OK");
