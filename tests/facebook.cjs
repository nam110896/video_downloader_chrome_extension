// Facebook names and link list, without a browser.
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
for (const f of "shared provider analysis subtitles tasks adapters links".split(
  " ",
))
  vm.runInContext(fs.readFileSync(dir + f + ".js", "utf8"), ctx);
ctx.input = null;
const call = (code, input) => {
  ctx.input = input;
  const r = vm.runInContext(code, ctx);
  return r === undefined ? r : JSON.parse(JSON.stringify(r));
};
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
const list = (items, names = {}) =>
  call("linkList([input])", {
    page: "https://site.example.org/",
    title: "Trang\nmẫu",
    items,
    names,
  });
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

const retired = [
  { type: "mp4", url: "https://a.googlevideo.com/video.mp4" },
  {
    type: "mp4",
    url: "https://a.example.org/movie.mp4",
    iframe: "https://www.youtube-nocookie.com",
  },
  { type: "mp4", url: "https://drive.google.com/file/d/fixture/view" },
];
assert.equal(list(retired).count, 0);
console.log("Facebook metadata, link list and excluded sources OK");
