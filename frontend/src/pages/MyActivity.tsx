import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BedDouble, ClipboardList, Siren } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { BottomNav } from "@/components/BottomNav";
import { PageHeader, StatusPill } from "@/components/care";
import { api, errorMessage } from "@/lib/api";
import { useLiveEvent } from "@/lib/realtime";
import { formatDateTime } from "@/lib/format";
import type { Activity } from "@/types/api";

/** Every bed booking and emergency request, newest first. */
const MyActivity: React.FC = () => {
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState("");

  const load = () =>
    api
      .activity()
      .then(setData)
      .catch((err) => setError(errorMessage(err)));

  useEffect(() => {
    void load();
  }, []);
  useLiveEvent("booking.updated", () => void load());
  useLiveEvent("emergency.updated", () => void load());

  return (
    <div className="whole-container pb-28!">
      <PageHeader title="My bookings & requests" />
      <div className="mt-5 flex flex-col gap-3">
        {!data && !error && (
          <div className="py-10 flex justify-center">
            <Spinner className="size-10 text-brand" />
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
        {data?.items.length === 0 && (
          <div className="py-12 text-center text-muted-foreground">
            <ClipboardList className="mx-auto mb-2" />
            <p className="text-sm">No bookings yet. Find a hospital with free beds to book one.</p>
            <Link to="/hospital" className="mt-3 inline-block text-brand font-semibold text-sm">Find hospitals →</Link>
          </div>
        )}
        {data?.items.map((item) =>
          item.kind === "booking" ? (
            <Link key={item.id} to={`/bookings/${item.id}`} className="rounded-2xl bg-card border border-border p-4 flex gap-3 text-foreground!">
              <span className="w-10 h-10 shrink-0 rounded-xl bg-brand-soft text-brand flex items-center justify-center"><BedDouble size={18} /></span>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between gap-2">
                  <p className="font-semibold leading-tight truncate">{item.booking.hospital.name}</p>
                  <StatusPill status={item.status} />
                </div>
                <p className="text-sm text-muted-foreground">{item.booking.bedCategoryLabel} · {item.booking.reference}</p>
                <p className="text-xs text-muted-foreground mt-1">{formatDateTime(item.at)}</p>
              </div>
            </Link>
          ) : (
            <Link key={item.id} to={`/emergency/${item.id}`} className="rounded-2xl bg-card border border-border p-4 flex gap-3 text-foreground!">
              <span className="w-10 h-10 shrink-0 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 flex items-center justify-center"><Siren size={18} /></span>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between gap-2">
                  <p className="font-semibold leading-tight truncate">{item.emergency.conditionLabel}</p>
                  <StatusPill status={item.status} />
                </div>
                <p className="text-sm text-muted-foreground truncate">{item.emergency.hospital?.name ?? "Emergency request"} · {item.emergency.reference}</p>
                <p className="text-xs text-muted-foreground mt-1">{formatDateTime(item.at)}</p>
              </div>
            </Link>
          ),
        )}
      </div>
      <BottomNav />
    </div>
  );
};

export default MyActivity;
