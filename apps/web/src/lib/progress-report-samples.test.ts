import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, it, vi } from "vitest";
import { fetchFromPublic } from "@/lib/pdf-test-support";
import { SAMPLE_NOW, breaksCase, emptyCase, fullCase, hardCase } from "@/lib/progress-report-fixtures";
import { buildProgressReport } from "@/lib/progress-report-pdf";

// Writes the progress report samples the owner looks at (document-style-brief.md, "Samples") from the made-up data the
// unit tests use, into the git-ignored samples folder. Skipped in a normal run; from the repository root:
//   WRITE_SAMPLES=1 npm test -w @stem/web -- src/lib/progress-report-samples.test.ts
const OUT = fileURLToPath(new URL("../../../../.superpowers/sdd/2026-11-29-phase4b-family-progress/samples/", import.meta.url));

describe.skipIf(!process.env.WRITE_SAMPLES)("progress report samples", () => {
  it("writes progress-report-full.pdf, -empty.pdf, -hard.pdf and -breaks.pdf (a Notes heading that falls at a page foot)", async () => {
    vi.stubGlobal("fetch", fetchFromPublic);
    try {
      await mkdir(OUT, { recursive: true });
      for (const [name, data] of [["full", fullCase()], ["empty", emptyCase()], ["hard", hardCase()], ["breaks", breaksCase()]] as const) {
        await writeFile(`${OUT}progress-report-${name}.pdf`, await buildProgressReport({ data, now: SAMPLE_NOW }));
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
