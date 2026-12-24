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
  state: "DOWNLOAD_ALLOWED",
  url: "https://drive.usercontent.google.com/download?id=ID1&confirm=t&uuid=u-1",
  unscanned: true,
});
const foreign = page(form("https://evil.example.org/x"));
assert.deepEqual(
  [foreign.state, foreign.url],
  ["PERMISSION_UNKNOWN", undefined],
);
assert.equal(
  page("<title>Google Drive - Quota exceeded</title>").error,
  "ERR_DRIVE_QUOTA",
);
const locked = page(
  '<p class="uc-error-caption">Sorry</p><p class="uc-error-subcaption">The owner <b>hasn\'t</b> given you permission</p>',
);
assert.deepEqual(
  [locked.state, locked.error, locked.note],
  [
    "DOWNLOAD_RESTRICTED",
    "ERR_DRIVE_DENIED",
    "Sorry The owner hasn't given you permission",
  ],
);
assert.equal(
  call("headerName(input)", "attachment; filename*=UTF-8''B%C3%A0i.mp4"),
  "Bài.mp4",
);
assert.equal(
  call("headerName(input)", "attachment; filename=Lesson.webm"),
  "Lesson.webm",
);
for (const [name, mime, ext] of [
  ["Lesson", "video/webm", "webm"],
  ["Lesson", "video/quicktime; charset=binary", "mov"],
  ["Lesson.MKV", "application/octet-stream", "mkv"],
  ["Lesson", "application/octet-stream", ""],
])
  assert.equal(call("originalExtension(...input)", [name, mime]), ext);
const vague = page(
  '<p class="uc-error-subcaption">Something went wrong. Contact the owner for information about permission.</p>',
);
assert.equal(vague.state, "PERMISSION_UNKNOWN");
assert.equal(vague.error, "ERR_DRIVE_UNKNOWN");
assert.equal(call("driveAccess(input).ready", vague), false);
for (const status of [401, 403, 404])
  assert.notEqual(
    call(
      "readDrivePage(input.html, 'https://drive.google.com/uc', input.status).state",
      {
        html: form("https://drive.usercontent.google.com/download"),
        status,
      },
    ),
    "DOWNLOAD_ALLOWED",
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
const open = list([drive({ state: "DOWNLOAD_ALLOWED", size: 5 })]);
assert.equal(open.count, 7);
for (const s of first.streams) assert(open.text.includes("Link: " + s.url));
assert.match(open.text, /Chất lượng: 1080p/);
assert.match(open.text, /TRANG: Trang mẫu/);
for (const state of [
  { state: "DOWNLOAD_RESTRICTED" },
  { state: "AUTH_REQUIRED" },
  { state: "PERMISSION_UNKNOWN" },
  { state: "DOWNLOAD_ALLOWED", error: "ERR_DRIVE_UNSUPPORTED" },
  null,
  undefined,
]) {
  const shut = list([drive(state), { type: "mp4", url: media(22) }]);
  assert.equal(shut.count, 1);
  assert(
    !/videoplayback|export=download/.test(shut.text),
    JSON.stringify(state),
  );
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

// What a stored answer means. Missing is neither allowed nor refused.
const means = (access) => {
  const { state, error, pending, ready } = call("driveAccess(input)", access);
  return [state, error, pending, ready];
};
for (const none of [undefined, null])
  assert.deepEqual(means(none), ["PERMISSION_UNKNOWN", "", true, false]);
for (const odd of [{}, { state: null }, { state: "denied" }, { state: true }])
  assert.deepEqual(means(odd), [
    "PERMISSION_UNKNOWN",
    "ERR_DRIVE_UNKNOWN",
    false,
    false,
  ]);
assert.deepEqual(means({ state: "DOWNLOAD_ALLOWED" }), [
  "DOWNLOAD_ALLOWED",
  "",
  false,
  true,
]);
assert.equal(means({ state: "DOWNLOAD_RESTRICTED" })[1], "ERR_DRIVE_DENIED");
assert.equal(means({ state: "AUTH_REQUIRED" })[1], "ERR_DRIVE_LOGIN");
const offer = (access) =>
  call("adapterFor('drive.google.com').getDownloadCapability(input)", {
    type: "drive",
    drive: {},
    access,
  });
assert.deepEqual(offer({ state: "DOWNLOAD_ALLOWED" }), {
  state: "AVAILABLE",
  offer: true,
});
assert.equal(offer(null).state, "UNKNOWN");
assert.equal(offer({ state: "DOWNLOAD_RESTRICTED" }).offer, false);
assert.equal(
  call("driveAddress('view',input)", { id: "ID1", user: "1", key: "k-1" }),
  "https://drive.google.com/file/d/ID1/view?authuser=1&resourcekey=k-1",
);

// Each kind of answer, from the request to the state.
(async () => {
  ctx.setTimeout = (fn) => setTimeout(fn, 0);
  const DRIVE = "https://drive.google.com/uc";
  const answer = (status, body, headers = {}, url = DRIVE) => {
    const r = new Response(body, {
      status,
      headers: { "content-type": "text/html", ...headers },
    });
    Object.defineProperty(r, "url", { value: url });
    return r;
  };
  const refusal = (text) => `<p class="uc-error-subcaption">${text}</p>`;
  const ask = async (...replies) => {
    let n = 0;
    ctx.fetch = async () => {
      const r = replies[n++];
      if (r instanceof Error) throw r;
      return r;
    };
    const { state, error, status } = await vm.runInContext(
      "askDrive({id:'ID1'})",
      ctx,
    );
    return [state, error, status, n];
  };
  const file = (type, name) =>
    answer(200, "x", {
      "content-type": type,
      "content-disposition": `attachment; filename="${name}"`,
    });
  const U = undefined;
  const cases = [
    ["allowed", [file("video/mp4", "a.mp4")], "DOWNLOAD_ALLOWED", U, U, 1],
    [
      "no extension",
      [file("application/octet-stream", "a")],
      "DOWNLOAD_ALLOWED",
      U,
      U,
      1,
    ],
    [
      "no disposition",
      [answer(200, "x", { "content-type": "video/mp4" })],
      "DOWNLOAD_ALLOWED",
      U,
      U,
      1,
    ],
    [
      "unsupported",
      [file("application/pdf", "a.pdf")],
      "DOWNLOAD_ALLOWED",
      "ERR_DRIVE_UNSUPPORTED",
      U,
      1,
    ],
    [
      "owner",
      [
        answer(
          200,
          refusal(
            "Sorry, the owner hasn't given you permission to download this file.",
          ),
        ),
      ],
      "DOWNLOAD_RESTRICTED",
      "ERR_DRIVE_DENIED",
      U,
      1,
    ],
    [
      "owner, 403",
      [
        answer(
          403,
          refusal("Chủ sở hữu chưa cấp cho bạn quyền tải tệp này xuống."),
        ),
      ],
      "DOWNLOAD_RESTRICTED",
      "ERR_DRIVE_DENIED",
      403,
      1,
    ],
    [
      "quota",
      [
        answer(
          200,
          refusal(
            "Too many users have viewed or downloaded this file recently.",
          ),
        ),
      ],
      "DOWNLOAD_RESTRICTED",
      "ERR_DRIVE_QUOTA",
      U,
      1,
    ],
    [
      "bare 403",
      [answer(403, "<title>Error 403</title>")],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_UNKNOWN",
      403,
      1,
    ],
    [
      "new page",
      [answer(200, "<title>Google Drive</title>")],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_UNKNOWN",
      U,
      1,
    ],
    [
      "unknown words",
      [answer(200, refusal("Something went wrong."))],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_UNKNOWN",
      U,
      1,
    ],
    [
      "missing",
      [answer(404, "<title>Not found</title>")],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_MISSING",
      404,
      1,
    ],
    [
      "sign in",
      [answer(200, "", {}, "https://accounts.google.com/v3/signin")],
      "AUTH_REQUIRED",
      "ERR_DRIVE_LOGIN",
      U,
      1,
    ],
    ["401", [answer(401, "")], "AUTH_REQUIRED", "ERR_DRIVE_LOGIN", 401, 1],
    [
      "not shared",
      [answer(403, "<title>You need access</title>")],
      "AUTH_REQUIRED",
      "ERR_DRIVE_ACCESS",
      403,
      1,
    ],
    [
      "other host",
      [answer(200, "", {}, "https://proxy.example.org/")],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_UNKNOWN",
      U,
      1,
    ],
    [
      "one bad moment",
      [answer(503, ""), file("video/mp4", "a.mp4")],
      "DOWNLOAD_ALLOWED",
      U,
      U,
      2,
    ],
    [
      "server down",
      [answer(503, ""), answer(503, "")],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_CHECK",
      503,
      2,
    ],
    [
      "offline",
      [new TypeError("Failed to fetch"), new TypeError("Failed to fetch")],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_CHECK",
      U,
      2,
    ],
    [
      "timeout",
      [Object.assign(Error("late"), { name: "TimeoutError" })],
      "PERMISSION_UNKNOWN",
      "ERR_DRIVE_CHECK",
      U,
      1,
    ],
  ];
  for (const [name, replies, ...want] of cases)
    assert.deepEqual(await ask(...replies), want, name);

  let requestCount = 0,
    saved;
  ctx.chrome.downloads = {
    download: async (options) => {
      requestCount++;
      saved = options;
      return 7;
    },
  };
  ctx.step = async () => {};
  ctx.update = async () => {};
  ctx.syncDownload = async () => {};
  ctx.jobFor = async () => ({});
  ctx.movieTitle = (s) => s;
  ctx.accessReply = {};
  vm.runInContext("checkDrive = async () => accessReply", ctx);
  for (const state of [
    "AUTH_REQUIRED",
    "DOWNLOAD_RESTRICTED",
    "PERMISSION_UNKNOWN",
  ]) {
    ctx.accessReply = { state };
    await assert.rejects(
      vm.runInContext(
        "startDrive('job:1',{name:'Lesson',drive:{}},{title:'Lesson',quality:'original'})",
        ctx,
      ),
    );
  }
  assert.equal(requestCount, 0);
  ctx.accessReply = {
    state: "DOWNLOAD_ALLOWED",
    mime: "video/webm",
    url: "https://drive.google.com/uc",
  };
  await vm.runInContext(
    "startDrive('job:1',{name:'Lesson',drive:{}},{title:'Lesson',quality:'original'})",
    ctx,
  );
  assert.equal(requestCount, 1);
  assert.equal(saved.filename, "Lesson.webm");
  console.log(
    "Drive formats, permission states, original file extension, link list, Facebook tags OK",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
