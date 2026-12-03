// The one branded layout every email goes through (document-style-brief.md, "Emails"; colours from apps/web/DESIGN.md).
// Inline styles and tables only, so it holds in Gmail, Outlook and Apple Mail: no <style> block, no external CSS, no web
// font and no script. Plus Jakarta Sans is named first in the font stack and used where the reader's device has it.

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** HTML-escapes text for a tag's content or a quoted attribute. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

// DESIGN.md tokens.
const INK = "#10224f"; // ink, Logo Navy: headings and the wordmark
const TEXT = "#2b3550"; // text: body copy
const MUTED = "#5a6382"; // muted: "Or copy this link:" and the footer
const PRIMARY = "#1f64ae"; // primary, Logo Blue: the button and every written-out link (the One Blue Rule, R43, R44)
const BG_SOFT = "#f7f8fa"; // bg-soft: behind the card
const BORDER = "#e3e6ec"; // border, Hairline: the card's edge
const WHITE = "#ffffff";

const FONT = "font-family:'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif;";
const BODY_TEXT = `${FONT}font-size:16px;line-height:24px;color:${TEXT};`;
const SMALL_TEXT = `${FONT}font-size:14px;line-height:20px;color:${MUTED};`;

/** The templates write bare tags (their data is escaped, so these can only be theirs); each gets its inline style. */
const TAG_STYLES: Record<string, string> = {
  "<p>": `<p style="margin:0 0 16px;${BODY_TEXT}">`,
  "<h2>": `<h2 style="margin:0 0 16px;${FONT}font-size:20px;line-height:28px;font-weight:700;color:${INK};">`,
  "<ul>": `<ul style="margin:0 0 16px;padding:0 0 0 24px;${BODY_TEXT}">`,
  "<li>": `<li style="margin:0 0 4px;${BODY_TEXT}">`,
  "<strong>": `<strong style="font-weight:700;color:${INK};">`,
};

/** Keeps a short code, such as an index or script number, on one line so it never breaks at a hyphen. Used only where
 * such a code is written, so other text (bold included) still wraps on a phone. */
export function keepTogether(html: string): string {
  return `<span style="white-space:nowrap;">${html}</span>`;
}

/** A link written out as its own text: Logo Blue and underlined like every link, escaped once in the href and the
 * text, and free to break anywhere so a long one never runs off a phone screen. */
export function textLink(href: string): string {
  const h = esc(href);
  return `<a href="${h}" style="color:${PRIMARY};text-decoration:underline;word-break:break-all;">${h}</a>`;
}

function styled(html: string): string {
  return html.replace(/<(?:p|h2|ul|li|strong)>/g, (tag) => TAG_STYLES[tag]);
}

/**
 * The hidden preheader: the message's first sentence, which mail clients show after the subject. It is cut from the
 * already-escaped body, so it stays escaped: the first paragraph, heading or list item after the greeting, up to its
 * first full stop (or ? or !) that ends a word of two or more characters, so an initial such as "J." does not end it.
 */
function firstSentence(body: string): string {
  for (const m of body.matchAll(/<(p|h2|li)>([\s\S]*?)<\/\1>/g)) {
    const text = m[2].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (!text || /^Hi [^<]*,$/.test(m[2])) continue; // the greeting is not the message
    return (/^.*?\S\S[.?!](?=\s|$)/.exec(text)?.[0] ?? text).trim();
  }
  return "";
}

/** Stops mail clients from running the preview on into the body after the preheader. */
const PREHEADER_FILL = "&zwnj;&nbsp;".repeat(40);

/** The logo: the document copy (541 x 193 px, cropped to the mark, exact colours), used exactly as it is. Without a
 * site to load it from, "Stem Examspace" in Logo Navy bold text stands in. */
function masthead(site: string): string {
  if (!site) {
    return `<div style="${FONT}font-size:22px;line-height:28px;font-weight:700;color:${INK};">Stem Examspace</div>`;
  }
  const src = esc(`${site}/images/stem-examspace-logo-document.png`);
  return `<img src="${src}" alt="Stem Examspace" width="180" height="64" style="display:block;width:180px;height:64px;border:0;outline:none;text-decoration:none;${FONT}font-size:18px;font-weight:700;color:${INK};">`;
}

export interface EmailAction {
  /** The link, unescaped. */
  href: string;
  /** The button's words, unescaped. */
  label: string;
}

/** A Logo Blue pill made of a table cell (a bulletproof button, not a <button>), then, after a muted "Or copy this
 * link:", the same link as plain text in Logo Blue, as every link is.
 * Outlook ignores padding on the link and draws square corners, so mso-padding-alt pads the cell there instead. */
function actionBlock(a: EmailAction): string {
  const href = esc(a.href);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px;border-collapse:separate;">` +
    `<tr><td align="center" bgcolor="${PRIMARY}" style="background-color:${PRIMARY};border-radius:999px;mso-padding-alt:12px 26px;">` +
    `<a href="${href}" style="display:inline-block;padding:12px 26px;${FONT}font-size:16px;line-height:24px;font-weight:700;color:${WHITE};text-decoration:none;border-radius:999px;">${
      esc(a.label)
    }</a></td></tr></table>` +
    `<p style="margin:0 0 16px;${SMALL_TEXT}">Or copy this link:<br>${textLink(a.href)}</p>`;
}

export interface LayoutParts {
  /** The email's subject (unescaped): the document's title. */
  subject: string;
  /** The message: the template's own escaped HTML. */
  body: string;
  /** The template's link as a button, when it has one. */
  action?: EmailAction;
  /** Escaped HTML that belongs under the button (an auth link's expiry note). */
  afterAction?: string;
}

/** Wraps a template's message in the branded layout and returns the complete HTML document. */
export function emailLayout({ subject, body, action, afterAction = "" }: LayoutParts): string {
  const site = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${BG_SOFT};-webkit-text-size-adjust:100%;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${
    firstSentence(body)
  }${PREHEADER_FILL}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG_SOFT}" style="background-color:${BG_SOFT};">
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;">
<tr><td bgcolor="${WHITE}" style="background-color:${WHITE};border:1px solid ${BORDER};border-radius:16px;padding:28px 28px 12px;${BODY_TEXT}">
${masthead(site)}
<div style="height:24px;line-height:24px;font-size:1px;">&nbsp;</div>
${styled(body)}${action ? actionBlock(action) : ""}${styled(afterAction)}
</td></tr>
<tr><td align="center" style="padding:20px 16px 8px;${SMALL_TEXT}">
<p style="margin:0 0 4px;${SMALL_TEXT}font-weight:700;">Stem Examspace</p>
<p style="margin:0;${SMALL_TEXT}">You're receiving this because this email address is registered with Stem Examspace.</p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}
