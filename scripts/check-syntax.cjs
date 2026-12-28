const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const root = path.resolve(__dirname, "..", "extension");
for (const name of fs.readdirSync(root).filter(x=>x.endsWith(".js"))) {
  cp.execFileSync(process.execPath, ["--check", path.join(root,name)], {stdio:"inherit"});
}
console.log("Extension JavaScript syntax OK");
