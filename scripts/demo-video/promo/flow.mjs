import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire("D:/RestaurantSaas/Restaurant-V1/package.json");
const { chromium } = require("playwright");
const OUT = process.argv[2];
const BASE = "http://localhost:3100";
const b = await chromium.launch({ channel: "chrome" });
const meta = {};
async function phone() {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  return [ctx, await ctx.newPage()];
}
const clean = (p) => p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
// 1. menu, scrolled so the first dish sits nicely, before + after Add to Cart
{
  const [ctx, p] = await phone();
  await p.goto(BASE + "/menu", { waitUntil: "networkidle", timeout: 120000 });
  await p.waitForTimeout(4000); // hydration
  await p.getByRole("button", { name: "Necessary only" }).click().catch(() => {});
  await p.waitForTimeout(600);
  const btn = p.locator("button[aria-label=\"Add Edge Smash Burger to cart\"]").first();
  await btn.scrollIntoViewIfNeeded();
  await p.evaluate(() => window.scrollBy(0, -300));
  await p.waitForTimeout(800); await clean(p);
  const box = await btn.boundingBox();
  meta.addBtn = box;
  await p.screenshot({ path: `${OUT}/m_menu_before.jpg`, type: "jpeg", quality: 90 });
  await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await p.waitForTimeout(1200); await clean(p);
  await p.screenshot({ path: `${OUT}/m_menu_after.jpg`, type: "jpeg", quality: 90 });
  // add a second dish so the cart reads like a real order
  await p.locator("button[aria-label^='Add Char']").first().tap().catch((e) => console.log('chard', e.message));
  await p.waitForTimeout(1500);
  // 2. cart / checkout
  await p.goto(BASE + "/checkout", { waitUntil: "networkidle", timeout: 120000 });
  await p.waitForTimeout(3000); await clean(p);
  await p.screenshot({ path: `${OUT}/m_checkout.jpg`, type: "jpeg", quality: 90 });
  await p.screenshot({ path: `${OUT}/m_checkout_full.jpg`, type: "jpeg", quality: 85, fullPage: true });
  meta.checkoutUrl = p.url();
  await ctx.close();
}
writeFileSync(`${OUT}/flow.json`, JSON.stringify(meta, null, 1));
console.log(JSON.stringify(meta));
await b.close();
