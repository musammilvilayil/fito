import type { Viewport } from "next";
import { Logo } from "@/components/brand";
import { ThemeScope } from "@/components/theme-scope";

/** Browser chrome matches the dark app. */
export const viewport: Viewport = { themeColor: "#090b0a" };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeScope theme="dark" className="relative flex flex-col">
      <header className="relative px-5 py-5 sm:px-8">
        <Logo />
      </header>
      <main className="relative flex flex-1 items-start justify-center px-4 pb-16 pt-4 sm:items-center sm:pt-0">
        <div className="w-full max-w-[420px] animate-rise">{children}</div>
      </main>
    </ThemeScope>
  );
}
