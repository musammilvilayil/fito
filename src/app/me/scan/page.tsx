import type { Metadata } from "next";
import { MemberScanner } from "./member-scanner";

export const metadata: Metadata = { title: "Scan gym QR" };

export default function MemberScanPage() {
  return (
    <div className="space-y-4">
      <div className="px-1">
        <div className="eyebrow mb-3">Check in</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Scan the gym QR</h1>
        <p className="text-sm text-ink-muted">Entrance code to check in, exit code to check out.</p>
      </div>
      <MemberScanner />
    </div>
  );
}
