import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand";
import { AnimatedGrid } from "@/components/fx/grid-pattern";
import { ThemeScope } from "@/components/theme-scope";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { batchHoursOf } from "@/shared/batches";
import { onboardingDefaults } from "@/server/modules/onboarding/service";
import { SetupWizard } from "./setup-wizard";

export const metadata: Metadata = { title: "Set up your profile" };
export const viewport: Viewport = { themeColor: "#050505" };

export default async function SetupPage() {
  const ctx = await requireMemberContext();
  const d = await inGym(ctx, (tx) => onboardingDefaults(tx, ctx));
  if (d.done) redirect("/me");

  return (
    <ThemeScope theme="dark" className="relative overflow-hidden">
      <AnimatedGrid intensity={0.25} className="text-line [mask-image:radial-gradient(ellipse_at_50%_0%,black_10%,transparent_65%)]" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[-12%] size-[520px] -translate-x-1/2 rounded-full bg-lime/[0.07] blur-[120px]" />
      <header className="relative mx-auto flex h-16 max-w-xl items-center gap-3 px-5">
        <Logo href="/setup" size="sm" />
        <span className="min-w-0 flex-1 truncate border-l border-line pl-3 text-[13px] text-ink-muted">{ctx.gym.name}</span>
      </header>
      <main className="relative mx-auto max-w-xl px-5 pb-16 pt-4">
        <SetupWizard
          firstName={d.firstName}
          batchHours={batchHoursOf(ctx.gym.settings)}
          initial={{
            gender: d.gender ?? "",
            dateOfBirth: d.dateOfBirth ?? "",
            heightCm: d.heightCm ? String(d.heightCm) : "",
            weightKg: "",
            targetWeightKg: d.targetWeightKg ? String(d.targetWeightKg) : "",
            fitnessGoal: d.fitness.fitnessGoal ?? "",
            experienceLevel: d.fitness.experienceLevel ?? "",
            trainingDaysPerWeek: d.fitness.trainingDaysPerWeek ?? 3,
            sessionMinutes: d.fitness.sessionMinutes ?? 60,
            batch: d.batch,
            limitationTags: d.fitness.limitationTags,
            limitations: d.fitness.limitations ?? "",
          }}
        />
      </main>
    </ThemeScope>
  );
}
