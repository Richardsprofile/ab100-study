/* AB-100 Study: static, offline-capable study app. No backend; progress lives in localStorage. */
(function () {
  "use strict";
  var D = window.AB100_DATA;
  var META = D.meta, UNITS = D.units, DAYS = D.days;
  var KEY = "ab100-study:v1";
  var CODE_PREFIX = "AB100v1:";
  var LETTERS = ["A", "B", "C", "D", "E"];
  var FILTERS = ["All", "Gaps", "Plan", "Design", "Deploy", "Tests", "Checks"];

  var main = document.getElementById("main");
  var saveBtn = document.getElementById("savestate");

  /* ---------- helpers ---------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  function unitById(id) { for (var i = 0; i < UNITS.length; i++) if (UNITS[i].id === id) return UNITS[i]; return null; }
  function dayByIso(iso) { for (var i = 0; i < DAYS.length; i++) if (DAYS[i].iso === iso) return DAYS[i]; return null; }
  function londonToday() {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    } catch (e) {
      var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
  }
  function clampDay(iso) {
    if (iso < DAYS[0].iso) return DAYS[0].iso;
    if (iso > DAYS[DAYS.length - 1].iso) return DAYS[DAYS.length - 1].iso;
    return iso;
  }
  function daysBetween(a, b) {
    return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  }
  function examShort() {
    var p = String(META.examLabel || "").split(/\s+/);
    return p.length >= 3 ? p[1] + " " + p[2] : (META.examLabel || "exam");
  }
  function slotKey(iso, idx, id) { return id + "@" + iso + "#" + idx; }
  function adhocKey(id) { return id + "@adhoc"; }
  function fmtTime(ts) {
    try { return new Date(ts).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " (UK time)"; }
    catch (e) { return new Date(ts).toISOString(); }
  }
  function isLogUnit(u) { return u.qa.length === 0 && u.type === "Test"; }

  /* ---------- storage ---------- */
  var storageOK = false, saveError = false, lastSaved = null;
  function emptyStore() { return { v: 1, records: {}, updated: 0, lastBackup: 0 }; }
  function canStore() {
    try { localStorage.setItem(KEY + ":ping", "1"); localStorage.removeItem(KEY + ":ping"); return true; } catch (e) { return false; }
  }
  function sanitizeRecord(r) {
    if (!r || typeof r !== "object" || typeof r.unit !== "string" || !unitById(r.unit)) return null;
    var out = { unit: r.unit, done: r.done === true, ts: Number(r.ts) || 0 };
    if (Number.isInteger(r.correct) && Number.isInteger(r.total) && r.total > 0 && r.correct >= 0 && r.correct <= r.total) { out.correct = r.correct; out.total = r.total; }
    if (typeof r.readiness === "string") out.readiness = r.readiness.slice(0, 40);
    if (typeof r.note === "string") out.note = r.note.slice(0, 4000);
    if (Number.isFinite(r.at) && r.at > 0) out.at = r.at;
    if (Number.isInteger(r.n) && r.n > 0 && r.n < 1000) out.n = r.n;
    if (Array.isArray(r.missed)) out.missed = r.missed.filter(function (t) { return typeof t === "string"; }).slice(0, 12).map(function (t) { return t.slice(0, 80); });
    return out;
  }
  function sanitizeStore(o) {
    var s = emptyStore();
    if (!o || typeof o !== "object" || o.v !== 1 || !o.records || typeof o.records !== "object") return null;
    Object.keys(o.records).forEach(function (k) {
      if (typeof k !== "string" || k.length > 60) return;
      var r = sanitizeRecord(o.records[k]); if (r) s.records[k] = r;
    });
    s.updated = Number(o.updated) || 0; s.lastBackup = Number(o.lastBackup) || 0;
    return s;
  }
  var store = emptyStore();
  function load() {
    storageOK = canStore();
    if (!storageOK) return;
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) { var s = sanitizeStore(JSON.parse(raw)); if (s) { store = s; if (migrateStore(store)) persist(); } }
      var lm = localStorage.getItem(KEY + ":lastSaved"); if (lm) lastSaved = Number(lm) || null;
    } catch (e) { /* keep empty store */ }
  }
  /* v6 migration: the schedule changed on 6 Dec 2026. A record is bound to a day slot (ID@date#index). When the old slot no
     longer holds that unit, move the record to the same unit's slot on the same day if there is one. Nothing is ever deleted,
     so unit-level progress, scores and notes are kept either way. */
  function migrateStore(st) {
    var moved = 0;
    Object.keys(st.records).forEach(function (k) {
      var m = /^([A-Z]\d+)@(\d{4}-\d{2}-\d{2})#(\d+)$/.exec(k); if (!m) return;
      var day = dayByIso(m[2]), idx = parseInt(m[3], 10);
      if (!day || (day.items[idx] && day.items[idx].id === m[1])) return;
      for (var i = 0; i < day.items.length; i++) {
        var nk = slotKey(day.iso, i, day.items[i].id);
        if (day.items[i].id === m[1] && !st.records[nk]) { st.records[nk] = st.records[k]; delete st.records[k]; moved++; return; }
      }
    });
    return moved;
  }
  function persist() {
    store.updated = Date.now();
    if (!storageOK) { saveError = true; renderSaveState(); return false; }
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
      lastSaved = Date.now(); localStorage.setItem(KEY + ":lastSaved", String(lastSaved));
      saveError = false;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    } catch (e) { saveError = true; }
    renderSaveState();
    return !saveError;
  }
  function renderSaveState() {
    var ok = storageOK && !saveError;
    saveBtn.className = "pill " + (ok ? "ok" : "bad");
    saveBtn.textContent = ok ? "● Saved on this device" : "⚠ Not saved: use Backup";
    saveBtn.title = ok ? (lastSaved ? "Last saved " + fmtTime(lastSaved) : "Progress is saved in this browser") : "This browser is blocking storage. Export a backup so you do not lose progress.";
  }
  function getRec(key) { return store.records[key] || null; }
  function updateRec(key, unitId, patch) {
    var r = store.records[key] || { unit: unitId, done: false, ts: 0 };
    Object.keys(patch).forEach(function (k) { r[k] = patch[k]; });
    r.ts = Date.now();
    store.records[key] = r;
    return persist();
  }
  function isCheck(u) { return !!u && u.type === "Check"; }
  function checkUnits() { return UNITS.filter(isCheck); }
  function stats() {
    var doneSet = {}, latest = {};
    Object.keys(store.records).forEach(function (k) {
      var r = store.records[k];
      if (r.done) doneSet[r.unit] = true;
      if (r.total) { var l = latest[r.unit]; if (!l || r.ts > l.ts) latest[r.unit] = r; }
    });
    var ids = Object.keys(latest), sum = 0;
    ids.forEach(function (id) { sum += latest[id].correct / latest[id].total; });
    var attempts = 0;
    Object.keys(store.records).forEach(function (k) {
      var r = store.records[k];
      if (r.done && ["U01", "U31", "U32", "U33"].indexOf(r.unit) >= 0) attempts++;
    });
    var learning = UNITS.filter(function (u) { return !isCheck(u); });
    var learningDone = learning.filter(function (u) { return doneSet[u.id]; }).length;
    var checks = checkUnits();
    var checksDone = checks.filter(function (u) { return doneSet[u.id]; }).length;
    return { done: learningDone, total: learning.length, doneSet: doneSet, avg: ids.length ? Math.round(100 * sum / ids.length) : null, quizzed: ids.length, attempts: attempts, checksDone: checksDone, checksTotal: checks.length };
  }
  function unitStatus(id) {
    var done = false, best = null, attempts = 0;
    Object.keys(store.records).forEach(function (k) {
      var r = store.records[k]; if (r.unit !== id) return;
      if (r.done) done = true;
      attempts += r.n || 0;
      if (r.total && (!best || (r.at || r.ts) > (best.at || best.ts))) best = r;
    });
    return { done: done, score: best ? best.correct + "/" + best.total : null, at: best ? (best.at || best.ts) : 0, missed: best && best.missed ? best.missed : [], attempts: attempts, rec: best };
  }
  function fmtDay(ts) {
    try { return new Date(ts).toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" }); }
    catch (e) { return new Date(ts).toISOString().slice(0, 10); }
  }

  /* ---------- backup ---------- */
  function exportJson() { return JSON.stringify({ v: 1, app: "ab100-study", exported: new Date().toISOString(), records: store.records, updated: store.updated, lastBackup: Date.now() }, null, 1); }
  function exportCode() { return CODE_PREFIX + btoa(unescape(encodeURIComponent(JSON.stringify({ v: 1, records: store.records, updated: store.updated })))); }
  function parseBackup(text) {
    text = (text || "").trim();
    if (!text) throw new Error("Nothing to import.");
    var json = text;
    if (text.indexOf(CODE_PREFIX) === 0) {
      try { json = decodeURIComponent(escape(atob(text.slice(CODE_PREFIX.length).replace(/\s+/g, "")))); } catch (e) { throw new Error("That backup code looks damaged or incomplete."); }
    }
    var obj; try { obj = JSON.parse(json); } catch (e) { throw new Error("That is not a valid backup."); }
    var s = sanitizeStore(obj);
    if (!s) throw new Error("That is not an AB-100 Study backup.");
    return s;
  }
  function applyImport(s, mode) {
    var n = 0;
    if (mode === "replace") { store.records = s.records; n = Object.keys(s.records).length; }
    else Object.keys(s.records).forEach(function (k) {
      var mine = store.records[k], theirs = s.records[k];
      if (!mine || theirs.ts > mine.ts) { store.records[k] = theirs; n++; }
    });
    migrateStore(store);
    persist();
    return n;
  }
  function markBackup() { store.lastBackup = Date.now(); persist(); }
  function copyText(text, ta) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      try { ta.focus(); ta.select(); document.execCommand("copy") ? res() : rej(new Error("copy failed")); } catch (e) { rej(e); }
    });
  }

  /* ---------- player state ---------- */
  var ui = { filter: "All", checkState: "all", day: null, P: null };
  function ctxFor(route) {
    // route: ["play", iso, idx] or ["play", "u", id]
    if (route[1] === "u") {
      var list = visibleUnits(ui.filter);
      var pos = list.map(function (u) { return u.id; }).indexOf(route[2]);
      if (pos < 0) { list = UNITS; pos = list.map(function (u) { return u.id; }).indexOf(route[2]); }
      if (pos < 0) return null;
      return { kind: "u", items: list.map(function (u) { return { id: u.id, key: adhocKey(u.id) }; }), pos: pos, id: "u:" + route[2] };
    }
    var day = dayByIso(route[1]); var idx = parseInt(route[2], 10);
    if (!day || !(idx >= 0 && idx < day.items.length)) return null;
    return { kind: "day", day: day, items: day.items.map(function (it, i) { return { id: it.id, key: slotKey(day.iso, i, it.id), slot: it.slot, note: it.note, optional: it.optional, min: it.min }; }), pos: idx, id: day.iso + "#" + idx };
  }
  function visibleUnits(f) {
    return UNITS.filter(function (u) {
      if (f === "Checks") return isCheck(u);
      if (isCheck(u)) return f === "All";
      return f === "All" || (f === "Gaps" && !!u.gap) || (f === "Tests" && u.domain === "All") || u.domain === f;
    });
  }
  function playHash(ctx, pos) {
    var it = ctx.items[pos];
    return ctx.kind === "day" ? "#/play/" + ctx.day.iso + "/" + pos : "#/play/u/" + it.id;
  }

  /* ---------- views ---------- */
  function setActiveTab(name) {
    document.querySelectorAll(".tabs a").forEach(function (a) {
      if (a.getAttribute("data-tab") === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }
  function list(items) { return h("ul", { class: "list" }, items.map(function (t) { return h("li", { text: t }); })); }
  function linkBtn(l) { return h("a", { class: "btn", href: l.href, target: "_blank", rel: "noopener noreferrer" }, l.title + " ↗"); }
  function badge(t, cls) { return h("span", { class: "badge" + (cls ? " " + cls : ""), text: t }); }
  function section(summary, body, open) { return h("details", Object.assign({ class: "card" }, open ? { open: true } : {}), h("summary", { text: summary }), body); }

  function checkBadge(id) {
    var st = unitStatus(id);
    return st.done || st.score ? badge("✓ done" + (st.score ? " " + st.score : "") + (st.at ? " · " + fmtDay(st.at) : ""), "ok") : badge("not done yet");
  }
  function itemRow(it, idx, day, unit, isToday) {
    var st = unitStatus(it.id);
    var rec = getRec(slotKey(day.iso, idx, it.id));
    var done = rec && rec.done;
    var a = h("a", { class: "item", href: "#/play/" + day.iso + "/" + idx },
      h("div", { class: "lead", text: it.slot }),
      h("div", { class: "body" },
        h("div", { class: "t", text: it.id + " · " + unit.title }),
        it.note ? h("div", { class: "d", text: it.note }) : null,
        h("div", null,
          badge(unit.type), it.optional ? badge("optional") : null, unit.longSession ? badge("long session") : badge((it.min || 15) + " min"),
          unit.gap ? badge("Gap: " + unit.gap, "gap") : null, isCheck(unit) ? badge(unit.area + " check") : null,
          done ? badge("✓ done" + (rec.total ? " " + rec.correct + "/" + rec.total : ""), "ok") : (st.done ? badge("done elsewhere", "ok") : null))));
    return a;
  }

  function viewToday(arg) {
    setActiveTab("today");
    var today = londonToday();
    var iso = arg && dayByIso(arg) ? arg : clampDay(today);
    var day = dayByIso(iso);
    var lead = today < DAYS[0].iso ? "The plan starts Sun 6 Dec. Showing day 1."
      : today > DAYS[DAYS.length - 1].iso ? "The plan window has ended. Showing the last day."
      : iso === today ? "Today" : "Another day you picked";
    var s = stats();
    var dte = daysBetween(today, META.examDate);
    var dteText = dte > 0 ? String(dte) : dte === 0 ? "Today" : "Passed";
    var pct = Math.round(100 * s.done / s.total);

    var out = h("div", null,
      h("h2", { text: "Today" }),
      h("p", { class: "muted", text: lead + ": " + day.label + ", Europe/London." }),
      h("div", { class: "stats", role: "group", "aria-label": "Overall progress" },
        h("div", { class: "stat" }, h("b", { text: s.done + "/" + s.total }), h("span", { text: "units done" })),
        h("div", { class: "stat" }, h("b", { text: s.avg === null ? "–" : s.avg + "%" }), h("span", { text: "average score" })),
        h("div", { class: "stat" }, h("b", { text: dteText }), h("span", { text: dte > 0 ? "days to " + examShort() : examShort() + " exam" }))),
      h("div", { class: "bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct), "aria-label": "Units done" }, h("i", { style: "width:" + pct + "%" })));

    out.appendChild(h("p", { class: "muted small" }, "Area checks: " + s.checksDone + " of " + s.checksTotal + " done. ",
      h("a", { href: "#/units", onclick: function () { ui.filter = "Checks"; ui.checkState = "all"; } }, "See which are done")));
    if (day.note) out.appendChild(h("div", { class: "card" }, h("p", { text: day.note })));

    if (day.items.length) {
      var firstTodo = -1;
      for (var i = 0; i < day.items.length; i++) {
        var r = getRec(slotKey(day.iso, i, day.items[i].id));
        if (!day.items[i].optional && !(r && r.done)) { firstTodo = i; break; }
      }
      var anyDone = day.items.some(function (it, i) { var r = getRec(slotKey(day.iso, i, it.id)); return r && r.done; });
      var label = firstTodo < 0 ? "Review today's units" : anyDone ? "Continue" : "Start";
      out.appendChild(h("a", { class: "btn primary big", href: "#/play/" + day.iso + "/" + (firstTodo < 0 ? 0 : firstTodo) }, label + " ▶"));
      var todayGrid = h("div", { class: "item-grid" });
      day.items.forEach(function (it, idx) { todayGrid.appendChild(itemRow(it, idx, day, unitById(it.id), iso === today)); });
      out.appendChild(todayGrid);
    } else {
      out.appendChild(h("p", { text: "There is no study session on this day." }));
    }

    var prev = DAYS[DAYS.indexOf(day) - 1], next = DAYS[DAYS.indexOf(day) + 1];
    out.appendChild(h("div", { class: "row" },
      h("a", { class: "btn", href: prev ? "#/day/" + prev.iso : "#/", "aria-disabled": prev ? null : "true" }, "← " + (prev ? prev.label : "Start")),
      h("a", { class: "btn", href: next ? "#/day/" + next.iso : "#/", "aria-disabled": next ? null : "true" }, (next ? next.label : "End") + " →")));
    var sel = h("select", { id: "dayjump", class: "dayjump", "aria-label": "Jump to a day", onchange: function (e) { location.hash = "#/day/" + e.target.value; } },
      DAYS.map(function (d) { return h("option", Object.assign({ value: d.iso }, d.iso === iso ? { selected: true } : {}), d.label); }));
    out.appendChild(sel);

    out.appendChild(h("p", { class: "muted small", text: META.dayHint }));
    out.appendChild(section("Exam and voucher reminder", h("div", null, META.voucherNotes.map(function (t) { return h("p", { text: t }); }))));
    out.appendChild(storageCard());
    return out;
  }

  function storageCard() {
    var ok = storageOK && !saveError;
    var n = Object.keys(store.records).length;
    var c = h("div", { class: "card " + (ok ? "ok" : "warn") });
    if (ok) {
      c.appendChild(h("p", { text: "Saved on this device. " + n + " progress record" + (n === 1 ? "" : "s") + (lastSaved ? ", last saved " + fmtTime(lastSaved) : "") + "." }));
      c.appendChild(h("p", { class: "small", text: store.lastBackup ? "Last backup: " + fmtTime(store.lastBackup) + "." : "No backup yet. Open Backup to copy a code in case this browser is cleared." }));
    } else {
      c.appendChild(h("p", { text: "This browser is blocking storage, so progress will not be kept. Use Backup to copy a code after each session." }));
    }
    c.appendChild(h("a", { class: "btn", href: "#/backup" }, "Backup and restore"));
    return c;
  }

  function viewUnits() {
    setActiveTab("units");
    var out = h("div", null, h("h2", { text: "All units" }));
    var chips = h("div", { class: "chips", role: "group", "aria-label": "Filter units" }, FILTERS.map(function (f) {
      return h("button", { class: "chip", type: "button", "aria-pressed": ui.filter === f ? "true" : "false", onclick: function () { ui.filter = f; render(); } }, f);
    }));
    out.appendChild(chips);
    var vis = visibleUnits(ui.filter);
    if (ui.filter === "Checks") {
      var cs = stats();
      out.appendChild(h("p", { class: "muted small", text: META.checksIntro + " " + cs.checksDone + " of " + cs.checksTotal + " done." }));
      var states = [["all", "All checks"], ["todo", "Not done (" + (cs.checksTotal - cs.checksDone) + ")"], ["done", "Done (" + cs.checksDone + ")"]];
      out.appendChild(h("div", { class: "chips", role: "group", "aria-label": "Filter checks by status" }, states.map(function (x) {
        return h("button", { class: "chip", type: "button", "data-state": x[0], "aria-pressed": ui.checkState === x[0] ? "true" : "false", onclick: function () { ui.checkState = x[0]; render(); } }, x[1]);
      })));
      vis = vis.filter(function (u) { var d = unitStatus(u.id).done; return ui.checkState === "all" || (ui.checkState === "done" ? d : !d); });
    }
    out.appendChild(h("p", { class: "muted small", text: vis.length + " " + (ui.filter === "Checks" ? "check" : "unit") + (vis.length === 1 ? "" : "s") + ". Tap one to open the player." }));
    var unitGrid = h("div", { class: "item-grid" });
    vis.forEach(function (u) {
      var st = unitStatus(u.id);
      unitGrid.appendChild(h("a", { class: "item", href: "#/play/u/" + u.id },
        h("div", { class: "lead", text: u.id }),
        h("div", { class: "body" },
          h("div", { class: "t", text: u.title }),
          h("div", { class: "d", text: u.objective }),
          isCheck(u) && st.missed.length ? h("div", { class: "d", text: "Missed last time: " + st.missed.join("; ") }) : null,
          h("div", null, badge(u.type), badge(isCheck(u) ? u.area : u.domain), u.gap ? badge("Gap: " + u.gap, "gap") : null, u.longSession ? badge("long session") : null,
            isCheck(u) ? checkBadge(u.id) : (st.done ? badge("✓ done" + (st.score ? " " + st.score : ""), "ok") : (st.score ? badge("score " + st.score) : null)),
            isCheck(u) && st.attempts > 1 ? badge(st.attempts + " attempts") : null))));
    });
    out.appendChild(unitGrid);
    return out;
  }

  function viewSchedule() {
    setActiveTab("schedule");
    var today = londonToday();
    var out = h("div", null, h("h2", { text: "Schedule" }), h("p", { class: "muted small", text: META.scheduleIntro }));
    var sched = h("div", { class: "schedule-grid" });
    DAYS.forEach(function (d) {
      var card = h("div", { class: "card" }, h("h3", null, d.label, d.iso === today ? badge("Today", "ok") : null));
      if (d.note) card.appendChild(h("p", { class: "small", text: d.note }));
      if (d.items.length) d.items.forEach(function (it, i) { card.appendChild(itemRow(it, i, d, unitById(it.id), d.iso === today)); });
      else card.appendChild(h("p", { class: "muted small", text: d.note ? "No units." : "Rest." }));
      card.appendChild(h("a", { class: "btn", href: "#/day/" + d.iso }, "Open this day"));
      sched.appendChild(card);
    });
    out.appendChild(sched);
    return out;
  }

  function viewPlan() {
    setActiveTab("plan");
    var s = stats();
    var out = h("div", null, h("h2", { text: "Plan" }),
      h("div", { class: "card" }, h("p", { text: "Uplearn is optional now. Attempts logged: " + s.attempts + " of 9 (units U01, U31, U32, U33 marked done). Practice access ends 12 Dec." })),
      h("div", { class: "card" }, h("p", { text: "Area checks done: " + s.checksDone + " of " + s.checksTotal + "." }), h("a", { class: "btn", href: "#/units", onclick: function () { ui.filter = "Checks"; ui.checkState = "all"; } }, "Open the checks")));
    out.appendChild(h("div", { class: "plan-grid" },
      section("Plan at a glance", list(META.glance), true),
      section("How to use this", list(META.howTo)),
      section("Uplearn (optional, until 12 Dec)", h("div", null, list(META.uplearnPlan), META.uplearnLinks.map(linkBtn))),
      section("If it does not go to plan", list(META.ifNotPlan)),
      section("Sources", h("div", null, META.sources.map(function (l) { return linkBtn({ title: l.title + " (" + l.site + ")", href: l.href }); }))),
      section("Not verified", list(META.notVerified))));
    return out;
  }

  function viewBackup() {
    setActiveTab("backup");
    var out = h("div", null, h("h2", { text: "Backup and restore" }), storageCard());
    var msg = h("p", { role: "status", class: "small", text: "" });
    var codeBox = h("textarea", { id: "codebox", readonly: true, "aria-label": "Backup code", placeholder: "Your backup code appears here after you tap Copy." });
    out.appendChild(h("div", { class: "card" },
      h("h3", { text: "Export" }),
      h("p", { class: "small", text: "Copy a code to paste into a note or message, or download a JSON file. Use the same on another device or after clearing the browser." }),
      h("button", { class: "btn primary", type: "button", onclick: function () {
        var code = exportCode(); codeBox.value = code;
        copyText(code, codeBox).then(function () { markBackup(); msg.textContent = "Backup code copied. " + Object.keys(store.records).length + " records."; })
          .catch(function () { codeBox.focus(); codeBox.select(); msg.textContent = "Could not copy automatically. The code is selected below: copy it by hand."; });
      } }, "Copy backup code"),
      h("button", { class: "btn", type: "button", onclick: function () {
        var blob = new Blob([exportJson()], { type: "application/json" });
        var a = h("a", { href: URL.createObjectURL(blob), download: "ab100-study-backup-" + londonToday() + ".json" });
        document.body.appendChild(a); a.click(); a.remove(); markBackup(); msg.textContent = "Backup file downloaded.";
      } }, "Download JSON file"),
      codeBox));
    var inBox = h("textarea", { id: "importbox", "aria-label": "Paste backup code or JSON", placeholder: "Paste a backup code or JSON here" });
    var file = h("input", { type: "file", accept: "application/json,.json,text/plain", "aria-label": "Choose a backup file", onchange: function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var fr = new FileReader(); fr.onload = function () { inBox.value = String(fr.result || ""); msg.textContent = "File loaded. Choose Merge or Replace."; }; fr.readAsText(f);
    } });
    function doImport(mode) {
      try {
        var s = parseBackup(inBox.value);
        if (mode === "replace" && !window.confirm("Replace all progress on this device with the backup?")) return;
        var n = applyImport(s, mode);
        msg.textContent = (mode === "replace" ? "Replaced with " : "Merged ") + n + " record" + (n === 1 ? "" : "s") + ".";
        inBox.value = "";
      } catch (e) { msg.textContent = e.message; }
    }
    out.appendChild(h("div", { class: "card" },
      h("h3", { text: "Import" }),
      h("p", { class: "small", text: "Merge keeps both and takes the newer record when they clash. Replace overwrites this device." }),
      inBox, file,
      h("div", { style: "height:10px" }),
      h("button", { class: "btn primary", type: "button", onclick: function () { doImport("merge"); } }, "Import and merge"),
      h("button", { class: "btn danger", type: "button", onclick: function () { doImport("replace"); } }, "Import and replace")));
    out.appendChild(msg);
    out.appendChild(h("p", { class: "muted small", text: "Progress is stored only in this browser on this device. Nothing is sent anywhere." }));
    return out;
  }

  /* ---------- player ---------- */
  function viewPlay(route) {
    var ctx = ctxFor(route);
    if (!ctx) { location.replace("#/"); return h("div"); }
    setActiveTab(ctx.kind === "day" ? "today" : "units");
    if (!ui.P || ui.P.ctxId !== ctx.id) ui.P = { ctxId: ctx.id, phase: "explain", q: 0, picked: null, correct: 0, missed: [] };
    var P = ui.P;
    var item = ctx.items[ctx.pos], unit = unitById(item.id), rec = getRec(item.key) || {}, check = isCheck(unit);
    var out = h("div", { class: "play-main" });
    var where = ctx.kind === "day" ? ctx.day.label : (ui.filter + " units");
    out.appendChild(h("div", { class: "crumb" }, h("span", { text: where + " · unit " + (ctx.pos + 1) + " of " + ctx.items.length }), rec.done ? badge("✓ done", "ok") : null));

    function goPos(p) { location.hash = playHash(ctx, p); }
    function exit() { location.hash = ctx.kind === "day" ? "#/day/" + ctx.day.iso : "#/units"; }
    function rerender(focusSel) { render(focusSel); }
    function nextUnit() { if (ctx.pos + 1 < ctx.items.length) goPos(ctx.pos + 1); else exit(); }
    function prevUnit() { if (ctx.pos > 0) goPos(ctx.pos - 1); else exit(); }
    function toggleDone() { var cur = getRec(item.key) || {}; updateRec(item.key, unit.id, { done: !cur.done }); rerender(); }

    out.appendChild(h("h2", { text: unit.id + " · " + unit.title }));
    var meta = h("div", { style: "margin-bottom:12px" }, badge(unit.type), badge(unit.domain),
      unit.gap ? badge("Gap: " + unit.gap, "gap") : null, item.slot ? badge(item.slot) : null, item.optional ? badge("optional") : null, unit.longSession ? badge("long session") : badge((item.min || 15) + " min"));
    out.appendChild(meta);
    if (item.note) out.appendChild(h("p", { class: "muted", text: item.note }));

    if (P.phase === "explain") {
      out.appendChild(h("p", { text: "Objective: " + unit.objective }));
      if (unit.longSession) out.appendChild(h("div", { class: "card warn" }, "This is a long session, not a 15-minute unit. Do it in one unbroken block."));
      if (unit.needsDesktop) out.appendChild(h("div", { class: "card warn" }, "This unit needs a bigger screen and a login."));
      if (unit.spoken) out.appendChild(h("div", { class: "card warn" }, "No writing needed. Speak the exercise out loud, or do it in your head."));
      out.appendChild(h("div", { class: "card" }, list(unit.explain)));
      out.appendChild(h("p", { class: "small" }, h("b", { text: "Study guide skill: " }), unit.skill));
      if (!check) out.appendChild(h("p", { class: "small" }, h("b", { text: "Uplearn: " }), unit.uplearn));
      unit.links.forEach(function (l) { out.appendChild(linkBtn(l)); });
      if (isLogUnit(unit)) {
        var ms = unit.id === "U34";
        var rd = h("input", { type: "text", id: "readiness", inputmode: "decimal", autocomplete: "off", value: rec.readiness || "", placeholder: "e.g. 62" });
        var nt = h("textarea", { id: "note", placeholder: "e.g. WAF pillars, D365 Copilot, CAF Govern" }, rec.note || "");
        var status = h("p", { class: "small muted", role: "status", text: "" });
        var t;
        function saveLog() { clearTimeout(t); t = setTimeout(function () { var ok = updateRec(item.key, unit.id, { readiness: rd.value.trim().slice(0, 40), note: nt.value.slice(0, 4000) }); status.textContent = ok ? "Saved on this device." : "Not saved: storage is blocked. Use Backup."; }, 300); }
        rd.addEventListener("input", saveLog); nt.addEventListener("input", saveLog);
        rd.addEventListener("blur", function () { clearTimeout(t); updateRec(item.key, unit.id, { readiness: rd.value.trim().slice(0, 40), note: nt.value.slice(0, 4000) }); });
        out.appendChild(h("div", { class: "card" },
          h("h3", { text: "Log this attempt" }),
          h("label", { class: "f", for: "readiness", text: ms ? "Score %" : "Score or readiness %" }), rd,
          h("label", { class: "f", for: "note", text: "Weak topics and notes" }), nt, status));
      }
      if (unit.qa.length) {
        var ust = unitStatus(unit.id);
        out.appendChild(h("button", { class: "btn primary big", id: "startq", type: "button", onclick: function () { P.phase = "quiz"; P.q = 0; P.picked = null; P.correct = 0; P.missed = []; rerender(); } }, check ? (ust.score ? "Retake the check ▶" : "Start the check ▶") : "Start questions ▶"));
        if (check && ust.score) {
          out.appendChild(h("p", { class: "muted small", text: "Last result on this device: " + ust.score + (ust.at ? ", " + fmtDay(ust.at) : "") + (ust.attempts > 1 ? " (" + ust.attempts + " attempts)" : "") + "." + (ust.missed.length ? " Missed: " + ust.missed.join("; ") + "." : "") }));
        } else if (rec.total) out.appendChild(h("p", { class: "muted small", text: "Earlier result on this device: " + rec.correct + "/" + rec.total }));
      } else {
        out.appendChild(h("button", { class: "btn primary big", type: "button", onclick: toggleDone }, rec.done ? "✓ Done (tap to undo)" : "Mark done"));
      }
      if (unit.qa.length && rec.done) out.appendChild(h("button", { class: "btn", type: "button", onclick: toggleDone }, "✓ Done (tap to undo)"));
      out.appendChild(h("div", { class: "row" },
        h("button", { class: "btn", type: "button", onclick: prevUnit }, "← Back"),
        h("button", { class: "btn", type: "button", onclick: nextUnit }, "Next →")));
    } else if (P.phase === "quiz") {
      var qa = unit.qa[P.q];
      out.appendChild(h("p", { class: "muted small", text: "Question " + (P.q + 1) + " of " + unit.qa.length }));
      out.appendChild(h("h3", { id: "qtext", text: qa.q }));
      var group = h("div", { role: "group", "aria-labelledby": "qtext" });
      qa.options.forEach(function (opt, i) {
        var cls = "opt", mark = "";
        if (P.picked !== null) {
          if (i === qa.answer) { cls += " right"; mark = " ✓ correct"; }
          else if (i === P.picked) { cls += " wrong"; mark = " ✗ your answer"; }
        }
        group.appendChild(h("button", { class: cls, type: "button", disabled: P.picked !== null, "data-opt": String(i), onclick: function () {
          if (P.picked !== null) return;
          P.picked = i; if (i === qa.answer) P.correct++;
          else if (qa.topic && P.missed.indexOf(qa.topic) < 0) P.missed.push(qa.topic);
          rerender(".feedback");
        } }, h("span", { class: "k", text: LETTERS[i] + "." }), h("span", null, opt + mark)));
      });
      out.appendChild(group);
      if (P.picked !== null) {
        var right = P.picked === qa.answer;
        out.appendChild(h("div", { class: "feedback " + (right ? "right" : "wrong"), tabindex: "-1", role: "status" },
          (right ? "Correct. " : "Not quite. The answer is " + LETTERS[qa.answer] + ". ") + qa.why));
        if (qa.link) out.appendChild(h("a", { class: "btn", href: qa.link, target: "_blank", rel: "noopener noreferrer" }, "Read on Microsoft Learn ↗"));
        out.appendChild(h("button", { class: "btn primary big", type: "button", onclick: function () {
          if (P.q + 1 < unit.qa.length) { P.q++; P.picked = null; rerender(); }
          else {
            P.phase = "score";
            var patch = { correct: P.correct, total: unit.qa.length };
            if (check) { patch.done = true; patch.at = Date.now(); patch.missed = P.missed.slice(0, 12); patch.n = (rec.n || 0) + 1; }
            updateRec(item.key, unit.id, patch); rerender();
          }
        } }, P.q + 1 < unit.qa.length ? "Next question ▶" : "See score ▶"));
      }
      out.appendChild(h("button", { class: "btn", type: "button", onclick: function () {
        if (P.q > 0) { P.q--; P.picked = null; } else { P.phase = "explain"; P.picked = null; }
        rerender();
      } }, "← Back"));
    } else if (P.phase === "score") {
      var saved = getRec(item.key) || {};
      out.appendChild(h("div", { class: "card" },
        h("div", { class: "score", text: P.correct + "/" + unit.qa.length }),
        check && saved.at ? h("p", { class: "small", style: "text-align:center", text: "Check marked done. Score and date saved: " + fmtDay(saved.at) + ", " + fmtTime(saved.at).split(", ").pop() + "." }) : null,
        h("p", { text: storageOK && !saveError ? "Saved on this device." : "Not saved: this browser is blocking storage. Use Backup." , style: "text-align:center" })));
      if (check) {
        if (P.missed.length) {
          out.appendChild(h("div", { class: "card", id: "missed" }, h("h3", { text: "Topics to review (" + P.missed.length + ")" }),
            h("ul", { class: "list" }, P.missed.map(function (t) {
              var q = null; unit.qa.forEach(function (x) { if (x.topic === t) q = x; });
              return h("li", null, q && q.link ? h("a", { href: q.link, target: "_blank", rel: "noopener noreferrer" }, t + " ↗") : t);
            }))));
        } else {
          out.appendChild(h("div", { class: "card ok", id: "missed" }, h("p", { text: "No missed topics. Nice work." })));
        }
      }
      out.appendChild(h("button", { class: "btn primary big", type: "button", onclick: toggleDone }, (saved.done ? "✓ Done (tap to undo)" : "Mark done")));
      out.appendChild(h("button", { class: "btn", type: "button", onclick: nextUnit }, ctx.pos + 1 < ctx.items.length ? "Next unit →" : "Finish →"));
      out.appendChild(h("div", { class: "row" },
        h("button", { class: "btn", type: "button", onclick: function () { P.phase = "explain"; P.picked = null; rerender(); } }, "← Back"),
        h("button", { class: "btn", type: "button", onclick: function () { P.phase = "quiz"; P.q = 0; P.picked = null; P.correct = 0; P.missed = []; rerender(); } }, check ? "Retake" : "Retry")));
    }
    var aside = h("aside", { class: "play-aside", "aria-label": "Units in this session" },
      h("h3", { text: ctx.kind === "day" ? ctx.day.label : "Units" }));
    ctx.items.forEach(function (it, i) {
      var u = unitById(it.id);
      var r = getRec(it.key);
      var a = h("a", { class: "item" + (i === ctx.pos ? " current" : ""), href: playHash(ctx, i) },
        h("div", { class: "lead", text: it.slot || it.id }),
        h("div", { class: "body" },
          h("div", { class: "t", text: it.id + " · " + u.title }),
          r && r.done ? badge("✓ done" + (r.total ? " " + r.correct + "/" + r.total : ""), "ok") : null));
      if (i === ctx.pos) a.setAttribute("aria-current", "page");
      aside.appendChild(a);
    });
    return h("div", { class: "play-layout" }, out, aside);
  }

  /* ---------- router ---------- */
  function render(focusSel) {
    var parts = (location.hash || "#/").replace(/^#\/?/, "").split("/").filter(Boolean);
    var view;
    switch (parts[0]) {
      case "units": view = viewUnits(); break;
      case "schedule": view = viewSchedule(); break;
      case "plan": view = viewPlan(); break;
      case "backup": view = viewBackup(); break;
      case "play": view = viewPlay(parts); break;
      case "day": view = viewToday(parts[1]); break;
      default: view = viewToday(); break;
    }
    main.textContent = "";
    main.appendChild(view);
    var target = focusSel ? main.querySelector(focusSel) : null;
    if (target) { target.focus(); target.scrollIntoView({ block: "center" }); }
    else { main.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }
  window.addEventListener("hashchange", function () { render(); });
  saveBtn.addEventListener("click", function () { location.hash = "#/backup"; });

  load();
  renderSaveState();
  render();

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    var refreshing = false;
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || refreshing) return;
      refreshing = true;
      location.reload();
    });
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
        reg.addEventListener("updatefound", function () {
          var sw = reg.installing;
          if (!sw) return;
          sw.addEventListener("statechange", function () {
            if (sw.state === "installed" && navigator.serviceWorker.controller) sw.postMessage({ type: "SKIP_WAITING" });
          });
        });
      }).catch(function () {});
    });
  }
})();
