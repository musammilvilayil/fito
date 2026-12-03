"use client";

import { Clock, LogOut, MoreHorizontal, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { api, ApiError, errorMessage } from "@/lib/api";

type Times = { checkIn: string; checkOut: string | null };

export function RowActions({
  id,
  name,
  canCheckOut,
  canDelete,
  times,
}: {
  id: string;
  name: string;
  canCheckOut: boolean;
  /** Owners and managers (attendance.override) can also correct times. */
  canDelete: boolean;
  /** Gym-local "HH:MM" times, for the correction form. */
  times: Times;
}) {
  const router = useRouter();
  const [correcting, setCorrecting] = useState(false);
  if (!canCheckOut && !canDelete) return null;
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast.success(msg);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <>
      <Menu
        trigger={
          <Button variant="ghost" size="icon" aria-label={`Actions for ${name}'s check-in`}>
            <MoreHorizontal />
          </Button>
        }
      >
        {canCheckOut && (
          <MenuItem onSelect={() => void act(() => api(`/attendance/${id}/check-out`, { method: "POST" }), `${name} checked out`)}>
            <LogOut /> Check out
          </MenuItem>
        )}
        {canDelete && (
          <MenuItem onSelect={() => setCorrecting(true)}>
            <Clock /> Correct times
          </MenuItem>
        )}
        {canDelete && (
          <MenuItem danger onSelect={() => void act(() => api(`/attendance/${id}`, { method: "DELETE" }), "Check-in removed")}>
            <Trash2 /> Remove (recorded by mistake)
          </MenuItem>
        )}
      </Menu>
      {correcting && <CorrectDialog id={id} name={name} times={times} onClose={() => setCorrecting(false)} />}
    </>
  );
}

function CorrectDialog({ id, name, times, onClose }: { id: string; name: string; times: Times; onClose: () => void }) {
  const router = useRouter();
  const [checkInTime, setIn] = useState(times.checkIn);
  const [checkOutTime, setOut] = useState(times.checkOut ?? "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function save() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api(`/attendance/${id}/correct`, {
        body: { checkInTime: checkInTime !== times.checkIn ? checkInTime : null, checkOutTime: checkOutTime && checkOutTime !== times.checkOut ? checkOutTime : null, reason },
      });
      toast.success("Visit corrected");
      onClose();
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
      title={`Correct ${name}'s visit`}
      description="For a forgotten check-out or a scan at the wrong time. The live crowd count uses the corrected times, and the change is logged with your reason."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            Save correction
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Checked in" htmlFor={`fix-in-${id}`} error={fieldErrors.checkInTime}>
            <Input id={`fix-in-${id}`} type="time" value={checkInTime} onChange={(e) => setIn(e.target.value)} />
          </Field>
          <Field label="Checked out" htmlFor={`fix-out-${id}`} error={fieldErrors.checkOutTime}>
            <Input id={`fix-out-${id}`} type="time" value={checkOutTime} onChange={(e) => setOut(e.target.value)} />
          </Field>
        </div>
        <Field label="Reason" htmlFor={`fix-reason-${id}`} error={fieldErrors.reason}>
          <Input id={`fix-reason-${id}`} maxLength={200} placeholder="e.g. Forgot to scan out, left around 8 pm" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <FormError message={error && Object.keys(fieldErrors).length === 0 ? error : null} />
      </div>
    </Dialog>
  );
}
