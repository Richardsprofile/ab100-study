# AB-100 Study

A small, offline-capable study app for the Microsoft AB-100 exam: 35 byte-sized units, six 10-question area checks, a dated schedule of 15-minute pieces and a progress tracker.

- Static site, no backend. Open `index.html` or serve the folder with any static server.
- Installable PWA (manifest, icons, service worker). Works offline after the first load.
- Responsive layout: single column on phones, auto-fill grids from about 600px, side navigation from 1024px, and a fluid shell up to about 1680px on large desktops.
- Progress is stored in the browser's `localStorage` (key `ab100-study:v1`). Use the **Backup** tab to copy a code or download JSON, and to import it on another device.
- Content lives in `data.js` (`window.AB100_DATA`). The unit and check questions are study aids, not real exam questions.
- Area checks (Plan, Design, Deploy, WAF, CAF, Copilot in D365): 10 original questions each, written from public Microsoft Learn pages, with a Learn link per answer. Each check saves its score, date, attempt count and missed topics, and is marked done. **Units > Checks** shows done and not done.
- Schedule: every item is 15 minutes or less. Gap units (CAF, WAF, Copilot in Dynamics 365) come first, then Plan, Design and Deploy weighted by exam weight. Uplearn longer sessions and Microsoft's practice assessment are optional items.
- Progress records keep the same shape. Newer optional fields (`at`, `n`, `missed`) are added by checks, and records tied to an old schedule slot are moved to the same unit's new slot on that day when there is one. Nothing is deleted.
- Icons are stored as base64 text in `icons-src/` and decoded by the Pages workflow at deploy time.

Not affiliated with Microsoft.
