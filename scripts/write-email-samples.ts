// Writes the email samples the owner looks at (document-style-brief.md, "Samples"): one HTML file per family template
// from the made-up data the email unit tests use, the hard cases, and an index.html linking to them all, into the
// git-ignored samples folder. Nothing is sent. Run from the repository root:
//   deno run --allow-env=SITE_URL --allow-read=apps/web/public/images --allow-write=.superpowers --config supabase/functions/deno.json scripts/write-email-samples.ts
import { _renderForTest, type EmailTemplate } from "../supabase/functions/_shared/email.ts";
import { esc } from "../supabase/functions/_shared/email-layout.ts";
import { FAMILY_TEMPLATES, FIXTURE_SITE, HARD_CASES, TYPICAL } from "../supabase/functions/_shared/email-fixtures.ts";

const OUT = new URL("../.superpowers/sdd/2026-11-29-phase4b-family-progress/samples/emails/", import.meta.url);

// A real email loads the logo from the site, and the made-up site has none. The samples may be opened on another device,
// so the logo (only) is carried inline: the repository's copy of the same file as a data: URI, and every sample stands
// alone. Every other link keeps the made-up site.
const SITE_LOGO = `${FIXTURE_SITE}/images/stem-examspace-logo-document.png`;
const logoBytes = await Deno.readFile(new URL("../apps/web/public/images/stem-examspace-logo-document.png", import.meta.url));
let logoBinary = "";
for (let i = 0; i < logoBytes.length; i += 0x8000) logoBinary += String.fromCharCode(...logoBytes.subarray(i, i + 0x8000));
const LOCAL_LOGO = `data:image/png;base64,${btoa(logoBinary)}`;

Deno.env.set("SITE_URL", FIXTURE_SITE);
await Deno.mkdir(OUT, { recursive: true });

const cases: { file: string; template: EmailTemplate; data: Record<string, string> }[] = [
  ...FAMILY_TEMPLATES.map((t) => ({ file: t, template: t, data: TYPICAL[t] })),
  ...HARD_CASES,
];
const rows: string[] = [];
for (const c of cases) {
  const { subject, html } = _renderForTest(c.template, c.data);
  await Deno.writeTextFile(new URL(`${c.file}.html`, OUT), html.replaceAll(SITE_LOGO, LOCAL_LOGO));
  rows.push(
    `<li style="margin:0 0 8px;"><a href="${c.file}.html">${esc(c.file)}</a> <span style="color:#5a6382;">(${
      esc(c.template)
    }): ${esc(subject)}</span></li>`,
  );
}

await Deno.writeTextFile(
  new URL("index.html", OUT),
  `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Email samples</title></head>
<body style="margin:0;padding:24px 16px;background-color:#f7f8fa;font-family:'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif;color:#2b3550;">
<h1 style="margin:0 0 8px;font-size:22px;color:#10224f;">Email samples</h1>
<p style="margin:0 0 16px;">Every family email in the one branded layout, from made-up data. The last ${HARD_CASES.length} are hard cases: a very long exam title, and a name with &#321; and an apostrophe. Links point at ${
    esc(FIXTURE_SITE)
  }; the logo is the repository's copy.</p>
<ul style="margin:0;padding:0 0 0 20px;">
${rows.join("\n")}
</ul>
</body>
</html>
`,
);
console.log(`Wrote ${cases.length} emails and index.html to ${decodeURIComponent(OUT.pathname)}`);
