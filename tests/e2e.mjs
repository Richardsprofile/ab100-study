// Browser tests (Playwright + Chrome). Run:
//   PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs CHROME=/usr/bin/google-chrome node tests/e2e.mjs
// Checks: Today opens on a gap unit, check scoring/persistence/done state, Checks filter, migration of old progress,
// backup round trip, service worker v6, and layout at 375, 768 and 1920 (plus a few extra widths).
import http from "http"; import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || "playwright-core");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = process.env.SHOTS || "/tmp/ab100-shots"; fs.mkdirSync(SHOTS, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  let p = q.url.split("?")[0]; if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f));
}).listen(0);
const url = "http://localhost:" + server.address().port + "/";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const KEY = "ab100-study:v1";
const readStore = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const canon = o => JSON.stringify(o, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function overflow(page) {
  return page.evaluate(() => {
    const out = [];
    [["html", document.documentElement], ["body", document.body], ["app", document.querySelector(".app")], ["main", document.getElementById("main")]].forEach(([n, el]) => { if (el && el.scrollWidth > el.clientWidth + 1) out.push(n + " " + el.scrollWidth + ">" + el.clientWidth); });
    return out;
  });
}

// ---------------------------------------------------------------- functional, phone, clock 6 Dec 2026 (day 1)
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, serviceWorkers: "allow", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage(); const errors = [];
  page.on("pageerror", e => errors.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error") errors.push("console " + m.text()); });
  await page.clock.setFixedTime(new Date("2026-12-06T12:00:00Z"));
  await page.goto(url); await page.waitForSelector("h2");
  ok((await page.textContent("main")).includes("Sun 6 Dec"), "Today = Sun 6 Dec");
  const firstItem = await page.locator("main a.item").first().textContent();
  ok(/U02/.test(firstItem) && /Gap: CAF/.test(firstItem), "today's first item is a gap unit (CAF U02)");
  const dataInfo = await page.evaluate(() => { const D = window.AB100_DATA; return { v: D.units.length, c1: D.units.find(u => u.id === "C01").qa.map(q => q.answer), c1opts: D.units.find(u => u.id === "C01").qa.map(q => q.options.length), days: D.days.length }; });
  ok(dataInfo.v === 41 && dataInfo.days === 28, "41 items and 28 days loaded");
  const stats0 = await page.locator(".stat").allTextContents();
  ok(stats0[0].startsWith("0/35") && stats0[2].startsWith("27"), "stats: 0/35 units, 27 days to 2 Jan (" + stats0.join("|") + ")");
  ok((await page.textContent("main")).includes("Area checks: 0 of 6 done"), "Today shows area checks 0 of 6");
  await page.click("text=Start ▶"); await page.waitForSelector("#startq");
  ok((await page.locator("h2").first().textContent()).startsWith("U02"), "Start opens U02, a gap unit");
  ok((await page.textContent("main")).includes("Gap: CAF"), "player shows the Gap badge");

  // ---- check C01 via the ad hoc player: 7 right, 3 wrong
  await page.goto(url + "#/play/u/C01"); await page.waitForSelector("#startq");
  ok((await page.textContent("#startq")).includes("Start the check"), "check start button");
  await page.click("#startq");
  const wrongAt = new Set([2, 5, 8]);
  const missedTopics = [];
  for (let i = 0; i < 10; i++) {
    await page.waitForSelector("#qtext");
    const opts = await page.locator("[data-opt]").count();
    if (i === 0) ok(opts === 4 && (await page.locator(".opt .k").allTextContents()).join("") === "A.B.C.D.", "question has 4 options A–D");
    const pick = wrongAt.has(i) ? (dataInfo.c1[i] + 1) % 4 : dataInfo.c1[i];
    await page.click(`[data-opt="${pick}"]`);
    const fb = await page.locator(".feedback").textContent();
    ok(wrongAt.has(i) ? fb.startsWith("Not quite") : fb.startsWith("Correct"), "C01 Q" + (i + 1) + " feedback");
    const href = await page.locator("a.btn[target=_blank]").first().getAttribute("href");
    if (i === 0) ok(/^https:\/\/learn\.microsoft\.com\//.test(href), "each answer links to Microsoft Learn: " + href);
    await page.click(i < 9 ? "text=Next question" : "text=See score");
  }
  ok((await page.textContent(".score")) === "7/10", "score shows 7/10");
  ok((await page.textContent("main")).includes("Topics to review (3)"), "three missed topics listed");
  ok((await page.locator("#missed li").count()) === 3, "missed list has 3 entries");
  let st = await readStore(page); let rec = st.records["C01@adhoc"];
  ok(st.v === 1 && rec && rec.correct === 7 && rec.total === 10 && rec.done === true && rec.n === 1 && typeof rec.at === "number" && rec.missed.length === 3, "saved: 7/10, done, date, attempt 1, 3 missed " + JSON.stringify(rec));
  ok((await page.textContent("main")).includes("Done (tap to undo)"), "check is marked done on the score screen");
  await page.screenshot({ path: path.join(SHOTS, "375x812-check-score.png") });

  // ---- persistence across reload + Checks filter
  await page.reload(); await page.waitForSelector("h2");
  st = await readStore(page); ok(st.records["C01@adhoc"].correct === 7, "score persists after reload");
  await page.goto(url + "#/units"); await page.waitForSelector(".chips");
  const counts = {};
  for (const f of ["All", "Gaps", "Plan", "Design", "Deploy", "Tests", "Checks"]) { await page.click(`.chip:text-is("${f}")`); counts[f] = await page.locator("main a.item").count(); }
  ok(JSON.stringify(counts) === JSON.stringify({ All: 41, Gaps: 8, Plan: 10, Design: 12, Deploy: 6, Tests: 7, Checks: 6 }), "filter counts " + JSON.stringify(counts));
  ok((await page.textContent("main")).includes("1 of 6 done"), "Checks view says 1 of 6 done");
  await page.click('[data-state="done"]'); ok((await page.locator("main a.item").count()) === 1 && (await page.textContent("main a.item")).includes("✓ done 7/10"), "Done filter shows only C01 with score 7/10");
  ok((await page.textContent("main a.item")).includes("Missed last time"), "done check lists missed topics");
  await page.click('[data-state="todo"]'); ok((await page.locator("main a.item").count()) === 5, "Not done filter shows 5");
  const todoText = await page.textContent("main"); ok(!/C01/.test(todoText.replace(/C01[^\s]*/g, m => m)) || !(await page.locator("main a.item .lead").allTextContents()).includes("C01"), "C01 not in the not-done list");
  await page.click('[data-state="all"]');
  await page.screenshot({ path: path.join(SHOTS, "375x812-checks-list.png") });
  await page.goto(url + "#/"); await page.waitForSelector("h2");
  ok((await page.textContent("main")).includes("Area checks: 1 of 6 done"), "Today shows 1 of 6 checks done");

  // ---- retake: all correct
  await page.goto(url + "#/play/u/C01"); await page.waitForSelector("#startq");
  ok((await page.textContent("main")).includes("Last result on this device: 7/10"), "explain screen shows last result");
  ok((await page.textContent("#startq")).includes("Retake"), "retake button");
  await page.click("#startq");
  for (let i = 0; i < 10; i++) { await page.click(`[data-opt="${dataInfo.c1[i]}"]`); await page.click(i < 9 ? "text=Next question" : "text=See score"); }
  ok((await page.textContent(".score")) === "10/10" && (await page.textContent("main")).includes("No missed topics"), "retake 10/10, no missed topics");
  st = await readStore(page); rec = st.records["C01@adhoc"];
  ok(rec.correct === 10 && rec.n === 2 && rec.missed.length === 0 && rec.done === true, "retake saved: 10/10, attempt 2, done " + JSON.stringify(rec));
  // undo done keeps the score, restores not-done
  await page.click("text=Done (tap to undo)"); st = await readStore(page);
  ok(st.records["C01@adhoc"].done === false && st.records["C01@adhoc"].correct === 10, "undo done keeps score");
  await page.click("text=Mark done");

  // ---- a check opened from the schedule saves under its slot, and counts as done everywhere
  await page.goto(url + "#/play/2026-12-08/1"); await page.waitForSelector("#startq");
  ok((await page.locator("h2").first().textContent()).startsWith("C05"), "8 Dec slot 2 is the CAF check C05");
  await page.click("#startq"); const c5 = await page.evaluate(() => window.AB100_DATA.units.find(u => u.id === "C05").qa.map(q => q.answer));
  for (let i = 0; i < 10; i++) { await page.click(`[data-opt="${i < 6 ? c5[i] : (c5[i] + 1) % 4}"]`); await page.click(i < 9 ? "text=Next question" : "text=See score"); }
  ok((await page.textContent(".score")) === "6/10", "C05 6/10");
  st = await readStore(page); ok(!!st.records["C05@2026-12-08#1"] && st.records["C05@2026-12-08#1"].missed.length === 4, "C05 saved under its schedule slot with 4 missed topics");
  await page.goto(url + "#/"); ok((await page.textContent("main")).includes("Area checks: 2 of 6 done"), "2 of 6 checks done");

  // ---- backup round trip keeps check fields
  await page.goto(url + "#/backup"); await page.waitForSelector("#codebox");
  await page.click("text=Copy backup code"); await sleep(300);
  const code = await page.inputValue("#codebox"); const before = await readStore(page);
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForSelector("#importbox");
  await page.fill("#importbox", code); await page.click("text=Import and merge"); await sleep(200);
  const after = await readStore(page);
  ok(canon(after.records) === canon(before.records), "backup import restores every record, including score, date, attempts and missed topics");
  ok(after.records["C01@adhoc"].at === before.records["C01@adhoc"].at && after.records["C05@2026-12-08#1"].missed.length === 4, "check fields survive the backup");

  // ---- Uplearn / readiness log + other flows still work
  await page.goto(url + "#/play/u/U34"); await page.waitForSelector("#readiness");
  await page.fill("#readiness", "72"); await page.fill("#note", "WAF"); await sleep(600);
  await page.reload(); await page.waitForSelector("#readiness");
  ok((await page.inputValue("#readiness")) === "72", "practice assessment score log persists");
  await page.goto(url + "#/schedule"); await page.waitForSelector(".schedule-grid");
  ok((await page.locator("main .schedule-grid .card h3").count()) === 28, "schedule shows 28 days");
  ok((await page.textContent("main")).includes("pieces of 15 minutes or less"), "schedule intro updated");
  await page.goto(url + "#/plan"); await page.waitForSelector("h2");
  ok((await page.textContent("main")).includes("Area checks done: 2 of 6"), "Plan page shows checks done");
  const swText = await page.evaluate(async () => (await fetch("sw.js")).text()); ok(swText.includes('ab100-study-sw-v6'), "sw.js is v6");
  await page.goto(url + "#/"); await sleep(1500);
  await page.evaluate(() => navigator.serviceWorker.ready); await sleep(800);
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector("h2");
  ok((await page.locator("h2").first().textContent()) === "Today", "loads offline");
  await ctx.setOffline(false);
  const keys = await page.evaluate(() => Object.keys(localStorage)); ok(keys.includes(KEY), "localStorage key is still " + KEY);
  ok(errors.length === 0, "no JS errors " + JSON.stringify(errors));
  await ctx.close();
}

// ---------------------------------------------------------------- Today screenshot on a fresh profile
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  const page = await ctx.newPage(); await page.clock.setFixedTime(new Date("2026-12-06T12:00:00Z"));
  await page.goto(url); await page.waitForSelector("h2"); await page.screenshot({ path: path.join(SHOTS, "375x812-today-v6.png") });
  await ctx.close();
}

// ---------------------------------------------------------------- migration of old progress
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-08T12:00:00Z"));
  const legacy = { v: 1, updated: 9, lastBackup: 5, records: {
    "U01@2026-12-06#0": { unit: "U01", done: true, ts: 1, readiness: "58", note: "WAF, CAF" },
    "U30@2026-12-06#1": { unit: "U30", done: true, ts: 2 },
    "U31@2026-12-06#2": { unit: "U31", done: true, ts: 3 },
    "U02@2026-12-07#0": { unit: "U02", done: true, ts: 4, correct: 3, total: 3 },
    "U12@2026-12-08#0": { unit: "U12", done: true, ts: 5, correct: 2, total: 3 },
    "U13@2026-12-08#1": { unit: "U13", done: true, ts: 6, correct: 3, total: 3 },
    "U14@2026-12-09#0": { unit: "U14", done: false, ts: 7, correct: 1, total: 3 },
    "U34@adhoc": { unit: "U34", done: false, ts: 8, readiness: "72", note: "x" },
    "U04@adhoc": { unit: "U04", done: true, ts: 10, correct: 2, total: 3 } } };
  await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify(legacy)]);
  await page.goto(url); await page.waitForSelector("h2"); await sleep(150);
  const st = await readStore(page); const keys = Object.keys(st.records).sort();
  ok(Object.keys(legacy.records).length === keys.length, "no record lost: " + keys.length + " of " + Object.keys(legacy.records).length);
  ok(st.v === 1 && st.lastBackup === 5, "store version and lastBackup unchanged");
  ok(keys.includes("U01@2026-12-06#4") && keys.includes("U30@2026-12-06#5") && !keys.includes("U01@2026-12-06#0"), "records whose old slot changed move to the same unit's slot that day");
  ok(keys.includes("U12@2026-12-08#0") && keys.includes("U02@2026-12-07#0"), "records with no matching slot are kept as they are");
  ok(canon(st.records["U01@2026-12-06#4"]) === canon(legacy.records["U01@2026-12-06#0"]), "moved record is byte-for-byte the same");
  const stats = await page.locator(".stat").allTextContents();
  ok(stats[0].startsWith("7/35") && stats[1].startsWith("73%"), "unit progress unchanged: 7/35 done, 73% average (6/35 and 75% without the extra ad hoc U04 record) (" + stats.slice(0, 2).join("|") + ")");
  await page.goto(url + "#/units"); await page.click('.chip:text-is("Gaps")');
  ok((await page.textContent("main")).includes("✓ done 3/3"), "old score shows on the unit");
  await page.reload(); await page.waitForSelector("h2"); const st2 = await readStore(page);
  ok(canon(st2.records) === canon(st.records), "migration is idempotent");
  ok(errors.length === 0, "no JS errors during migration " + JSON.stringify(errors));
  await ctx.close();
}

// ---------------------------------------------------------------- responsive layout
const sizes = [{ n: 320, h: 568 }, { n: 375, h: 812 }, { n: 768, h: 1024 }, { n: 1280, h: 800 }, { n: 1920, h: 1080 }, { n: 2560, h: 1440 }];
const views = [["today", "#/"], ["units", "#/units"], ["schedule", "#/schedule"], ["play-unit", "#/play/2026-12-06/0"], ["play-check", "#/play/u/C03"], ["plan", "#/plan"]];
for (const s of sizes) {
  const ctx = await browser.newContext({ viewport: { width: s.n, height: s.h }, serviceWorkers: "block" });
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-08T12:00:00Z"));
  for (const [name, hash] of views) {
    await page.goto(url + hash); await page.waitForSelector("h2");
    const off = await overflow(page); ok(off.length === 0, s.n + " " + name + " no horizontal overflow" + (off.length ? ": " + off.join(" | ") : ""));
  }
  // Checks list and a quiz question at this width
  await page.goto(url + "#/units"); await page.click('.chip:text-is("Checks")');
  ok((await overflow(page)).length === 0, s.n + " checks list no overflow");
  await page.goto(url + "#/play/u/C04"); await page.click("#startq"); await page.waitForSelector("[data-opt]");
  ok((await overflow(page)).length === 0, s.n + " check question no overflow");
  const lay = await page.evaluate(() => { const t = getComputedStyle(document.querySelector(".tabs")); const g = document.querySelector(".item-grid"); return { navBottom: t.position === "fixed", navSide: t.position === "sticky" && t.flexDirection === "column", cols: g ? getComputedStyle(g).gridTemplateColumns.split(" ").filter(Boolean).length : 0, pct: 100 * document.querySelector(".app").getBoundingClientRect().width / innerWidth }; });
  await page.goto(url + "#/"); await page.waitForSelector("h2");
  const lay2 = await page.evaluate(() => { const t = getComputedStyle(document.querySelector(".tabs")); const g = document.querySelector(".item-grid"); return { navBottom: t.position === "fixed", navSide: t.position === "sticky" && t.flexDirection === "column", cols: g ? getComputedStyle(g).gridTemplateColumns.split(" ").filter(Boolean).length : 0, w: document.querySelector(".app").getBoundingClientRect().width, pct: 100 * document.querySelector(".app").getBoundingClientRect().width / innerWidth }; });
  if (s.n < 600) ok(lay2.navBottom && lay2.cols === 1, s.n + " phone: bottom nav, 1 column (" + JSON.stringify(lay2) + ")");
  else if (s.n < 1024) ok(lay2.navBottom && lay2.cols >= 2, s.n + " tablet: bottom nav, 2+ columns (" + JSON.stringify(lay2) + ")");
  else ok(lay2.navSide && (s.n >= 2560 ? lay2.w >= 1500 : lay2.pct >= 85), s.n + " desktop: side nav, fluid width " + Math.round(lay2.w) + "px = " + lay2.pct.toFixed(1) + "% (" + JSON.stringify(lay2) + ")");
  if (s.n === 768 || s.n === 1920) { await page.goto(url + "#/play/2026-12-08/1"); await page.waitForSelector("h2"); await page.screenshot({ path: path.join(SHOTS, s.n + "x" + s.h + "-check-explain.png") }); await page.goto(url + "#/units"); await page.click('.chip:text-is("Checks")'); await page.screenshot({ path: path.join(SHOTS, s.n + "x" + s.h + "-checks.png") }); }
  ok(errors.length === 0, s.n + " no JS errors " + JSON.stringify(errors));
  await ctx.close();
}

console.log(fails ? "FAILURES: " + fails : "ALL PASSED");
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
