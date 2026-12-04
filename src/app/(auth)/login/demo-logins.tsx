"use client";

import { ArrowUpRight, Copy, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

type Login = { role: string; email: string; password: string; lands: string };

/** One-tap demo logins, shown only on demo sites (SHOW_DEMO_LOGINS). */
export function DemoLogins({ gymName, logins, add = false }: { gymName: string; logins: Login[]; add?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function signIn(l: Login) {
    setBusy(l.email);
    try {
      await api(add ? "/auth/login?add=1" : "/auth/login", { body: { identifier: l.email, password: l.password } });
      router.replace("/go");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text instead.");
    }
  }

  return (
    <section id="demo" aria-labelledby="demo-title" className="surface mt-5 scroll-mt-6 rounded-[var(--radius-card)] border p-5 sm:p-6">
      <div className="eyebrow">Demo</div>
      <h2 id="demo-title" className="mt-3 text-[20px] font-bold tracking-[-0.025em]">
        Try {gymName}
      </h2>
      <p className="mt-1 text-[13.5px] leading-relaxed text-ink-muted">
        Sample gym with 100 made-up members. Tap a role to sign in, or type the details above. Password for every demo login:{" "}
        <button type="button" onClick={() => void copy(logins[0]!.password)} className="inline-flex items-center gap-1 rounded-md bg-raised px-1.5 py-0.5 font-mono text-[12.5px] text-ink hover:bg-overlay">
          {logins[0]!.password} <Copy className="size-3" aria-hidden />
          <span className="sr-only">Copy password</span>
        </button>
      </p>
      <ul className="mt-4 border-t border-line">
        {logins.map((l) => (
          <li key={l.email} className="flex items-center gap-2 border-b border-line">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void signIn(l)}
              aria-label={`Use the demo ${l.role.toLowerCase()} account`}
              className="group flex min-w-0 flex-1 items-center gap-3 py-3 text-left disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-semibold">{l.role}</span>
                <span className="block truncate text-[12.5px] text-ink-subtle">{l.lands}</span>
                <span className="mt-0.5 block truncate font-mono text-[11.5px] text-ink-muted sm:hidden">{l.email}</span>
              </span>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-lime text-lime-ink transition-transform duration-300 group-hover:rotate-45" aria-hidden>
                {busy === l.email ? <Loader2 className="size-4 animate-spin" /> : <ArrowUpRight className="size-4" />}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void copy(l.email)}
              className="hidden shrink-0 items-center gap-1 rounded-md px-1.5 py-1 font-mono text-[11.5px] text-ink-subtle hover:bg-hover hover:text-ink sm:inline-flex"
              aria-label={`Copy ${l.email}`}
            >
              {l.email}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
