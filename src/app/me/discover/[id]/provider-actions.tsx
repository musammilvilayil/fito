"use client";

import { MessageSquare, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";

type Service = { id: string; title: string; price: string };

export function ProviderActions({
  providerId,
  providerName,
  services,
  contact,
  hasOpenEnquiry,
  canReview,
  myReview,
}: {
  providerId: string;
  providerName: string;
  services: Service[];
  contact: { phone: string | null; email: string | null };
  hasOpenEnquiry: boolean;
  canReview: boolean;
  myReview: { rating: number; text: string | null } | null;
}) {
  const [dialog, setDialog] = useState<"enquiry" | "review" | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => setDialog("enquiry")}>
        <MessageSquare /> {hasOpenEnquiry ? "Send another enquiry" : "Send an enquiry"}
      </Button>
      {hasOpenEnquiry && (
        <Button asChild variant="secondary">
          <Link href="/me/discover/enquiries">View your enquiries</Link>
        </Button>
      )}
      {canReview && (
        <Button variant="ghost" onClick={() => setDialog("review")}>
          <Star /> {myReview ? "Edit your review" : "Write a review"}
        </Button>
      )}
      {dialog === "enquiry" && <EnquiryDialog providerId={providerId} providerName={providerName} services={services} contact={contact} onClose={() => setDialog(null)} />}
      {dialog === "review" && <ReviewDialog providerId={providerId} providerName={providerName} initial={myReview} onClose={() => setDialog(null)} />}
    </div>
  );
}

function EnquiryDialog({
  providerId,
  providerName,
  services,
  contact,
  onClose,
}: {
  providerId: string;
  providerName: string;
  services: Service[];
  contact: { phone: string | null; email: string | null };
  onClose: () => void;
}) {
  const router = useRouter();
  const [serviceId, setServiceId] = useState(services.length === 1 ? services[0]!.id : "");
  const [message, setMessage] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [sharePhone, setSharePhone] = useState(Boolean(contact.phone));
  const [shareEmail, setShareEmail] = useState(!contact.phone && Boolean(contact.email));
  const [healthNotes, setHealthNotes] = useState("");
  const [healthConsent, setHealthConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function send() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api(`/providers/${providerId}/enquiries`, {
        body: { serviceId: serviceId || null, message, preferredTime, sharePhone, shareEmail, healthNotes, healthConsent },
      });
      toast.success(`Sent to ${providerName}. You'll get a notification when they reply.`);
      onClose();
      router.push("/me/discover/enquiries");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Enquire with ${providerName}`}
      description="They see your name, your message and only the details you tick below."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void send()}>
            Send enquiry
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {services.length > 0 && (
          <Field label="Service" htmlFor="enq-service">
            <Select id="enq-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">General question</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} · {s.price}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Message" htmlFor="enq-message" required error={fieldErrors.message}>
          <Textarea id="enq-message" rows={4} maxLength={1000} placeholder="What would you like help with?" value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
        <Field label="When suits you (optional)" htmlFor="enq-time">
          <Input id="enq-time" maxLength={120} placeholder="e.g. weekday evenings after 6" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[13px] font-medium text-ink-muted">Share so they can contact you</legend>
          {contact.phone && <Checkbox checked={sharePhone} onChange={(e) => setSharePhone(e.target.checked)} label={`Phone: ${contact.phone}`} />}
          {contact.email && <Checkbox checked={shareEmail} onChange={(e) => setShareEmail(e.target.checked)} label={`Email: ${contact.email}`} />}
          {fieldErrors.sharePhone && <p className="text-[12px] text-danger">{fieldErrors.sharePhone}</p>}
        </fieldset>
        <Field label="Health notes (optional)" htmlFor="enq-health" hint="Injuries, conditions or medication that matter for this service. Only this provider sees them, only for this enquiry.">
          <Textarea id="enq-health" rows={2} maxLength={1000} value={healthNotes} onChange={(e) => setHealthNotes(e.target.value)} />
        </Field>
        {healthNotes.trim() && (
          <div className={cn("rounded-xl border px-3 py-2.5", fieldErrors.healthConsent ? "border-danger/40" : "border-line")}>
            <Checkbox checked={healthConsent} onChange={(e) => setHealthConsent(e.target.checked)} label={`I agree to share these health notes with ${providerName}`} />
            {fieldErrors.healthConsent && <p className="mt-1 text-[12px] text-danger">{fieldErrors.healthConsent}</p>}
          </div>
        )}
        <FormError message={error && !fieldErrors.message && !fieldErrors.healthConsent ? error : null} />
      </div>
    </Dialog>
  );
}

function ReviewDialog({ providerId, providerName, initial, onClose }: { providerId: string; providerName: string; initial: { rating: number; text: string | null } | null; onClose: () => void }) {
  const router = useRouter();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [text, setText] = useState(initial?.text ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!rating) {
      setError("Choose a rating");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/providers/${providerId}/review`, { body: { rating, text } });
      toast.success("Thanks for your review");
      onClose();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Review ${providerName}`}
      description="Shown with your first name and initial. Keep it about the service you received."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            Post review
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Rating" className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              onClick={() => setRating(n)}
              className="grid size-10 place-items-center rounded-full hover:bg-raised"
            >
              <Star className={cn("size-6", n <= rating ? "fill-current text-warning" : "text-line-strong")} />
            </button>
          ))}
        </div>
        <Field label="Your review (optional)" htmlFor="review-text">
          <Textarea id="review-text" rows={3} maxLength={800} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}
