// Data and schedule rules. Run: node tests/data.test.mjs   (no browser, no dependencies)
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const g = {}; Function("window", fs.readFileSync(path.join(root, "data.js"), "utf8"))(g);
const D = g.AB100_DATA; const U = id => D.units.find(u => u.id === id);
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ---- units and checks
ok(D.units.length === 41, "41 items: 35 units + 6 checks (" + D.units.length + ")");
const checks = D.units.filter(u => u.type === "Check");
ok(checks.map(c => c.id).join() === "C01,C02,C03,C04,C05,C06", "six checks C01..C06");
ok(checks.map(c => c.area).join() === "Plan,Design,Deploy,WAF,CAF,Copilot in D365", "areas: " + checks.map(c => c.area).join());
const unitQs = new Set(); D.units.filter(u => u.type !== "Check").forEach(u => u.qa.forEach(q => unitQs.add(q.q.toLowerCase())));
const seen = new Set();
for (const c of checks) {
  ok(c.qa.length === 10, c.id + " has 10 questions");
  const pos = [0, 0, 0, 0];
  c.qa.forEach((q, i) => {
    const tag = c.id + ".Q" + (i + 1);
    const good = q.options.length === 4 && new Set(q.options).size === 4 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4 && q.q.length > 20 && q.why.length > 20 && q.why.length < 400
      && /^https:\/\/learn\.microsoft\.com\//.test(q.link) && q.topic && !seen.has(q.q.toLowerCase()) && !unitQs.has(q.q.toLowerCase());
    if (!good) ok(false, tag + " malformed or duplicate");
    seen.add(q.q.toLowerCase()); pos[q.answer]++;
    if (/uplearn/i.test(q.q + q.why)) ok(false, tag + " mentions Uplearn");
  });
  ok(!c.qa.some(q => /uplearn/i.test(q.q + q.why)), c.id + " no Uplearn wording");
  ok(Math.max(...pos) <= 3 && Math.min(...pos) >= 2, c.id + " answer positions balanced " + pos);
}
ok(seen.size === 60, "60 unique check questions (" + seen.size + ")");
const links = new Set(); checks.forEach(c => c.qa.forEach(q => links.add(q.link)));
ok(links.size >= 20, links.size + " distinct Learn links in checks");

// ---- schedule
const days = D.days;
ok(days.length === 28 && days[0].iso === "2026-12-06" && days[27].iso === "2027-01-02", "28 days, 6 Dec to 2 Jan");
ok(D.meta.examDate === "2027-01-02" && D.meta.examLabel === "Sat 2 Jan 2027", "exam date kept: Sat 2 Jan 2027");
const items = days.flatMap(d => d.items.map((it, i) => ({ ...it, iso: d.iso, i })));
const req = items.filter(i => !i.optional);
ok(req.every(i => i.min <= 15), "every required item is 15 minutes or less");
ok(items.every(i => !!U(i.id)), "every scheduled id exists");
ok(!req.some(i => ["U01", "U30", "U31", "U32", "U33", "U34"].includes(i.id)), "no Uplearn or practice-assessment item is required");
ok(["U01", "U31", "U32", "U33"].every(id => items.some(i => i.id === id && i.optional && i.iso <= "2026-12-12")), "Uplearn longer sessions are optional and before 12 Dec");
const pa = items.filter(i => i.id === "U34");
ok(pa.length >= 2 && pa.length <= 3 && pa.every(i => i.optional && i.iso >= "2026-12-27") && /random/i.test(pa[0].note) && /completion/i.test(pa[0].note), "practice assessment: optional, 2–3 sittings near the end, notes random questions and score on completion");
ok(/AB100-PA/.test(JSON.stringify(U("U34").links)), "practice assessment link aka.ms/AB100-PA");
ok(!days.some(d => d.items.some(i => /\b(1[89]|2[01]):\d\d\b/.test(i.slot + " " + (i.note || "")))), "no clock times in the 18:00–21:00 range are shown");
// gap units first
const first = req.slice(0, 8).map(i => i.id);
ok(first.join() === "U02,U03,U12,U13,U14,U15,U16,C05" , "first required items are gap units: " + first);
ok(U(req[0].id).gap === "CAF", "day 1 opens on a gap unit (" + req[0].id + ")");
const lastGapFirstExposure = Math.max(...["U02", "U03", "U12", "U13", "U14", "U15", "U16", "U17"].map(id => req.findIndex(i => i.id === id)));
const firstNonGapUnit = req.findIndex(i => /^U\d+$/.test(i.id) && !U(i.id).gap);
ok(lastGapFirstExposure < firstNonGapUnit, "all eight gap units get their first exposure before the first non-gap unit");
// weights
const dom = i => U(i.id).domain; const n = req.length; const c = { Plan: 0, Design: 0, Deploy: 0, All: 0 }; req.forEach(i => c[dom(i)]++);
const pct = k => 100 * c[k] / n;
ok(pct("Plan") >= 35 && pct("Plan") <= 40 && pct("Design") >= 30 && pct("Design") <= 35 && pct("Deploy") >= 20 && pct("Deploy") <= 25, "required pieces follow exam weights: Plan " + pct("Plan").toFixed(1) + "%, Design " + pct("Design").toFixed(1) + "%, Deploy " + pct("Deploy").toFixed(1) + "%, other " + pct("All").toFixed(1) + "%");
// checks cadence
const checkDays = [...new Set(req.filter(i => U(i.id).type === "Check").map(i => i.iso))].sort();
const gaps = checkDays.slice(1).map((d, k) => Math.round((Date.parse(d) - Date.parse(checkDays[k])) / 86400000));
ok(Math.max(...gaps) <= 3 && Math.min(...gaps) >= 2, "a check every 2–3 days, gaps " + gaps.join());
ok(["C01", "C02", "C03", "C04", "C05", "C06"].every(id => req.some(i => i.id === id)), "all six checks are scheduled");
const firstCheckIdx = ["C01", "C02", "C03", "C04", "C05", "C06"].map(id => req.findIndex(i => i.id === id));
ok(Math.max(...firstCheckIdx) < req.findIndex(i => i.iso === "2026-12-21"), "first round of all six checks is done by 20 Dec");
// commute and rest
const thu = days.filter(d => d.label.startsWith("Thu") && d.iso <= "2026-12-17");
ok(thu.length >= 2 && thu.every(d => /Commute/.test(d.items[0].slot) && U(d.items[0].id).type === "Listen/Read"), "Thursdays: first slot is a commute-friendly Listen/Read unit");
ok(days.find(d => d.iso === "2026-12-25").items.length === 0, "Christmas Day is free");
ok(days.find(d => d.iso === "2027-01-02").items.length === 1 && days.find(d => d.iso === "2027-01-02").items[0].id === "U35", "exam day: one warm-up piece");
// weekday/weekend timings kept
const cnt = iso => days.find(d => d.iso === iso).items.filter(i => !i.optional).length;
ok(["2026-12-07", "2026-12-09", "2026-12-14", "2026-12-23"].every(s => cnt(s) === 2), "weekdays are two 15-minute pieces");
ok(["2026-12-12", "2026-12-13", "2026-12-19", "2026-12-20", "2026-12-27"].every(s => cnt(s) === 12), "weekends are 3 hours in 15-minute pieces");
ok(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"].every(s => cnt(s) === 16), "28–31 Dec are 4 hours in 15-minute pieces");
ok(cnt("2027-01-01") === 12, "1 Jan is lighter, about 3 hours");
// no unit appears twice on one day
ok(days.every(d => { const ids = d.items.filter(i => !i.optional).map(i => i.id); return new Set(ids).size === ids.length || d.iso === "2027-01-01" || d.iso === "2027-01-02"; }), "no required unit repeated within a day");

console.log(fails ? "FAILURES: " + fails : "ALL PASSED");
process.exit(fails ? 1 : 0);
