import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { ThemeToggle } from "./theme-toggle";

/** The signed-in eBay username. Sends any other login back to its own pages. */
async function Who() {
  const user = await requireUser("ebay");
  return <span className="truncate text-[13px] opacity-80">{user.username}</span>;
}

const tabs = [
  { href: "/ebay", label: "Listings", key: "listings" },
  { href: "/ebay/forums", label: "Forums", key: "forums" },
  { href: "/ebay/alerts", label: "Alerts", key: "alerts" },
  { href: "/ebay/parts", label: "Hot parts", key: "parts" },
  { href: "/ebay/hunt", label: "Hunt", key: "hunt" },
  { href: "/ebay/saved", label: "Saved", key: "saved" },
  { href: "/ebay/ignored", label: "Ignored", key: "ignored" },
  { href: "/ebay/ignore", label: "Ignore words", key: "ignore" },
] as const;

/** Header, log out and section tabs for the eBay watcher pages. Same look as the broker pages. */
export function EbayShell({ active, children }: { active: (typeof tabs)[number]["key"]; children: ReactNode }) {
  return (
    <>
      <header className="bg-header text-on-header">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-col">
            <span className="font-black">eBay Watcher</span>
            <Suspense fallback={<span className="text-[13px] opacity-80">&nbsp;</span>}>
              <Who />
            </Suspense>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <form action={signOut}>
              <button type="submit" className="min-h-11 rounded-[10px] border border-white/30 px-3 text-[14px] font-semibold">
                Log out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
        {/* Tabs wrap onto a second row rather than scrolling sideways; each underlines itself. */}
        <nav aria-label="Sections" className="flex flex-wrap gap-x-4 border-b border-line sm:gap-x-6">
          {tabs.map((t) => {
            const on = t.key === active;
            return (
              <Link
                key={t.key}
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={`-mb-px flex min-h-11 flex-none items-center border-b-[3px] text-[15px] font-black whitespace-nowrap no-underline sm:text-[20px] ${
                  on ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        {children}
      </main>
    </>
  );
}
