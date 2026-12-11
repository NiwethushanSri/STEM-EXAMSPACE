import type { Metadata } from "next";
import Link from "next/link";
import { ContactLink, LegalPage, type LegalSection } from "@/components/legal/LegalPage";
import { POLICY_UPDATED } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Privacy notice · Stem Examspace",
  description: "What personal information Stem Examspace keeps, why, who sees it, how long it is kept and your rights.",
};

const SECTIONS: LegalSection[] = [
  {
    id: "who",
    title: "Who we are",
    body: (
      <>
        <p>
          Stem Examspace runs mock exams in STEM subjects, at our exam centres and at home, and marks them. We decide how the
          personal information on this website is used, so under UK data protection law we are its &ldquo;controller&rdquo;.
        </p>
        <p>
          For any question about this notice or your information, email <ContactLink />.
        </p>
      </>
    ),
  },
  {
    id: "what",
    title: "What we collect",
    body: (
      <>
        <h3>When a student is registered</h3>
        <ul>
          <li>the student&rsquo;s full name, date of birth, school and email address;</li>
          <li>the parent or guardian&rsquo;s name, email address and phone number.</li>
        </ul>
        <h3>When an account is used</h3>
        <ul>
          <li>
            the student&rsquo;s index number, and a photo of the student if you choose to add one, so staff can check who is
            sitting an exam;
          </li>
          <li>a password. It is stored scrambled by our sign-in service, so nobody at Stem Examspace can read it.</li>
        </ul>
        <h3>Bookings and payments</h3>
        <ul>
          <li>the exams booked, where they are sat (at a centre or at home), the price and whether it has been paid;</li>
          <li>
            refunds and cancellations. Payments are made offline for now, so we never receive card details on this website.
          </li>
        </ul>
        <h3>Exams, marking and results</h3>
        <ul>
          <li>attendance on exam day;</li>
          <li>the student&rsquo;s answer pages, scanned at the centre or photographed and uploaded at home;</li>
          <li>marks, markers&rsquo; ticks and comments on the pages, results, and re-mark requests.</li>
        </ul>
        <h3>Staff and markers</h3>
        <ul>
          <li>name and email address, the marking they do, and the records we need to pay markers.</li>
        </ul>
        <h3>Technical information</h3>
        <ul>
          <li>a cookie that keeps you signed in (see section 8);</li>
          <li>
            the internet (IP) address of failed sign-in attempts, so we can stop someone guessing passwords. These records are
            deleted after one day;
          </li>
          <li>short-lived technical logs kept by the companies that host the website.</li>
        </ul>
      </>
    ),
  },
  {
    id: "why",
    title: "Why we use it, and the legal reason",
    body: (
      <>
        <ul>
          <li>
            <strong>To provide the exams you book</strong>: checking and approving registrations, bookings, exam papers,
            attendance, marking, results and re-marks, and the emails about them. The legal reason is that we need it to carry
            out our agreement with you.
          </li>
          <li>
            <strong>To keep marking fair and the website safe</strong>: second marking and other checks on marking quality,
            stopping misuse and fixing faults. The legal reason is our legitimate interest in reliable results and a secure
            service.
          </li>
          <li>
            <strong>To keep financial records</strong>, because the law requires it.
          </li>
          <li>
            <strong>The student&rsquo;s photo</strong> is optional and used only with your agreement. You can remove it at any
            time by asking us.
          </li>
        </ul>
        <p>We never sell personal information, and we never use it for advertising.</p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <>
        <p>
          Most of our students are children. A parent or guardian must agree to every registration, and is linked to the
          student&rsquo;s account so they can see the student&rsquo;s bookings, results and marked answer pages.
        </p>
        <p>We collect only what we need to run the exams, and we check every new registration before the account opens.</p>
      </>
    ),
  },
  {
    id: "who-sees",
    title: "Who can see it",
    body: (
      <>
        <ul>
          <li>
            <strong>Our staff</strong>, to run registrations, bookings and exams.
          </li>
          <li>
            <strong>Markers</strong> see the answer pages without the student&rsquo;s name, so marking is anonymous.
          </li>
          <li>
            <strong>The student and their linked parent or guardian</strong> see that student&rsquo;s bookings and results.
            Nobody else&rsquo;s.
          </li>
          <li>
            <strong>Companies that run parts of the service for us</strong>, under contracts that let them use the information
            only to provide that service:
            <ul>
              <li>Supabase: our database, file storage and sign-in, stored in London;</li>
              <li>Fly.io: preparing scanned and photographed answer pages, in London;</li>
              <li>Vercel: hosting this website;</li>
              <li>Resend: sending our emails.</li>
            </ul>
          </li>
        </ul>
        <p>
          Where one of these companies handles information outside the UK, we rely on the safeguards UK law requires, such as
          the UK International Data Transfer Agreement or the UK&ndash;US data bridge.
        </p>
        <p>
          We do not use artificial intelligence to mark exams today. If that changes, we will update this notice before it
          starts.
        </p>
      </>
    ),
  },
  {
    id: "how-long",
    title: "How long we keep it",
    body: (
      <ul>
        <li>A registration whose email address is never confirmed is deleted after 7 days.</li>
        <li>
          Scanned and uploaded answer pages are deleted 12 months after the results are published, unless a re-mark or
          complaint about them is still open.
        </li>
        <li>Marks and results are kept while the student&rsquo;s account is open, so results stay available to the family.</li>
        <li>Payment records are kept for as long as UK tax law requires, normally 6 years.</li>
        <li>Records of failed sign-in attempts are deleted after one day.</li>
        <li>
          A student or parent can delete their own account from their account page. That removes the account, its contact
          details and the student&rsquo;s photo. To ask for anything else to be deleted, email us.
        </li>
      </ul>
    ),
  },
  {
    id: "rights",
    title: "Your rights",
    body: (
      <>
        <p>You can ask us to:</p>
        <ul>
          <li>give you a copy of the information we hold about you or your child;</li>
          <li>correct anything that is wrong;</li>
          <li>delete information, or stop or limit how we use it;</li>
          <li>send your information to you or to someone else in a common file format.</li>
        </ul>
        <p>
          Email <ContactLink />. We will reply within one month. Asking is free.
        </p>
        <p>
          If you are unhappy with how we have used your information, please tell us first so we can put it right. You can also
          complain to the Information Commissioner&rsquo;s Office (ICO) at{" "}
          <a href="https://ico.org.uk/make-a-complaint/">ico.org.uk/make-a-complaint</a> or on 0303 123 1113.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <p>
        We use only the cookies needed to keep you signed in. We use no advertising or tracking cookies, and no website
        analytics, so there is nothing to accept or refuse.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this notice",
    body: (
      <p>
        If we change this notice, we will update the date at the top of this page, and tell families by email about any
        important change. The <Link href="/terms">terms of use</Link> explain how bookings work.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      ringed="notice"
      lede="What we keep about students, families and staff, why, who sees it, how long we keep it and your rights."
      updated={POLICY_UPDATED}
      sections={SECTIONS}
      other={{ href: "/terms", label: "terms of use" }}
    />
  );
}
