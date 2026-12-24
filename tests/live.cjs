const assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs");
let persisted = {};
const S = {
  async get(k) {
    return { [k]: structuredClone(persisted[k]) };
  },
  async set(v) {
    Object.assign(persisted, structuredClone(v));
  },
};
const ctx = () => {
  const c = vm.createContext({
    S,
    URL,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    atob,
    crypto,
    Date,
    setTimeout,
    clearTimeout,
    fingerprint: async (v) =>
      Buffer.from(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)),
      ).toString("hex"),
  });
  vm.runInContext(
    fs.readFileSync("extension/live.js", "utf8") + "\nglobalThis.live=Live;",
    c,
  );
  return c.live;
};
const jwt = (exp) =>
  [
    "eyJhbGciOiJIUzI1NiJ9",
    Buffer.from(
      JSON.stringify({ exp, sub: "PRIVATE_USER", jti: "SECRET_JTI" }),
    ).toString("base64url"),
    "SECRET_SIGNATURE",
  ].join(".");
const url =
  "https://private-host.example/SECRET_PATH/playlist.m3u8?token=" +
  jwt(1900000000) +
  "&cookie=SECRET_COOKIE";
const renewed = url.replace(jwt(1900000000), jwt(1900000300));
const d = (u, tabId = 9) => ({
  url: u,
  tabId,
  frameId: 7,
  type: "xmlhttprequest",
  responseHeaders: [],
});
(async () => {
  let live = ctx();
  live.nav({ tabId: 9, type: "main_frame" });
  live.observe(d(url), "hls", 200);
  live.observe(
    d("https://private-host.example/SECRET_PATH/seg-01.ts"),
    "segment",
    206,
  );
  live.nav({ tabId: 9, type: "main_frame" });
  live.observe(d(url), "hls", 200);
  live.observe(d(renewed), "hls", 200);
  live.observe(d(renewed), "http", 401);
  live.observe(d(renewed), "http", 403);
  live.observe(d(renewed), "http", 404);
  live.observe(d(url, 10), "hls", 200);
  live.app(9, { url, type: "hls" }, "extension", "playlist", 403);
  live.app(
    9,
    { url: renewed, type: "hls" },
    "companion",
    "playlist",
    200,
    "ok",
  );
  live.app(9, { url: renewed, type: "hls" }, "companion", "segment", 404);
  live.app(
    9,
    { url: renewed, type: "hls" },
    "companion",
    "format",
    0,
    "format",
  );
  live.app(9, { url: renewed, type: "hls" }, "companion", "segment", 0,
    "protection_marker", {markers:["pssh","SECRET_COOKIE"], part: 12, totalParts: 40, stream: 1, raw: "SECRET_PATH"});
  let r = await live.snapshot(9);
  const stop = r.events.find(e => e.result === "protection_marker_unverified");
  assert(stop);
  assert.deepEqual(Array.from(stop.markers), ["pssh"]);
  assert.equal(stop.part, 12);
  assert.equal(stop.totalParts, 40);
  assert.equal(stop.stream, 1);
  assert(!Object.hasOwn(stop,"raw"));
  assert.equal(r.counts.player_hls, 6);
  assert.equal(r.counts.player_hls_200, 3);
  assert.equal(r.counts.player_segment_candidate_206, 1);
  assert.equal(r.playlists[0].changes, 1);
  assert.equal(
    r.playlists[0].expiry,
    new Date(1900000300 * 1000).toISOString(),
  );
  assert(r.events.some((e) => e.change === "same_url_new_navigation"));
  assert(r.events.some((e) => e.change === "changed_url"));
  assert(
    r.events.some(
      (e) =>
        e.actor === "extension" &&
        e.status === 403 &&
        e.urlMatch === "different_from_latest",
    ),
  );
  assert(
    r.events.some(
      (e) =>
        e.actor === "companion" &&
        e.stage === "segment" &&
        e.result === "not_found",
    ),
  );
  assert.equal((await live.snapshot(10)).counts.player_hls, 1);
  for (const raw of [
    "SECRET_PATH",
    "PRIVATE_USER",
    "SECRET_JTI",
    "SECRET_SIGNATURE",
    "SECRET_COOKIE",
    "private-host.example",
    "eyJhbGci",
  ]) {
    assert(!JSON.stringify(r).includes(raw));
    assert(!JSON.stringify(persisted).includes(raw));
  }
  live = ctx();
  r = await live.snapshot(9);
  assert.equal(r.generation, 2);
  assert.equal(r.playlists[0].changes, 1);
  for (let i = 0; i < 150; i++) live.observe(d(renewed), "hls", 200);
  r = await live.snapshot(9);
  assert.equal(r.events.length, 120);
  assert(r.discardedEvents > 0);
  await live.clear(9);
  assert.equal((await live.snapshot(9)).events.length, 0);
  assert.equal((await live.snapshot(10)).counts.player_hls, 1);
  console.log(
    "Live diagnostics: refresh, revision, expiry, HTTP status, stages, stale URL, persistence, tab isolation, retention and redaction passed",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
