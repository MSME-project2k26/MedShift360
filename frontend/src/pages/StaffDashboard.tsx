import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity as ActivityIcon, BedDouble, Bell, CheckCircle2, ClipboardList, FileHeart, FileImage, FileText, LogOut, Minus, Plus, Network, Radio, Send, Siren, Users, XCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { BedTable, DemoBadge, StatusPill } from "@/components/care";
import { api, errorMessage, openBlob, records } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLiveEvent } from "@/lib/realtime";
import { PRIORITY_STYLES, formatDate, formatDateTime, timeAgo } from "@/lib/format";
import { cn, telHref } from "@/lib/utils";
import type { BedCategory, Booking, Emergency, IntegrationEvent, PatientSummary, SharedHealthRecord, StaffDashboard as Dashboard } from "@/types/api";

type Tab = "requests" | "beds" | "admitted" | "analytics" | "system";

const TABS: { key: Tab; label: string; icon: typeof Siren }[] = [
  { key: "requests", label: "Requests", icon: Siren },
  { key: "beds", label: "Beds", icon: BedDouble },
  { key: "admitted", label: "Admitted", icon: Users },
  { key: "analytics", label: "Analytics", icon: ActivityIcon },
  { key: "system", label: "Hospital system", icon: Network },
];

const ALL_CATEGORIES: { category: BedCategory; label: string }[] = [
  { category: "general", label: "General ward" },
  { category: "icu", label: "ICU" },
  { category: "oxygen", label: "Oxygen bed" },
  { category: "ventilator", label: "Ventilator" },
  { category: "pediatric", label: "Children (pediatric)" },
  { category: "maternity", label: "Maternity" },
  { category: "emergency", label: "Emergency / casualty" },
];

const ageFrom = (dob: string | null) => (dob ? Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 86400000)) : null);

function PatientInfo({ p }: { p: PatientSummary | null | undefined }) {
  if (!p) return null;
  const age = ageFrom(p.dateOfBirth);
  const facts = [age !== null && `${age} y`, p.gender, p.bloodGroup && `Blood ${p.bloodGroup}`, p.mobilityAid && p.mobilityAid !== "none" && p.mobilityAid.replace("_", " ")]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="text-sm">
      <p className="font-semibold">
        {p.fullName}
        {p.phone && (
          <a href={telHref(p.phone)} className="ml-2 font-normal text-brand!">{p.phone}</a>
        )}
      </p>
      {facts && <p className="text-muted-foreground capitalize">{facts}</p>}
      {p.chronicConditions.length > 0 && <p><span className="text-muted-foreground">Conditions:</span> {p.chronicConditions.join(", ")}</p>}
      {p.allergies.length > 0 && <p className="text-red-600"><span className="font-semibold">Allergies:</span> {p.allergies.join(", ")}</p>}
      {p.currentMedications.length > 0 && (
        <p><span className="text-muted-foreground">Medicines:</span> {p.currentMedications.map((m) => [m.name, m.dosage].filter(Boolean).join(" ")).join(", ")}</p>
      )}
    </div>
  );
}

/** "Sent to hospital system" chip for a request */
function SyncChip({ sync }: { sync: IntegrationEvent | null | undefined }) {
  if (!sync) return null;
  const ok = sync.status === "delivered";
  return (
    <span
      title={ok ? `FHIR R4 bundle, ${sync.resourceCount} resources, HTTP ${sync.httpStatus}` : sync.error ?? "Failed"}
      className={cn(
        "inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full",
        ok ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300",
      )}
    >
      {ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />} {ok ? "Sent to hospital system" : "Hospital system sync failed"}
    </span>
  );
}

function RecordDialog({ patientId, onClose }: { patientId: string | null; onClose: () => void }) {
  const [record, setRecord] = useState<SharedHealthRecord | null>(null);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; mimeType: string; blob: Blob; url: string } | null>(null);

  useEffect(() => {
    setRecord(null);
    setError("");
    setPreview(null);
    if (!patientId) return;
    records
      .staffRecord(patientId)
      .then(setRecord)
      .catch((err) => setError(errorMessage(err)));
  }, [patientId]);

  // Free the previewed file when it is closed
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  /** Shows the report inside the dialog (PDF viewer or image). */
  const open = async (doc: SharedHealthRecord["documents"][number]) => {
    setOpening(doc.id);
    try {
      const blob = await records.staffFile(doc.id);
      setPreview({ title: doc.title, mimeType: doc.mimeType, blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOpening(null);
    }
  };

  const p = record?.patient;
  const row = (label: string, value: React.ReactNode) =>
    value ? (
      <div className="flex gap-3 py-1.5 text-sm">
        <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
        <span className="min-w-0 wrap-break-word">{value}</span>
      </div>
    ) : null;

  return (
    <Dialog open={patientId !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-3xl sm:max-w-3xl rounded-2xl max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileHeart size={20} className="text-brand" /> {p ? p.fullName : "Health record"}</DialogTitle>
          <DialogDescription>Shared by the patient with your hospital for this request. Every view is logged.</DialogDescription>
        </DialogHeader>
        {error && <p className="form-error">{error}</p>}
        {!record && !error && <Spinner className="size-8 text-brand" />}
        {preview && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setPreview(null)} className="h-9 px-3 rounded-lg bg-muted text-sm font-semibold cursor-pointer">
                ← Back to record
              </button>
              <p className="font-semibold truncate flex-1">{preview.title}</p>
              <button type="button" onClick={() => openBlob(preview.blob)} className="h-9 px-3 rounded-lg bg-brand-soft text-brand text-sm font-semibold cursor-pointer">
                Open in new tab
              </button>
            </div>
            {preview.mimeType === "application/pdf" ? (
              <iframe title={preview.title} src={preview.url} className="w-full h-[60dvh] rounded-xl border border-border bg-white" />
            ) : (
              <img src={preview.url} alt={preview.title} className="w-full max-h-[60dvh] object-contain rounded-xl border border-border bg-white" />
            )}
          </div>
        )}
        {p && !preview && (
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-border p-3">
              {row("Age / gender", [p.age !== null && `${p.age} y`, p.gender].filter(Boolean).join(" · "))}
              {row("Blood group", p.bloodGroup && <b className="text-red-600">{p.bloodGroup}</b>)}
              {row("Height / weight", [p.heightCm && `${p.heightCm} cm`, p.weightKg && `${p.weightKg} kg`].filter(Boolean).join(" · "))}
              {row("Phone", p.phone)}
              {row("Address", p.address)}
              {row("ABHA", p.abhaNumber)}
              {row("Insurance", [p.insuranceProvider, p.pmjayId && `PM-JAY ${p.pmjayId}`].filter(Boolean).join(" · "))}
              {row("Language", p.preferredLanguage)}
            </div>
            <div className="rounded-xl border border-border p-3">
              {row("Conditions", p.chronicConditions.join(", ") || "None listed")}
              {row("Allergies", p.allergies.length ? <b className="text-red-600">{p.allergies.join(", ")}</b> : "None listed")}
              {row("Medicines", p.currentMedications.map((m) => [m.name, m.dosage, m.frequency].filter(Boolean).join(" ")).join("; ") || "None listed")}
              {row("Mobility", p.mobilityAid && p.mobilityAid !== "none" ? p.mobilityAid.replace("_", " ") : null)}
              {row("Needs", [p.hearingImpaired && "Hearing impaired", p.visionImpaired && "Vision impaired", p.livesAlone && "Lives alone"].filter(Boolean).join(", "))}
            </div>
            <div className="rounded-xl border border-border p-3 sm:col-span-2">
              <p className="text-sm font-semibold mb-2">Reports ({record.documents.length})</p>
              {record.documents.length === 0 && <p className="text-sm text-muted-foreground">No reports uploaded.</p>}
              <div className="grid sm:grid-cols-2 gap-2">
                {record.documents.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => open(d)}
                    className="flex items-center gap-3 rounded-xl bg-muted/60 hover:bg-muted p-3 text-left cursor-pointer"
                  >
                    {d.mimeType === "application/pdf" ? <FileText className="text-brand shrink-0" /> : <FileImage className="text-brand shrink-0" />}
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold truncate">{d.title}</span>
                      <span className="block text-xs text-muted-foreground">{d.kindLabel}{d.documentDate && ` · ${formatDate(d.documentDate)}`}</span>
                    </span>
                    {opening === d.id && <Spinner className="size-4 text-brand ml-auto" />}
                  </button>
                ))}
              </div>
            </div>
            {record.emergencyContacts.length > 0 && (
              <div className="rounded-xl border border-border p-3 sm:col-span-2 text-sm">
                <p className="font-semibold mb-1">Family / emergency contacts</p>
                {record.emergencyContacts.map((c) => (
                  <p key={c.phone}>{c.name} ({c.relationship}) <a href={telHref(c.phone)} className="text-brand!">{c.phone}</a></p>
                ))}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SystemTab({ dashboard, onChanged }: { dashboard: Dashboard; onChanged: () => void }) {
  const config = dashboard.integration.config;
  const [url, setUrl] = useState(config?.endpointUrl ?? "");
  const [enabled, setEnabled] = useState(config?.enabled ?? true);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const save = async (rotateSecret = false) => {
    setBusy(true);
    setMessage("");
    try {
      const { config: saved } = await records.saveIntegration({ endpointUrl: url.trim(), enabled, rotateSecret });
      if (saved.secret) setSecret(saved.secret);
      setMessage("Saved.");
      onChanged();
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage("");
    try {
      const { event } = await records.testIntegration();
      setMessage(event?.status === "delivered" ? `Test delivered (HTTP ${event.httpStatus}, ${event.durationMs} ms).` : `Test failed: ${event?.error ?? "no response"}`);
      onChanged();
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <div className="rounded-2xl bg-card border border-border p-4">
        <p className="font-semibold flex items-center gap-2"><Network size={18} className="text-brand" /> Connect your hospital system (HIS / CRM)</p>
        <p className="text-sm text-muted-foreground mt-1">
          When an emergency or booking reaches your hospital, MedShift360 sends the patient, the request and links to their
          reports to this address as an HL7 FHIR R4 bundle, signed with HMAC-SHA256.
        </p>
        <label className="flex flex-col gap-1.5 mt-4">
          <span className="text-sm font-medium">Endpoint URL</span>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://his.yourhospital.in/fhir/medshift"
            className="h-11 rounded-xl border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-brand"
          />
        </label>
        <label className="mt-3 flex items-center gap-2 text-sm cursor-pointer w-fit">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="size-4 accent-brand" /> Send requests to this system
        </label>
        {config && <p className="text-xs text-muted-foreground mt-3">Signing secret: {secret ?? config.secretHint}</p>}
        {secret && <p className="text-xs mt-1 text-amber-700 dark:text-amber-300">Copy this secret into your system now; it will not be shown again.</p>}
        {message && <p className="text-sm mt-3">{message}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <ActionButton busy={busy} onClick={() => save(false)}>Save</ActionButton>
          {config && <ActionButton busy={busy} tone="plain" onClick={test}><span className="inline-flex items-center gap-1.5"><Send size={14} /> Send test</span></ActionButton>}
          {config && <ActionButton busy={busy} tone="plain" onClick={() => save(true)}>New secret</ActionButton>}
        </div>
      </div>
      <div className="rounded-2xl bg-card border border-border p-4">
        <p className="font-semibold mb-2">Recent deliveries</p>
        {dashboard.integration.events.length === 0 && <p className="text-sm text-muted-foreground">Nothing sent yet.</p>}
        <div className="flex flex-col divide-y divide-border">
          {dashboard.integration.events.map((ev) => (
            <div key={ev.id} className="py-2 flex items-center gap-3 text-sm">
              {ev.status === "delivered" ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0" /> : <XCircle size={16} className="text-red-600 shrink-0" />}
              <span className="font-medium">{ev.event}</span>
              <span className="text-muted-foreground text-xs">
                {ev.status === "delivered" ? `HTTP ${ev.httpStatus} · ${ev.resourceCount} resources · ${ev.durationMs} ms` : ev.error}
              </span>
              <span className="ml-auto text-xs text-muted-foreground">{timeAgo(ev.createdAt)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ActionButton({ onClick, children, tone = "brand", busy }: { onClick: () => void; children: React.ReactNode; tone?: "brand" | "danger" | "plain"; busy: boolean }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={cn(
        "h-9 px-3 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50",
        tone === "brand" && "bg-brand text-white",
        tone === "danger" && "border border-red-200 dark:border-red-900 text-red-600",
        tone === "plain" && "bg-muted",
      )}
    >
      {children}
    </button>
  );
}

function EmergencyCard({ e, busy, act, onRecord }: { e: Emergency; busy: boolean; act: (action: "accept" | "en_route" | "arrived" | "admit" | "decline") => void; onRecord: (patientId: string) => void }) {
  return (
    <div className={cn("rounded-2xl bg-card border p-4", e.status === "assigned" ? "border-red-300 dark:border-red-800 shadow-md" : "border-border")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("text-xs font-bold px-2.5 py-1 rounded-full", PRIORITY_STYLES[e.priority])}>{e.priorityLabel}</span>
        <span className="font-semibold">{e.conditionLabel}</span>
        <StatusPill status={e.status} />
        <span className="ml-auto text-xs text-muted-foreground">{timeAgo(e.createdAt)}</span>
      </div>
      <div className="mt-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
        {!e.isConscious && <span className="text-red-600 font-semibold">Not conscious</span>}
        {e.breathingDifficulty && <span className="text-red-600 font-semibold">Breathing difficulty</span>}
        {e.severeBleeding && <span className="text-red-600 font-semibold">Severe bleeding</span>}
        {e.bedCategoryLabel && <span>Bed held: <b>{e.bedCategoryLabel}</b></span>}
        {e.distanceKm !== null && <span>{e.distanceKm} km · ~{e.etaMinutes} min</span>}
      </div>
      {e.description && <p className="mt-1 text-sm text-muted-foreground">{e.description}</p>}
      <div className="mt-3"><PatientInfo p={e.patient} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {e.shareRecords && e.patient && (
          <button type="button" onClick={() => onRecord(e.patient!.id)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-brand-soft text-brand text-sm font-semibold cursor-pointer">
            <FileHeart size={15} /> Health record & reports
          </button>
        )}
        <SyncChip sync={e.hisSync} />
      </div>
      <p className="mt-2 text-sm">
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${e.location.lat},${e.location.lng}`} target="_blank" rel="noreferrer" className="text-brand!">
          Patient location
        </a>
        {e.locationNote && <span className="text-muted-foreground"> · {e.locationNote}</span>}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {e.status === "assigned" && <ActionButton busy={busy} onClick={() => act("accept")}>Accept</ActionButton>}
        {(e.status === "assigned" || e.status === "accepted") && (
          <ActionButton busy={busy} tone="plain" onClick={() => act("en_route")}>Ambulance sent</ActionButton>
        )}
        {e.status === "en_route" && <ActionButton busy={busy} tone="plain" onClick={() => act("arrived")}>Arrived</ActionButton>}
        <ActionButton busy={busy} tone="plain" onClick={() => act("admit")}>Admit</ActionButton>
        {e.status !== "arrived" && (
          <ActionButton busy={busy} tone="danger" onClick={() => act("decline")}>Can't take · send to next</ActionButton>
        )}
      </div>
    </div>
  );
}

function BookingCard({ b, busy, act, onRecord }: { b: Booking; busy: boolean; act: (action: "admit" | "reject") => void; onRecord: (patientId: string) => void }) {
  return (
    <div className="rounded-2xl bg-card border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{b.reference}</span>
        <span className="text-sm">{b.bedCategoryLabel}</span>
        <span className="ml-auto text-xs text-muted-foreground">Arriving {formatDate(b.admissionDate)}</span>
      </div>
      <p className="text-sm text-muted-foreground mt-1">Reason: {b.reason}</p>
      {b.notes && <p className="text-sm text-muted-foreground">Notes: {b.notes}</p>}
      <p className="text-xs text-muted-foreground mt-1">Bed held until {formatDateTime(b.expiresAt)}</p>
      <div className="mt-3"><PatientInfo p={b.patient} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {b.shareRecords && b.patient && (
          <button type="button" onClick={() => onRecord(b.patient!.id)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-brand-soft text-brand text-sm font-semibold cursor-pointer">
            <FileHeart size={15} /> Health record & reports
          </button>
        )}
        <SyncChip sync={b.hisSync} />
      </div>
      <div className="mt-3 flex gap-2">
        <ActionButton busy={busy} onClick={() => act("admit")}>Patient arrived · admit</ActionButton>
        <ActionButton busy={busy} tone="danger" onClick={() => act("reject")}>Decline</ActionButton>
      </div>
    </div>
  );
}

function BedEditor({ dashboard, onSaved }: { dashboard: Dashboard; onSaved: () => void }) {
  const initial = () =>
    Object.fromEntries(
      ALL_CATEGORIES.map(({ category }) => {
        const c = dashboard.beds.categories.find((x) => x.category === category);
        return [category, { total: c?.total ?? 0, occupied: c?.occupied ?? 0, reserved: c?.reserved ?? 0 }];
      }),
    ) as Record<BedCategory, { total: number; occupied: number; reserved: number }>;
  const [counts, setCounts] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  // Pick up counts changed elsewhere (admissions, bookings) while nothing is being edited
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setCounts(initial());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboard.beds]);

  const change = (category: BedCategory, field: "total" | "occupied", delta: number) => {
    setDirty(true);
    setMessage("");
    setCounts((c) => {
      const row = c[category];
      const value = Math.max(0, row[field] + delta);
      if (field === "occupied" && value + row.reserved > row.total) return c;
      if (field === "total" && value < row.occupied + row.reserved) return c;
      return { ...c, [category]: { ...row, [field]: value } };
    });
  };

  const save = async () => {
    setSaving(true);
    setMessage("");
    try {
      await api.staffSetBeds(
        ALL_CATEGORIES.filter(({ category }) => counts[category].total > 0 || dashboard.beds.categories.some((c) => c.category === category)).map(
          ({ category }) => ({ category, total: counts[category].total, occupied: counts[category].occupied }),
        ),
      );
      setDirty(false);
      setMessage("Saved. Patients now see the new counts.");
      onSaved();
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const Stepper = ({ category, field }: { category: BedCategory; field: "total" | "occupied" }) => (
    <div className="flex items-center gap-1">
      <button type="button" aria-label={`Less ${field}`} onClick={() => change(category, field, -1)} className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center cursor-pointer">
        <Minus size={14} />
      </button>
      <span className="w-10 text-center font-semibold tabular-nums">{counts[category][field]}</span>
      <button type="button" aria-label={`More ${field}`} onClick={() => change(category, field, 1)} className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center cursor-pointer">
        <Plus size={14} />
      </button>
    </div>
  );

  return (
    <div className="rounded-2xl bg-card border border-border p-4">
      <p className="font-semibold">Update bed counts</p>
      <p className="text-sm text-muted-foreground">Held = beds kept for incoming bookings and emergencies (changes automatically).</p>
      <div className="mt-3 divide-y divide-border">
        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-3 pb-2 text-xs text-muted-foreground">
          <span>Bed type</span>
          <span className="w-26 text-center">Total</span>
          <span className="w-26 text-center">Occupied</span>
          <span className="w-10 text-center">Held</span>
        </div>
        {ALL_CATEGORIES.map(({ category, label }) => (
          <div key={category} className="grid grid-cols-[1fr_auto_auto_auto] gap-3 py-2 items-center">
            <span className="text-sm font-medium">{label}</span>
            <Stepper category={category} field="total" />
            <Stepper category={category} field="occupied" />
            <span className="w-10 text-center text-sm tabular-nums">{counts[category].reserved}</span>
          </div>
        ))}
      </div>
      {message && <p className="text-sm mt-3">{message}</p>}
      <button
        type="button"
        onClick={save}
        disabled={saving || !dirty}
        className="mt-4 h-11 px-5 rounded-xl bg-brand text-white font-semibold cursor-pointer disabled:opacity-50"
      >
        {saving ? "Saving..." : "Save and publish"}
      </button>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl bg-card border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold mt-1 tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

function Analytics({ dashboard }: { dashboard: Dashboard }) {
  const a = dashboard.analytics;
  const max = 100;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Occupancy now" value={a.occupancyPercent === null ? "–" : `${a.occupancyPercent}%`} sub={`${a.availability.totals.available} of ${a.availability.totals.total} beds free`} />
        <Stat label={`Emergencies (${a.days} days)`} value={a.emergencies.total} sub={`${a.emergencies.byPriority["1"] ?? 0} critical`} />
        <Stat label={`Bookings (${a.days} days)`} value={a.bookings.total} sub={`${a.bookings.byStatus.admitted ?? 0} admitted`} />
        <Stat label="Admissions / discharges" value={`${a.admissions} / ${a.discharges}`} sub={`last ${a.days} days`} />
      </div>
      <div className="rounded-2xl bg-card border border-border p-4">
        <p className="font-semibold text-sm">Bed occupancy, last {a.days} days</p>
        <div className="mt-4 h-40 flex items-end gap-2" role="img" aria-label="Daily bed occupancy">
          {a.occupancyTrend.map((d) => (
            <div key={d.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
              <span className="text-[11px] text-muted-foreground tabular-nums">{d.occupancyPercent === null ? "" : `${d.occupancyPercent}%`}</span>
              <div
                className={cn(
                  "w-full max-w-10 rounded-t-md",
                  d.occupancyPercent === null ? "bg-muted" : d.occupancyPercent >= 90 ? "bg-red-500" : d.occupancyPercent >= 75 ? "bg-amber-500" : "bg-brand",
                )}
                style={{ height: `${((d.occupancyPercent ?? 4) / max) * 100}%` }}
              />
              <span className="text-[11px] text-muted-foreground">{new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" })}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-card border border-border p-4 text-sm">
          <p className="font-semibold mb-2">Emergencies by outcome</p>
          {Object.keys(a.emergencies.byStatus).length === 0 && <p className="text-muted-foreground">None yet.</p>}
          {Object.entries(a.emergencies.byStatus).map(([status, n]) => (
            <p key={status} className="flex justify-between py-0.5"><StatusPill status={status} /> <b className="tabular-nums">{n}</b></p>
          ))}
        </div>
        <div className="rounded-2xl bg-card border border-border p-4 text-sm">
          <p className="font-semibold mb-2">Bookings by outcome</p>
          {Object.keys(a.bookings.byStatus).length === 0 && <p className="text-muted-foreground">None yet.</p>}
          {Object.entries(a.bookings.byStatus).map(([status, n]) => (
            <p key={status} className="flex justify-between py-0.5"><StatusPill status={status} /> <b className="tabular-nums">{n}</b></p>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Hospital staff dashboard: incoming emergencies and bookings, bed counts, admitted patients, analytics. */
const StaffDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [tab, setTab] = useState<Tab>("requests");
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [recordFor, setRecordFor] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api
        .staffDashboard()
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((err) => setError(errorMessage(err))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Anything that changes at this hospital reloads the dashboard
  useLiveEvent("ready", () => setLive(true));
  useLiveEvent("emergency.updated", () => void load());
  useLiveEvent("booking.updated", () => void load());
  useLiveEvent("admission.updated", () => void load());
  useLiveEvent("integration.event", () => void load());
  useLiveEvent("beds.updated", ({ externalId }) => {
    if (externalId === data?.hospital.externalId) void load();
  });
  useLiveEvent("notification", (n) => {
    if (n.type === "emergency.new") {
      navigator.vibrate?.([300, 150, 300]);
      setTab("requests");
    }
  });

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    setError("");
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  if (!data) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        {error ? (
          <div className="text-center">
            <p className="form-error">{error}</p>
            <button type="button" onClick={() => signOut().then(() => navigate("/login"))} className="mt-4 text-brand font-semibold cursor-pointer">
              Log out
            </button>
          </div>
        ) : (
          <Spinner className="size-12 text-brand" />
        )}
      </div>
    );
  }

  const waiting = data.emergencies.filter((e) => e.status === "assigned").length;

  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="bg-card border-b border-border">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">Hospital dashboard · {user?.fullName}</p>
            <h1 className="font-semibold leading-tight truncate">{data.hospital.name}</h1>
          </div>
          {data.hospital.isDemo && <DemoBadge />}
          <span className={cn("text-xs flex items-center gap-1", live ? "text-emerald-600" : "text-muted-foreground")}>
            <Radio size={14} /> {live ? "Live" : "Connecting"}
          </span>
          <Link to="/notifications" aria-label="Notifications" className="w-10 h-10 rounded-full bg-muted text-foreground! flex items-center justify-center">
            <Bell size={18} />
          </Link>
          <button
            type="button"
            aria-label="Log out"
            onClick={() => signOut().then(() => navigate("/login"))}
            className="w-10 h-10 rounded-full bg-muted flex items-center justify-center cursor-pointer"
          >
            <LogOut size={18} />
          </button>
        </div>
        <nav className="max-w-5xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "h-11 px-3 flex items-center gap-1.5 text-sm font-medium border-b-2 cursor-pointer whitespace-nowrap",
                tab === key ? "border-brand text-brand" : "border-transparent text-muted-foreground",
              )}
            >
              <Icon size={16} /> {label}
              {key === "requests" && waiting > 0 && (
                <span className="ml-1 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center">{waiting}</span>
              )}
            </button>
          ))}
        </nav>
      </header>

      <main className="max-w-5xl mx-auto p-4 flex flex-col gap-4">
        {error && <p className="form-error">{error}</p>}

        {/* Bed summary always visible */}
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Total beds" value={data.beds.totals.total} />
          <Stat label="Free now" value={data.beds.totals.available} />
          <Stat label="Occupied + held" value={data.beds.totals.occupied + data.beds.totals.reserved} />
        </div>

        {tab === "requests" && (
          <div className="grid lg:grid-cols-2 gap-4 items-start">
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold flex items-center gap-2"><Siren size={18} className="text-red-600" /> Emergencies</h2>
              {data.emergencies.length === 0 && <p className="text-sm text-muted-foreground">No active emergencies. New ones appear here instantly.</p>}
              {data.emergencies.map((e) => (
                <EmergencyCard key={e.id} e={e} busy={busyId === e.id} onRecord={setRecordFor} act={(action) => run(e.id, () => api.staffEmergencyAction(e.id, action))} />
              ))}
            </section>
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold flex items-center gap-2"><ClipboardList size={18} className="text-brand" /> Bed bookings</h2>
              {data.bookings.length === 0 && <p className="text-sm text-muted-foreground">No upcoming bookings.</p>}
              {data.bookings.map((b) => (
                <BookingCard
                  key={b.id}
                  b={b}
                  busy={busyId === b.id}
                  onRecord={setRecordFor}
                  act={(action) => {
                    const note = action === "reject" ? window.prompt("Reason for declining (shown to the patient)") ?? undefined : undefined;
                    void run(b.id, () => api.staffBookingAction(b.id, action, note));
                  }}
                />
              ))}
            </section>
          </div>
        )}

        {tab === "beds" && (
          <div className="grid lg:grid-cols-2 gap-4 items-start">
            <BedEditor dashboard={data} onSaved={() => void load()} />
            <div className="rounded-2xl bg-card border border-border p-4">
              <p className="font-semibold mb-3">What patients see</p>
              <BedTable availability={data.beds} />
            </div>
          </div>
        )}

        {tab === "admitted" && (
          <section className="flex flex-col gap-3">
            {data.admissions.length === 0 && <p className="text-sm text-muted-foreground">No patients admitted through MedShift360 right now.</p>}
            {data.admissions.map((a) => (
              <div key={a.id} className="rounded-2xl bg-card border border-border p-4 flex flex-wrap gap-3 items-start">
                <div className="flex-1 min-w-60">
                  <PatientInfo p={a.patient} />
                  <p className="text-xs text-muted-foreground mt-1">
                    {a.bedCategoryLabel} · admitted {formatDateTime(a.admittedAt)} · from {a.from.replace("_", "-")}
                  </p>
                </div>
                <ActionButton
                  busy={busyId === a.id}
                  tone="plain"
                  onClick={() => window.confirm("Discharge this patient and free the bed?") && run(a.id, () => api.staffDischarge(a.id))}
                >
                  Discharge
                </ActionButton>
              </div>
            ))}
          </section>
        )}

        {tab === "analytics" && <Analytics dashboard={data} />}

        {tab === "system" && <SystemTab dashboard={data} onChanged={() => void load()} />}

        <RecordDialog patientId={recordFor} onClose={() => setRecordFor(null)} />
      </main>
    </div>
  );
};

export default StaffDashboard;
