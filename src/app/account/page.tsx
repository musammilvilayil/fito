import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatPhone } from "@/shared/phone";
import { hasSwitchPin } from "@/server/auth/device-accounts";
import { currentTheme, getSession, homePathFor } from "@/server/auth/page";
import { ThemeScope } from "@/components/theme-scope";
import { listSessions } from "@/server/auth/session";
import { verificationStatus } from "@/server/modules/auth/verification";
import { ChangePasswordForm } from "./change-password-form";
import { VerifyContacts } from "./verify-contacts";
import { DeviceSecurity } from "./device-security";
import { NotificationSettings } from "./notification-settings";
import { withScope } from "@/server/db/scope";
import { getNotificationPrefs } from "@/server/modules/notifications/service";

export const metadata: Metadata = { title: "Account & security" };

export default async function AccountPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const home = await homePathFor();
  const [locked, devices, prefs, verification] = await Promise.all([
    hasSwitchPin(session),
    listSessions(session),
    withScope({ userId: session.user.id }, (tx) =>
      getNotificationPrefs(tx, session.user.id),
    ),
    verificationStatus(session.user.id),
  ]);
  return (
    <ThemeScope theme={await currentTheme()}>
      <div className="mx-auto max-w-xl px-4 py-6 sm:py-10">
        <div className="mb-8 flex items-center justify-between">
          <Logo href={home} size="sm" />
          <Link
            href={home}
            className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="size-4" /> Back
          </Link>
        </div>
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">
          Your account
        </h1>
        <Card className="mb-6">
          <CardHeader title="Profile" />
          <CardBody className="space-y-3 text-sm">
            <Row label="Name" value={session.user.fullName} />
            <Row
              label="Phone"
              value={session.user.phone ? formatPhone(session.user.phone) : "—"}
            />
            <Row label="Email" value={session.user.email ?? "—"} />
            <p className="pt-2 text-[12.5px] text-ink-subtle">
              To change these details, ask your gym owner or front desk.
            </p>
          </CardBody>
        </Card>
        <VerifyContacts initial={verification} phoneLabel={session.user.phone ? formatPhone(session.user.phone) : null} />
        <NotificationSettings initial={prefs} />
        <DeviceSecurity
          locked={locked}
          devices={devices.map((d) => ({
            ...d,
            createdAt: d.createdAt.toISOString(),
            lastSeenAt: d.lastSeenAt.toISOString(),
          }))}
        />
        <ChangePasswordForm />
      </div>
    </ThemeScope>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line pb-3 last:border-0">
      <span className="text-ink-muted">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
