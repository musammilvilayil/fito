"use client";

/** Last-resort error page (the root layout itself failed), so it can't rely on app styles. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#050505", color: "#f5f7f4", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 380, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>FITO couldn&apos;t load</h1>
          <p style={{ color: "#a3aaa3", fontSize: 14, lineHeight: 1.5, margin: "0 0 20px" }}>
            Please try again. If it keeps happening, share this code with support: {error.digest ?? "n/a"}
          </p>
          <button onClick={reset} style={{ background: "#b8f34a", color: "#0b0f0c", border: 0, borderRadius: 999, padding: "10px 20px", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
