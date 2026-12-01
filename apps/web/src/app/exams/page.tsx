import Link from "next/link";
import { Suspense } from "react";
import { Frame } from "@/components/bookings/Frame";
import { SubjectIcon } from "@/components/SubjectIcon";
import { Ringed } from "@/components/home/Top";
import { TONE, iconFor } from "@/components/home/subject-ui";
import s from "@/components/home/home.module.css";
import { SITTING_LABEL } from "@/lib/exam-form";
import { isClosed } from "@/lib/exam-state";
import { seatLine, subjectGroup, type PublicCentre } from "@/lib/home-exams";
import { formatLondon, formatPence } from "@/lib/money";
import { createClient, getSessionProfile } from "@/lib/supabase/server";

type Row = {
  id: string;
  subject: string;
  format: "in_person" | "online" | "both";
  starts_at: string;
  duration_minutes: number;
  price_pence: number;
  booking_deadline: string;
  seats_left: number | null;
  centres: PublicCentre[];
};

const COLUMNS = "id, subject, format, starts_at, duration_minutes, price_pence, booking_deadline, seats_left, centres";

function Heading() {
  return (
    <div className={s.pageHead}>
      <h1 className={s.h2}>
        Exam <Ringed>timetable</Ringed>
      </h1>
      <p className={`${s.lede} ${s.ledeStart}`}>Mock exams at the centre or at home. All times are UK time.</p>
    </div>
  );
}

/** One upcoming exam as a card: when, where, centres and seats, the price, and Book (or why it cannot be booked). */
function ExamCard({ e, now }: { e: Row; now: Date }) {
  const closed = isClosed(e, now);
  // Fully booked only for a centre-only exam; an exam that can be sat at home is always open.
  const full = e.format === "in_person" && (e.seats_left ?? 0) <= 0;
  const seats = e.format === "in_person" && full ? "No seats left" : seatLine(e);
  // Seat colour: green open, orange few (or the centre full while home places remain), red full or closed.
  const few = e.format !== "online" && e.seats_left !== null && e.seats_left <= 5;
  const state = closed ? s.pillClosed : full ? s.pillFull : few ? s.pillFew : s.pillOpen;
  return (
    <li data-testid="exam-row" className={s.paper}>
      <div className={s.paperTop}>
        <span className={`${s.paperIcon} ${TONE[subjectGroup(e.subject)]}`}>
          <SubjectIcon name={iconFor(e.subject)} />
        </span>
        <div>
          <h2 className={s.paperTitle}>{e.subject}</h2>
          <p className={s.paperSub}>{SITTING_LABEL[e.format]}</p>
        </div>
      </div>
      <dl className={s.facts}>
        <dt>When</dt>
        <dd>
          {formatLondon(e.starts_at)} · {e.duration_minutes} min
        </dd>
        {e.format !== "online" && e.centres.length > 0 && (
          <>
            <dt>{e.centres.length > 1 ? "Centres" : "Centre"}</dt>
            <dd>
              <ul className={s.centreList}>
                {e.centres.map((c) => (
                  <li key={c.id}>
                    {c.venue}
                    {e.centres.length > 1 && (
                      <span className={s.centreSeats}> · {c.seats_left <= 0 ? "full" : `${c.seats_left} seat${c.seats_left === 1 ? "" : "s"} left`}</span>
                    )}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt>Book by </dt>
        <dd>{formatLondon(e.booking_deadline)}</dd>
      </dl>
      <div className={s.paperDivider} />
      <div className={s.paperFoot}>
        <span className={s.price}>{formatPence(e.price_pence)}</span>
        <div className={s.paperFootRight}>
          {seats && !closed && <span className={`${s.pill} ${state}`}>{seats}</span>}
          {closed ? (
            <button type="button" disabled className={s.btnOff}>
              Booking closed
            </button>
          ) : full ? (
            <button type="button" disabled className={s.btnOff}>
              Fully booked
            </button>
          ) : (
            <Link href={`/exams/${e.id}/book`} className={s.btn}>
              Book
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}

async function Timetable({ searchParams }: { searchParams: Promise<{ subject?: string | string[] }> }) {
  const supabase = await createClient();
  const me = await getSessionProfile();
  const raw = (await searchParams).subject;
  const wanted = Array.isArray(raw) ? raw[0] : raw;
  const now = new Date();

  // Only the public columns are selected: the view is readable by anyone, so nothing personal is involved.
  const { data, error } = await supabase
    .from("exams_public")
    .select(COLUMNS)
    .gt("starts_at", now.toISOString())
    .order("starts_at", { ascending: true })
    .limit(200);

  const all = ((data ?? []) as unknown as Row[]).filter((r) => r.id);
  const subjects = [...new Set(all.map((r) => r.subject))].sort();
  const subject = wanted && subjects.includes(wanted) ? wanted : null;
  const rows = subject ? all.filter((r) => r.subject === subject) : all;
  const count = (name: string | null) => (name ? all.filter((r) => r.subject === name).length : all.length);

  return (
    <Frame signedIn={!!me}>
      <Heading />

      <nav aria-label="Subject filter" className={`${s.chips} ${s.chipsStart}`}>
        <Link href="/exams" aria-current={subject ? undefined : "true"} className={s.chip}>
          All subjects <span className={s.chipCount}>{count(null)}</span>
        </Link>
        {subjects.map((name) => (
          <Link key={name} href={`/exams?subject=${encodeURIComponent(name)}`} aria-current={name === subject ? "true" : undefined} className={s.chip}>
            <span className={`${s.chipIcon} ${TONE[subjectGroup(name)]}`}>
              <SubjectIcon name={iconFor(name)} />
            </span>
            {name} <span className={s.chipCount}>{count(name)}</span>
          </Link>
        ))}
      </nav>

      {error ? (
        <div role="alert" className={s.empty}>
          <p className={s.emptyTitle}>The timetable could not be loaded</p>
          <p>Please try again in a moment.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className={s.empty}>
          <p className={s.emptyTitle}>No upcoming exams{subject ? ` for ${subject}` : ""}.</p>
          <p>The next mock series is being set. Register now and you can book the moment the dates go up.</p>
          <Link href="/register" className={s.btn}>
            Register a student
          </Link>
        </div>
      ) : (
        <ul className={s.papers}>
          {rows.map((e) => (
            <ExamCard key={e.id} e={e} now={now} />
          ))}
        </ul>
      )}
    </Frame>
  );
}

export default function ExamsPage({ searchParams }: { searchParams: Promise<{ subject?: string | string[] }> }) {
  return (
    <Suspense fallback={null}>
      <Timetable searchParams={searchParams} />
    </Suspense>
  );
}
