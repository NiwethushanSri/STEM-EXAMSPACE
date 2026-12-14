import Link from "next/link";
import type { ProgressPoint } from "@stem/shared";
import { Badge, Card } from "@/components/AppShell";
import { firstLine, newNotes, subjectNames, type Note } from "@/lib/notes";
import { progressHref } from "@/lib/progress-data";

/** "New note" items on a family's dashboard: the notes written in the last 14 days, each with its writer, subject and first
 * line, linking to the result it is on or to the subject's progress page. Nothing shows when there are none. */
export function NewNotes({ notes, points, studentId, now }: { notes: Note[]; points: ProgressPoint[]; studentId: string; now: Date }) {
  const fresh = newNotes(notes, now);
  if (fresh.length === 0) return null;
  const subjects = subjectNames(points);
  return (
    <Card title="New notes">
      <ul className="divide-y divide-slate-100">
        {fresh.map((n) => (
          <li key={n.noteId} data-testid="new-note" className="py-3 text-sm">
            <Link
              href={n.bookingId ? `/account/results/${n.bookingId}` : progressHref("/account/progress", studentId, n.subjectId, n.level)}
              className="block space-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">New note</Badge>
                <span className="font-medium text-slate-900">
                  {n.authorName}
                  {subjects[n.subjectId] ? `, ${subjects[n.subjectId]}` : ""}
                </span>
              </span>
              <span className="block break-words text-slate-700">{firstLine(n.body)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
