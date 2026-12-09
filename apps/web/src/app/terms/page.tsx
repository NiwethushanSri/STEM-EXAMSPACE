import type { Metadata } from "next";
import Link from "next/link";
import { ContactLink, LegalPage, type LegalSection } from "@/components/legal/LegalPage";
import { FULL_REFUND_DAYS, POLICY_UPDATED } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Terms of use · Stem Examspace",
  description: "The terms for registering with Stem Examspace, booking mock exams, cancelling, marking and results.",
};

const SECTIONS: LegalSection[] = [
  {
    id: "about",
    title: "About these terms",
    body: (
      <>
        <p>
          These terms apply when you register a student with Stem Examspace, book a mock exam or use this website. By
          registering or booking, you agree to them. If anything here is unclear, email <ContactLink />.
        </p>
        <p>
          Our exams are <strong>mock exams</strong>, for practice. They are not official qualifications, and our results do
          not change any grade from an exam board or a school.
        </p>
      </>
    ),
  },
  {
    id: "accounts",
    title: "Registering and accounts",
    body: (
      <ul>
        <li>A student can be registered by the student or by a parent or guardian. A parent or guardian must agree to it.</li>
        <li>The details you give must be correct, and you must tell us if they change.</li>
        <li>We check every registration, and may refuse one or suspend an account that breaks these terms.</li>
        <li>
          Keep your password and the student&rsquo;s index number private. Tell us straight away if you think someone else has
          used them.
        </li>
      </ul>
    ),
  },
  {
    id: "booking",
    title: "Booking and paying",
    body: (
      <ul>
        <li>Prices are shown in pounds on the timetable. We are not registered for VAT, so no VAT is added.</li>
        <li>A booking holds a place, at a centre or at home, for that exam.</li>
        <li>
          We tell you how to pay when you book. A booking that is still unpaid when bookings for that exam close is cancelled
          automatically, and the place is offered to others.
        </li>
        <li>Centre seats are limited, and given in the order bookings are made.</li>
      </ul>
    ),
  },
  {
    id: "cancelling",
    title: "Cancelling and refunds",
    body: (
      <>
        <ul>
          <li>
            <strong>If you cancel {FULL_REFUND_DAYS} days or more before the exam starts</strong>, you get a full refund.
          </li>
          <li>
            <strong>If you cancel less than {FULL_REFUND_DAYS} days before</strong>, or the student does not attend, there is
            no refund.
          </li>
          <li>
            <strong>If we cancel an exam</strong>, or move it to a time you cannot make, you get a full refund.
          </li>
        </ul>
        <p>
          To cancel, use <Link href="/account/bookings">My bookings</Link>, or email us. Refunds are paid back the way you paid,
          normally within 14 days.
        </p>
        <p>This does not affect your legal rights as a consumer.</p>
      </>
    ),
  },
  {
    id: "exam-day",
    title: "Sitting an exam",
    body: (
      <>
        <h3>At a centre</h3>
        <ul>
          <li>Arrive on time with the student&rsquo;s index number, and follow the invigilators&rsquo; instructions.</li>
          <li>Late arrivals may not be allowed in, and do not get extra time.</li>
        </ul>
        <h3>At home</h3>
        <ul>
          <li>The paper becomes available at the time shown. Print it and sit it in the time allowed.</li>
          <li>A parent or guardian should supervise, so that the result is a fair picture of the student&rsquo;s work.</li>
          <li>Upload the answer pages before the upload time ends. Pages sent late may not be marked.</li>
        </ul>
        <p>
          If a student copies, uses help that is not allowed or shares a paper, we may not mark the script, and may close the
          account.
        </p>
      </>
    ),
  },
  {
    id: "results",
    title: "Marking and results",
    body: (
      <ul>
        <li>Trained markers mark every script against the mark scheme, without seeing the student&rsquo;s name.</li>
        <li>Some scripts are marked a second time, to check the marking is consistent.</li>
        <li>Results appear in the student&rsquo;s and parent&rsquo;s accounts when we publish them.</li>
        <li>
          If you think a mark is wrong, you can ask for a re-mark. How, by when and any fee are shown with the result.
        </li>
      </ul>
    ),
  },
  {
    id: "content",
    title: "Exam papers and this website",
    body: (
      <ul>
        <li>
          Exam papers, mark schemes and the content of this website belong to us or to the people who license them to us.
        </li>
        <li>
          You may use them for the student&rsquo;s own practice. Please do not copy, share or sell them, or post them online.
        </li>
        <li>Do not try to get into parts of the website or accounts that are not yours.</li>
      </ul>
    ),
  },
  {
    id: "liability",
    title: "Our responsibility to you",
    body: (
      <>
        <p>
          We take care to run exams and mark them accurately. Mock results are a guide to how a student is doing, not a
          promise of a future grade, so we are not responsible for decisions made only on the basis of them.
        </p>
        <p>
          If something goes wrong because of us, our responsibility is limited to the price you paid for that booking. Nothing
          in these terms limits our responsibility where the law does not allow it, such as for death or personal injury
          caused by our negligence, or for fraud.
        </p>
      </>
    ),
  },
  {
    id: "privacy",
    title: "Your information",
    body: (
      <p>
        Our <Link href="/privacy">privacy notice</Link> explains what we keep about students and families, why, and your rights.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes and the law",
    body: (
      <>
        <p>
          We may update these terms. The date at the top shows when they last changed. A booking already made keeps the terms
          that applied when it was made.
        </p>
        <p>These terms are governed by the law of England and Wales.</p>
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of"
      ringed="use"
      lede="The terms for registering a student, booking and cancelling exams, sitting them, and results."
      updated={POLICY_UPDATED}
      sections={SECTIONS}
      other={{ href: "/privacy", label: "privacy notice" }}
    />
  );
}
