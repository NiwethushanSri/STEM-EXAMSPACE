import type { ReactNode } from "react";
import { Footer } from "@/components/home/Closing";
import { Header } from "@/components/home/Top";
import s from "@/components/home/home.module.css";

/** The public frame, with the home page's header and footer: the timetable and the booking pages. Signed-in family pages (results, bookings) use FamilyShell. */
export function Frame({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  return (
    <div className={`${s.home} brand-frame`}>
      <a href="#main" className={s.skip}>
        Skip to content
      </a>
      <Header signedIn={signedIn} bookHref="/exams" onHome={false} />
      <main id="main" className={s.pageMain}>
        <div className={s.container}>{children}</div>
      </main>
      <Footer />
    </div>
  );
}
