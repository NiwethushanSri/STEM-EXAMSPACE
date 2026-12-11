import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { _renderForTest, type EmailTemplate, sendEmail } from "./email.ts";
import { ALL_TEMPLATES, AUTH_LINK, FAMILY_TEMPLATES, FIXTURE_SITE, TYPICAL } from "./email-fixtures.ts";

/** Runs fn with the given env (undefined deletes), restoring the previous values and silencing console output. */
async function withEnv(env: Record<string, string | undefined>, fn: () => Promise<void>) {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) saved[k] = Deno.env.get(k);
  const log = console.log, err = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    for (const [k, v] of Object.entries(env)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
    await fn();
  } finally {
    console.log = log;
    console.error = err;
    for (const [k, v] of Object.entries(saved)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

const LOCAL = { EMAIL_PROVIDER: "console", SITE_URL: "http://localhost:3005" };

Deno.test("sendEmail: link templates without link or with a bad link -> false", async () => {
  await withEnv(LOCAL, async () => {
    for (const t of ["invite", "child_confirm", "confirm_signup"] as const) {
      assertEquals(await sendEmail("a@example.test", t, {}), false);
      assertEquals(await sendEmail("a@example.test", t, { link: "" }), false);
      assertEquals(await sendEmail("a@example.test", t, { link: "http://x.test/a" }), false);
      assertEquals(await sendEmail("a@example.test", t, { link: "javascript:alert(1)" }), false);
    }
  });
});

Deno.test("sendEmail: https link via console provider on a local site -> true", async () => {
  await withEnv(LOCAL, async () => {
    assertEquals(await sendEmail("a@example.test", "invite", { link: "https://x.test/a" }), true);
    assertEquals(await sendEmail("a@example.test", "confirm_signup", { link: "http://localhost:3005/a" }), true);
    assertEquals(await sendEmail("a@example.test", "approved", {}), true);
  });
});

Deno.test("sendEmail: missing EMAIL_PROVIDER fails closed", async () => {
  await withEnv({ EMAIL_PROVIDER: undefined, SITE_URL: "http://localhost:3005" }, async () => {
    assertEquals(await sendEmail("a@example.test", "approved", {}), false);
    assertEquals(await sendEmail("a@example.test", "invite", { link: "https://x.test/a" }), false);
  });
});

Deno.test("sendEmail: console provider refused unless SITE_URL is localhost or 127.0.0.1", async () => {
  for (const site of ["https://stem-examspace.example", "http://localhost.evil.test", "", undefined]) {
    await withEnv({ EMAIL_PROVIDER: "console", SITE_URL: site }, async () => {
      assertEquals(await sendEmail("a@example.test", "approved", {}), false, `site=${site}`);
    });
  }
  await withEnv({ EMAIL_PROVIDER: "console", SITE_URL: "http://127.0.0.1:3005" }, async () => {
    assertEquals(await sendEmail("a@example.test", "approved", {}), true);
  });
});

Deno.test("sendEmail: resend refuses non-https links and unknown providers fail", async () => {
  await withEnv(
    { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "x@example.test", SITE_URL: "http://localhost:3005" },
    async () => {
      const f = globalThis.fetch;
      let called = false;
      globalThis.fetch = (() => {
        called = true;
        return Promise.resolve(new Response("{}", { status: 200 }));
      }) as typeof fetch;
      try {
        assertEquals(await sendEmail("a@example.test", "invite", { link: "http://localhost:3005/a" }), false);
        assertEquals(called, false);
      } finally {
        globalThis.fetch = f;
      }
    },
  );
  await withEnv({ EMAIL_PROVIDER: "carrier-pigeon", SITE_URL: "http://localhost:3005" }, async () => {
    assertEquals(await sendEmail("a@example.test", "approved", {}), false);
  });
});

Deno.test("templates: auth link emails state the 1 hour validity and the reset page; names are escaped", async () => {
  await withEnv({ SITE_URL: "https://stem.example/" }, () => {
    for (const t of ["invite", "child_confirm", "confirm_signup"] as const) {
      const { html } = _renderForTest(t, { link: "https://stem.example/auth/callback?a=1&b=2", name: "<b>Bo</b>", parent_name: "<i>P</i>" });
      assertStringIncludes(html, "This link works for 1 hour");
      // The same words as the reader sees them (the reset URL is a link: reset_link_is_a_real_link).
      assertStringIncludes(
        html.replace(/<[^>]*>/g, ""),
        "Forgot password at https://stem.example/reset-password with this email address",
      );
      assertStringIncludes(html, "&lt;b&gt;Bo&lt;/b&gt;");
      assertStringIncludes(html, "a=1&amp;b=2");
      assert(!html.includes("<b>Bo"));
    }
    return Promise.resolve();
  });
});

Deno.test("templates: confirm_signup asks the reader to choose a password", async () => {
  await withEnv({ SITE_URL: "https://stem.example/" }, () => {
    const { subject, html } = _renderForTest("confirm_signup", { link: "https://stem.example/auth/callback?a=1", name: "Bo" });
    assertEquals(subject, "Confirm your Stem Examspace registration");
    assertStringIncludes(html, "Use this link to confirm your email and choose your password.");
    return Promise.resolve();
  });
});

Deno.test("templates: confirm_signup lists the registered details (escaped) and tells a wrong recipient to ignore it", async () => {
  await withEnv({ SITE_URL: "https://stem.example/" }, () => {
    const { html } = _renderForTest("confirm_signup", {
      link: "https://stem.example/auth/callback?a=1",
      name: "Bo",
      student_name: "<b>Bo</b> Perera",
      date_of_birth: "2012-03-04",
      school: "Royal & College",
      parent_email: "parent@example.test",
    });
    assertStringIncludes(html, "Student name: &lt;b&gt;Bo&lt;/b&gt; Perera");
    assertStringIncludes(html, "Date of birth: 2012-03-04");
    assertStringIncludes(html, "School: Royal &amp; College");
    assertStringIncludes(html, "Parent email: parent@example.test");
    assertStringIncludes(html, "If these details are not yours or are wrong, ignore this email and contact the institution.");
    assertStringIncludes(html, "This link works for 1 hour");
    assert(!html.includes("<b>Bo"));
    return Promise.resolve();
  });
});

Deno.test("paper templates: subject names the exam and the html is escaped", () => {
  const r = _renderForTest("paper_released", { name: "Sam", exam: "GCSE Maths Paper 1" });
  assertEquals(r.subject, "Your GCSE Maths Paper 1 is ready to download");
  assertStringIncludes(r.html, "Hi Sam");
  const c = _renderForTest("paper_corrected", { name: "<b>x</b>", exam: "GCSE Maths Paper 1" });
  assertEquals(c.subject, "A corrected GCSE Maths Paper 1 is available");
  assert(!c.html.includes("<b>x</b>"));
});

// ---- Task 12c: one branded layout for every email (document-style-brief.md, "Emails") ----

const SITE = { SITE_URL: `${FIXTURE_SITE}/` }; // the trailing slash is trimmed, as for every link
const LOGO = `${FIXTURE_SITE}/images/stem-examspace-logo-document.png`;
const FOOTER_REASON = "You're receiving this because this email address is registered with Stem Examspace.";

/** The test's own escaping, so the tests don't lean on the code they check. */
const escHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The hidden preheader's text (without the filler that keeps mail clients from showing the body after it). */
function preheaderOf(html: string): string {
  const m = /<div style="display:none;[^"]*">([\s\S]*?)<\/div>/.exec(html);
  assert(m, "no preheader");
  return m[1].replace(/(&zwnj;&nbsp;)+$/, "");
}

function titleOf(html: string): string {
  const m = /<title>([\s\S]*?)<\/title>/.exec(html);
  assert(m, "no title");
  return m[1];
}

/** What a mail client shows in the inbox list after the subject: each message's first sentence. */
const PREHEADERS: Record<EmailTemplate, string> = {
  approved: "Your registration has been approved.",
  rejected: "We could not approve your registration.",
  invite: "You have been invited to Stem Examspace.",
  child_confirm: "Priya Perera registered you for Stem Examspace.",
  confirm_signup: "Thanks for registering with Stem Examspace.",
  paper_released: "Your GCSE Maths Paper 1 is ready to download.",
  paper_corrected: "The GCSE Maths Paper 1 has been corrected.",
  script_receipt: "We have received your answers",
  script_attention:
    "We checked the pages you handed in for GCSE Maths Paper 1 (script S-ABC-0001) and some need your attention, for example a page to retake or to put in place.",
  script_rejected: "The pages you handed in for GCSE Maths Paper 1 could not be accepted.",
  script_staff_alert: "1 script was handed in late.",
  script_marking_alert: "A page picture of this script changed during marking.",
  script_marker_paused: "A marker on this exam has been paused after three seeded scripts outside tolerance.",
  results_published: "Results for GCSE Maths Paper 1 are ready.",
  remark_done: "The re-mark of GCSE Maths Paper 1 is finished.",
  note_written: "You have a new note from Ola Patel, Physics teacher.",
  report_ready: "Zoe's progress report now includes Autumn 2031 mocks.", // the 's is the template's, as in the body
};

Deno.test("every_template_uses_the_layout", async () => {
  assertEquals(ALL_TEMPLATES.length, 17);
  await withEnv(SITE, () => {
    for (const t of ALL_TEMPLATES) {
      const { subject, html } = _renderForTest(t, TYPICAL[t]);
      assert(html.startsWith("<!doctype html>"), t);
      assertStringIncludes(html, '<html lang="en-GB">', t);
      assertStringIncludes(html, '<meta charset="utf-8">', t);
      assertStringIncludes(html, '<meta name="viewport" content="width=device-width, initial-scale=1">', t);
      assertEquals(titleOf(html), escHtml(subject), t);
      assertEquals(preheaderOf(html), PREHEADERS[t], t);
      // Soft grey all round, a centred column of at most 600 px, and a white card with a hairline border.
      assertStringIncludes(html, "background-color:#f7f8fa", t);
      assertStringIncludes(html, "max-width:600px", t);
      assertStringIncludes(html, "border:1px solid #e3e6ec", t);
      // The document copy of the logo, at its own proportions (541 x 193), on every email.
      assertStringIncludes(
        html,
        `<img src="${LOGO}" alt="Stem Examspace" width="180" height="64" style="display:block;`,
        t,
      );
      // Body text, ink headings and the brand font stack, with no web font.
      assertStringIncludes(html, "font-family:'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif", t);
      assertStringIncludes(html, "color:#2b3550", t);
      // The muted footer.
      assert(/color:#5a6382[^"]*">Stem Examspace</.test(html), `${t}: footer name`);
      assertStringIncludes(html, FOOTER_REASON, t);
      // Inline styles and tables only.
      for (const banned of ["<style", "<script", "<link", "<button", "@import", "@font-face"]) {
        assert(!html.toLowerCase().includes(banned), `${t}: ${banned}`);
      }
    }
    return Promise.resolve();
  });
});

Deno.test("index and script numbers stay on one line", async () => {
  await withEnv(SITE, () => {
    // The index number is kept together where it is written; bold itself may still wrap (a future bold phrase can).
    const approved = _renderForTest("approved", TYPICAL.approved).html;
    assert(
      /<strong style="(?![^"]*nowrap)[^"]*"><span style="white-space:nowrap;">SE-2031-0147<\/span><\/strong>/.test(approved),
      approved,
    );
    const attention = _renderForTest("script_attention", TYPICAL.script_attention).html;
    assertStringIncludes(attention, '(script <span style="white-space:nowrap;">S-ABC-0001</span>)');
    return Promise.resolve();
  });
});

/** The auth templates' expiry note, up to its reset link and the words after it. */
const RESET_LINK = (url: string) =>
  new RegExp(
    `Forgot password at <a href="${reEscape(url)}" style="color:#1f64ae;[^"]*text-decoration:underline;[^"]*word-break:break-all;[^"]*">${
      reEscape(url)
    }</a> with this email address`,
  );

Deno.test("reset_link_is_a_real_link", async () => {
  // Ruling R44: the reset-password URL in the expiry note is a Logo Blue link, like every link (the One Blue Rule).
  for (const t of ["invite", "child_confirm", "confirm_signup"] as const) {
    await withEnv(SITE, () => {
      const { html } = _renderForTest(t, TYPICAL[t]);
      assert(RESET_LINK(`${FIXTURE_SITE}/reset-password`).test(html), `${t}: reset link`);
      return Promise.resolve();
    });
    // Escaped exactly once, in the href and in the text.
    await withEnv({ SITE_URL: "https://stem.example/a&b/" }, () => {
      const { html } = _renderForTest(t, TYPICAL[t]);
      assert(RESET_LINK("https://stem.example/a&amp;b/reset-password").test(html), `${t}: escaped reset link`);
      assert(!html.includes("&amp;amp;") && !html.includes("a&b/reset-password"), `${t}: escaped once`);
      return Promise.resolve();
    });
    // With no site there is no URL to link, and the words are as before.
    await withEnv({ SITE_URL: undefined }, () => {
      const { html } = _renderForTest(t, TYPICAL[t]);
      assertStringIncludes(html, "Forgot password at the sign-in page with this email address");
      assert(!html.includes("/reset-password"), `${t}: no reset link without a site`);
      return Promise.resolve();
    });
  }
});

Deno.test("wordmark_without_site_url", async () => {
  await withEnv({ SITE_URL: undefined }, () => {
    for (const t of ALL_TEMPLATES) {
      const { html } = _renderForTest(t, TYPICAL[t]);
      assert(!/<img/i.test(html), `${t}: no logo without a site`);
      // "Stem Examspace" in Logo Navy bold text, where the logo would be.
      assert(/font-weight:700;color:#10224f;">Stem Examspace</.test(html), `${t}: wordmark`);
      assertStringIncludes(html, FOOTER_REASON, t);
    }
    return Promise.resolve();
  });
});

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The link each link-carrying template turns into its button, and the button's label. */
const LINKED: Partial<Record<EmailTemplate, { href: string; label: string }>> = {
  invite: { href: AUTH_LINK, label: "Accept your invitation" },
  child_confirm: { href: AUTH_LINK, label: "Set up your account" },
  confirm_signup: { href: AUTH_LINK, label: "Confirm your email and choose your password" },
  results_published: { href: `${FIXTURE_SITE}/account/results`, label: "See the results" },
  remark_done: { href: `${FIXTURE_SITE}/account/results`, label: "See the result" },
  note_written: { href: `${FIXTURE_SITE}/account/progress`, label: "Read the note" },
  report_ready: { href: `${FIXTURE_SITE}/account/progress`, label: "Download the report" },
};

Deno.test("link_templates_have_button_and_plain_link", async () => {
  assert(escHtml(AUTH_LINK).includes("&amp;"), "the auth fixture link has an & to escape");
  await withEnv(SITE, () => {
    for (const t of ALL_TEMPLATES) {
      const { html } = _renderForTest(t, TYPICAL[t]);
      const link = LINKED[t];
      if (!link) {
        // No link today, so no button.
        assert(!html.includes('bgcolor="#1f64ae"') && !html.includes("Or copy this link:"), `${t}: no button`);
        continue;
      }
      const href = escHtml(link.href);
      // A Logo Blue pill: a bulletproof table cell holding the link, with white text.
      const button = new RegExp(
        `<td [^>]*bgcolor="#1f64ae"[^>]*border-radius:999px[^>]*>\\s*<a href="${reEscape(href)}" [^>]*color:#ffffff[^>]*>${
          reEscape(link.label)
        }</a>`,
      );
      assert(button.test(html), `${t}: button`);
      // Under it, after a muted "Or copy this link:", the same link as plain text, wrapped anywhere and Logo Blue like
      // every link (DESIGN.md, the One Blue Rule; ruling R43).
      assert(/color:#5a6382;">Or copy this link:<br>/.test(html), `${t}: muted lead-in`);
      const plainLink = new RegExp(
        `Or copy this link:<br>\\s*<a href="${reEscape(href)}" style="color:#1f64ae;[^"]*word-break:break-all[^"]*">${
          reEscape(href)
        }</a>`,
      );
      assert(plainLink.test(html), `${t}: plain link`);
      // The link only ever appears escaped.
      if (link.href.includes("&")) assert(!html.includes(link.href), `${t}: unescaped link`);
    }
    return Promise.resolve();
  });
  // With no site, the results and progress emails have no link, so no button.
  await withEnv({ SITE_URL: undefined }, () => {
    for (const t of ["results_published", "remark_done", "note_written", "report_ready"] as const) {
      const { html } = _renderForTest(t, TYPICAL[t]);
      assert(!html.includes('bgcolor="#1f64ae"') && !html.includes("Or copy this link:"), `${t}: no button`);
    }
    return Promise.resolve();
  });
});

/** Markup and an attribute break-out, in every free-text field a template takes. */
const HOSTILE = `<script>alert(1)</script>"onmouseover=`;
const FREE_TEXT = [
  "name",
  "parent_name",
  "role",
  "index_number",
  "student_name",
  "date_of_birth",
  "school",
  "parent_email",
  "exam",
  "exam_title",
  "script_number",
  "seq",
  "time",
  "page_count",
  "pages",
  "author_name",
  "subject",
  "child_first_name",
  "series_name",
  "link",
];

Deno.test("data_is_escaped_everywhere", async () => {
  await withEnv(SITE, () => {
    for (const t of ALL_TEMPLATES) {
      const data: Record<string, string> = { ...TYPICAL[t] };
      for (const k of FREE_TEXT) data[k] = HOSTILE;
      const { subject, html } = _renderForTest(t, data);
      const title = titleOf(html);
      const preheader = preheaderOf(html);
      for (const [where, part] of [["html", html], ["title", title], ["preheader", preheader]]) {
        assert(!/<script/i.test(part), `${t}: raw <script in the ${where}`);
        assert(!part.includes('"onmouseover='), `${t}: attribute break-out in the ${where}`);
      }
      // The data is there, escaped: in the body always, and in the title and the preheader when they carry it.
      assertStringIncludes(html, "&quot;onmouseover=", t);
      if (subject.includes("onmouseover")) assertStringIncludes(title, "&quot;onmouseover=", `${t}: title`);
      if (preheader.includes("onmouseover")) assertStringIncludes(preheader, "&quot;onmouseover=", `${t}: preheader`);
    }
    // Templates whose subject or first sentence carries data show it escaped there.
    const note = _renderForTest("note_written", { author_name: HOSTILE, author_role: "tutor" }).html;
    assertStringIncludes(titleOf(note), "New note from script alert(1) /script &quot;onmouseover=");
    assertStringIncludes(preheaderOf(note), "You have a new note from script alert(1) /script &quot;onmouseover=, tutor.");
    const child = _renderForTest("child_confirm", { link: AUTH_LINK, parent_name: HOSTILE }).html;
    assertStringIncludes(preheaderOf(child), "&lt;script&gt;alert(1)&lt;/script&gt;&quot;onmouseover= registered you");
    return Promise.resolve();
  });
});

/** Data a family or staff email must never show, handed in by mistake: a mark, a grade, a note's text, a name. */
const NEVER: Partial<Record<EmailTemplate, Record<string, string>>> = {
  results_published: {
    total: "4242",
    max_total: "4343",
    percentage: "95.8",
    grade: "Grade-Q",
    rank: "Rank-7",
    rank_cohort: "4444",
    name: "Zanzibar",
    script_number: "S-NEVER-1",
  },
  remark_done: {
    total_before: "4545",
    total_after: "4646",
    total: "4646",
    changed: "changed-yes",
    grade: "Grade-Q",
    rank: "Rank-7",
    marker_name: "Remy Twozq",
    name: "Zanzibar",
    script_number: "S-NEVER-1",
  },
  note_written: { body: "SECRET-NOTE-TEXT", note: "SECRET-NOTE-TEXT", total: "4242", name: "Zanzibar" },
  report_ready: { total: "4242", grade: "Grade-Q", name: "Zanzibar" },
  script_staff_alert: { name: "Zanzibar", student_name: "Zanzibar Smith" },
  script_marking_alert: { name: "Zanzibar", student_name: "Zanzibar Smith", marker_name: "Remy Twozq" },
  script_marker_paused: { name: "Zanzibar", student_name: "Zanzibar Smith", marker_name: "Remy Twozq", script_number: "S-NEVER-1" },
};

Deno.test("no_new_data", async () => {
  await withEnv(SITE, () => {
    for (const [t, never] of Object.entries(NEVER) as [EmailTemplate, Record<string, string>][]) {
      const clean = _renderForTest(t, TYPICAL[t]);
      const handed = _renderForTest(t, { ...TYPICAL[t], ...never });
      // The extra data changes nothing at all, so none of it is shown.
      assertEquals(handed, clean, t);
      for (const v of Object.values(never)) assert(!handed.html.includes(v) && !handed.subject.includes(v), `${t}: ${v}`);
    }
    // The layout adds no data of its own: the recipient's name, say, is never in the footer or the preheader.
    for (const t of FAMILY_TEMPLATES) {
      const { html } = _renderForTest(t, { ...TYPICAL[t], name: "Zanzibar" });
      const greets = html.includes("Hi Zanzibar,");
      assertEquals(html.split("Zanzibar").length - 1, greets ? 1 : 0, `${t}: the name once at most, in the greeting`);
    }
    return Promise.resolve();
  });
});
