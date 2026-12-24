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
// Partial or late player responses retain the title/duration when present.
const lateTitle = call(
  "parsePlayback(input)",
  JSON.stringify({
    mediaStreamingData: {
      serializedHouseBrandPlayerResponse: JSON.stringify({
        videoDetails: { title: "  Lecture.mp4  ", lengthSeconds: "91" },
        streamingData: { formats: {} },
      }),
    },
  }),
);
assert.deepEqual(
  [lateTitle.title, lateTitle.duration, lateTitle.streams.length],
  ["Lecture.mp4", 91, 0],
);
const broken = call(
  "parsePlayback(input)",
  JSON.stringify({
    mediaMetadata: { title: "Fallback.mp4", duration: "33s" },
    mediaStreamingData: {
      serializedHouseBrandPlayerResponse: "malformed",
      formatStreamingData: {
        progressiveTranscodes: [{ itag: 22, url: media(22) }],
      },
    },
  }),
);
assert.deepEqual(
  [broken.title, broken.duration, broken.streams.length],
  ["Fallback.mp4", 33, 1],
);

const webm = call(
  "parsePlayback(input)",
  JSON.stringify({
    mediaStreamingData: {
      formatStreamingData: {
        adaptiveTranscodes: [
          { itag: 248, url: media(248), mimeType: "video/webm" },
          { itag: 251, url: media(251) },
          { itag: 313, url: media(313) },
        ],
      },
    },
  }),
);
assert.deepEqual(
  webm.streams.map((s) => [s.itag, s.kind, s.height, s.ext]),
  [
    [248, "video", 1080, "webm"],
    [251, "audio", 0, "weba"],
    [313, "video", 2160, "webm"],
  ],
);
assert.equal(call("bestDriveQuality(input)", webm.streams), "v313");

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

// Automatic choice: complete, fresh tracks; user quality cap and merge preference.
assert.equal(call("bestDriveQuality(input)", first.streams), "v137");
assert.equal(call("bestDriveQuality(input,720)", first.streams), "v22");
assert.equal(call("bestDriveQuality(input,0,false)", first.streams), "v22");
assert.equal(
  call(
    "bestDriveQuality(input)",
    first.streams.filter((s) => s.kind === "video"),
  ),
  "original",
);
assert.equal(
  call(
    "bestDriveQuality(input)",
    first.streams.map((s) => (s.itag === 137 ? { ...s, expires: 1 } : s)),
  ),
  "v22",
);
assert.equal(
  call(
    "bestDriveQuality(input)",
    first.streams.map((s) => ({ ...s, expires: 1 })),
  ),
  "original",
);
for (const [address, id] of [
  [
    "https://drive.google.com/file/d/1OpenFileForTheTest0000000001/view",
    "1OpenFileForTheTest0000000001",
  ],
  ["https://drive.google.com/drive/folders/1OpenFileForTheTest0000000001", ""],
  ["https://example.org/file/d/1OpenFileForTheTest0000000001/view", ""],
  [
    "https://drive.google.com.evil.test/file/d/1OpenFileForTheTest0000000001/view",
    "",
  ],
])
  assert.equal(call("driveFileId(input)", address), id);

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
  {
    expires: 0x69800000 * 1000,
    video: "1234567890123",
    seconds: 31,
    lines: 720,
    part: "video",
  },
);
assert.equal(facts({ vencode_tag: "dash_ln_heaac_vbr3_audio" }).part, "audio");
assert.deepEqual(
  facts({ vencode_tag: "xpv_progressive.FACEBOOK..C3.360.sve_sd" }),
  { expires: 0x69800000 * 1000, video: "", seconds: 0, lines: 360, part: "" },
);
const whole = (u) => call("fileAddress(input)", u);
assert.equal(
  whole("https://a.fbcdn.net/a.mp4?x=%2B&bytestart=9&byteend=99&oh=1"),
  "https://a.fbcdn.net/a.mp4?x=%2B&oh=1",
);
assert.equal(
  whole("https://a.fbcdn.net/a.mp4?bytestart=9&byteend=99"),
  "https://a.fbcdn.net/a.mp4",
);
for (const same of [
  "https://a.fbcdn.net/a.mp4?x=%2B&oh=1",
  "https://cdn.example.org/a.mp4?bytestart=9&byteend=99",
])
  assert.equal(whole(same), same);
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
// Legacy records do not change link export, and preview links are never exposed.
for (const state of [
  { state: "DOWNLOAD_ALLOWED" },
  { state: "DOWNLOAD_RESTRICTED" },
  { state: "AUTH_REQUIRED" },
  { state: "PERMISSION_UNKNOWN" },
  null,
  undefined,
]) {
  const l = list([drive(state), { type: "mp4", url: media(22) }]);
  assert.equal(l.count, 1);
  assert.match(
    l.text,
    /Link: https:\/\/drive.google.com\/uc\?export=download&id=ID1/,
  );
  assert(!l.text.includes("videoplayback"));
  assert.match(l.text, /TRANG: Trang mẫu/);
}
assert.equal(list([{ type: "mp4", url: media(22) }]).count, 0);
const selectedAccount = drive();
selectedAccount.drive.user = "1";
selectedAccount.drive.key = "k-1";
const accountLinks = list([selectedAccount]).text;
assert(
  accountLinks.includes(
    "Link: https://drive.google.com/uc?export=download&id=ID1&authuser=1&resourcekey=k-1",
  ),
);
assert(
  accountLinks.includes(
    "Trang xem: https://drive.google.com/file/d/ID1/view?authuser=1&resourcekey=k-1",
  ),
);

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

// The suggestion reflects detection, not a promise that Google will download.
const offer = (access) =>
  call("adapterFor('drive.google.com').getDownloadCapability(input)", {
    type: "drive",
    drive: {},
    access,
  });
for (const old of [
  null,
  { state: "DOWNLOAD_ALLOWED" },
  { state: "DOWNLOAD_RESTRICTED" },
])
  assert.deepEqual(offer(old), { state: "UNKNOWN", offer: true });
assert.equal(
  call("driveAddress('view',input)", { id: "ID1", user: "1", key: "k-1" }),
  "https://drive.google.com/file/d/ID1/view?authuser=1&resourcekey=k-1",
);
// Explicit download opens the official endpoint once and never fetches previews.
(async () => {
  const opened = [],
    states = [];
  let network = 0;
  ctx.fetch = async () => {
    network++;
    throw Error("Unexpected request");
  };
  ctx.chrome.downloads = {
    download: async () => {
      network++;
      throw Error("Unexpected download");
    },
  };
  ctx.chrome.tabs = { create: async (options) => opened.push(options) };
  ctx.update = async (...args) => states.push(args);
  ctx.target = {
    name: "Lesson",
    drive: {
      id: "1OpenFileForTheTest0000000001",
      user: "1",
      key: "k-1",
      streams: first.streams,
    },
  };
  for (const quality of ["original", "auto", undefined]) {
    ctx.q = quality;
    await vm.runInContext("startDrive('job:1',target,{quality:q})", ctx);
  }
  for (const entry of opened) {
    assert.equal(
      entry.url,
      "https://drive.google.com/uc?export=download&id=1OpenFileForTheTest0000000001&authuser=1&resourcekey=k-1",
    );
    assert.equal(entry.active, true);
  }
  assert.equal(opened.length, 3);
  assert.equal(states.length, 3);
  assert(states.every((s) => s[1] === "external" && s[2].driveOfficial));
  for (const quality of ["v137", "audio"]) {
    ctx.q = quality;
    await assert.rejects(
      vm.runInContext("startDrive('job:1',target,{quality:q})", ctx),
      /ERR_DRIVE_OFFICIAL_ONLY/,
    );
  }
  await assert.rejects(
    vm.runInContext("startDrive('job:1',{drive:{id:'invalid'}},{})", ctx),
    /ERR_INVALID_MEDIA_URL/,
  );
  assert.equal(opened.length, 3);
  assert.equal(network, 0);
  console.log(
    "Drive metadata, official download only, no permission requests or preview export, Facebook tags OK",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
