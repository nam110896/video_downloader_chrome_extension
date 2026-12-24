// Cost of the suggestions on an endless feed. Usage:
// node tests/discover-bench.cjs [extension folder ...]   ("none" = no extension)
// Compare the folders with each other. The numbers depend on the machine.
const { chromium } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  http = require("http"),
  { execFileSync } = require("child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "vsd-bench-"));
execFileSync("ffmpeg", [
  ..."-loglevel error -f lavfi -i testsrc2=s=640x360:r=10:d=20 -c:v libvpx -deadline realtime -cpu-used 8 -b:v 200k".split(
    " ",
  ),
  root + "/m.webm",
]);
const movie = fs.readFileSync(root + "/m.webm");
const TOTAL = 1000;
const html = `<!doctype html><title>Feed</title><style>video{width:640px;height:360px;display:block}</style><div id=f></div><script>
let n=0; const f=document.getElementById("f");
function add(k){ for(let i=0;i<k;i++){ const a=document.createElement("article"); n++;
  a.innerHTML="<h3>Post "+n+"</h3>"+"<div><span>text</span></div>".repeat(40)+'<div><video muted preload="metadata" src="/m.webm?'+n+'"></video></div>';
  f.append(a); while(f.children.length>20){const h=f.firstChild.offsetHeight;f.firstChild.remove();scrollBy(0,-h)} } }
add(8);
window.run=()=>new Promise(done=>{ const t=setInterval(()=>{ add(5); scrollBy(0,900); if(n>=${TOTAL}){clearInterval(t);setTimeout(done,800)} },60) });
</script>`;
const server = http.createServer((q, r) => {
  if (!q.url.startsWith("/m.webm")) {
    r.setHeader("Content-Type", "text/html");
    return r.end(html);
  }
  const m = /bytes=(\d+)-/.exec(q.headers.range || "");
  const from = m ? +m[1] : 0;
  r.writeHead(m ? 206 : 200, {
    "Content-Type": "video/webm",
    "Accept-Ranges": "bytes",
    "Content-Length": movie.length - from,
    ...(m
      ? {
          "Content-Range": `bytes ${from}-${movie.length - 1}/${movie.length}`,
        }
      : {}),
  });
  r.end(movie.subarray(from));
});
async function measure(source, i) {
  const ext = root + "/ext" + i;
  if (source !== "none") {
    fs.cpSync(source, ext, { recursive: true });
    const w = ext + "/worker.js";
    fs.writeFileSync(
      w,
      fs
        .readFileSync(w, "utf8")
        .replace("!publicIP(d.ip)", "d.ip!=='127.0.0.1'"),
    );
  }
  const ctx = await chromium.launchPersistentContext(root + "/p" + i, {
    channel: "chromium",
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    args: [
      "--no-sandbox",
      "--no-proxy-server",
      "--host-resolver-rules=MAP * 127.0.0.1",
      ...(source === "none"
        ? []
        : ["--disable-extensions-except=" + ext, "--load-extension=" + ext]),
    ],
  });
  if (source !== "none") await new Promise((r) => setTimeout(r, 2500));
  const p = await ctx.newPage();
  await p.goto("http://feed.example.org:" + server.address().port);
  await p.waitForTimeout(1200);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Performance.enable");
  const read = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const { metrics } = await cdp.send("Performance.getMetrics");
    return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
  };
  const a = await read();
  await p.evaluate(() => window.run());
  const b = await read();
  const buttons = await p.evaluate(
    () => !!document.querySelector("vsd-suggestions"),
  );
  await ctx.close();
  const d = (k) => Math.round((b[k] - a[k]) * 1000);
  return {
    source:
      source === "none"
        ? "none"
        : path.basename(path.dirname(path.resolve(source))),
    posts: TOTAL,
    seconds: +(b.Timestamp - a.Timestamp).toFixed(1),
    taskMs: d("TaskDuration"),
    scriptMs: d("ScriptDuration"),
    layoutMs: d("LayoutDuration") + d("RecalcStyleDuration"),
    heapStartMB: +(a.JSHeapUsedSize / 1e6).toFixed(2),
    heapEndMB: +(b.JSHeapUsedSize / 1e6).toFixed(2),
    listeners: b.JSEventListeners,
    nodes: b.Nodes,
    buttons,
  };
}
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const list = process.argv.slice(2);
  for (const [i, s] of (list.length ? list : ["none", "extension"]).entries())
    console.log(JSON.stringify(await measure(s, i)));
})().finally(() => {
  server.close();
  server.closeAllConnections();
  fs.rmSync(root, { recursive: true, force: true });
});
