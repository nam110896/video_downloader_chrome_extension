// HTTP answers in the extension: codes, messages, retries and the safe report.
const fs = require("fs"),
  vm = require("vm"),
  path = require("path"),
  assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "../extension") + "/";
const waits = [];
const ctx = vm.createContext({
  URL,
  TextDecoder,
  AbortSignal,
  atob,
  setTimeout: (fn, ms) => (waits.push(ms), setTimeout(fn, 0)),
  document: {},
});
for (const f of ["shared", "analysis", "subtitles", "tasks", "panel"])
  vm.runInContext(fs.readFileSync(dir + f + ".js", "utf8"), ctx);
const call = (code, input) => {
  ctx.input = input;
  const r = vm.runInContext(code, ctx);
  return r === undefined ? r : JSON.parse(JSON.stringify(r));
};
const reply = (status, headers = {}, body = "no") =>
  new Response(body, { status, headers });
const redirect = { type: "opaqueredirect", status: 0, ok: false, body: null };
const late = () => Object.assign(Error("late"), { name: "TimeoutError" });
const lost = () => new TypeError("Failed to fetch");
const read = async (replies, url = "https://a.example.org/m.m3u8?t=SECRET") => {
  let n = 0;
  waits.length = 0;
  ctx.fetch = async (address, options) => {
    assert.equal(address, url, "the address is never changed");
    assert.equal(options.credentials, "omit");
    const r = replies[n++];
    if (r instanceof Error) throw r;
    return r;
  };
  ctx.address = url;
  try {
    return { text: await vm.runInContext("readSource(address)", ctx), n };
  } catch (e) {
    ctx.error = e;
    const code = vm.runInContext("problem(error)", ctx);
    const failure = call("safeFields(input)", e.failure);
    assert(!JSON.stringify([code, failure]).includes("SECRET"));
    return { code, failure, n };
  }
};
const token = (exp) =>
  "eyJhIjoxfQ." +
  Buffer.from(JSON.stringify({ exp, s: "SECRET" })).toString("base64url") +
  ".c2ln";
(async () => {
  // Ambiguous bytes still stop the download, but must not be called confirmed DRM.
  ctx.fetch = async () =>
    reply(200, { "content-type": "video/mp4" }, "fixture_pssh");
  await assert.rejects(
    vm.runInContext("checkVideo('https://a.example.org/fixture.mp4')", ctx),
    /ERR_PROTECTION_UNCONFIRMED/,
  );
  const now = Math.floor(Date.now() / 1000);
  for (const [replies, code, n, reason] of [
    [[reply(401)], "ERR_HTTP_401", 1],
    [
      [reply(401, { "www-authenticate": "Basic" })],
      "ERR_ACCESS_DENIED",
      1,
      "login",
    ],
    [[reply(403)], "ERR_HTTP_403", 1],
    [
      [reply(403, { "cf-mitigated": "challenge" })],
      "ERR_ACCESS_DENIED",
      1,
      "challenge",
    ],
    [[reply(404)], "ERR_HTTP_404", 1],
    [[reply(418)], "ERR_UNKNOWN_HTTP_FAILURE", 1],
    [[reply(429), reply(429)], "ERR_HTTP_429", 2],
    [[reply(429, { "retry-after": "900" })], "ERR_HTTP_429", 1],
    [[reply(503), reply(503)], "ERR_HTTP_5XX", 2],
    [[reply(501)], "ERR_HTTP_5XX", 1],
    [[late()], "ERR_NETWORK_TIMEOUT", 1],
    [[lost(), lost()], "ERR_NETWORK", 2],
    [[redirect], "ERR_REDIRECT_BLOCKED", 1],
  ]) {
    const r = await read(replies);
    assert.deepEqual([r.code, r.n, r.failure.reason], [code, n, reason]);
    assert.equal(r.failure.stage, "playlist");
    assert.equal(r.failure.backend, "chrome");
    assert.equal(
      r.failure.redirects,
      replies.at(-1).status === undefined
        ? undefined
        : code === "ERR_REDIRECT_BLOCKED"
          ? 1
          : 0,
    );
  }
  assert.equal(
    (await read([reply(503), reply(200, {}, "#EXTM3U")])).text,
    "#EXTM3U",
  );
  await read([reply(503, { "retry-after": "7" }), reply(503)]);
  assert.deepEqual(waits, [7000]);
  const denied = await read([
    reply(403, { "content-type": "text/html; charset=utf-8" }),
  ]);
  assert.equal(denied.failure.mime, "text/html");
  assert.equal(
    (await read([reply(403, { "content-type": "x/SECRET" })])).failure.mime,
    "other",
  );
  for (const [query, old] of [
    ["exp=" + (now - 9), true],
    ["exp=" + (now + 99), false],
    ["hdnts=st=1~exp=" + (now - 9) + "~acl=*", true],
    ["t=" + token(now - 9), true],
    ["t=" + token(now + 99), false],
    ["t=eyJx.eyJ.x", false],
    ["X-Amz-Date=20200101T000000Z&X-Amz-Expires=3600", true],
    ["id=1500000000", false],
  ])
    assert.equal(
      (await read([reply(403)], "https://a.example.org/m.m3u8?" + query)).code,
      old ? "ERR_URL_EXPIRED" : "ERR_HTTP_403",
      query.slice(0, 12),
    );

  // Playlists.
  const parse = (text) => {
    try {
      return call("parseMedia('hls',input)", text).kind;
    } catch (e) {
      return e.message;
    }
  };
  const master =
    '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="A",URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=9,RESOLUTION=1280x720,AUDIO="a"\nv.m3u8?x=1';
  assert.match(parse(master), /master/i);
  assert(!/master/i.test(parse("#EXTM3U\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST")));
  assert.equal(parse("<html>"), "ERR_MANIFEST_INVALID");

  // Vietnamese messages state the answer, not a cause.
  const say = (code, failure) =>
    call("describe(input.code, input.failure)", { code, failure });
  assert.equal(
    say("ERR_HTTP_403", { stage: "playlist" }),
    "Máy chủ từ chối truy cập playlist (HTTP 403). Chưa xác định được nguyên nhân cụ thể. · ERR_HTTP_403",
  );
  assert.match(
    say("ERR_HTTP_403", { stage: "segment" }),
    /truy cập đoạn media/,
  );
  const codes = call("Object.keys(messages)");
  for (const c of "HTTP_401 HTTP_403 HTTP_404 HTTP_429 HTTP_5XX URL_EXPIRED MANIFEST_INVALID MANIFEST_PARSE_FAILED NETWORK_TIMEOUT ACCESS_DENIED UNKNOWN_HTTP_FAILURE".split(
    " ",
  )) {
    assert(codes.includes("ERR_" + c), c);
    assert(!/phiên truy cập|cookie/i.test(say("ERR_" + c)), c);
  }

  // The report of a task.
  const task = call("taskReport(input,'hls')", {
    task: "0a1b2c3d-0000-4000-8000-000000000000",
    state: "failed",
    native: true,
    error: "ERR_HTTP_403",
    failure: {
      code: "ERR_HTTP_403",
      stage: "playlist",
      manifest: "first",
      status: 403,
      redirects: 0,
      mime: "text/html",
      requestMs: 81,
      url: "https://SECRET.example/",
      cookie: "SECRET",
    },
    steps: [{ step: "classify", status: "failed", start: 1, end: 2 }],
  });
  assert(!JSON.stringify(task).includes("SECRET"));
  const { diagnosticId, protocol, backend, failedStage, httpStatus } = task;
  assert.deepEqual(
    [diagnosticId, protocol, backend, failedStage, httpStatus],
    ["0A1B2C3D", "hls", "companion", "playlist", 403],
  );
  assert.deepEqual(
    [task.redirects, task.category, task.retry, task.companion],
    [0, "access", "no", "connected"],
  );
  const advice = (code) => call("retryAdvice(input)", code);
  assert.equal(advice("ERR_HTTP_429"), "yes");
  assert.equal(advice("ERR_HTTP_5XX"), "yes");
  assert.equal(advice("ERR_NETWORK_TIMEOUT"), "yes");
  assert.equal(advice("ERR_URL_EXPIRED"), "new_source");
  const dirty = `{"a":"https://x.example/v?token=SECRET1","b":"${token(9)}","c":"Bearer SECRET2","d":"sid; Cookie=SECRET3","ok":"ERR_HTTP_403"}`;
  const clean = call("scrub(input)", dirty);
  assert(!/SECRET|eyJ|x\.example/.test(clean), clean);
  assert.equal(JSON.parse(clean).ok, "ERR_HTTP_403");
  console.log("HTTP codes, evidence, retries, messages and safe report OK");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
