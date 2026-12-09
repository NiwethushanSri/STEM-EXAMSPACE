import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Frame } from "@/components/bookings/Frame";
import { Ringed } from "@/components/home/Top";
import home from "@/components/home/home.module.css";
import { getSessionProfile } from "@/lib/supabase/server";
import s from "./legal.module.css";

export type LegalSection = { id: string; title: string; body: ReactNode };

type LegalPageProps = {
  /** The heading's words before the ringed word. */
  title: string;
  ringed: string;
  lede: string;
  /** The date the current text took effect, as shown: "9 December 2026". */
  updated: string;
  sections: LegalSection[];
  /** The other policy page, linked at the end. */
  other: { href: string; label: string };
};

/** A policy page (privacy notice, terms) in the public frame: title, date, contents list, then the sections. The header
 * reads the session (signed in or not), so the page streams like the timetable does. */
export function LegalPage(props: LegalPageProps) {
  return (
    <Suspense fallback={null}>
      <LegalBody {...props} />
    </Suspense>
  );
}

async function LegalBody({
  title,
  ringed,
  lede,
  updated,
  sections,
  other,
}: LegalPageProps) {
  const me = await getSessionProfile();
  return (
    <Frame signedIn={!!me}>
      <div className={home.pageHead}>
        <h1 className={home.h2}>
          {title} <Ringed>{ringed}</Ringed>
        </h1>
        <p className={`${home.lede} ${home.ledeStart}`}>{lede}</p>
        <p className={s.updated}>Last updated {updated}</p>
      </div>

      <div className={s.layout}>
        <nav aria-labelledby="contents" className={s.contents}>
          <h2 id="contents">Contents</h2>
          <ol>
            {sections.map((x) => (
              <li key={x.id}>
                <a href={`#${x.id}`}>{x.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <article className={s.prose}>
          {sections.map((x, i) => (
            <section key={x.id} id={x.id} aria-labelledby={`${x.id}-h`}>
              <h2 id={`${x.id}-h`}>
                <span className={s.num}>{i + 1}.</span> {x.title}
              </h2>
              {x.body}
            </section>
          ))}
          <p className={s.other}>
            See also our <Link href={other.href}>{other.label}</Link>.
          </p>
        </article>
      </div>
    </Frame>
  );
}

/** The contact address for every question about these pages. */
export const CONTACT_EMAIL = "hello@stemexamspace.co.uk";

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}
