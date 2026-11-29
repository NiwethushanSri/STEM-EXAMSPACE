import Link from "next/link";
import { Badge } from "@/components/AppShell";
import { SITTING_MODE_LABEL } from "@/lib/exam-form";
import { formatLondon } from "@/lib/money";
import { REMARKED, resultSummary, type ResultListRow } from "@/lib/results-family";

export const NO_RESULTS = "No results yet.";

function Row({ r, forChild }: { r: ResultListRow; forChild: string | null }) {
  return (
    <li data-testid="result-row">
      <Link href={`/account/results/${r.bookingId}`} className="block space-y-1 p-4 text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-base font-semibold text-blue-800">{r.examTitle}</span>
          {r.remarked && r.state === "published" && <Badge tone="blue">{REMARKED}</Badge>}
        </span>
        {forChild && <span className="block text-slate-600">For {forChild}</span>}
        <span className="block text-slate-600">
          {formatLondon(r.startsAt)} · {SITTING_MODE_LABEL[r.sitting]}
        </span>
        <span data-testid="result-summary" className="block font-medium text-slate-900">{resultSummary(r)}</span>
      </Link>
    </li>
  );
}

const box = "divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white";

/**
 * A family's results, newest first as the database gives them. A parent's list is grouped by child, the first name as the
 * heading; a student's is one list. `limit` (a home) keeps only the latest few and names the child on each row.
 */
export function FamilyResults({ rows, parent, limit }: { rows: ResultListRow[]; parent: boolean; limit?: number }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  if (shown.length === 0) return <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">{NO_RESULTS}</p>;
  if (!parent || limit) {
    return (
      <ul className={box}>
        {shown.map((r) => (
          <Row key={r.bookingId} r={r} forChild={parent ? r.firstName || "your child" : null} />
        ))}
      </ul>
    );
  }
  const byChild = new Map<string, ResultListRow[]>();
  for (const r of shown) byChild.set(r.firstName, [...(byChild.get(r.firstName) ?? []), r]);
  return (
    <div className="space-y-8">
      {[...byChild].map(([name, list]) => (
        <section key={name} aria-label={name || "Your child"}>
          <h2 className="mb-2 font-semibold">{name || "Your child"}</h2>
          <ul className={box}>
            {list.map((r) => (
              <Row key={r.bookingId} r={r} forChild={null} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
