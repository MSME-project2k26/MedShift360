import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Ambulance, Building2, CheckCircle2, Clock, FileHeart, Navigation, Phone, RefreshCw, Search } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import SmallMap, { type MapMarker } from "@/components/ui/smallMap";
import { BottomNav } from "@/components/BottomNav";
import { PlaceCard } from "@/components/PlaceCard";
import { DemoBadge, PageHeader, StatusPill } from "@/components/care";
import { api, errorMessage } from "@/lib/api";
import { useLiveEvent } from "@/lib/realtime";
import { PRIORITY_STYLES, formatDateTime } from "@/lib/format";
import { cn, telHref } from "@/lib/utils";
import type { EmergencyDetail, EmergencyStatus as Status } from "@/types/api";

const STEPS: { status: Status; label: string; icon: typeof Search }[] = [
  { status: "searching", label: "Finding hospital", icon: Search },
  { status: "assigned", label: "Hospital alerted", icon: Building2 },
  { status: "accepted", label: "Accepted", icon: CheckCircle2 },
  { status: "en_route", label: "Ambulance coming", icon: Ambulance },
  { status: "arrived", label: "Arrived", icon: CheckCircle2 },
];
const ORDER: Status[] = ["searching", "assigned", "accepted", "en_route", "arrived", "admitted"];
const OPEN: Status[] = ["searching", "assigned", "accepted", "en_route", "arrived", "no_hospital"];

/** Live status of an emergency request: hospital, route and ETA, steps, alternatives and 108. */
const EmergencyStatus: React.FC = () => {
  const { id = "" } = useParams();
  const [em, setEm] = useState<EmergencyDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    api
      .emergency(id)
      .then((r) => setEm(r.emergency))
      .catch((err) => setError(errorMessage(err)));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useLiveEvent("emergency.updated", (e) => {
    if (e.id === id) void load();
  });

  const markers = useMemo<MapMarker[]>(
    () => (em?.hospital ? [{ id: em.hospital.externalId, ...em.hospital.location, label: em.hospital.name, tone: "hospital" }] : []),
    [em],
  );

  if (!em) {
    return (
      <div className="whole-container">
        <PageHeader title="Emergency" />
        <div className="mt-16 flex justify-center">{error ? <p className="form-error">{error}</p> : <Spinner className="size-12 text-red-600" />}</div>
      </div>
    );
  }

  const act = async (fn: () => Promise<{ emergency: EmergencyDetail }>) => {
    setBusy(true);
    setError("");
    try {
      setEm((await fn()).emergency);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const open = OPEN.includes(em.status);
  const stepIndex = ORDER.indexOf(em.status);
  const h = em.hospital;

  return (
    <div className="whole-container pb-28!">
      <PageHeader title="Emergency request" subtitle={`${em.reference} · ${formatDateTime(em.createdAt)}`} right={<StatusPill status={em.status} />} />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className={cn("text-xs font-bold px-2.5 py-1 rounded-full", PRIORITY_STYLES[em.priority])}>{em.priorityLabel}</span>
        <span className="text-sm font-medium">{em.conditionLabel}</span>
      </div>

      {/* 108 always visible while the request is open */}
      {open && (
        <a href="tel:108" className="mt-4 h-12 rounded-xl bg-red-600 text-white! font-bold flex items-center justify-center gap-2">
          <Phone size={18} /> Call 108 ambulance
        </a>
      )}

      {/* Progress */}
      {stepIndex >= 0 && em.status !== "admitted" && (
        <ol className="mt-5 grid grid-cols-5 gap-1">
          {STEPS.map((step, i) => {
            const done = stepIndex >= i;
            const Icon = step.icon;
            return (
              <li key={step.status} className="flex flex-col items-center text-center gap-1">
                <span
                  className={cn(
                    "w-9 h-9 rounded-full flex items-center justify-center",
                    done ? "bg-brand text-white" : "bg-muted text-muted-foreground",
                    stepIndex === i && "ring-4 ring-brand/25 animate-pulse",
                  )}
                >
                  <Icon size={16} />
                </span>
                <span className={cn("text-[10px] leading-tight", done ? "font-semibold" : "text-muted-foreground")}>{step.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-4 text-sm font-medium text-center">{em.statusText}</p>
      {em.status === "searching" && (
        <div className="mt-3 flex justify-center">
          <Spinner className="size-8 text-brand" />
        </div>
      )}

      {/* Assigned hospital */}
      {h && em.status !== "cancelled" && em.status !== "no_hospital" && (
        <div className="mt-5 rounded-2xl bg-card border border-border p-4">
          <p className="text-xs text-muted-foreground">Hospital</p>
          <p className="font-semibold">{h.name}</p>
          {h.address && <p className="text-sm text-muted-foreground">{h.address}</p>}
          {h.isDemo && <div className="mt-2"><DemoBadge /></div>}
          {em.shareRecords && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <FileHeart size={13} /> Health record shared with this hospital
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {em.bedCategoryLabel && <span>Bed held: <b>{em.bedCategoryLabel}</b></span>}
            {em.route && (
              <span className="flex items-center gap-1">
                <Clock size={14} className="text-brand" /> {em.route.distanceKm} km · about {em.route.durationMinutes} min by road
                {em.route.estimated && " (estimate)"}
              </span>
            )}
          </div>
          <SmallMap center={em.location} markers={markers} route={em.route?.geometry} className="mt-3" />
          <div className="grid grid-cols-2 gap-2 mt-3">
            <a
              href={telHref(h.emergencyPhone || h.phone || "108")}
              className="h-10 rounded-xl bg-brand text-white! text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Phone size={15} /> Call hospital
            </a>
            <a href={h.directionsUrl} target="_blank" rel="noreferrer" className="h-10 rounded-xl bg-brand-soft text-brand! text-sm font-semibold flex items-center justify-center gap-1.5">
              <Navigation size={15} /> Directions
            </a>
          </div>
          {em.staffNote && <p className="mt-3 text-sm text-muted-foreground">Note from hospital: {em.staffNote}</p>}
        </div>
      )}

      {em.status === "no_hospital" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => act(() => api.retryEmergency(id))}
          className="mt-5 w-full h-11 rounded-xl bg-brand text-white font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={16} /> Search again
        </button>
      )}

      {/* Other nearby emergency hospitals from live map data */}
      {open && em.nearbyEmergencyHospitals.length > 0 && (
        <div className="mt-6">
          <p className="font-semibold text-sm mb-2">Nearest hospitals with 24/7 emergency</p>
          <div className="flex flex-col gap-3">
            {em.nearbyEmergencyHospitals.slice(0, 3).map((p) => (
              <PlaceCard key={p.id} place={p} />
            ))}
          </div>
        </div>
      )}

      {error && <p className="form-error mt-4">{error}</p>}

      {open && em.status !== "arrived" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => window.confirm("Cancel this emergency request?") && act(() => api.cancelEmergency(id))}
          className="mt-6 w-full h-11 rounded-xl border border-border text-muted-foreground font-semibold cursor-pointer disabled:opacity-50"
        >
          Cancel request
        </button>
      )}

      <BottomNav />
    </div>
  );
};

export default EmergencyStatus;
