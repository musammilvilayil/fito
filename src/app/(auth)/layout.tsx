import type { Viewport } from "next";
import { Logo } from "@/components/brand";
import { ThemeScope } from "@/components/theme-scope";

/** Browser chrome matches the dark app. */
export const viewport: Viewport = { themeColor: "#050505" };

const POINTS = ["Memberships, payments and receipts", "QR check-in and live gym crowd", "Workouts your trainer approves", "Food log, partners and progress"];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeScope theme="dark" className="relative grid lg:grid-cols-[minmax(0,1fr)_minmax(460px,0.9fr)]">
      {/* Editorial panel (desktop) */}
      <aside className="relative hidden overflow-hidden border-r border-line lg:flex lg:flex-col">
        <div aria-hidden className="grid-lines absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_30%_40%,black_10%,transparent_75%)]" />
        <div className="relative px-12 py-8">
          <Logo />
        </div>
        <div className="relative mt-auto px-12 pb-14">
          <div className="eyebrow">The fitness ecosystem</div>
          <p className="mt-6 max-w-[14ch] font-display text-[clamp(48px,5.4vw,84px)] font-bold leading-[0.92] tracking-[-0.045em] [font-stretch:94%]">
            Train better. <span className="text-lime">Together.</span>
          </p>
          <ul className="mt-10 max-w-md border-t border-line">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-3 border-b border-line py-3.5 text-[14.5px] text-ink-muted">
                <span className="size-1.5 rounded-full bg-lime" aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="px-5 py-5 sm:px-8 lg:invisible">
          <Logo />
        </header>
        <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-4 sm:items-center sm:pt-0">
          <div className="w-full max-w-[420px] animate-rise">{children}</div>
        </main>
      </div>
    </ThemeScope>
  );
}
