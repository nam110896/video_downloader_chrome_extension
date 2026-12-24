// The existing offscreen downloader must refuse malformed HTTP ranges.
const fs = require("fs"),
  vm = require("vm"),
  assert = require("node:assert/strict"),
  path = require("path");
const source = fs.readFileSync(
  path.join(__dirname, "../extension/pieces.js"),
  "utf8",
);
const sample = Uint8Array.from([0, 0, 0, 8, 102, 116, 121, 112]); // Synthetic MP4 signature only.
async function test(response, expect) {
  let input,
    attempts = 0,
    finish;
  const completed = new Promise((r) => (finish = r));
  const chrome = {
    runtime: {
      id: "test",
      onMessage: {
        addListener(fn) {
          input = fn;
        },
      },
      async sendMessage(m) {
        if (["done", "failed"].includes(m.pieces)) finish(m);
        return { ok: true };
      },
    },
  };
  const ctx = vm.createContext({
    chrome,
    Blob,
    URL,
    AbortController,
    Map,
    Promise,
    Uint8Array,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
    fetch: async () => {
      attempts++;
      return response();
    },
  });
  vm.runInContext(source, ctx);
  input(
    {
      pieces: "start",
      task: "x",
      files: [{ url: "https://example.org/fixture.mp4", track: "video" }],
    },
    { id: "test" },
    () => {},
  );
  const result = await completed;
  assert.equal(result.pieces, expect);
  if (expect === "done") assert.equal(result.files[0].size, sample.length);
  else assert.equal(result.code, "ERR_VIDEO_DOWNLOAD");
  assert.equal(attempts, 1);
  input({ pieces: "release", task: "x" }, { id: "test" }, () => {});
}
const reply = (range) =>
  new Response(sample, {
    status: 206,
    headers: { "Content-Type": "video/mp4", "Content-Range": range },
  });
(async () => {
  await test(() => reply("bytes 0-7/8"), "done");
  await test(() => reply("bytes 1-8/9"), "failed");
  await test(() => reply("bytes 0-7/*"), "failed");
  await test(() => reply("bytes 0-8/8"), "failed");
  console.log("HTTP range validation and invalid-media classification OK");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
