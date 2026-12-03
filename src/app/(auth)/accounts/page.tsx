import type { Metadata } from "next";
import { getDeviceAccounts } from "@/server/auth/page";
import { AuthCard } from "../auth-card";
import { AccountPicker } from "./account-picker";

export const metadata: Metadata = { title: "Accounts on this device" };

/** Shared devices: who is using FITO right now. */
export default async function AccountsPage() {
  const accounts = await getDeviceAccounts();
  return (
    <AuthCard
      title="Who's using FITO?"
      subtitle="Accounts signed in on this device. Each person's workouts, payments and messages stay in their own account."
    >
      <AccountPicker accounts={accounts.map((a) => ({ sessionId: a.sessionId, fullName: a.fullName, contact: a.contact, locked: a.locked, current: a.current }))} />
    </AuthCard>
  );
}
