import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDeviceAccounts, getSession, homePathFor } from "@/server/auth/page";
import { safeNext } from "@/shared/safe-next";
import { AuthCard } from "../auth-card";
import { GoogleButton, OrDivider } from "@/components/fx/google-button";
import { FormError } from "@/components/ui/form";
import { googleEnabled } from "@/server/modules/auth/google";
import { demoLogins } from "@/server/modules/demo/service";
import { DemoLogins } from "./demo-logins";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const add = params.add === "1";
  const session = await getSession();
  if (session && !add) redirect(next ?? (await homePathFor()));
  const saved = session ? [] : await getDeviceAccounts();
  const demo = await demoLogins();
  const error = typeof params.error === "string" ? params.error.slice(0, 200) : null;
  const google = googleEnabled();
  return (
    <>
      <AuthCard
        title={add ? "Add an account" : "Welcome back"}
        subtitle={
          add
            ? "Sign in with another person's account. You can switch between accounts on this device from the account menu."
            : next?.startsWith("/s/")
              ? "Sign in to check in at your gym."
              : "Sign in with your mobile number or email."
        }
        footer={
          <div className="space-y-1.5">
            {saved.length > 0 && (
              <div>
                <Link
                  href="/accounts"
                  className="font-medium text-lime hover:underline"
                >
                  Choose an account already on this device
                </Link>
              </div>
            )}
            {add && (
              <div>
                <Link
                  href="/accounts"
                  className="text-ink-muted hover:text-ink"
                >
                  Back to accounts
                </Link>
              </div>
            )}
            <div>
              New to FITO?{" "}
              <Link
                href="/signup"
                className="font-medium text-lime hover:underline"
              >
                Create a member account
              </Link>
            </div>
            <div>
              Running a gym?{" "}
              <Link
                href="/register"
                className="font-medium text-lime hover:underline"
              >
                Set up FITO for your gym
              </Link>
            </div>
          </div>
        }
      >
        {error && (
          <div className="mb-5">
            <FormError message={error} />
          </div>
        )}
        {google && (
          <>
            <GoogleButton intent="login" next={next} />
            <OrDivider label="or with your password" />
          </>
        )}
        <LoginForm next={next} add={add} />
      </AuthCard>
      {demo && (
        <DemoLogins gymName={demo.gymName} logins={demo.logins} add={add} />
      )}
    </>
  );
}
