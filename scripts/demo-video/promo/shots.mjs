// Captures full-page screenshots of the EDGE demo (desktop + phone) for the promo video.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const offsets = {};
const require = createRequire("D:/RestaurantSaas/Restaurant-V1/package.json");
const { chromium } = require("playwright");

const OUT = process.argv[2];
const BASE = "http://localhost:3100";
const browser = await chromium.launch({ channel: "chrome" });

async function shoot(name, path, viewport, scale, mobile) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 120000 });
  // walk down so lazy images load and reveal animations finish
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += viewport.height / 2) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);
  // the dev badge and fixed bars (phone bottom nav) would float mid-page in a full-page shot
  await page.evaluate(() => {
    document.querySelectorAll("nextjs-portal").forEach((e) => e.remove());
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el);
      if (cs.position === "fixed" && el.getBoundingClientRect().top > 120) el.style.display = "none";
    }
  });
  await page.getByRole("button", { name: "Necessary only" }).click({ timeout: 3000 }).catch(() => {});
  offsets[name] = await page.evaluate(() => [...document.querySelectorAll("h1,h2")].map((h) => [h.innerText.trim().slice(0, 40), Math.round(h.getBoundingClientRect().top + scrollY)]));
  await page.screenshot({ path: `${OUT}/${name}.jpg`, fullPage: true, type: "jpeg", quality: 88 });
  console.log(name, h);
  await ctx.close();
}

await shoot("d_home", "/", { width: 1440, height: 900 }, 1, false);
await shoot("m_home", "/", { width: 390, height: 844 }, 2, true);
await shoot("d_menu", "/menu", { width: 1440, height: 900 }, 1, false);
await shoot("m_menu", "/menu", { width: 390, height: 844 }, 2, true);
writeFileSync(`${OUT}/offsets.json`, JSON.stringify(offsets, null, 1));
await browser.close();
