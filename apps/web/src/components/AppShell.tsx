"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { Logo } from "@/components/Logo";
import { icons, type IconName } from "@/components/ShellIcons";

/** The signed-in user, provided once per staff area by its server layout (which has already checked the role). */
export type ShellUser = { name: string; roleLabel: string; /** 3B: the marker leads a subject (their menu shows Review). */ lead?: boolean };
const ShellUserContext = createContext<ShellUser | null>(null);
export function ShellUserProvider({ user, children }: { user: ShellUser; children: ReactNode }) {
  return <ShellUserContext.Provider value={user}>{children}</ShellUserContext.Provider>;
}

const LIVE_ADMIN = ["/admin/attendance", "/admin/accounts", "/admin/exams", "/admin/venues", "/admin/bookings", "/admin/finance", "/admin/scripts", "/admin/marking", "/admin/results", "/admin/series", "/admin/topics"];

/** Admin pages that still show sample data until their part of the build. */
function isPreviewPath(pathname: string) {
  return pathname.startsWith("/admin/") && !LIVE_ADMIN.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export type NavItem = { href: string; label: string };
type MenuItem = NavItem & { icon: IconName };

/** The exam's journey, in the logo's emblem colours: the menu is grouped by when the work happens. */
type Journey = "before" | "day" | "marking" | "results" | "centre";
const JOURNEY: Record<Journey, { label: string; dot: string }> = {
  before: { label: "Before the exam", dot: "bg-[#1e8f62]" },
  day: { label: "Exam day", dot: "bg-[#ee9330]" },
  marking: { label: "Marking", dot: "bg-[#2c9a97]" },
  results: { label: "Results", dot: "bg-[#1f64ae]" },
  centre: { label: "Centre", dot: "bg-[#5a6382]" },
};
type Group = { journey?: Journey; items: MenuItem[] };
type RoleMenu = { name: string; groups: Group[] };

const FAMILY: Group[] = [];
const roleNav: Record<string, RoleMenu> = {
  student: {
    name: "Student",
    groups: [
      {
        items: [
          { href: "/student", label: "Home", icon: "home" },
          { href: "/account/bookings", label: "My bookings", icon: "ticket" },
          { href: "/account/results", label: "Results", icon: "chart" },
          { href: "/exams", label: "Book an exam", icon: "plusCircle" },
        ],
      },
      ...FAMILY,
    ],
  },
  parent: {
    name: "Parent",
    groups: [
      {
        items: [
          { href: "/parent", label: "Home", icon: "home" },
          { href: "/account/bookings", label: "My bookings", icon: "ticket" },
          { href: "/account/results", label: "Results", icon: "chart" },
          { href: "/exams", label: "Book an exam", icon: "plusCircle" },
        ],
      },
    ],
  },
  owner: {
    name: "Super administrator",
    groups: [
      { items: [{ href: "/owner", label: "Dashboard", icon: "dashboard" }] },
      {
        journey: "before",
        items: [
          { href: "/admin/exams", label: "Exams", icon: "calendar" },
          { href: "/admin/series", label: "Series", icon: "history" },
          { href: "/admin/topics", label: "Topics", icon: "checks" },
          { href: "/admin/venues", label: "Venues", icon: "pin" },
          { href: "/admin/bookings", label: "Bookings & payments", icon: "ticket" },
        ],
      },
      {
        journey: "day",
        items: [
          { href: "/admin/attendance", label: "Attendance", icon: "clipboard" },
          { href: "/admin/scripts", label: "Scripts", icon: "scan" },
          { href: "/admin/scripts/exceptions", label: "Script exceptions", icon: "alert" },
        ],
      },
      {
        journey: "marking",
        items: [
          { href: "/admin/marking", label: "Marking", icon: "pen" },
          { href: "/admin/marking/markers", label: "Markers", icon: "userCheck" },
          { href: "/admin/marking/payments", label: "Marker payments", icon: "wallet" },
        ],
      },
      { journey: "results", items: [{ href: "/admin/results", label: "Results", icon: "chart" }] },
      {
        journey: "centre",
        items: [
          { href: "/owner/accounts", label: "Accounts", icon: "users" },
          { href: "/owner/staff", label: "Staff", icon: "shield" },
          { href: "/admin/finance", label: "Finance", icon: "bank" },
        ],
      },
    ],
  },
  teacher: {
    name: "Teacher",
    groups: [
      { items: [{ href: "/teacher", label: "Home", icon: "home" }] },
      {
        journey: "before",
        items: [
          { href: "/teacher/exams", label: "Exams", icon: "calendar" },
          { href: "/teacher/topics", label: "Topics", icon: "checks" },
        ],
      },
      { journey: "day", items: [{ href: "/teacher/attendance", label: "Attendance", icon: "clipboard" }] },
      { journey: "marking", items: [{ href: "/marking", label: "Marking", icon: "pen" }] },
      { journey: "results", items: [{ href: "/teacher/results", label: "Results", icon: "chart" }] },
    ],
  },
  tutor: { name: "Tutor", groups: [{ items: [{ href: "/tutor", label: "Home", icon: "home" }] }] },
  corrector: {
    name: "Exam corrector",
    groups: [
      { items: [{ href: "/corrector", label: "Home", icon: "home" }] },
      { journey: "marking", items: [{ href: "/marking", label: "Marking", icon: "pen" }] },
    ],
  },
  admin: {
    name: "Admin",
    groups: [
      { items: [{ href: "/admin", label: "Dashboard", icon: "dashboard" }] },
      {
        journey: "before",
        items: [
          { href: "/admin/exams", label: "Exams", icon: "calendar" },
          { href: "/admin/series", label: "Series", icon: "history" },
          { href: "/admin/topics", label: "Topics", icon: "checks" },
          { href: "/admin/venues", label: "Venues", icon: "pin" },
          { href: "/admin/bookings", label: "Bookings & payments", icon: "ticket" },
          { href: "/admin/papers", label: "Paper allocation", icon: "file" },
        ],
      },
      {
        journey: "day",
        items: [
          { href: "/admin/attendance", label: "Attendance", icon: "clipboard" },
          { href: "/admin/scripts", label: "Scripts", icon: "scan" },
          { href: "/admin/scripts/exceptions", label: "Script exceptions", icon: "alert" },
        ],
      },
      {
        journey: "marking",
        items: [
          { href: "/admin/marking", label: "Marking", icon: "pen" },
          { href: "/admin/marking/markers", label: "Markers", icon: "userCheck" },
          { href: "/admin/marking/payments", label: "Marker payments", icon: "wallet" },
        ],
      },
      { journey: "results", items: [{ href: "/admin/results", label: "Results", icon: "chart" }] },
      {
        journey: "centre",
        items: [
          { href: "/admin/accounts", label: "Accounts", icon: "users" },
          { href: "/admin/finance", label: "Finance", icon: "bank" },
          { href: "/admin/notices", label: "Notices", icon: "megaphone" },
          { href: "/admin/audit", label: "Audit log", icon: "history" },
        ],
      },
    ],
  },
};

/** 3B: the lead marker's review, under Marking in the menu of a role that marks. */
const REVIEW_ITEM: MenuItem = { href: "/marking/review", label: "Review", icon: "checks" };

/** The role's menu; for a lead marker (`lead`, which the page learns from the database), Review just under Marking. */
function menuGroups(role: keyof typeof roleNav, lead: boolean): Group[] {
  const groups = roleNav[role].groups;
  if (!lead) return groups;
  return groups.map((g) => ({
    ...g,
    items: g.items.flatMap((item) => (item.href === "/marking" ? [item, REVIEW_ITEM] : [item])),
  }));
}

/** The menu item the page belongs to: an exact match, or the longest item the path sits under (an area's home page
 * matches only itself). */
function currentHref(pathname: string, groups: Group[]): string | null {
  let best: string | null = null;
  for (const item of groups.flatMap((g) => g.items)) {
    const nested = item.href.split("/").length > 2 && pathname.startsWith(`${item.href}/`);
    if ((pathname === item.href || nested) && (!best || item.href.length > best.length)) best = item.href;
  }
  return best;
}

/** The desktop menu is a slim icon rail unless the user opens it out; the choice is kept in this browser. */
const MENU_KEY = "stem-shell-menu";
const menuListeners = new Set<() => void>();
let menuChoice: boolean | null = null; // this visit's choice, for when the browser refuses storage

function menuIsOpen(): boolean {
  if (menuChoice !== null) return menuChoice;
  try {
    return localStorage.getItem(MENU_KEY) === "open";
  } catch {
    return false;
  }
}
function subscribeMenu(listener: () => void) {
  const fromOtherTab = (e: StorageEvent) => {
    if (e.key !== MENU_KEY) return;
    menuChoice = null;
    listener();
  };
  menuListeners.add(listener);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    menuListeners.delete(listener);
    window.removeEventListener("storage", fromOtherTab);
  };
}
function setMenuOpen(open: boolean) {
  menuChoice = open;
  try {
    localStorage.setItem(MENU_KEY, open ? "open" : "slim");
  } catch {
    // Storage blocked (private window): the choice lasts for this visit.
  }
  menuListeners.forEach((l) => l());
}

/** A name tip beside a rail icon: where to draw it, in the window's coordinates. */
type Tip = { label: string; top: number; left: number };
function tipFor(el: HTMLElement, label: string): Tip {
  const item = el.getBoundingClientRect();
  const rail = el.closest("aside")?.getBoundingClientRect();
  return { label, top: item.top + item.height / 2, left: (rail?.right ?? item.right) + 8 };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Sign out, in the top bar at every width (the one visible Sign out on the page). */
function SignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const Icon = icons.signOut;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await createClient().auth.signOut();
        router.replace("/login");
        router.refresh();
      }}
      className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border border-white/35 px-3.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-white/10 disabled:opacity-60 [@media(pointer:coarse)]:min-h-11"
    >
      <Icon className="h-4 w-4" />
      Sign out
    </button>
  );
}

/** The role's menu. `slim` draws it as the icon rail: names stay for screen readers and show as a tip on hover or
 * keyboard focus. Icons and journey dots sit on the rail's centre line in both widths, so opening it out only adds the
 * names beside them. */
function Menu({
  groups,
  current,
  slim = false,
  idPrefix,
  onNavigate,
  onTip,
}: {
  groups: Group[];
  current: string | null;
  slim?: boolean;
  /** Keeps the group label ids unique when the rail and the phone menu are both on the page. */
  idPrefix: string;
  onNavigate?: () => void;
  onTip?: (tip: Tip | null) => void;
}) {
  const tip = slim ? onTip : undefined;
  return (
    <nav aria-label="Main" className="flex flex-col px-3 pb-4 pt-3">
      {groups.map((group, gi) => {
        const journey = group.journey ? JOURNEY[group.journey] : null;
        const labelId = journey ? `${idPrefix}-${group.journey}` : undefined;
        return (
          <div key={gi} role={journey ? "group" : undefined} aria-labelledby={labelId} className={gi > 0 && journey ? "mt-3" : ""}>
            {journey && (
              <p id={labelId} className={`mb-1 flex items-center gap-2 px-5 text-[12px] font-semibold text-[#5a6382] ${slim ? "py-1" : ""}`}>
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${journey.dot}`} />
                <span className={slim ? "sr-only" : "app-shell-label truncate whitespace-nowrap"}>{journey.label}</span>
              </p>
            )}
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = item.href === current;
                const Icon = icons[item.icon];
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => {
                        tip?.(null);
                        onNavigate?.();
                      }}
                      onPointerEnter={tip && ((e) => e.pointerType === "mouse" && tip(tipFor(e.currentTarget, item.label)))}
                      onPointerLeave={tip && (() => tip(null))}
                      onFocus={tip && ((e) => e.currentTarget.matches(":focus-visible") && tip(tipFor(e.currentTarget, item.label)))}
                      onBlur={tip && (() => tip(null))}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-9 items-center gap-3 rounded-full px-3.5 text-[14px] transition-colors duration-150 [@media(pointer:coarse)]:min-h-11 ${
                        active ? "bg-[#eaf1fb] font-semibold text-[#17508d]" : "font-medium text-[#2b3550] hover:bg-[#f1f4f9] hover:text-[#10224f]"
                      }`}
                    >
                      <Icon className={`h-5 w-5 shrink-0 ${active ? "text-[#1f64ae]" : "text-[#5a6382]"}`} />
                      <span className={slim ? "sr-only" : "app-shell-label min-w-0 truncate whitespace-nowrap"}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function Account({ user }: { user: ShellUser }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#1f64ae] text-[13px] font-bold text-white">
        {initials(user.name)}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-[14px] font-semibold text-[#10224f]">{user.name}</span>
        <span className="block truncate text-[12.5px] text-[#5a6382]">{user.roleLabel}</span>
      </span>
    </div>
  );
}

export function AppShell({
  role,
  title,
  lead = false,
  children,
}: {
  role: keyof typeof roleNav;
  /** The page heading. Leave it out only when the page draws its own h1 (a result names its exam). */
  title?: string;
  /** The signed-in marker leads a subject: their menu shows Review under Marking (also when the area's layout says so). */
  lead?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const section = roleNav[role];
  const user = useContext(ShellUserContext);
  const groups = menuGroups(role, lead || user?.lead === true);
  const current = currentHref(pathname, groups);
  const home = groups[0]?.items[0]?.href ?? "/";
  const drawer = useRef<HTMLDialogElement>(null);
  const rail = useRef<HTMLElement>(null);
  // Slim on the server and on first paint; a saved "open" applies straight after.
  const open = useSyncExternalStore(subscribeMenu, menuIsOpen, () => false);
  const [tip, setTip] = useState<Tip | null>(null);
  const MenuIcon = icons.menu;
  const CloseIcon = icons.close;

  // A page change closes the phone menu.
  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  function toggleRail() {
    // The width eases only when the user asks for it, never when a saved choice is restored on load.
    rail.current?.setAttribute("data-animate", "");
    setTip(null);
    setMenuOpen(!open);
  }

  return (
    <div className="app-shell min-h-screen bg-[#f4f6fb] text-[#2b3550]">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-[#10224f] px-2 text-white shadow-[0_1px_0_rgb(255_255_255/0.06),0_2px_8px_-2px_rgb(4_12_33/0.4)] sm:gap-3 sm:px-4 lg:pl-3.5">
        <button
          type="button"
          aria-label="Open menu"
          onClick={() => drawer.current?.showModal()}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition-colors duration-150 hover:bg-white/10 lg:hidden"
        >
          <MenuIcon className="h-6 w-6" />
        </button>
        <button
          type="button"
          aria-label="Main menu"
          aria-expanded={open}
          aria-controls="app-shell-rail"
          onClick={toggleRail}
          className="hidden h-11 w-11 shrink-0 place-items-center rounded-full text-white transition-colors duration-150 hover:bg-white/10 lg:grid"
        >
          <MenuIcon className="h-6 w-6" />
        </button>
        <Link
          href={home}
          className="relative flex shrink-0 items-center rounded-lg bg-white px-2 py-1 transition-opacity duration-150 before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] hover:opacity-90"
        >
          <Logo className="h-7" />
        </Link>
        <span className="hidden min-w-0 truncate border-l border-white/20 pl-3 text-[15px] font-semibold text-white/85 sm:block">{section.name}</span>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {user ? (
            <>
              <span className="hidden min-w-0 items-center gap-2.5 md:flex">
                <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#1f64ae] text-[12.5px] font-bold text-white ring-2 ring-white/25">
                  {initials(user.name)}
                </span>
                <span className="min-w-0 truncate text-[13.5px] text-white/85">
                  <span className="font-semibold text-white">{user.name}</span> · {user.roleLabel}
                </span>
              </span>
              <SignOut />
            </>
          ) : (
            <span className="truncate text-[13.5px] text-white/75">{section.name} view</span>
          )}
        </div>
      </header>

      <div className="flex">
        <aside
          ref={rail}
          id="app-shell-rail"
          onScroll={() => setTip(null)}
          className={`app-shell-rail sticky top-14 hidden h-[calc(100dvh-3.5rem)] shrink-0 flex-col overflow-y-auto overflow-x-hidden border-r border-[#e3e6ec] bg-white lg:flex ${
            open ? "w-[264px]" : "w-[72px] [scrollbar-width:none]"
          }`}
        >
          <Menu groups={groups} current={current} slim={!open} idPrefix="rail" onTip={setTip} />
        </aside>
        {!open && tip && (
          <span
            key={tip.label}
            aria-hidden="true"
            style={{ top: tip.top, left: tip.left }}
            className="app-shell-tip pointer-events-none fixed z-40 hidden -translate-y-1/2 whitespace-nowrap rounded-md bg-[#10224f] px-2.5 py-1.5 text-[12.5px] font-semibold text-white shadow-[0_4px_14px_-2px_rgb(4_12_33/0.35)] lg:block"
          >
            {tip.label}
          </span>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {isPreviewPath(pathname) && (
            <div role="note" className="border-b border-[#f3d9b8] bg-[#fdf0e1] px-4 py-2.5 text-[13.5px] text-[#5c3a0e] sm:px-6 lg:px-8">
              Preview — sample data. This page is not connected to live records yet.
            </div>
          )}
          <main className="flex-1 px-4 pb-10 pt-6 sm:px-6 lg:px-8">
            {title && <h1 className="mb-6 text-[22px] font-bold leading-tight tracking-[-0.01em] text-[#10224f] sm:text-[24px]">{title}</h1>}
            {children}
          </main>
        </div>
      </div>

      <dialog
        ref={drawer}
        aria-label="Menu"
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current?.close();
        }}
        className="app-shell-drawer m-0 h-dvh max-h-none w-[min(300px,86vw)] max-w-none bg-white p-0 text-[#2b3550] shadow-[0_8px_40px_rgb(4_12_33/0.35)] backdrop:bg-[#0b1736]/45"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#e3e6ec] pl-4 pr-2">
            <span className="text-[15px] font-bold text-[#10224f]">{section.name}</span>
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => drawer.current?.close()}
              className="grid h-11 w-11 place-items-center rounded-full text-[#5a6382] transition-colors duration-150 hover:bg-[#f1f4f9] hover:text-[#10224f]"
            >
              <CloseIcon className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Menu groups={groups} current={current} idPrefix="drawer" onNavigate={() => drawer.current?.close()} />
          </div>
          {user && (
            <div className="border-t border-[#e3e6ec] px-4 py-4">
              <Account user={user} />
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="rounded-xl border border-[#e3e6ec] bg-white p-5 shadow-[0_1px_2px_rgb(16_34_79/0.04),0_2px_10px_-4px_rgb(16_34_79/0.08)]"
    >
      {title && <h2 className="mb-3 text-[15px] font-bold text-[#10224f]">{title}</h2>}
      {children}
    </section>
  );
}

export function Table({ head, rows }: { head: string[]; rows: (string | number | ReactNode)[][] }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-left text-[14px]">
        <thead className="border-b border-[#e3e6ec] text-[12.5px] text-[#5a6382]">
          <tr>
            {head.map((h) => (
              <th key={h} className="py-2.5 pr-4 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-[#eef1f5] transition-colors duration-150 last:border-0 hover:bg-[#f7f9fc]">
              {row.map((cell, j) => (
                <td key={j} className="py-3 pr-4 tabular-nums">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-[#e3e6ec] bg-white p-4 shadow-[0_1px_2px_rgb(16_34_79/0.04)]">
      <div className="text-[13px] font-medium text-[#5a6382]">{label}</div>
      <div className="mt-1 text-[26px] font-bold leading-tight tabular-nums text-[#10224f]">{value}</div>
    </div>
  );
}

export function Badge({ children, tone = "blue" }: { children: ReactNode; tone?: "blue" | "green" | "amber" | "red" | "slate" }) {
  const tones = {
    blue: "bg-[#eaf1fb] text-[#17508d]",
    green: "bg-[#e3f4ec] text-[#13623f]",
    amber: "bg-[#fdf0e1] text-[#8a4a0b]",
    red: "bg-[#fdeceb] text-[#a32a1f]",
    slate: "bg-[#eef1f5] text-[#465069]",
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ${tones[tone]}`}>{children}</span>;
}
