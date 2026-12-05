import type { Metadata } from "next";
import { AssistantChat } from "@/components/assistant/chat";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { assistantAvailability, listThreads } from "@/server/modules/assistant/service";

export const metadata: Metadata = { title: "Ask FITO" };

export default async function MemberAssistantPage() {
  const ctx = await requireMemberContext();
  const threads = await inGym(ctx, (tx) => listThreads(tx, ctx));
  const availability = assistantAvailability(ctx);
  return (
    <>
      <div className="eyebrow mb-3">Assistant</div>
      <h1 className="mb-1 font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Ask FITO</h1>
      <p className="mb-5 text-sm text-ink-muted">Your fitness assistant for workouts, your membership and the gym.</p>
      <AssistantChat
        variant="member"
        initial={{ ...availability, threads: threads.map((t) => ({ id: t.id, title: t.title, updatedAt: t.updatedAt.toISOString() })) }}
      />
    </>
  );
}
