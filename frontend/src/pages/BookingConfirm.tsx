import React, { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { CalendarDays, CheckCircle2, Clock, Navigation, Phone } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { BottomNav } from "@/components/BottomNav";
import { DemoBadge, PageHeader, StatusPill } from "@/components/care";
import { api, errorMessage } from "@/lib/api";
import { useLiveEvent } from "@/lib/realtime";
import { formatDate, formatDateTime } from "@/lib/format";
import { telHref } from "@/lib/utils";
import type { Booking } from "@/types/api";

/** Booking confirmation and live status: reference, hospital, bed held until, cancel. */
const BookingConfirm: React.FC = () => {
  const { id = "" } = useParams();
  const justBooked = Boolean((useLocation().state as { justBooked?: boolean } | null)?.justBooked);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const load = () =>
    api
      .booking(id)
      .then((r) => setBooking(r.booking))
      .catch((err) => setError(errorMessage(err)));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Hospital admits / declines, or the hold expires
  useLiveEvent("booking.updated", (b) => {
    if (b.id === id) void load();
  });

  if (!booking) {
    return (
      <div className="whole-container">
        <PageHeader title="Booking" />
        <div className="mt-16 flex justify-center">{error ? <p className="form-error">{error}</p> : <Spinner className="size-12 text-brand" />}</div>
      </div>
    );
  }

  const cancel = async () => {
    if (!window.confirm("Cancel this booking? The bed will be released for others.")) return;
    setCancelling(true);
    setError("");
    try {
      setBooking((await api.cancelBooking(id)).booking);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  const h = booking.hospital;
  const active = booking.status === "confirmed";

  return (
    <div className="whole-container pb-28!">
      <PageHeader title="Bed booking" right={<StatusPill status={booking.status} />} />

      {justBooked && active && (
        <div className="mt-5 rounded-2xl p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/50 flex gap-3">
          <CheckCircle2 className="text-emerald-600 shrink-0" />
          <div>
            <p className="font-semibold">Your bed is booked</p>
            <p className="text-sm text-muted-foreground">The hospital has been told. Show this reference at the front desk.</p>
          </div>
        </div>
      )}

      <div className="mt-5 rounded-2xl bg-linear-to-br from-brand to-brand-strong text-white p-5 text-center">
        <p className="text-sm text-white/80">Booking reference</p>
        <p className="text-3xl font-bold tracking-widest mt-1">{booking.reference}</p>
        <p className="text-sm mt-2">{booking.bedCategoryLabel}</p>
      </div>

      <div className="mt-4 rounded-2xl bg-card border border-border p-4 flex flex-col gap-3">
        <div>
          <p className="font-semibold">{h.name}</p>
          {h.address && <p className="text-sm text-muted-foreground">{h.address}</p>}
          {h.isDemo && <div className="mt-2"><DemoBadge /></div>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {h.phone ? (
            <a href={telHref(h.phone)} className="h-10 rounded-xl bg-brand text-white! text-sm font-semibold flex items-center justify-center gap-1.5">
              <Phone size={15} /> Call
            </a>
          ) : (
            <span className="h-10 rounded-xl bg-muted text-muted-foreground text-xs flex items-center justify-center">Phone not listed</span>
          )}
          <a href={h.directionsUrl} target="_blank" rel="noreferrer" className="h-10 rounded-xl bg-brand-soft text-brand! text-sm font-semibold flex items-center justify-center gap-1.5">
            <Navigation size={15} /> Directions
          </a>
        </div>
        <div className="text-sm flex flex-col gap-2 pt-1">
          <p className="flex items-center gap-2"><CalendarDays size={16} className="text-brand" /> Admission: {formatDate(booking.admissionDate)}</p>
          {active && (
            <p className="flex items-center gap-2"><Clock size={16} className="text-brand" /> Bed held until {formatDateTime(booking.expiresAt)}</p>
          )}
          <p className="text-muted-foreground">Reason: {booking.reason}</p>
          {booking.staffNote && <p className="text-muted-foreground">Note from hospital: {booking.staffNote}</p>}
        </div>
      </div>

      {booking.history && booking.history.length > 0 && (
        <div className="mt-4 rounded-2xl bg-card border border-border p-4">
          <p className="font-semibold mb-2 text-sm">Updates</p>
          <ol className="flex flex-col gap-2">
            {booking.history.map((step, i) => (
              <li key={i} className="flex items-center justify-between gap-2 text-sm">
                <StatusPill status={step.to} />
                <span className="text-xs text-muted-foreground">{formatDateTime(step.at)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {error && <p className="form-error mt-4">{error}</p>}

      {active && (
        <button
          type="button"
          onClick={cancel}
          disabled={cancelling}
          className="mt-5 w-full h-11 rounded-xl border border-red-200 dark:border-red-900 text-red-600 font-semibold cursor-pointer disabled:opacity-50"
        >
          {cancelling ? "Cancelling..." : "Cancel booking"}
        </button>
      )}

      <BottomNav />
    </div>
  );
};

export default BookingConfirm;
