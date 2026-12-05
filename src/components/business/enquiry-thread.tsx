"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";

export type ThreadMessage = { from: "member" | "partner"; text: string; at: string };

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The conversation under an enquiry, from either side, with a reply box when it's still open. */
export function EnquiryThread({
  viewer,
  opening,
  thread,
  replyPath,
  canReply,
  closedReason,
}: {
  viewer: "member" | "partner";
  opening: { name: string; text: string; at: string };
  thread: ThreadMessage[];
  replyPath: string;
  canReply: boolean;
  closedReason?: string | null;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  async function send() {
    if (!text.trim()) return;
    setSending(true);
    try {
      await api(replyPath, { body: { text } });
      setText("");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  const messages = [{ from: "member" as const, text: opening.text, at: opening.at }, ...thread];
  return (
    <div className="space-y-3">
      <ol className="space-y-2" aria-label="Messages">
        {messages.map((m, i) => {
          const mine = m.from === viewer;
          return (
            <li key={i} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[85%] rounded-2xl px-3.5 py-2 text-sm", mine ? "bg-lime-soft text-ink" : "border border-line bg-panel")}>
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                <p className="mt-1 text-[11px] text-ink-subtle">
                  {m.from === "member" ? (viewer === "member" ? "You" : opening.name) : viewer === "partner" ? "You" : "Provider"} · {time(m.at)}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {canReply ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Textarea aria-label="Reply" rows={2} maxLength={1000} className="min-h-[44px]" placeholder="Write a reply" value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" loading={sending} disabled={!text.trim()}>
            Send
          </Button>
        </form>
      ) : closedReason ? (
        <p className="text-[12.5px] text-ink-subtle">{closedReason}</p>
      ) : null}
    </div>
  );
}
