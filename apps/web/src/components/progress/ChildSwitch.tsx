import Link from "next/link";
import { childLabels, type Child } from "@/lib/progress-data";

/** The parent's switch between children: one link each, by first name (with the index number when two share a first
 * name). The chosen child is in `?child=`. Nothing shows for a family of one. */
export function ChildSwitch({ children, current }: { children: Child[]; current: string }) {
  if (children.length < 2) return null;
  const labels = childLabels(children);
  return (
    <nav aria-label="Your children" data-testid="child-switch">
      <ul className="flex flex-wrap gap-2">
        {children.map((c) => {
          const on = c.studentId === current;
          return (
            <li key={c.studentId}>
              <Link
                href={`?child=${c.studentId}`}
                aria-current={on ? "page" : undefined}
                className={`inline-block rounded-full border px-4 py-1.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ${
                  on ? "border-blue-900 bg-blue-900 text-white" : "border-slate-300 bg-white text-blue-700 hover:bg-slate-50"
                }`}
              >
                {labels.get(c.studentId)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
