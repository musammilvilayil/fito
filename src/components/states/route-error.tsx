"use client";

import { AlertTriangle, WifiOff } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Whether the browser is online (always true during server rendering). */
export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/** Error boundary content shared by every workspace. */
export function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const online = useOnline();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="surface rounded-[var(--radius-card)] border">
      {online ? (
        <EmptyState
          icon={AlertTriangle}
          title="This page couldn't load"
          description={
            <>
              Something went wrong on our side. Try again; if it keeps happening, share this code with support:{" "}
              <code className="text-ink">{error.digest ?? "n/a"}</code>
            </>
          }
          action={<Button onClick={reset}>Try again</Button>}
        />
      ) : (
        <EmptyState
          icon={WifiOff}
          title="You're offline"
          description="This page needs an internet connection. It will load once you're back online."
          action={<Button onClick={reset}>Try again</Button>}
        />
      )}
    </div>
  );
}

/** A slim notice while the device is offline; nothing is shown otherwise. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="relative z-40 flex items-center justify-center gap-2 bg-warning px-4 py-1.5 text-[12.5px] font-medium text-canvas">
      <WifiOff className="size-3.5" aria-hidden /> You&apos;re offline. Changes won&apos;t save until you reconnect.
    </div>
  );
}
