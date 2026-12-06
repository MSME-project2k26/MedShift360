import React, { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BedDouble, CalendarDays, Info } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { BottomNav } from "@/components/BottomNav";
import { DemoBadge, PageHeader } from "@/components/care";
import { api, errorMessage } from "@/lib/api";
import { useLiveEvent } from "@/lib/realtime";
import { cn } from "@/lib/utils";
import type { BedCategory, HospitalDetailResult } from "@/types/api";

/** "YYYY-MM-DD" for today + n days in the phone's time zone */
function dateFromToday(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const DAY_OPTIONS = [0, 1, 2, 3].map((n) => ({
  value: dateFromToday(n),
  label: n === 0 ? "Today" : n === 1 ? "Tomorrow" : new Date(Date.now() + n * 86400000).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" }),
}));

const BookBed: React.FC = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<HospitalDetailResult | null>(null);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState<BedCategory | null>(null);
  const [admissionDate, setAdmissionDate] = useState(DAY_OPTIONS[0].value);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [shareRecords, setShareRecords] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.hospital(id).then(setData).catch((err) => setLoadError(errorMessage(err)));
  }, [id]);

  useLiveEvent("beds.updated", ({ externalId, beds }) => {
    if (externalId === id) setData((current) => (current ? { ...current, hospital: { ...current.hospital, liveBeds: beds } } : current));
  });

  const beds = data?.hospital.liveBeds;
  const chosen = useMemo(() => beds?.categories.find((c) => c.category === category), [beds, category]);

  if (!data) {
    return (
      <div className="whole-container">
        <PageHeader title="Book a bed" />
        <div className="mt-16 flex justify-center">{loadError ? <p className="form-error">{loadError}</p> : <Spinner className="size-12 text-brand" />}</div>
      </div>
    );
  }

  const h = data.hospital;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!category) return setError("Please choose a bed type.");
    if (reason.trim().length < 3) return setError("Please tell the hospital why you need the bed.");
    setSaving(true);
    setError("");
    try {
      const { booking } = await api.createBooking({
        hospitalId: h.id,
        bedCategory: category,
        reason: reason.trim(),
        admissionDate,
        notes: notes.trim() || undefined,
        shareRecords,
      });
      navigate(`/bookings/${booking.id}`, { replace: true, state: { justBooked: true } });
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <div className="whole-container pb-28!">
      <PageHeader title="Book a bed" subtitle={h.name} />

      {!beds?.acceptsBookings ? (
        <p className="mt-6 text-sm rounded-xl bg-muted p-4">
          This hospital does not take bed bookings through MedShift360. Please call the hospital directly.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-5 flex flex-col gap-5">
          {beds.isDemo && <DemoBadge />}

          <div>
            <p className="text-sm font-medium mb-2 flex items-center gap-2"><BedDouble size={16} className="text-brand" /> Bed type</p>
            <div className="grid grid-cols-2 gap-2">
              {beds.categories.map((c) => (
                <button
                  key={c.category}
                  type="button"
                  disabled={c.available === 0}
                  onClick={() => setCategory(c.category)}
                  className={cn(
                    "rounded-xl border p-3 text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                    category === c.category ? "border-brand bg-brand-soft" : "border-border bg-card",
                  )}
                >
                  <p className="text-sm font-semibold leading-tight">{c.label}</p>
                  <p className={cn("text-xs mt-1", c.available > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600")}>
                    {c.available > 0 ? `${c.available} free` : "Full"}
                  </p>
                </button>
              ))}
            </div>
            {category && chosen?.available === 0 && (
              <p className="form-error mt-2">That bed type just became full. Please choose another.</p>
            )}
          </div>

          <div>
            <p className="text-sm font-medium mb-2 flex items-center gap-2"><CalendarDays size={16} className="text-brand" /> Admission day</p>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-muted">
              {DAY_OPTIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setAdmissionDate(d.value)}
                  className={cn(
                    "h-9 rounded-lg text-xs font-medium cursor-pointer",
                    admissionDate === d.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Reason for admission</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="e.g. Planned knee surgery advised by Dr. Kumar"
              className="rounded-xl border border-input bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-brand"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Anything the hospital should know? <span className="text-muted-foreground font-normal">(optional)</span></span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="e.g. Uses a wheelchair, diabetic"
              className="rounded-xl border border-input bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-brand"
            />
          </label>

          <label className="flex gap-3 text-sm cursor-pointer">
            <input type="checkbox" checked={shareRecords} onChange={(e) => setShareRecords(e.target.checked)} className="size-5 mt-0.5 accent-brand shrink-0" />
            <span>
              <span className="font-medium">Share my health record and reports with this hospital</span>
              <span className="block text-xs text-muted-foreground">Access ends if you cancel the booking.</span>
            </span>
          </label>

          <p className="text-xs text-muted-foreground flex gap-2">
            <Info size={14} className="shrink-0 mt-0.5" />
            The bed is held for you and the hospital is told straight away. If you do not arrive, the hold is released after a few
            hours so others can use the bed.
          </p>

          {error && <p className="form-error">{error}</p>}

          <button
            type="submit"
            disabled={saving || !category}
            className="h-12 rounded-xl bg-brand text-white font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving && <Spinner className="size-5 text-white" />} Confirm booking
          </button>
        </form>
      )}

      <BottomNav />
    </div>
  );
};

export default BookBed;
