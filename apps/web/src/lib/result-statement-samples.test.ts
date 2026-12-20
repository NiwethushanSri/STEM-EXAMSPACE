import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, it, vi } from "vitest";
import { fetchFromPublic } from "@/lib/pdf-test-support";
import { buildResultStatement } from "@/lib/result-statement-pdf";
import { STATEMENT_NOW, absentStatement, fullStatement, hardStatement } from "@/lib/result-statement-fixtures";

// Writes the results statement samples the owner looks at (document-style-brief.md, "Samples") from the made-up results
// the unit tests use, into the git-ignored samples folder. Skipped in a normal run; from the repository root:
//   WRITE_SAMPLES=1 npm test -w @stem/web -- src/lib/result-statement-samples.test.ts
const OUT = fileURLToPath(new URL("../../../../.superpowers/sdd/2026-11-29-phase4b-family-progress/samples/", import.meta.url));

describe.skipIf(!process.env.WRITE_SAMPLES)("results statement samples", () => {
  it("writes results-statement-full.pdf, -absent.pdf and -hard.pdf", async () => {
    vi.stubGlobal("fetch", fetchFromPublic);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(STATEMENT_NOW);
    try {
      await mkdir(OUT, { recursive: true });
      for (const [name, result] of [["full", fullStatement()], ["absent", absentStatement()], ["hard", hardStatement()]] as const) {
        await writeFile(`${OUT}results-statement-${name}.pdf`, await buildResultStatement(result));
      }
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
