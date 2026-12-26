import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("D:/RestaurantSaas/Restaurant-V1/package.json");
const { chromium } = require("playwright");
const [file, out] = process.argv.slice(2);
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
await p.route("http://x.test/v.mp4", (r) => r.fulfill({ body: readFileSync(file), contentType: "video/mp4" }));
await p.route("http://x.test/", (r) => r.fulfill({ body: '<body style="margin:0;background:#000"><video id=v muted style="width:960px;height:540px"></video>', contentType: "text/html" }));
await p.goto("http://x.test/");
await p.evaluate(async () => { const b = await (await fetch("/v.mp4")).blob(); document.getElementById("v").src = URL.createObjectURL(b); });
const dur = await p.evaluate(() => new Promise((ok) => { const v = document.getElementById("v"); v.readyState >= 1 ? ok(v.duration) : (v.onloadedmetadata = () => ok(v.duration)); }));
console.log("duration", dur);
for (const t of (process.env.TS || "1.5,5,9,13,16,20").split(",").map(Number)) {
  const url = await p.evaluate((t) => new Promise((ok) => { const v = document.getElementById("v"); v.onseeked = () => new Promise((r) => { v.requestVideoFrameCallback(() => r()); setTimeout(r, 700); }).then(() => { const c = document.createElement("canvas"); c.width = 960; c.height = 540; c.getContext("2d").drawImage(v, 0, 0, 960, 540); ok(v.currentTime + "|" + c.toDataURL("image/jpeg", .8)); }); v.currentTime = t; }), t);
  console.log("seeked to", url.split("|")[0]);
  writeFileSync(`${out}/still_${t}.jpg`, Buffer.from(url.split(",")[1], "base64"));
}
await b.close();
