// A synthetic Drive tab; the service worker itself is loaded. No real network.
const assert = require("node:assert/strict"),
  fs = require("fs"),
  vm = require("vm"),
  path = require("path");
const dir = path.join(__dirname, "../extension");
const source = (name) => fs.readFileSync(path.join(dir, name + ".js"), "utf8");
const values = {};
const event = { addListener() {} };
const session = {
  async get(key) {
    return key === null ? values : { [key]: values[key] };
  },
  async set(data) {
    Object.assign(values, data);
  },
  async remove(key) {
    delete values[key];
  },
};
let enabled = true,
  asks = 0,
  downloads = 0;
const opened = [],
  states = [];
const native = {
  storage: {
    session,
    local: {
      async get(defaults) {
        return { ...defaults, enabled };
      },
    },
  },
  runtime: {
    getManifest: () => ({ version: "1.15.3" }),
    onInstalled: event,
    onStartup: event,
    onMessage: event,
  },
  webRequest: { onResponseStarted: event },
  tabs: {
    onRemoved: event,
    create: async (options) => opened.push(options),
    get: async () => ({ url, title: "File.mp4" }),
  },
  alarms: { onAlarm: event },
  action: { setBadgeText: async () => {} },
  downloads: {
    download: async () => {
      downloads++;
      return 1;
    },
  },
};
const c = vm.createContext({
  chrome: native,
  URL,
  URLSearchParams,
  crypto,
  AbortSignal,
  TextDecoder,
  TextEncoder,
  atob,
  console,
  setTimeout,
  clearTimeout,
  importScripts() {},
  urls: { urls: ["<all_urls>"] },
  jobFor: async (k) => values[k],
  Suggest: { tell() {} },
  storageFailure() {},
  warn() {},
  update: async (...args) => states.push(args),
  fetch: async () => {
    asks++;
    return new Response("synthetic fixture", {
      status: 200,
      headers: {
        "content-type": "video/mp4",
        "content-disposition": 'attachment; filename="Actual title.mp4"',
      },
    });
  },
});
for (const n of [
  "shared",
  "provider",
  "analysis",
  "subtitles",
  "tasks",
  "adapters",
  "drive-formats",
  "worker",
  "drive",
  "links",
])
  vm.runInContext(source(n), c);
const id = "1OpenFileForTheTest0000000001",
  url = "https://drive.google.com/file/d/" + id + "/view";
const sender = { origin: "https://drive.google.com", url, tab: { id: 9, url } };
const report = (data, s = sender, file = id) => {
  c.incoming = { id: file, data };
  c.sender = s;
  vm.runInContext("driveFound(incoming,sender)", c);
};
const flush = () => vm.runInContext("flush(9)", c);
const until = async (predicate) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Timed out");
};
(async () => {
  // No direct URL playback metadata is necessary if the video page identifies a file.
  report({ title: "File.mp4", streams: [] });
  await flush();
  await until(() => values.tab9?.items[0]);
  assert.equal(asks, 0);
  assert.equal(values.tab9.items[0].access, undefined);
  assert.equal(values.tab9.items[0].name, "File.mp4");
  assert.equal(downloads, 0);
  assert.equal(opened.length, 0);
  const entry = values.tab9.items[0].id;
  const stream = {
    itag: 22,
    url: "https://a.googlevideo.com/videoplayback?itag=22",
    height: 720,
    kind: "av",
    ext: "mp4",
  };
  report({ title: "File.mp4", streams: [stream], duration: 61 });
  await flush();
  report({ title: "File.mp4", streams: [] });
  await flush();
  assert.equal(values.tab9.items.length, 1);
  assert.equal(values.tab9.items[0].id, entry);
  assert.equal(values.tab9.items[0].drive.streams.length, 1);
  assert.equal(values.tab9.items[0].drive.duration, 61);
  assert.equal(values.tab9.items[0].name, "File.mp4");
  assert.equal(asks, 0, "metadata updates never probe");
  assert.equal(values.tab9.items[0].drive.streams[0].url, undefined);
  // Like the Grabber's metadata store: distinct formats may arrive separately.
  const audio = {
    ...stream,
    itag: 140,
    height: 0,
    kind: "audio",
    ext: "m4a",
    url: "https://a.googlevideo.com/videoplayback?itag=140",
  };
  const video = {
    ...stream,
    itag: 137,
    height: 1080,
    kind: "video",
    url: "https://a.googlevideo.com/videoplayback?itag=137",
  };
  report({ streams: [audio] });
  report({ streams: [video] });
  await flush();
  assert.deepEqual(
    Array.from(values.tab9.items[0].drive.streams, (s) => s.itag).sort(
      (a, b) => a - b,
    ),
    [22, 137, 140],
  );
  assert(
    values.tab9.items[0].drive.streams.every((s) => !Object.hasOwn(s, "url")),
  );
  assert.equal(values.tab9.items[0].name, "File.mp4");
  assert.equal(values.tab9.items[0].drive.duration, 61);
  // Refreshing one format must not duplicate it or drop the other formats.
  report({ streams: [{ ...video, height: 2160 }] });
  await flush();
  assert.equal(values.tab9.items[0].drive.streams.length, 3);
  assert.equal(
    values.tab9.items[0].drive.streams.find((s) => s.itag === 137).height,
    2160,
  );
  assert.equal(asks, 0);
  // Unexpected origin or a different file from the direct URL is ignored.
  report(
    { title: "Wrong", streams: [] },
    { ...sender, origin: "https://evil.example.org" },
    id,
  );
  report(
    { title: "Wrong", streams: [] },
    sender,
    "1OtherFileForTheTest000000001",
  );
  await flush();
  assert.equal(values.tab9.items.length, 1);
  // Link export and explicit actions: no network requests by the extension.
  const exported = await vm.runInContext("collectLinks(9)", c);
  assert.equal(exported.count, 1);
  assert(exported.text.includes("export=download&id=" + id));
  assert(!exported.text.includes("videoplayback"));
  c.target = values.tab9.items[0];
  await vm.runInContext(
    "startDrive('job:test',target,{tab:9,quality:'auto'})",
    c,
  );
  assert.equal(opened.length, 1);
  assert.equal(
    opened[0].url,
    "https://drive.google.com/uc?export=download&id=" + id,
  );
  assert.equal(states[0][1], "external");
  await assert.rejects(
    vm.runInContext("startDrive('job:test',target,{tab:9,quality:'v22'})", c),
    /ERR_DRIVE_OFFICIAL_ONLY/,
  );
  assert.equal(asks, 0);
  assert.equal(downloads, 0);
  // Account changes must not mix metadata from the old account.
  const accountUrl = url + "?authuser=2&resourcekey=key-2";
  report(
    { title: "Account2.mp4", streams: [stream] },
    { ...sender, url: accountUrl, tab: { id: 9, url: accountUrl } },
  );
  await flush();
  const account = values.tab9.items[0];
  assert.equal(account.drive.user, "2");
  assert.equal(account.drive.key, "key-2");
  assert.deepEqual(
    Array.from(account.drive.streams, (s) => s.itag),
    [22],
  );
  const accountExport = await vm.runInContext("collectLinks(9)", c);
  assert(
    accountExport.text.includes(
      "export=download&id=" + id + "&authuser=2&resourcekey=key-2",
    ),
  );
  assert.equal(asks, 0);
  // Detection setting off, nothing is saved and nothing is probed.
  enabled = false;
  await vm.runInContext("clearTab(9)", c);
  report({ title: "File.mp4", streams: [] });
  await flush();
  assert.equal(values.tab9, undefined);
  assert.equal(asks, 0);
  // Isolated relay: document title and a direct file URL are enough; a folder is not.
  let sends = [],
    mutate;
  const window = { addEventListener() {} };
  window.top = window;
  const document = {
    title: "A.mp4 - Google Drive",
    documentElement: {},
    addEventListener() {},
    querySelector() {
      return null;
    },
  };
  const location = { href: url };
  const isolated = vm.createContext({
    URL,
    document,
    window,
    location,
    setTimeout,
    clearTimeout,
    MutationObserver: class {
      constructor(fn) {
        mutate = fn;
      }
      observe() {}
    },
    chrome: { runtime: { sendMessage: async (m) => sends.push(m) } },
  });
  vm.runInContext(source("drive-formats"), isolated);
  vm.runInContext(source("drive-relay"), isolated);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].id, id);
  mutate();
  await new Promise((r) => setTimeout(r, 230));
  assert.equal(sends.length, 1);
  location.href = "https://drive.google.com/drive/folders/" + id;
  mutate();
  await new Promise((r) => setTimeout(r, 230));
  assert.equal(sends.length, 1);
  console.log(
    "Drive background detection, deduplication, zero probes, official navigation, link export and direct-page relay OK",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
