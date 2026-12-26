// EDGE Smash Burgers — 22s 1920x1080 30fps website-reveal promo (same pipeline as the GRUK one: canvas frames on top of the
// live storefront page so the brand's own fonts are loaded, encoded with WebCodecs, muxed into MP4 by hand; no ffmpeg).
// Brand language: black shop / white block type (Black Ops One ≈ their wordmark) / cheese orange #FEA201 from the melting
// "D", which also drives the drip-wipe transitions.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const require = createRequire("D:/RestaurantSaas/Restaurant-V1/package.json");
const { chromium } = require("playwright");

const DIR = process.argv[2];
const OUT = process.argv[3];
const IMG = "D:/RestaurantSaas/Restaurant-V1/scripts/db/edge/images";
const files = {
  d_home: `${DIR}/d_home.jpg`, m_home: `${DIR}/m_home.jpg`, d_menu: `${DIR}/d_menu.jpg`,
  m_before: `${DIR}/m_menu_before.jpg`, m_after: `${DIR}/m_menu_after.jpg`, m_checkout: `${DIR}/m_checkout.jpg`,
  logo: fileURLToPath(new URL("./edge/logo-full.png", import.meta.url)),
  g_d: `${IMG}/gallery/the-d.jpg`, g_chard: `${IMG}/gallery/chard.jpg`, g_nishat: `${IMG}/gallery/now-open-nishat.jpg`,
  f_smash: `${IMG}/menu/bad-habit-burger.jpg`, f_fries: `${IMG}/menu/beef-loaded-fries.jpg`,
};
const offsets = JSON.parse(readFileSync(`${DIR}/offsets.json`, "utf8"));
const flow = JSON.parse(readFileSync(`${DIR}/flow.json`, "utf8"));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.route("**/__vid/*", (route) => {
  const name = route.request().url().split("/__vid/")[1];
  route.fulfill({ body: readFileSync(files[name]), contentType: files[name].endsWith(".png") ? "image/png" : "image/jpeg" });
});
await page.goto("http://localhost:3100/", { waitUntil: "networkidle", timeout: 120000 });
await page.evaluate(() => document.fonts.ready);

if (process.env.DEBUG_T) await page.evaluate((v) => (window.__debugT = v), process.env.DEBUG_T.split(",").map(Number));
await page.evaluate((v) => (window.__meta = v), { offsets, flow });
const b64 = await page.evaluate(async () => {
  const W = 1920, H = 1080, DUR = 22;
  const { offsets, flow } = window.__meta;
  const DISPLAY = getComputedStyle(document.querySelector("h1")).fontFamily;
  const BODY = getComputedStyle(document.body).fontFamily;
  await document.fonts.load(`400 80px ${DISPLAY}`); await document.fonts.load(`600 40px ${BODY}`); await document.fonts.load(`400 40px ${BODY}`);
  const C = { ink: "#0F0E0E", cheese: "#FEA201", cheeseDeep: "#E8890A", white: "#FFFFFF", paper: "#F6F2EC" };

  const load = (n) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "/__vid/" + n; });
  const names = ["d_home", "m_home", "d_menu", "m_before", "m_after", "m_checkout", "logo", "g_d", "g_chard", "g_nishat", "f_smash", "f_fries"];
  const raw = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await load(n)])));
  // pre-scale tall screenshots to the size they are shown at, so each frame's drawImage stays cheap
  const fit = (img, w) => { const c = document.createElement("canvas"); c.width = w; c.height = Math.round(img.height * w / img.width); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c; };
  const LAP_W = 1080, PH_W = 360;
  const I = {
    dHome: fit(raw.d_home, LAP_W), dMenu: fit(raw.d_menu, LAP_W), mHome: fit(raw.m_home, PH_W * 1.5),
    mBefore: fit(raw.m_before, PH_W * 1.5), mAfter: fit(raw.m_after, PH_W * 1.5), mCheckout: fit(raw.m_checkout, PH_W * 1.5),
  };
  // the wordmark area of their logo file (1254² with the "EDGE / SMASH BURGERS" lockup in the middle)
  const LOGO = { img: raw.logo, sx: 95, sy: 385, sw: 1065, sh: 500 };

  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  cv.style.cssText = "position:fixed;inset:0;z-index:2147483647";
  document.body.appendChild(cv);
  const g = cv.getContext("2d");

  // film grain tile, drawn at a random offset each frame
  const grain = document.createElement("canvas"); grain.width = grain.height = 256;
  { const gg = grain.getContext("2d"), d = gg.createImageData(256, 256); let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < d.data.length; i += 4) { const v = rnd() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } gg.putImageData(d, 0, 0); }

  const clamp = (x) => Math.max(0, Math.min(1, x));
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const io = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const out = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const back = (x) => { x = clamp(x); const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

  function text(str, x, y, { size, font = BODY, color = C.white, align = "center", alpha = 1, weight = "400", track = 0, base = "middle" }) {
    g.save(); g.globalAlpha *= alpha; g.fillStyle = color; g.textAlign = align; g.textBaseline = base;
    g.font = `${weight} ${size}px ${font}`; g.letterSpacing = track + "px"; g.fillText(str, x, y); g.restore();
  }
  // a line of display words, each rising in on its own beat; [word, colour] pairs
  function kinetic(words, x, y, size, t0, t, align = "left", stagger = 0.07) {
    g.save(); g.font = `400 ${size}px ${DISPLAY}`; g.letterSpacing = "1px";
    const space = g.measureText(" ").width, widths = words.map(([w]) => g.measureText(w).width);
    const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
    let cx = align === "center" ? x - total / 2 : x;
    words.forEach(([w, col], i) => {
      const k = out(seg(t, t0 + i * stagger, t0 + i * stagger + 0.45));
      if (k > 0) {
        g.save(); g.beginPath(); g.rect(cx - 10, y - size * 0.75, widths[i] + 20, size * 1.5); g.clip();
        text(w, cx, y + (1 - k) * size * 1.1, { size, font: DISPLAY, color: col, align: "left", track: 1 });
        g.restore();
      }
      cx += widths[i] + space;
    });
    g.restore();
  }

  function cover(img, x, y, w, h) { // object-fit: cover
    const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
    g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
  }
  function photoCard(img, cx, cy, w, h, rot, alpha = 1) {
    g.save(); g.globalAlpha *= alpha; g.translate(cx, cy); g.rotate(rot);
    g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 50; g.shadowOffsetY = 24;
    rr(-w / 2 - 10, -h / 2 - 10, w + 20, h + 20, 18); g.fillStyle = "#fff"; g.fill(); // wrapper-paper border
    g.shadowColor = "transparent";
    g.save(); rr(-w / 2, -h / 2, w, h, 10); g.clip(); cover(img, -w / 2, -h / 2, w, h); g.restore();
    g.restore();
  }
  function logo(cx, cy, w, alpha = 1) {
    const h = w * LOGO.sh / LOGO.sw;
    g.save(); g.globalAlpha *= alpha; g.globalCompositeOperation = "lighten"; g.drawImage(LOGO.img, LOGO.sx, LOGO.sy, LOGO.sw, LOGO.sh, cx - w / 2, cy - h / 2, w, h); g.restore();
  }

  // backdrop: shop black, a cheese glow, and their wordmark as a giant faint outline drifting behind everything
  function backdrop(t) {
    g.fillStyle = C.ink; g.fillRect(0, 0, W, H);
    const rad = g.createRadialGradient(W * 0.72, H * 0.35, 40, W * 0.72, H * 0.35, 1150);
    rad.addColorStop(0, "rgba(254,161,1,.20)"); rad.addColorStop(1, "rgba(254,161,1,0)");
    g.fillStyle = rad; g.fillRect(0, 0, W, H);
    g.save(); g.font = `400 560px ${DISPLAY}`; g.textBaseline = "middle"; g.letterSpacing = "10px";
    g.strokeStyle = "rgba(255,255,255,.045)"; g.lineWidth = 3; g.strokeText("EDGE", -120 - t * 22, H * 0.56); g.restore();
  }

  // the melting-D drip wipe: a cheese band with a dripping lower edge sweeping top → bottom; covers the frame at mid
  const DRIPS = [[0.03, 120, 46], [0.12, 260, 60], [0.22, 90, 40], [0.31, 340, 70], [0.44, 160, 52], [0.55, 280, 64], [0.66, 110, 44], [0.76, 380, 74], [0.87, 190, 56], [0.96, 300, 62]];
  function drip(t, t0, dur = 0.9) {
    const k = seg(t, t0, t0 + dur); if (k <= 0 || k >= 1) return;
    const BAND = H + 520, y = lerp(-BAND - 420, H + 60, io(k));
    g.save();
    const grad = g.createLinearGradient(0, y, 0, y + BAND); grad.addColorStop(0, C.cheeseDeep); grad.addColorStop(1, C.cheese);
    g.fillStyle = grad; g.fillRect(0, y, W, BAND);
    for (const [fx, len, wd] of DRIPS) { // rounded drips hanging off the band
      const x = fx * W; rr(x - wd / 2, y + BAND - 40, wd, len + 40, wd / 2); g.fill();
      g.beginPath(); g.arc(x, y + BAND + len, wd * 0.62, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = "rgba(255,255,255,.22)"; // glossy highlight like the logo's D
    for (const [fx, len, wd] of DRIPS) { rr(fx * W - wd * 0.28, y + BAND, wd * 0.14, len * 0.6, wd * 0.07); g.fill(); }
    g.restore();
  }
  const covered = (t, t0, dur = 0.9) => { const k = seg(t, t0, t0 + dur); return k > 0.38 && k < 0.62; };

  // devices ----------------------------------------------------------------------------------------------------
  const LAP_H = Math.round(LAP_W * 900 / 1440);           // 1440x900 viewport
  const PH_H = Math.round(PH_W * 844 / 390);             // 390x844 viewport
  function screenScroll(img, x, y, w, h, scrollPx, cssW) { // scrollPx in page css px
    const s = img.width / cssW, sy = Math.min(Math.max(0, scrollPx * s), Math.max(0, img.height - h * img.width / w));
    g.drawImage(img, 0, sy, img.width, h * img.width / w, x, y, w, h);
  }
  function laptop(cx, cy, scale, draw, alpha = 1) {
    if (alpha <= 0) return;
    g.save(); g.globalAlpha *= alpha; g.translate(cx, cy); g.scale(scale, scale);
    const x = -LAP_W / 2, y = -LAP_H / 2 - 30;
    g.save(); g.shadowColor = "rgba(0,0,0,.7)"; g.shadowBlur = 90; g.shadowOffsetY = 40;
    rr(x - 22, y - 22, LAP_W + 44, LAP_H + 44, 26); g.fillStyle = "#18181a"; g.fill(); g.restore();
    rr(x - 22, y - 22, LAP_W + 44, LAP_H + 44, 26); g.strokeStyle = "rgba(255,255,255,.10)"; g.lineWidth = 2; g.stroke();
    g.beginPath(); g.arc(0, y - 11, 3.5, 0, Math.PI * 2); g.fillStyle = "#2c2c30"; g.fill();
    g.save(); g.beginPath(); g.rect(x, y, LAP_W, LAP_H); g.clip(); draw(x, y, LAP_W, LAP_H);
    const gl = g.createLinearGradient(x, y, x + LAP_W * 0.6, y + LAP_H); gl.addColorStop(0, "rgba(255,255,255,.07)"); gl.addColorStop(0.45, "rgba(255,255,255,0)");
    g.fillStyle = gl; g.fillRect(x, y, LAP_W, LAP_H); g.restore();
    // base
    const by = y + LAP_H + 22; const bg = g.createLinearGradient(0, by, 0, by + 30); bg.addColorStop(0, "#3a3a3e"); bg.addColorStop(1, "#1c1c1f");
    g.beginPath(); g.moveTo(x - 80, by); g.lineTo(x + LAP_W + 80, by); g.lineTo(x + LAP_W + 40, by + 26); g.lineTo(x - 40, by + 26); g.closePath(); g.fillStyle = bg; g.fill();
    rr(-90, by, 180, 9, 4); g.fillStyle = "#0e0e10"; g.fill();
    g.restore();
  }
  function phone(cx, cy, scale, draw, alpha = 1, rot = 0) {
    if (alpha <= 0) return;
    g.save(); g.globalAlpha *= alpha; g.translate(cx, cy); g.rotate(rot); g.scale(scale, scale);
    const x = -PH_W / 2, y = -PH_H / 2;
    g.save(); g.shadowColor = "rgba(0,0,0,.75)"; g.shadowBlur = 70; g.shadowOffsetY = 34;
    rr(x - 15, y - 15, PH_W + 30, PH_H + 30, 58); g.fillStyle = "#101012"; g.fill(); g.restore();
    const rim = g.createLinearGradient(x, y, x + PH_W, y + PH_H); rim.addColorStop(0, "#5b5b60"); rim.addColorStop(0.5, "#202024"); rim.addColorStop(1, "#4a4a4f");
    rr(x - 15, y - 15, PH_W + 30, PH_H + 30, 58); g.strokeStyle = rim; g.lineWidth = 3; g.stroke();
    g.save(); rr(x, y, PH_W, PH_H, 44); g.clip(); draw(x, y, PH_W, PH_H);
    const gl = g.createLinearGradient(x, y, x + PH_W, y + PH_H * 0.6); gl.addColorStop(0, "rgba(255,255,255,.08)"); gl.addColorStop(0.4, "rgba(255,255,255,0)");
    g.fillStyle = gl; g.fillRect(x, y, PH_W, PH_H); g.restore();
    rr(-52, y + 11, 104, 30, 15); g.fillStyle = "#000"; g.fill(); // dynamic island
    g.restore();
  }
  const PS = PH_W / 390; // phone screen px per css px
  const vp = (img) => (x, y, w, h) => g.drawImage(img, 0, 0, img.width, img.width * h / w, x, y, w, h);

  // scroll keyframes from the real section offsets: [time, heading]
  const off = (name, head) => { const hit = offsets[name].find(([h]) => h.replace(/\s/g, "").toUpperCase().startsWith(head)); return hit ? hit[1] : 0; };
  function path(t, keys) { // keys: [[t, y], ...] eased between
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], io(seg(t, keys[i - 1][0], keys[i][0])));
    return keys[keys.length - 1][1];
  }
  const D_KEYS = [[4.0, 0], [4.9, off("d_home", "THESMASHLINE") - 70], [5.9, off("d_home", "THESMASHLINE") - 70], [6.7, off("d_home", "CHICKEN") - 70], [7.4, off("d_home", "CHICKEN") - 70], [8.2, off("d_home", "PICKYOURSIDE") - 70]];
  const M_KEYS = [[4.1, 0], [5.0, off("m_home", "THESMASHLINE") - 90], [6.0, off("m_home", "THESMASHLINE") - 90], [6.8, off("m_home", "CHICKEN") - 90], [7.5, off("m_home", "CHICKEN") - 90], [8.3, off("m_home", "PICKYOURSIDE") - 90]];
  const MENU_KEYS = [[9.3, 0], [10.4, off("d_menu", "SMASHBURGERS") - 110], [12.0, off("d_menu", "SMASHBURGERS") - 110], [13.4, off("d_menu", "CHICKENBURGERS") - 110]];

  function caption(t, a, b, l1, l2, x = 120, y = 150) {
    const fade = 1 - out(seg(t, b - 0.35, b));
    if (t < a || fade <= 0) return;
    g.save(); g.globalAlpha = fade;
    kinetic(l1, x, y, 78, a, t);
    const k = out(seg(t, a + 0.35, a + 0.85));
    rr(x, y + 58, 90 * k, 8, 4); g.fillStyle = C.cheese; g.fill();
    text(l2, x, y + 112, { size: 34, align: "left", color: "rgba(255,255,255,.82)", alpha: k, weight: "500" });
    g.restore();
  }

  function frame(t) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
    backdrop(t);

    // 1 ── REVEAL (0 – 2.7): three real food cards slam in, the wordmark snaps over them, personal line
    if (t < 2.75) {
      const cards = [[raw.g_chard, -470, 40, -0.10], [raw.g_d, 0, -10, 0.03], [raw.g_nishat, 470, 50, 0.11]];
      const dim = 1 - 0.55 * out(seg(t, 0.7, 1.2));
      const zoom = 1 + 0.05 * t;
      g.save(); g.translate(W / 2, H / 2); g.scale(zoom, zoom); g.translate(-W / 2, -H / 2);
      cards.forEach(([img, dx, dy, r], i) => {
        const k = back(seg(t, i * 0.12, i * 0.12 + 0.55));
        if (k > 0) photoCard(img, W / 2 + dx, H / 2 + dy + (1 - k) * 900, 400, 520, r * k + (1 - k) * (i - 1) * 0.5, dim);
      });
      g.restore();
      const lk = back(seg(t, 0.75, 1.2));
      if (lk > 0) {
        g.save(); g.globalAlpha = clamp(lk); g.fillStyle = "rgba(15,14,14,.55)"; g.fillRect(0, 0, W, H); g.restore();
        logo(W / 2, 395, 900 * (0.75 + 0.25 * lk), clamp(lk));
      }
      kinetic([["EDGE,", C.white], ["IMAGINE", C.white], ["THIS", C.cheese]], W / 2, 745, 84, 1.25, t, "center");
      kinetic([["AS", C.white], ["YOUR", C.white], ["ORDERING", C.white], ["WEBSITE.", C.white]], W / 2, 850, 84, 1.5, t, "center");
    }
    drip(t, 2.25);

    // 2 ── YOUR WEBSITE (2.7 – 8.6): laptop + phone rise in, scroll the real homepage with pauses
    if (t >= 2.7 && t < 8.6) {
      const rise = out(seg(t, 2.7, 3.5));
      laptop(800, 650 + (1 - rise) * 160, 0.92, (x, y, w, h) => screenScroll(I.dHome, x, y, w, h, path(t, D_KEYS), 1440), rise * (t < 8.7 ? 1 : 1));
      phone(1520, 640 + (1 - out(seg(t, 2.9, 3.8))) * 220, 0.96, (x, y, w, h) => screenScroll(I.mHome, x, y, w, h, path(t, M_KEYS), 390), out(seg(t, 2.9, 3.6)), (1 - out(seg(t, 2.9, 3.8))) * 0.08);
      caption(t, 3.0, 8.75, [["YOUR", C.white], ["FOOD.", C.white], ["YOUR", C.white], ["BRAND.", C.cheese]], "Your own website: your logo, your photos, your menu.", 120, 118);
    }

    // 3 ── YOUR MENU (8.6 – 13.9): menu on both, camera pushes to the phone, tap Add to Cart → toast + cart count
    if (t >= 8.6 && t < 14.5) {
      const push = io(seg(t, 9.6, 10.5));
      const exit = io(seg(t, 13.7, 14.4));
            laptop(lerp(800, 620, push) - exit * 900, lerp(650, 620, push), lerp(0.92, 0.82, push), (x, y, w, h) => {
        const sw = seg(t, 8.6, 9.15);
        if (sw < 0.5) screenScroll(I.dHome, x, y, w, h, path(t, D_KEYS), 1440); else screenScroll(I.dMenu, x, y, w, h, path(t, MENU_KEYS), 1440);
        if (sw > 0 && sw < 1) { g.fillStyle = C.cheese; g.fillRect(x - w + io(sw) * 2 * w, y, w, h); }
        g.fillStyle = `rgba(15,14,14,${0.35 * push})`; g.fillRect(x, y, w, h);
      }, (1 - exit));
      const after = t >= 11.05;
      const pcx = lerp(1520, 1340, push) + exit * 120, pcy = lerp(640, 560, push), ps = lerp(0.96, 1.18, push) + exit * 0.04;
      phone(pcx, pcy, ps, (x, y, w, h) => {
        // the page change from home → menu: a cheese bar sweeping across the screen, the menu revealed behind it
        const sw = seg(t, 8.6, 9.15);
        if (sw < 0.5) screenScroll(I.mHome, x, y, w, h, path(t, M_KEYS), 390); else vp(after ? I.mAfter : I.mBefore)(x, y, w, h);
        if (sw > 0 && sw < 1) { g.fillStyle = C.cheese; g.fillRect(x - w + io(sw) * 2 * w, y, w, h); }
      }, 1 - exit * 0);
      // tap: finger dot + ripple at the real Add to Cart button
      const bx = flow.addBtn.x + flow.addBtn.width / 2, by = flow.addBtn.y + flow.addBtn.height / 2;
      const tx = pcx + (bx * PS - PH_W / 2) * ps, ty = pcy + (by * PS - PH_H / 2) * ps;
      const fin = seg(t, 10.45, 10.95), tap = seg(t, 10.95, 11.6);
      if (fin > 0 && t < 11.7) {
        g.save(); g.globalAlpha = Math.min(out(fin), 1 - seg(t, 11.3, 11.7));
        g.beginPath(); g.arc(tx + (1 - out(fin)) * 120, ty + (1 - out(fin)) * 160, 30 - 6 * (t > 10.95 && t < 11.15 ? 1 : 0), 0, Math.PI * 2);
        g.fillStyle = "rgba(255,255,255,.55)"; g.fill(); g.lineWidth = 3; g.strokeStyle = "rgba(255,255,255,.9)"; g.stroke(); g.restore();
      }
      if (tap > 0 && tap < 1) { g.save(); g.globalAlpha = 1 - tap; g.beginPath(); g.arc(tx, ty, 30 + 90 * out(tap), 0, Math.PI * 2); g.lineWidth = 6; g.strokeStyle = C.cheese; g.stroke(); g.restore(); }
      // toast rises from the tapped dish
      const tk = back(seg(t, 11.1, 11.55)), tOut = 1 - out(seg(t, 13.2, 13.6));
      if (t > 11.1 && tOut > 0) {
        g.save(); g.globalAlpha = Math.min(clamp(tk), tOut);
        const w = 540, h = 92, x = pcx - w / 2 + 40, y = ty - 210 - 30 * tk;
        g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 40; g.shadowOffsetY = 18;
        rr(x, y, w, h, 46); g.fillStyle = C.ink; g.fill(); g.shadowColor = "transparent";
        rr(x, y, w, h, 46); g.strokeStyle = "rgba(254,161,1,.6)"; g.lineWidth = 2; g.stroke();
        g.beginPath(); g.arc(x + 46, y + h / 2, 26, 0, Math.PI * 2); g.fillStyle = C.cheese; g.fill();
        g.beginPath(); g.moveTo(x + 34, y + h / 2); g.lineTo(x + 43, y + h / 2 + 10); g.lineTo(x + 59, y + h / 2 - 9); g.lineWidth = 5; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = C.ink; g.stroke();
        text("Edge Smash Burger added", x + 88, y + 34, { size: 28, align: "left", weight: "600" });
        text("1 item in your cart · Rs 1,199", x + 88, y + 66, { size: 22, align: "left", color: "rgba(255,255,255,.7)" });
        g.restore();
      }
      // cart badge pulse (the real badge flips 0 → 1 in the after screenshot)
      const cb = seg(t, 11.1, 11.9);
      if (cb > 0 && cb < 1) { const cx = pcx + (350 * PS - PH_W / 2) * ps, cy = pcy + (33 * PS - PH_H / 2) * ps; g.save(); g.globalAlpha = 1 - cb; g.beginPath(); g.arc(cx, cy, 16 + 50 * out(cb), 0, Math.PI * 2); g.lineWidth = 5; g.strokeStyle = C.cheese; g.stroke(); g.restore(); }
      caption(t, 9.0, 14.0, [["YOUR", C.white], ["MENU.", C.white], ["ONE", C.cheese], ["TAP.", C.cheese]], "Real dishes, real prices, straight to the cart.", 120, 118);
    }

    // 4 ── ORDERING (13.9 – 18.1): checkout on the phone, delivery / pickup highlighted, place order
    if (t >= 13.9 && t < 18.2) {
      const inK = out(seg(t, 13.95, 14.6));
      // food cards behind the phone for depth
      photoCard(raw.f_smash, 1580 + (1 - inK) * 300, 330, 300, 300, 0.12, inK * 0.95);
      photoCard(raw.f_fries, 1610 + (1 - inK) * 380, 790, 280, 280, -0.09, inK * 0.95);
      const pcx = 1260, pcy = 560, ps = 1.18;
      phone(pcx + (1 - inK) * 200, pcy, ps, (x, y, w, h) => vp(I.mCheckout)(x, y, w, h), inK);
      const box = (cx0, cy0, cw, ch, a, b) => { // orange focus ring on a real control
        const k = seg(t, a, b); if (k <= 0 || k >= 1) return;
        const al = Math.min(out(k * 4), 1 - seg(k, 0.8, 1));
        g.save(); g.globalAlpha = al;
        rr(pcx + (cx0 * PS - PH_W / 2) * ps - 8, pcy + (cy0 * PS - PH_H / 2) * ps - 8, cw * PS * ps + 16, ch * PS * ps + 16, 18);
        g.lineWidth = 6; g.strokeStyle = C.cheese; g.shadowColor = C.cheese; g.shadowBlur = 24; g.stroke(); g.restore();
      };
      box(41, 448, 307, 77, 14.9, 15.9);   // Delivery
      box(41, 539, 307, 76, 15.9, 16.9);   // Pickup
      box(16, 753, 357, 52, 16.9, 18.0);   // Place order
      g.save(); g.globalAlpha = 1 - out(seg(t, 17.9, 18.3));
      kinetic([["DELIVERY.", C.white]], 120, 360, 104, 14.4, t);
      kinetic([["PICKUP.", C.cheese]], 120, 490, 104, 14.75, t);
      kinetic([["SORTED.", C.white]], 120, 620, 104, 15.1, t);
      const sk = out(seg(t, 15.5, 16.1));
      text("Customers order straight from your", 124, 730, { size: 34, align: "left", color: "rgba(255,255,255,.82)", alpha: sk, weight: "500" });
      text("own website, on any phone.", 124, 778, { size: 34, align: "left", color: "rgba(255,255,255,.82)", alpha: sk, weight: "500" });
      g.restore();
    }
    drip(t, 17.75);

    // 5 ── THE PITCH (18.2 – 22)
    if (t >= 18.15) {
      const k = out(seg(t, 18.2, 18.9));
      [[raw.g_chard, 230, 300, -0.14], [raw.g_d, 1690, 280, 0.12], [raw.g_nishat, 1700, 860, -0.08], [raw.f_smash, 220, 840, 0.1]].forEach(([img, x, y, r], i) =>
        photoCard(img, x + (x < W / 2 ? -1 : 1) * (1 - k) * 300, y, 300, 360, r, 0.35 * k));
      logo(W / 2, 270, 640 * (0.9 + 0.1 * back(seg(t, 18.25, 18.8))), k);
      kinetic([["LIKE", C.white], ["WHAT", C.white], ["YOU", C.white], ["SEE?", C.cheese]], W / 2, 545, 104, 18.55, t, "center");
      const ck = back(seg(t, 19.2, 19.7));
      if (ck > 0) {
        const pulse = 1 + 0.025 * Math.sin((t - 19.7) * 6) * (t > 19.7 ? 1 : 0);
        g.save(); g.translate(W / 2, 700); g.scale(ck * pulse, ck * pulse);
        g.shadowColor = "rgba(254,161,1,.5)"; g.shadowBlur = 50;
        rr(-470, -58, 940, 116, 58); g.fillStyle = C.cheese; g.fill(); g.shadowColor = "transparent";
        text("MESSAGE US FOR THE FULL DEMO", 0, 4, { size: 48, font: DISPLAY, color: C.ink, track: 1 });
        g.restore();
      }
      const fk = out(seg(t, 19.8, 20.4));
      text("A website concept designed for EDGE Smash Burgers", W / 2, 840, { size: 30, color: "rgba(255,255,255,.75)", alpha: fk, weight: "500" });
      text("TECHODOS · websites & online ordering for restaurants", W / 2, 895, { size: 24, color: "rgba(255,255,255,.5)", alpha: fk, weight: "600", track: 3 });
    }

    // grain + vignette on everything
    g.save(); g.globalAlpha = 0.045; g.globalCompositeOperation = "overlay";
    const ox = (t * 977) % 256, oy = (t * 613) % 256;
    for (let y = -oy; y < H; y += 256) for (let x = -ox; x < W; x += 256) g.drawImage(grain, x, y);
    g.restore();
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.05); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.45)");
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }

  if (window.__debugT) { const res = []; for (const t of window.__debugT) { frame(t); const vf = new VideoFrame(cv, { timestamp: 0 }); const c2 = document.createElement('canvas'); c2.width = W; c2.height = H; c2.getContext('2d').drawImage(vf, 0, 0); vf.close(); res.push(c2.toDataURL('image/jpeg', .8)); } return JSON.stringify({ debug: res }); }
  // deterministic: every frame rendered at its exact time and encoded with WebCodecs (no real-time capture)
  const FPS = 30, N = DUR * FPS;
  let codec = null;
  for (const c of ["avc1.640028", "avc1.4D0028", "avc1.42E028"]) {
    const cfg = { codec: c, width: W, height: H, bitrate: 9_000_000, framerate: FPS, latencyMode: "realtime", avc: { format: "avc" } }; // realtime = no B-frames, so decode order == display order (no ctts box needed)
    if ((await VideoEncoder.isConfigSupported(cfg)).supported) { codec = cfg; break; }
  }
  const chunks = []; let desc = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) desc = new Uint8Array(meta.decoderConfig.description);
      const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      chunks.push({ d, key: chunk.type === "key", ts: chunk.timestamp });
    },
    error: (e) => { throw e; },
  });
  enc.configure(codec);
  for (let n = 0; n < N; n++) {
    frame(n / FPS);
    const vf = new VideoFrame(cv, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    enc.encode(vf, { keyFrame: n % (FPS * 2) === 0 });
    vf.close();
    while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 1));
  }
  await enc.flush();
  const total = chunks.reduce((a, c) => a + c.d.length, 0);
  const all = new Uint8Array(total); let o = 0;
  for (const c of chunks) { all.set(c.d, o); o += c.d.length; }
  const b64 = (u) => { let s = ""; for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000)); return btoa(s); };
  const ordered = chunks.every((c, i) => i === 0 || c.ts > chunks[i - 1].ts);
  return JSON.stringify({ ordered, codec: codec.codec, W, H, FPS, desc: b64(desc), sizes: chunks.map((c) => c.d.length), keys: chunks.map((c, i) => (c.key ? i + 1 : 0)).filter(Boolean), data: b64(all) });
});

// minimal non-fragmented MP4 (moov first, so it starts playing before fully downloaded)
const r = JSON.parse(b64);
if (r.debug) { r.debug.forEach((d, i) => writeFileSync(`${DIR}/dbg_${i}.jpg`, Buffer.from(d.split(',')[1], 'base64'))); await browser.close(); process.exit(0); }
const data = Buffer.from(r.data, "base64"), avcC = Buffer.from(r.desc, "base64");
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]); };
const full = (type, v, f, ...parts) => box(type, u32((v << 24) | f), ...parts);
const N = r.sizes.length, TS = r.FPS * 100, dur = N * 100, ms = Math.round((N / r.FPS) * 1000);
const matrix = Buffer.concat([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32));
const ftyp = box("ftyp", Buffer.from("isom"), u32(0x200), Buffer.from("isomiso2avc1mp41"));
const moov = (off) => box("moov",
  full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16(0x100), Buffer.alloc(10), matrix, Buffer.alloc(24), u32(2)),
  box("trak",
    full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(ms), Buffer.alloc(8), u16(0), u16(0), u16(0), u16(0), matrix, u32(r.W << 16), u32(r.H << 16)),
    box("mdia",
      full("mdhd", 0, 0, u32(0), u32(0), u32(TS), u32(dur), u16(0x55c4), u16(0)),
      full("hdlr", 0, 0, u32(0), Buffer.from("vide"), Buffer.alloc(12), Buffer.from("VideoHandler\0")),
      box("minf",
        full("vmhd", 0, 1, Buffer.alloc(8)),
        box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
        box("stbl",
          full("stsd", 0, 0, u32(1), box("avc1", Buffer.alloc(6), u16(1), Buffer.alloc(16), u16(r.W), u16(r.H), u32(0x480000), u32(0x480000), u32(0), u16(1), Buffer.alloc(32), u16(0x18), u16(0xffff), box("avcC", avcC))),
          full("stts", 0, 0, u32(1), u32(N), u32(100)),
          full("stss", 0, 0, u32(r.keys.length), ...r.keys.map(u32)),
          full("stsc", 0, 0, u32(1), u32(1), u32(N), u32(1)),
          full("stsz", 0, 0, u32(0), u32(N), ...r.sizes.map(u32)),
          full("stco", 0, 0, u32(1), u32(off)))))));
const moovLen = moov(0).length;
const file = Buffer.concat([ftyp, moov(ftyp.length + moovLen + 8), u32(data.length + 8), Buffer.from("mdat"), data]);
writeFileSync(OUT, file);
console.log("monotonic timestamps:", r.ordered, r.codec, N, "frames", OUT, Math.round(file.length / 1024) + " KB");
await browser.close();
