import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GoogleButton, OrDivider } from "@/components/fx/google-button";
import { GOOGLE_SIGNUP_COOKIE, googleEnabled, pendingGoogleSignup } from "@/server/modules/auth/google";
import { smsAvailable } from "@/server/modules/auth/verification";
import { getSession, homePathFor } from "@/server/auth/page";
import { AuthCard } from "../auth-card";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Set up your gym" };

export default async function RegisterPage() {
  if (await getSession()) redirect(await homePathFor());
  const pending = await pendingGoogleSignup((await cookies()).get(GOOGLE_SIGNUP_COOKIE)?.value);
  const needsCode = Boolean(process.env.SIGNUP_ACCESS_CODE);
  return (
    <AuthCard
      title="Set up FITO for your gym"
      subtitle="Create your owner account. You can invite trainers and front-desk staff afterwards."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-lime hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <RegisterForm
        smsEnabled={smsAvailable()}
        needsCode={needsCode}
        google={pending}
        intro={
          pending ? (
            <p className="mb-5 rounded-xl border border-lime/30 bg-lime-soft px-3.5 py-2.5 text-[13px] text-ink">
              Signed in with Google as <span className="font-medium">{pending.email}</span>. Add your mobile number to finish.
            </p>
          ) : (
            googleEnabled() && (
              <>
                <GoogleButton intent="register" label="Sign up with Google" />
                <OrDivider />
              </>
            )
          )
        }
      />
    </AuthCard>
  );
}
