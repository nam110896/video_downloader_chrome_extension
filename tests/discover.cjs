// Rules of the suggestions without a browser: sites, pairing, states, wishes.
const fs = require("fs"),
  vm = require("vm"),
  path = require("path"),
  assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "../extension") + "/";
let listener, session, registered;
const local = {},
  told = [],
  notices = [],
  opened = [];
let popup = true;
const event = { addListener() {} };
const pick = (store) => async (k) =>
  k === null
    ? { ...store }
    : typeof k === "string"
      ? k in store
        ? { [k]: store[k] }
        : {}
      : Array.isArray(k)
        ? Object.fromEntries(
            k.filter((x) => x in store).map((x) => [x, store[x]]),
          )
        : {
            ...k,
            ...Object.fromEntries(
              Object.keys(k)
                .filter((x) => x in store)
                .map((x) => [x, store[x]]),
            ),
          };
function boot(data) {
  session = data;
  registered = [];
  const chrome = {
    storage: {
      local: { get: pick(local) },
      session: {
        get: pick(session),
        set: async (o) => Object.assign(session, structuredClone(o)),
      },
      onChanged: event,
    },
    runtime: {
      id: "me",
      getURL: (x) => x,
      onMessage: { addListener: (f) => (listener = f) },
    },
    tabs: {
      sendMessage: async (id, m) => told.push([id, m.discover]),
      query: async () => [],
    },
    scripting: {
      getRegisteredContentScripts: async () => registered,
      registerContentScripts: async (x) => registered.push(...x),
      unregisterContentScripts: async () => (registered = []),
    },
    notifications: { create: async (id, o) => notices.push([id, o]) },
    action: {
      openPopup: async () => {
        if (!popup) throw Error("old Chrome");
        opened.push("popup");
      },
    },
    windows: { create: async (o) => opened.push(o.url) },
  };
  const ctx = vm.createContext({
    chrome,
    URL,
    crypto,
    TextEncoder,
    console,
    S: chrome.storage.session,
    L: chrome.storage.local,
  });
  for (const f of [
    "shared",
    "provider",
    "analysis",
    "subtitles",
    "tasks",
    "adapters",
  ])
    vm.runInContext(fs.readFileSync(dir + f + ".js", "utf8"), ctx);
  vm.runInContext(
    `const jobFor=async k=>(await S.get(k))[k],warn=()=>{};let q=Promise.resolve();const serialize=f=>(q=q.then(f));
     const badge=()=>{};const fingerprint=async u=>"#"+u;`,
    ctx,
  );
  vm.runInContext(fs.readFileSync(dir + "suggest.js", "utf8"), ctx);
  return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);
const ask = (m, url = "https://site.example.org/", frameId = 0) =>
  new Promise((res) => {
    if (
      !listener(
        m,
        { id: "me", url, frameId, tab: { id: 5, url, windowId: 1 } },
        (r) => res(r && JSON.parse(JSON.stringify(r))),
      )
    )
      res("ignored");
  });
const now = Date.now();
const item = (id, url, more = {}) => ({
  id,
  url: "https://cdn.example.org/" + url,
  type: url.includes(".m3u8") ? "hls" : url.includes(".mpd") ? "dash" : "mp4",
  frame: 0,
  at: now,
  ...more,
});
const video = (n, more = {}) => ({
  n,
  src: "",
  blob: true,
  keys: false,
  seen: true,
  playing: true,
  since: now,
  ids: [],
  ...more,
});
const state = async (videos, items, more = {}, url) => {
  session.tab5 = { items, time: now };
  return (
    await ask(
      {
        discover: "videos",
        videos,
        alone: videos.length === 1,
        found: 1,
        visible: 1,
        ...more,
      },
      url,
    )
  ).map((a) => [a.id, a.state, a.offer]);
};
(async () => {
  const ctx = boot({});
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(registered.length, 1);
  assert(registered[0].excludeMatches.includes("*://*.netflix.com/*"));
  assert(registered[0].excludeMatches.includes("*://*.youtube.com/*"));
  assert(registered[0].excludeMatches.includes("*://*.drive.google.com/*"));

  // Every platform has the whole interface, and look-alike names do not match.
  for (const [host, name] of Object.entries({
    "www.facebook.com": "facebook",
    "m.facebook.com": "facebook",
    "fb.watch": "facebook",
    "www.instagram.com": "instagram",
    "www.tiktok.com": "tiktok",
    "www.youtube.com": "generic",
    "x.com": "x",
    "mobile.twitter.com": "x",
    "www.reddit.com": "reddit",
    "player.vimeo.com": "vimeo",
    "geo.dailymotion.com": "dailymotion",
    "notfacebook.com": "generic",
    "facebook.com.evil.example": "generic",
    "netflix.example": "generic",
    "box.com": "generic",
  }))
    assert.equal(
      run(ctx, `adapterFor(${JSON.stringify(host)}).name`),
      name,
      host,
    );
  assert(
    run(
      ctx,
      `[generic,...platforms].every(p=>["detect","getMetadata","getAvailableFormats","getAudioTracks","getSubtitleTracks","getDownloadCapability"].every(k=>typeof p[k]==="function"))`,
    ),
  );

  // Pairing and states.
  const mp4 = item("m", "a.mp4");
  assert.deepEqual(
    await state([video(1, { src: mp4.url + "#t=1", blob: false })], [mp4]),
    [["m", "AVAILABLE", true]],
  );
  assert.deepEqual(
    await state(
      [video(1, { src: "https://cdn.example.org/other.mp4", blob: false })],
      [mp4],
    ),
    [[undefined, "UNKNOWN", false]],
  );
  assert.deepEqual(await state([video(1)], [mp4]), [
    [undefined, "UNSUPPORTED", false],
  ]);
  const hls = item("h", "x/master.m3u8");
  assert.deepEqual(await state([video(1)], [hls]), [["h", "PLAYLIST_INFO_ONLY", true]]);
  assert.deepEqual(await state([video(1), video(2)], [hls]), [
    [undefined, "UNSUPPORTED", false],
    [undefined, "UNSUPPORTED", false],
  ]);
  assert.deepEqual(await state([video(1, { keys: true })], [hls]), [
    ["h", "DRM_PROTECTED", false],
  ]);
  assert.deepEqual(await state([video(1)], [{ ...hls, frame: 7 }]), [
    [undefined, "UNSUPPORTED", false],
  ]);
  const read = (analysis) => ({
    ...hls,
    analysis: { variants: [], audios: [], ...analysis },
  });
  assert.deepEqual(await state([video(1)], [read({ audios: [{ id: "0" }] })]), [
    ["h", "PLAYLIST_INFO_ONLY", true],
  ]);
  assert.deepEqual(await state([video(1)], [read({})]), [
    ["h", "PLAYLIST_INFO_ONLY", true],
  ]);
  assert.deepEqual(
    await state([video(1)], [read({ blocked: "Chưa hỗ trợ live" })]),
    [["h", "UNSUPPORTED", false]],
  );
  assert.deepEqual(
    await state([video(1)], [read({ blocked: "Nguồn có mã hóa" })]),
    [["h", "DRM_PROTECTED", false]],
  );
  session["job:h"] = { state: "failed", error: "ERR_ACCESS_DENIED" };
  assert.deepEqual(await state([video(1)], [hls]), [
    ["h", "ACCESS_DENIED", false],
  ]);
  delete session["job:h"];
  // The next video of a page with one player: old sources stay out.
  const old = item("old", "old/master.m3u8", { at: now - 60000 });
  assert.deepEqual(
    await state(
      [video(1)],
      [old, hls, item("low", "x/low.m3u8", { at: now + 50 })],
    ),
    [["h", "PLAYLIST_INFO_ONLY", true]],
  );
  // A feed: the id of the post is in the address of one source.
  const a = item("a", "ext/1870001112223334444/pl/a.m3u8"),
    b = item("b", "ext/1870009998887776666/pl/b.m3u8"),
    b2 = item("b2", "ext/1870009998887776666/pl/low.m3u8", { at: now + 90 });
  assert.deepEqual(
    await state(
      [
        video(1, { ids: ["1870009998887776666"] }),
        video(2, { ids: ["1870001112223334444"] }),
        video(3, { ids: ["555"] }),
      ],
      [a, b, b2],
      {},
      "https://x.com/home",
    ),
    [
      ["b", "PLAYLIST_INFO_ONLY", true],
      ["a", "PLAYLIST_INFO_ONLY", true],
      [undefined, "UNSUPPORTED", false],
    ],
  );
  // An id shared by two different sources proves nothing.
  assert.equal(
    (
      await state(
        [video(1, { ids: ["1870009998887776666", "1870001112223334444"] })],
        [a, b],
        { alone: false },
      )
    )[0][2],
    false,
  );
  // Facebook asks for parts of a file through the address.
  const part = item("p", "v.mp4?bytestart=0&byteend=900"),
    plain = item("f", "v2.mp4");
  const fb = "https://www.facebook.com/";
  assert.deepEqual(
    await state([video(1, { src: part.url, blob: false })], [part], {}, fb),
    [["p", "UNSUPPORTED", false]],
  );
  assert.deepEqual(
    await state([video(1, { src: plain.url, blob: false })], [plain], {}, fb),
    [["f", "AVAILABLE", true]],
  );
  assert.deepEqual(
    await state([video(1)], [hls], {}, "https://www.youtube.com/watch"),
    [],
  );

  // Site lists, the switch, a recording and the official-only service.
  const on = async (url) => (await ask({ discover: "config" }, url)).on;
  local.block = "https://www.Bad.example/x\n ads.example";
  assert(
    !(await on("https://m.bad.example/")) &&
      !(await on("https://ads.example/")) &&
      (await on("https://notbad.example/")),
  );
  local.allow = "good.example";
  assert(
    (await on("https://www.good.example/")) &&
      !(await on("https://other.example/")),
  );
  delete local.allow;
  delete local.block;
  assert(!(await on("https://www.netflix.com/")));
  session.recordTarget = { id: 5 };
  assert(!(await on("https://a.example/")));
  assert.deepEqual(await state([video(1)], [hls]), []);
  delete session.recordTarget;
  local.smart = false;
  assert(!(await on("https://a.example/")));
  await run(ctx, "(async()=>{})()");
  delete local.smart;

  // Notices: off at first, once for each source, not again after a worker restart.
  await state([video(1)], [hls]);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(notices.length, 0);
  local.notify = true;
  for (let i = 0; i < 3; i++) await state([video(1)], [hls]);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(notices.length, 1);
  assert(!JSON.stringify(notices).includes("example"));
  boot(session);
  await state([video(1)], [hls]);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(notices.length, 1);

  // The button opens the popup, or a window where Chrome is too old.
  assert.equal(
    await ask({ discover: "open", id: "h", title: "Tên bài" }),
    true,
  );
  assert.equal(session.focus.title, "Tên bài");
  popup = false;
  assert.equal(await ask({ discover: "open", id: "h" }), true);
  assert.deepEqual(opened, ["popup", "index.html#5"]);
  assert.equal(await ask({ discover: "open", id: "nothing" }), false);
  assert.equal(await ask({ discover: "download", id: "h" }), "ignored");
  console.log(
    "Suggestions: sites, adapters, pairing, states, notices and opening OK",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
