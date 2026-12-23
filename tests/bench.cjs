const vm = require("node:vm"),
  fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(process.argv[2] || "extension");
let writes = 0,
  handler;
const data = {},
  event = { addListener() {} },
  store = {
    async get(k) {
      if (typeof k === "object" && k) return k;
      return structuredClone(data);
    },
    async set(o) {
      writes++;
      Object.assign(data, structuredClone(o));
    },
    async remove(k) {
      delete data[k];
    },
  };
const chrome = {
  storage: { session: store, local: store },
  tabs: { onRemoved: event },
  runtime: { onMessage: event, onInstalled: event, onStartup: event },
  downloads: { onChanged: event, onErased: event },
  alarms: { onAlarm: event },
  webRequest: {
    onBeforeRequest: event,
    onErrorOccurred: event,
    onResponseStarted: {
      addListener(f) {
        handler = f;
      },
    },
  },
  action: { async setBadgeText() {} },
};
const c = vm.createContext({
  chrome,
  URL,
  console,
  setTimeout,
  clearTimeout,
  crypto,
  TextEncoder,
  importScripts(...names) {
    names.forEach(run);
  },
});
function run(n) {
  vm.runInContext(fs.readFileSync(path.join(root, n), "utf8"), c);
}
run("worker.js");
(async () => {
  const start = performance.now();
  for (let i = 0; i < 1000; i++)
    handler({
      url: "https://cdn.example.org/movie.mp4",
      tabId: 1,
      type: "media",
      frameId: 0,
      statusCode: 206,
      ip: "8.8.8.8",
    });
  await vm.runInContext('typeof flushAll==="function"?flushAll():queue', c);
  console.log({
    writes,
    items: data.tab1.items.length,
    ms: performance.now() - start,
  });
})();
