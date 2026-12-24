// Host rules, gates and the pause/resume of downloads that Chrome does itself.
const fs = require("fs"),
  vm = require("vm"),
  path = require("path"),
  assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "../extension") + "/";
const c = { URL };
vm.createContext(c);
vm.runInContext(fs.readFileSync(dir + "provider.js", "utf8"), c);
for (const url of [
  "https://www.netflix.com/browse",
  "https://netflix.com",
  "https://WWW.NetFlix.COM./watch/1?x=1",
  "http://help.netflix.com:8080/",
])
  assert.equal(c.providerOf(url), "netflix", url);
for (const url of [
  "https://netflix.com.evil.example/",
  "https://notnetflix.com/",
  "https://netflix.com@evil.example/",
  "https://evil.example/www.netflix.com?u=https://netflix.com#netflix.com",
  "https://www.nеtflix.com/", // Cyrillic е
  "https://netflix.co/",
  "file:///netflix.com/a",
  "chrome-extension://netflix.com/",
  "",
  undefined,
])
  assert.equal(c.providerOf(url), null, url);

for (const url of [
  "https://drive.google.com/file/d/test/view",
  "https://docs.google.com/",
  "https://drive.usercontent.google.com/",
  "https://www.youtube.com/watch",
  "https://www.youtube-nocookie.com/embed/test",
  "https://youtu.be/test",
  "https://a.googlevideo.com/videoplayback",
  "https://a.googleusercontent.com/videoplayback",
])
  assert.equal(c.providerOf(url), "paused");
for (const url of [
  "https://drive.google.com.evil.example",
  "https://notyoutube.com",
  "https://a.googleusercontent.com/photo.png",
  "https://www.google.com/search",
])
  assert.equal(c.providerOf(url), null);
assert.equal(
  vm.runInContext("providerError('paused')", c),
  "ERR_PROVIDER_UNAVAILABLE",
);
// Nothing about the update may ask for more rights or change the identity.
const m = JSON.parse(fs.readFileSync(dir + "manifest.json"));
const id = [
  ...require("crypto")
    .createHash("sha256")
    .update(Buffer.from(m.key, "base64"))
    .digest("hex")
    .slice(0, 32),
]
  .map((x) => "abcdefghijklmnop"[parseInt(x, 16)])
  .join("");
assert.equal(id, "cbblclpbkjhklelfkfdakfafeghojgll");
const rights = [...m.permissions, ...m.host_permissions].sort();
assert.deepEqual(rights, [
  "activeTab",
  "alarms",
  "downloads",
  "http://*/*",
  "https://*/*",
  "nativeMessaging",
  "offscreen",
  "scripting",
  "storage",
  "tabCapture",
  "webRequest",
]);
console.log("Provider host names, extension ID and permissions OK");
