/** Test support for the documents made with lib/document-style (Phase 4B, Task 12): reads back what was drawn on each page
 * (lib/pdf-read-back), and serves the logo and the font files from apps/web/public in place of the browser's fetch. Used
 * by the unit tests and the sample writer only; nothing in the app imports it. */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { LOGO_URL } from "@/lib/document-style";

export { joined, readBack, type DrawnText, type ReadBack } from "@/lib/pdf-read-back";

const PUBLIC = fileURLToPath(new URL("../../public/", import.meta.url));

/** The site's files this stands in for: the logo, and the font files (/fonts/*.woff). */
const SERVED = (path: string) => path === LOGO_URL || /^\/fonts\/[a-z0-9-]+\.woff$/.test(path);

/** A stand-in for the browser's fetch: the logo and the font files come from apps/web/public, anything else is not found. */
export async function fetchFromPublic(input: string | URL | Request): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : new URL(input.url).pathname;
  if (!SERVED(url)) return new Response(null, { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(`${PUBLIC}${url.slice(1)}`)));
  } catch {
    return new Response(null, { status: 404 });
  }
}
