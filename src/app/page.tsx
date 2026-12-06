import type { Viewport } from "next";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { BorderBeam } from "@/components/fx/border-beam";
import { AnimatedGrid } from "@/components/fx/grid-pattern";
import { ScrollReveal, SplitReveal } from "@/components/fx/split-reveal";
import { ThemeScope } from "@/components/theme-scope";
import { ArrowChip, Button } from "@/components/ui/button";
import { getSession } from "@/server/auth/page";
import { demoLogins } from "@/server/modules/demo/service";

/** Browser chrome matches the dark app. */
export const viewport: Viewport = { themeColor: "#050505" };

const MARQUEE = [
  "Memberships",
  "UPI & cash receipts",
  "QR check-in",
  "Live gym crowd",
  "Equipment queues",
  "Trainer-approved AI plans",
  "Nutrition & food photos",
  "Workout partners",
  "Gym transfers",
  "Verified wellness partners",
];

const CHAPTERS = [
  {
    id: "owners",
    label: "For gym owners",
    title: "Every rupee, renewal and visit in one place.",
    body: "Sell and renew memberships, record cash, UPI and card payments with numbered receipts, and see who to call this week before they lapse.",
    points: ["Plans, admission fees, discounts and freezes", "Dues, refunds and numbered PDF receipts", "Staff roles with a permission for every action", "Reports without spreadsheets"],
  },
  {
    id: "trainers",
    label: "For trainers",
    title: "AI drafts the plan. You make the call.",
    body: "FITO drafts workouts from a member's goal, level, equipment and limitations. Nothing reaches the member until a trainer reviews and approves it.",
    points: ["Health screening and medical clearance", "820+ exercises plus your gym's own", "Safety checks on every edit", "Nutrition targets and a member's food log"],
  },
  {
    id: "members",
    label: "For members",
    title: "An app they'll actually open.",
    body: "Today's workout, check-in QR, how busy the gym is right now, a queue for the squat rack, and meals logged from a photo.",
    points: ["Workout logging and progress", "Live crowd and equipment queues", "Workout partners with chosen sharing", "Move gyms with a proper transfer"],
  },
  {
    id: "partners",
    label: "For partners",
    title: "Nutritionists, physios and coaches, verified.",
    body: "Local wellness businesses list their services. FITO verifies each one before members can find them, and health notes are only shared with consent.",
    points: ["Verification by the FITO team", "Enquiries with the details a member chooses", "Replies and reviews in one inbox", "No commission: members pay providers directly"],
  },
];

export default async function LandingPage() {
  const session = await getSession();
  const demo = session ? null : await demoLogins();
  const primary = session ? { href: "/go", label: "Open your dashboard" } : { href: "/register", label: "Set up your gym" };
  return (
    <ThemeScope theme="dark" className="relative overflow-x-clip">
      {/* Header */}
      <header className="relative z-20 mx-auto flex h-[72px] max-w-[1360px] items-center justify-between gap-4 px-5 sm:px-10">
        <Logo />
        <nav aria-label="Sections" className="hidden items-center gap-7 text-[14px] font-medium text-ink-muted lg:flex">
          {CHAPTERS.map((c) => (
            <a key={c.id} href={`#${c.id}`} className="transition-colors hover:text-ink">
              {c.label.replace("For ", "").replace(/^./, (x) => x.toUpperCase())}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          {!session && (
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
          )}
          <Button asChild size="md" className="hidden pr-1.5 sm:inline-flex">
            <Link href={primary.href}>
              {session ? "Open FITO" : "Get started"}
              <ArrowChip className="-mr-0 size-7" />
            </Link>
          </Button>
        </div>
      </header>

      {/* Hero */}
      <section className="relative -mt-[72px] flex min-h-[min(100dvh,920px)] flex-col justify-center pt-[72px]">
        <AnimatedGrid cell={64} squares={30} cols={24} rows={16} intensity={0.2} className="text-line [mask-image:radial-gradient(ellipse_at_50%_35%,black_10%,transparent_72%)]" />
        <div aria-hidden className="absolute left-1/2 top-0 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-lime/[0.08] blur-[120px]" />
        <div className="relative mx-auto w-full max-w-[1360px] px-5 py-16 text-center sm:px-10">
          <div className="animate-rise relative inline-flex items-center gap-2.5 overflow-hidden rounded-full border border-line-strong bg-surface/60 px-4 py-1.5 backdrop-blur-sm text-[11.5px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
            <span className="grid size-3.5 place-items-center rounded-full border border-lime" aria-hidden>
              <span className="size-1.5 rounded-full bg-lime" />
            </span>
            The fitness ecosystem for independent gyms
            <BorderBeam size={60} duration={6} />
          </div>
          <SplitReveal as="h1" className="mx-auto mt-7 max-w-[15ch] font-display text-[clamp(44px,9vw,116px)] font-bold leading-[0.92] tracking-[-0.045em]">
            Run your gym. <span className="text-lime">Coach every member.</span>
          </SplitReveal>
          <p className="animate-rise mx-auto mt-7 max-w-[560px] text-[16.5px] leading-relaxed text-ink-muted [animation-delay:120ms] sm:text-[18px]">
            Memberships, payments, QR attendance, live crowd and equipment, trainer-approved AI workouts and nutrition, for owners, trainers
            and members.
          </p>
          <p className="animate-rise mt-3 text-[15px] font-medium text-ink [animation-delay:160ms]">One app for the whole gym. Nothing your trainers haven&apos;t approved.</p>
          <div className="animate-rise mt-10 flex flex-col items-center justify-center gap-3 [animation-delay:200ms] sm:flex-row">
            <Button asChild size="xl" className="shimmer relative w-full overflow-hidden pr-2.5 shadow-[0_0_60px_-12px_var(--color-lime)] sm:w-auto">
              <Link href={primary.href}>
                {primary.label}
                <ArrowChip className="mr-0 size-10" />
              </Link>
            </Button>
            {!session && (
              <Button asChild size="xl" variant="outline" className="w-full pr-2.5 sm:w-auto">
                <Link href="/signup">
                  Join your gym as a member
                  <ArrowChip className="mr-0 size-10" />
                </Link>
              </Button>
            )}
          </div>
          {demo && (
            <Link href="/login#demo" className="animate-rise mt-6 inline-flex items-center gap-2 border-b border-lime/40 pb-1 text-[14.5px] font-semibold text-lime transition-colors [animation-delay:240ms] hover:border-lime">
              Try the live demo: owner, trainer, front desk or member <ArrowUpRight className="size-4" aria-hidden />
            </Link>
          )}
        </div>
        <div className="relative mx-auto flex w-full max-w-[1360px] items-end justify-between px-5 pb-8 text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-subtle sm:px-10">
          <span>Gym software · Kerala, India</span>
          <a href="#owners" className="hidden flex-col items-center gap-3 hover:text-ink sm:flex">
            <span className="h-10 w-px bg-line-strong" aria-hidden />
            Scroll
          </a>
          <span className="hidden sm:inline">Works on any phone</span>
        </div>
      </section>

      {/* Marquee */}
      <div className="relative overflow-hidden border-y border-line bg-lime py-4 text-lime-ink" aria-label="What FITO covers">
        <div className="animate-marquee flex w-max gap-10 whitespace-nowrap motion-reduce:animate-none">
          {[...MARQUEE, ...MARQUEE].map((m, i) => (
            <span key={i} className="flex items-center gap-10 font-display text-[22px] font-bold uppercase tracking-[-0.01em] sm:text-[28px]" aria-hidden={i >= MARQUEE.length}>
              {m}
              <span className="size-2.5 rounded-full bg-lime-ink" aria-hidden />
            </span>
          ))}
        </div>
      </div>

      {/* Chapters */}
      <ScrollReveal className="mx-auto max-w-[1360px] px-5 sm:px-10">
        {CHAPTERS.map((c, i) => (
          <section key={c.id} id={c.id} className="grid scroll-mt-6 grid-cols-1 gap-8 border-b border-line py-16 sm:py-24 lg:grid-cols-12 lg:gap-12">
            <div data-scroll className="lg:col-span-5">
              <div className="eyebrow">
                {String(i + 1).padStart(2, "0")} · {c.label}
              </div>
              <h2 className="mt-5 text-[clamp(32px,4.6vw,56px)] font-bold leading-[0.98] tracking-[-0.04em]">{c.title}</h2>
            </div>
            <div data-scroll className="lg:col-span-6 lg:col-start-7 lg:pt-10">
              <p className="text-[16.5px] leading-[1.75] text-ink-muted sm:text-[17px]">{c.body}</p>
              <ul className="mt-8 border-t border-line">
                {c.points.map((p) => (
                  <li key={p} className="group flex items-center justify-between gap-4 border-b border-line py-4 text-[15.5px] font-medium">
                    {p}
                    <ArrowUpRight className="size-4 shrink-0 text-ink-subtle transition-colors group-hover:text-lime" aria-hidden />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </ScrollReveal>

      {/* Principles */}
      <section className="mx-auto grid max-w-[1360px] grid-cols-1 gap-px px-5 py-16 sm:px-10 sm:py-24 lg:grid-cols-2">
        {[
          ["Technology that supports trainers, not replaces them.", "AI drafts plans only from your exercise library, checks them against safety rules and the member's limitations, then hands them to a trainer. Every plan has a version history and a named approver."],
          ["Each gym's data stays with that gym.", "Every query runs inside the gym it belongs to, so one gym can never see another gym's members, payments or workouts. Moving gyms is a transfer the member consents to."],
        ].map(([t, b]) => (
          <div key={t} className="py-6 lg:pr-16">
            <span className="block h-px w-12 bg-lime" aria-hidden />
            <h2 className="mt-6 text-[clamp(26px,3vw,36px)] font-bold leading-[1.05] tracking-[-0.035em]">{t}</h2>
            <p className="mt-4 max-w-xl leading-[1.75] text-ink-muted">{b}</p>
          </div>
        ))}
      </section>

      {/* Closing call to action */}
      <section className="mx-auto max-w-[1360px] px-5 pb-16 sm:px-10 sm:pb-24">
        <div className="relative overflow-hidden rounded-[22px] border border-line bg-surface px-6 py-14 sm:px-14 sm:py-20">
          <AnimatedGrid cell={48} squares={18} cols={30} rows={10} intensity={0.25} className="text-line [mask-image:linear-gradient(to_left,black,transparent_70%)]" />
          <BorderBeam size={260} duration={12} />
          <div className="relative max-w-3xl">
            <div className="eyebrow">Start this week</div>
            <h2 className="mt-5 text-[clamp(34px,5.4vw,72px)] font-bold leading-[0.95] tracking-[-0.045em]">
              Your gym has potential. <span className="text-lime">Let&apos;s put it on FITO.</span>
            </h2>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="xl" className="pr-2.5">
                <Link href={primary.href}>
                  {primary.label}
                  <ArrowChip className="mr-0 size-10" />
                </Link>
              </Button>
              {!session && (
                <Button asChild size="xl" variant="ghost">
                  <Link href="/login">I already have an account</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-6 px-5 py-10 sm:flex-row sm:items-end sm:justify-between sm:px-10">
          <div>
            <Logo />
            <p className="mt-3 max-w-sm text-[13.5px] leading-relaxed text-ink-subtle">AI suggestions are not medical advice. Trainers approve every plan.</p>
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-subtle">© {new Date().getFullYear()} FITO</div>
        </div>
      </footer>
    </ThemeScope>
  );
}
