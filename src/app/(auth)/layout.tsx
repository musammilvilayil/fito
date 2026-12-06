import type { Viewport } from "next";
import { Activity, QrCode, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand";
import { AnimatedGrid } from "@/components/fx/grid-pattern";
import { SplitReveal, StaggerIn } from "@/components/fx/split-reveal";
import { ThemeScope } from "@/components/theme-scope";

/** Browser chrome matches the dark app. */
export const viewport: Viewport = { themeColor: "#050505" };

const POINTS = [
  { icon: QrCode, title: "QR check-in", body: "Members scan in, the floor knows who's here." },
  { icon: Activity, title: "Trainer-approved plans", body: "AI drafts, your trainer signs off." },
  { icon: ShieldCheck, title: "Verified accounts", body: "Email and phone confirmed with a one-time code." },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeScope theme="dark" className="relative grid lg:grid-cols-[minmax(0,1fr)_minmax(480px,0.9fr)]">
      {/* Editorial panel (desktop) */}
      <aside className="relative hidden overflow-hidden border-r border-line lg:flex lg:flex-col">
        <AnimatedGrid intensity={0.35} className="text-line [mask-image:radial-gradient(ellipse_at_30%_45%,black_15%,transparent_75%)]" />
        <div aria-hidden className="absolute -left-40 bottom-[-20%] size-[560px] rounded-full bg-lime/[0.07] blur-[120px]" />
        <div className="relative px-12 py-8">
          <Logo />
        </div>
        <div className="relative mt-auto px-12 pb-14">
          <div className="eyebrow">The fitness ecosystem</div>
          <SplitReveal className="mt-6 max-w-[14ch] font-display text-[clamp(48px,5.4vw,86px)] font-bold leading-[0.92] tracking-[-0.045em] [font-stretch:94%]">
            Train better. <span className="text-lime">Together.</span>
          </SplitReveal>
          <StaggerIn className="mt-10 grid max-w-xl gap-3" delay={0.5}>
            {POINTS.map(({ icon: Icon, title, body }) => (
              <div
                key={title}
                data-reveal
                className="flex items-center gap-4 rounded-2xl border border-line bg-surface/60 px-4 py-3.5 backdrop-blur-sm transition-colors hover:border-line-strong"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime-soft text-lime">
                  <Icon className="size-[18px]" />
                </span>
                <div className="text-[14px] leading-snug">
                  <div className="font-medium text-ink">{title}</div>
                  <div className="text-ink-muted">{body}</div>
                </div>
              </div>
            ))}
          </StaggerIn>
        </div>
      </aside>

      <div className="relative flex min-h-dvh flex-col overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute right-[-20%] top-[-10%] size-[420px] rounded-full bg-lime/[0.06] blur-[100px] lg:hidden" />
        <header className="relative px-5 py-5 sm:px-8 lg:invisible">
          <Logo />
        </header>
        <main className="relative flex flex-1 items-start justify-center px-4 pb-16 pt-4 sm:items-center sm:pt-0">
          <div className="w-full max-w-[440px] animate-rise">{children}</div>
        </main>
      </div>
    </ThemeScope>
  );
}
