import { Skeleton } from "@/components/ui/states";

/** Member screens are a single mobile column. */
export default function Loading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <div className="space-y-2 px-1">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-7 w-44" />
      </div>
      <Skeleton className="h-56" />
      <Skeleton className="h-24" />
      <Skeleton className="h-40" />
    </div>
  );
}
