import { Compass } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { ThemeScope } from "@/components/theme-scope";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";

export default function NotFound() {
  return (
    <ThemeScope theme="dark" className="flex flex-col">
      <header className="px-5 py-5 sm:px-8">
        <Logo />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-10 sm:items-center sm:pt-0">
        <div className="surface w-full max-w-md rounded-[var(--radius-card)] border">
          <EmptyState
            icon={Compass}
            title="Page not found"
            description="This link may be old, or the page was moved."
            action={
              <Button asChild>
                <Link href="/go">Go to FITO</Link>
              </Button>
            }
          />
        </div>
      </main>
    </ThemeScope>
  );
}
