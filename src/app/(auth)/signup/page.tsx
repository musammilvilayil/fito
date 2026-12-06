import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GoogleButton, OrDivider } from "@/components/fx/google-button";
import { GOOGLE_SIGNUP_COOKIE, googleEnabled, pendingGoogleSignup } from "@/server/modules/auth/google";
import { smsAvailable } from "@/server/modules/auth/verification";
import { getSession, homePathFor } from "@/server/auth/page";
import { AuthCard } from "../auth-card";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const add = (await searchParams).add === "1";
  if ((await getSession()) && !add) redirect(await homePathFor());
  const pending = await pendingGoogleSignup((await cookies()).get(GOOGLE_SIGNUP_COOKIE)?.value);
  return (
    <AuthCard
      title="Join your gym on FITO"
      subtitle="Create your account, then find your gym. Your gym's front desk sets up your membership."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-lime hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm
        smsEnabled={smsAvailable()}
        add={add}
        google={pending}
        intro={
          pending ? (
            <p className="mb-5 rounded-xl border border-lime/30 bg-lime-soft px-3.5 py-2.5 text-[13px] text-ink">
              Signed in with Google as <span className="font-medium">{pending.email}</span>. Add your mobile number to finish.
            </p>
          ) : (
            googleEnabled() && (
              <>
                <GoogleButton intent="signup" label="Sign up with Google" />
                <OrDivider />
              </>
            )
          )
        }
      />
    </AuthCard>
  );
}
