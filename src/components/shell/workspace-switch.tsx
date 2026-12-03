"use client";

import { Briefcase, Dumbbell, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { api, errorMessage } from "@/lib/api";

export type Workspaces = { business: boolean; platform: boolean; gym?: boolean };
type Target = "gym" | "partner" | "platform";
const PATHS: Record<Target, string> = { gym: "/go", partner: "/partner", platform: "/platform" };

export function useWorkspaceSwitch() {
  const router = useRouter();
  return async function open(target: Target) {
    try {
      await api("/auth/workspace", { body: { workspace: target } });
      router.push(PATHS[target]);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
}

/**
 * Menu entries for the other workspaces this person can open: their gym, their
 * business partner profile and (for FITO staff) the platform console.
 */
export function WorkspaceMenuItems({ current, workspaces }: { current: Target; workspaces: Workspaces }) {
  const router = useRouter();
  const open = useWorkspaceSwitch();
  const items: { key: Target; label: string; icon: typeof Dumbbell; onSelect: () => void }[] = [];
  if (current !== "gym" && workspaces.gym) items.push({ key: "gym", label: "Gym app", icon: Dumbbell, onSelect: () => void open("gym") });
  if (current !== "partner") {
    items.push(
      workspaces.business
        ? { key: "partner", label: "Business workspace", icon: Briefcase, onSelect: () => void open("partner") }
        : { key: "partner", label: "List your business", icon: Briefcase, onSelect: () => router.push("/partner") },
    );
  }
  if (current !== "platform" && workspaces.platform) items.push({ key: "platform", label: "Platform console", icon: ShieldCheck, onSelect: () => void open("platform") });
  if (items.length === 0) return null;
  return (
    <>
      <MenuSeparator />
      <MenuLabel>Workspaces</MenuLabel>
      {items.map((i) => (
        <MenuItem key={i.key} onSelect={i.onSelect}>
          <i.icon /> {i.label}
        </MenuItem>
      ))}
    </>
  );
}
