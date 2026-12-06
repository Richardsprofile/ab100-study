# AB-100 Study

A small, offline-capable study app for the Microsoft AB-100 exam: 35 byte-sized units, short quizzes, a dated schedule and a progress tracker.

- Static site, no backend. Open `index.html` or serve the folder with any static server.
- Installable PWA (manifest, icons, service worker). Works offline after the first load.
- Responsive layout: single column on phones, auto-fill grids from about 600px, side navigation from 1024px, and a fluid shell up to about 1680px on large desktops.
- Progress is stored in the browser's `localStorage` (key `ab100-study:v1`). Use the **Backup** tab to copy a code or download JSON, and to import it on another device.
- Content lives in `data.js` (`window.AB100_DATA`). The check questions are study aids, not real exam questions.
- Icons are stored as base64 text in `icons-src/` and decoded by the Pages workflow at deploy time.

Not affiliated with Microsoft.
