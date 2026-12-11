// Prints the owner and admin guide (admin-guide.html, with the screenshots in images/) to admin-guide.pdf, using the
// Chromium that the browser tests already install. From the repository root:
//
//   node docs/user-guide/build-pdf.mjs
//
// To take the screenshots again first: GUIDE_SHOTS=1 npm run e2e:local -w @stem/web -- e2e/guide-admin.spec.ts
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../apps/web/package.json"));
const { chromium } = require("@playwright/test");

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(join(here, "admin-guide.html")).href, { waitUntil: "load" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))));
  });
  const missing = await page.evaluate(() => [...document.images].filter((img) => !img.naturalWidth).map((img) => img.getAttribute("src")));
  if (missing.length) throw new Error(`Missing pictures: ${missing.join(", ")}`);
  await page.pdf({
    path: join(here, "admin-guide.pdf"),
    format: "A4",
    printBackground: true,
    margin: { top: "18mm", bottom: "18mm", left: "16mm", right: "16mm" },
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="width:100%;font-size:8px;color:#6b7280;padding:0 16mm;display:flex;justify-content:space-between;font-family:Segoe UI,Arial,sans-serif"><span>Stem Examspace · Owner and admin guide</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
  });
  console.log("Wrote docs/user-guide/admin-guide.pdf");
} finally {
  await browser.close();
}
