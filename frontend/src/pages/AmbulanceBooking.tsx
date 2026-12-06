import React, { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { FileHeart, LocateFixed, Phone, Siren } from "lucide-react";
import { Link } from "react-router-dom";
import { Spinner } from "@/components/ui/spinner";
import SmallMap from "@/components/ui/smallMap";
import { PageHeader } from "@/components/care";
import { api, ApiError, errorMessage, records } from "@/lib/api";
import { useCurrentLocation } from "@/lib/location";
import { cn } from "@/lib/utils";
import type { EmergencyCondition } from "@/types/api";

const CONDITIONS: { key: EmergencyCondition; label: string }[] = [
  { key: "chest_pain", label: "Chest pain" },
  { key: "breathing", label: "Can't breathe" },
  { key: "stroke", label: "Stroke signs" },
  { key: "unconscious", label: "Unconscious" },
  { key: "accident", label: "Accident / injury" },
  { key: "bleeding", label: "Heavy bleeding" },
  { key: "fall", label: "Fall" },
  { key: "seizure", label: "Seizure / fits" },
  { key: "pregnancy", label: "Pregnancy" },
  { key: "burns", label: "Burns" },
  { key: "poisoning", label: "Poison / bite" },
  { key: "high_fever", label: "High fever" },
  { key: "child_illness", label: "Sick child" },
  { key: "other", label: "Something else" },
];

function YesNo({ label, value, onChange, danger }: { label: string; value: boolean; onChange: (v: boolean) => void; danger: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-sm font-medium">{label}</span>
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-muted w-32 shrink-0">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            onClick={() => onChange(v)}
            className={cn(
              "h-8 rounded-lg text-sm font-medium cursor-pointer",
              value === v ? (v === danger ? "bg-red-600 text-white" : "bg-card text-foreground shadow-sm") : "text-muted-foreground",
            )}
          >
            {v ? "Yes" : "No"}
          </button>
        ))}
      </div>
    </div>
  );
}

/** SOS: tell us what is happening, we find the nearest hospital with a free bed and alert it. */
const AmbulanceBooking: React.FC = () => {
  const navigate = useNavigate();
  const { location, retry } = useCurrentLocation();
  const [condition, setCondition] = useState<EmergencyCondition | null>(null);
  const [isConscious, setIsConscious] = useState(true);
  const [breathingDifficulty, setBreathingDifficulty] = useState(false);
  const [severeBleeding, setSevereBleeding] = useState(false);
  const [locationNote, setLocationNote] = useState("");
  const [description, setDescription] = useState("");
  const [shareRecords, setShareRecords] = useState(true);
  const [recordCount, setRecordCount] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const coords = location.status === "ready" ? location.coords : null;

  useEffect(() => {
    records
      .list()
      .then((r) => setRecordCount(r.documents.length))
      .catch(() => setRecordCount(0));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!coords) return setError("We need your location to find a hospital. Turn on location, or call 108.");
    if (!condition) return setError("Please choose what is happening.");
    setSending(true);
    setError("");
    try {
      const { emergency } = await api.createEmergency({
        ...coords,
        condition,
        isConscious,
        breathingDifficulty,
        severeBleeding,
        shareRecords,
        locationNote: locationNote.trim() || undefined,
        description: description.trim() || undefined,
      });
      navigate(`/emergency/${emergency.id}`, { replace: true });
    } catch (err) {
      // An open request already exists: take the patient to the home screen, where it is shown
      if (err instanceof ApiError && err.code === "EMERGENCY_ALREADY_OPEN") {
        navigate("/home", { replace: true });
        return;
      }
      setError(errorMessage(err));
      setSending(false);
    }
  };

  return (
    <div className="whole-container pb-10!">
      <PageHeader title="Emergency help" subtitle="We alert the nearest hospital with a free bed" />

      <a
        href="tel:108"
        className="mt-5 h-14 rounded-2xl bg-red-600 text-white! text-lg font-bold flex items-center justify-center gap-2 shadow-lg shadow-red-600/20"
      >
        <Phone size={20} /> Call 108 ambulance
      </a>
      <p className="text-xs text-muted-foreground text-center mt-2">
        In a life-threatening emergency, call 108 first. You can send this request at the same time.
      </p>

      <form onSubmit={submit} className="mt-6 flex flex-col gap-5">
        <div>
          <p className="text-sm font-semibold mb-2">What is happening?</p>
          <div className="grid grid-cols-2 gap-2">
            {CONDITIONS.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setCondition(c.key)}
                className={cn(
                  "h-12 rounded-xl border text-sm font-medium cursor-pointer px-2",
                  condition === c.key ? "border-red-600 bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300" : "border-border bg-card",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-card border border-border px-4 py-2 divide-y divide-border">
          <YesNo label="Is the person awake and responding?" value={isConscious} onChange={setIsConscious} danger={false} />
          <YesNo label="Difficulty breathing?" value={breathingDifficulty} onChange={setBreathingDifficulty} danger />
          <YesNo label="Severe bleeding?" value={severeBleeding} onChange={setSevereBleeding} danger />
        </div>

        <div>
          <p className="text-sm font-semibold mb-2">Location</p>
          {location.status === "locating" && (
            <p className="text-sm text-muted-foreground flex items-center gap-2"><Spinner className="size-4 text-brand" /> Finding your location...</p>
          )}
          {location.status === "error" && (
            <div className="rounded-xl bg-muted p-3 text-sm">
              {location.message}
              <button type="button" onClick={retry} className="mt-2 flex items-center gap-1.5 text-brand font-semibold cursor-pointer">
                <LocateFixed size={15} /> Try again
              </button>
            </div>
          )}
          {coords && (
            <>
              <SmallMap center={coords} className="h-36" />
              {location.status === "ready" && location.source === "home" && (
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-1.5">
                  Using your saved home address. Turn on location if you are somewhere else.
                </p>
              )}
            </>
          )}
          <input
            value={locationNote}
            onChange={(e) => setLocationNote(e.target.value)}
            maxLength={200}
            placeholder="Landmark, floor, gate (optional)"
            className="mt-2 w-full h-11 rounded-xl border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-brand"
          />
        </div>

        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder="Anything else the hospital should know (optional)"
          className="rounded-xl border border-input bg-card p-3 text-sm outline-none focus:ring-2 focus:ring-brand"
        />

        <label className="rounded-2xl border border-border bg-card p-4 flex gap-3 cursor-pointer">
          <input type="checkbox" checked={shareRecords} onChange={(e) => setShareRecords(e.target.checked)} className="size-5 mt-0.5 accent-brand shrink-0" />
          <span className="text-sm">
            <span className="font-semibold flex items-center gap-1.5"><FileHeart size={16} className="text-brand" /> Send my health record to the hospital</span>
            <span className="text-muted-foreground block mt-0.5">
              Blood group, conditions, allergies, medicines
              {recordCount ? ` and ${recordCount} report${recordCount === 1 ? "" : "s"}` : ""}, so doctors are ready before you arrive.{" "}
              {recordCount === 0 && <Link to="/records" className="text-brand!">Add reports</Link>}
            </span>
          </span>
        </label>

        {error && <p className="form-error">{error}</p>}

        <button
          type="submit"
          disabled={sending}
          className="h-14 rounded-2xl bg-red-600 text-white text-lg font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {sending ? <Spinner className="size-6 text-white" /> : <Siren size={20} />}
          {sending ? "Finding a hospital..." : "Send emergency request"}
        </button>
        <p className="text-xs text-muted-foreground text-center -mt-2">
          Your location and health details are shared with the hospital, and your emergency contacts are alerted.
        </p>
      </form>
    </div>
  );
};

export default AmbulanceBooking;
