import { cn } from "@/lib/cn";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-[18px]">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.5 5.5 0 0 1-2.39 3.62v3h3.86c2.26-2.08 3.58-5.15 3.58-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.86-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.28v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l3.99-3.1Z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.59 1.8l3.43-3.43A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.6l3.99 3.1C6.22 6.86 8.87 4.75 12 4.75Z" />
    </svg>
  );
}

/** "Continue with Google": a plain link to the server route that starts the Google round trip. */
export function GoogleButton({ intent = "login", next, label = "Continue with Google", className }: { intent?: "login" | "signup" | "register"; next?: string | null; label?: string; className?: string }) {
  const qs = new URLSearchParams({ intent, ...(next ? { next } : {}) });
  return (
    <a
      href={`/api/v1/auth/google/start?${qs}`}
      className={cn(
        "group relative flex h-12 w-full items-center justify-center gap-3 overflow-hidden rounded-full border border-line-strong bg-raised text-[14.5px] font-medium text-ink",
        "transition-[background-color,border-color,transform] duration-200 hover:border-ink-subtle hover:bg-overlay active:scale-[0.99]",
        "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-lime/20",
        className,
      )}
    >
      <GoogleMark />
      {label}
    </a>
  );
}

/** "or" between Google and the email/phone form. */
export function OrDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[12px] uppercase tracking-[0.14em] text-ink-subtle" role="separator">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
