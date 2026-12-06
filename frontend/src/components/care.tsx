import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, BedDouble, FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BedAvailability, LiveBeds } from "@/types/api";

export function PageHeader({ title, subtitle, back = true, right }: { title: string; subtitle?: string; back?: boolean; right?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="flex items-start gap-3">
      {back && (
        <button
          type="button"
          aria-label="Back"
          onClick={() => navigate(-1)}
          className="w-10 h-10 shrink-0 rounded-full bg-muted flex items-center justify-center cursor-pointer"
        >
          <ArrowLeft size={18} />
        </button>
      )}
      <div className="flex-1 min-w-0">
        <h1 className="text-xl font-semibold leading-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function DemoBadge() {
  return (
    <span
      title="Bed numbers for this hospital are sample data for testing"
      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
    >
      <FlaskConical size={12} /> Demo data
    </span>
  );
}

/** "12 beds free" chip for hospital lists. */
export function BedsBadge({ beds }: { beds: LiveBeds }) {
  const free = beds.totals.available;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full",
        free > 0
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
          : "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300",
      )}
    >
      <BedDouble size={12} /> {free > 0 ? `${free} bed${free === 1 ? "" : "s"} free` : "No free beds"}
    </span>
  );
}

/** Per-category availability with a fill bar. */
export function BedTable({ availability, highlight }: { availability: BedAvailability; highlight?: string | null }) {
  if (!availability.categories.length) {
    return <p className="text-sm text-muted-foreground">No bed information yet.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {availability.categories.map((c) => {
        const usedPct = c.total ? Math.round(((c.occupied + c.reserved) / c.total) * 100) : 100;
        return (
          <div key={c.category} className={cn("rounded-xl", highlight === c.category && "ring-2 ring-brand p-2 -m-2")}>
            <div className="flex justify-between text-sm">
              <span className="font-medium">{c.label}</span>
              <span className={cn("font-semibold", c.available > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600")}>
                {c.available} free <span className="text-muted-foreground font-normal">/ {c.total}</span>
              </span>
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-muted overflow-hidden">
              <div
                className={cn("h-full rounded-full", usedPct >= 95 ? "bg-red-500" : usedPct >= 80 ? "bg-amber-500" : "bg-emerald-500")}
                style={{ width: `${usedPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  confirmed: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  admitted: "bg-brand-soft text-brand",
  completed: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground",
  rejected: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300",
  expired: "bg-muted text-muted-foreground",
  searching: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  assigned: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  accepted: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  en_route: "bg-brand-soft text-brand",
  arrived: "bg-brand-soft text-brand",
  no_hospital: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300",
  closed: "bg-muted text-muted-foreground",
};

const STATUS_LABELS: Record<string, string> = {
  confirmed: "Confirmed",
  admitted: "Admitted",
  completed: "Completed",
  cancelled: "Cancelled",
  rejected: "Declined",
  expired: "Expired",
  searching: "Searching",
  assigned: "Waiting for hospital",
  accepted: "Accepted",
  en_route: "Ambulance on the way",
  arrived: "Arrived",
  no_hospital: "No bed found",
  closed: "Closed",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={cn("inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap", STATUS_STYLES[status] ?? "bg-muted")}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}
