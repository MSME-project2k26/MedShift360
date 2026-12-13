import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Ambulance, Check, LocateFixed, MapPin, ShieldAlert } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Card, ErrorState, InfoRow, LoadingState, Page, PageHeader, SectionLabel } from "@/components/page";
import { Call108Button, EmergencyContactList, PatientSnapshot } from "@/components/patient";
import { EmergencyBadge, OwnershipBadge } from "@/components/PlaceCard";
import { useMedicalSummary, useNearbyHospitals, useProfile } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { useCurrentLocation } from "@/lib/location";
import { cn } from "@/lib/utils";
import type { Place } from "@/types/api";
import { formatDistance } from "@/lib/format";

const OPTIONS = 5;

/** Nearest hospitals listed with 24/7 emergency; if none are listed nearby, the nearest hospitals of any kind. */
function useEmergencyHospitals(coords: { lat: number; lng: number } | null) {
  const emergency = useNearbyHospitals(coords ? { ...coords, radiusKm: 20, emergencyOnly: true, limit: OPTIONS } : null);
  const noneListed = emergency.data?.hospitals.length === 0;
  const any = useNearbyHospitals(coords && noneListed ? { ...coords, radiusKm: 10, limit: OPTIONS } : null);
  const active = noneListed ? any : emergency;
  return {
    hospitals: active.data?.hospitals ?? null,
    emergencyListed: !noneListed,
    error: active.error,
    refetch: active.refetch,
  };
}

function HospitalOption({ place, selected, onSelect }: { place: Place; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "w-full text-left rounded-2xl p-4 bg-card border-2 flex gap-3 cursor-pointer transition-colors",
        selected ? "border-red-500" : "border-border",
      )}
    >
      <span
        className={cn(
          "mt-0.5 w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center",
          selected ? "border-red-500 bg-red-500 text-white" : "border-input",
        )}
      >
        {selected && <Check size={12} strokeWidth={3} />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold leading-tight">{place.name}</span>
        <span className="flex flex-wrap gap-1.5 mt-1.5">
          {place.distanceKm !== null && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-brand-soft text-brand">{formatDistance(place.distanceKm)}</span>
          )}
          <OwnershipBadge place={place} />
          {place.emergency && <EmergencyBadge />}
        </span>
        {place.address && <span className="block text-xs text-muted-foreground mt-1.5 line-clamp-1">{place.address}</span>}
      </span>
    </button>
  );
}

const AmbulanceBooking = () => {
  const navigate = useNavigate();
  const { location, coords, retry } = useCurrentLocation();
  const summaryQuery = useMedicalSummary();
  const profileQuery = useProfile();
  const { hospitals, emergencyListed, error, refetch } = useEmergencyHospitals(coords);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = hospitals?.find((h) => h.id === selectedId) ?? hospitals?.[0] ?? null;
  const summary = summaryQuery.data;
  const profile = profileQuery.data;
  const homeAddress = profile
    ? [profile.profile.addressLine1, profile.profile.city, profile.profile.pincode].filter(Boolean).join(", ")
    : "";

  return (
    <Page nav={false} className="pb-32!">
      <PageHeader back title="Emergency help" subtitle="Get an ambulance and choose the nearest hospital" />

      <div className="rounded-2xl p-4 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50">
        <p className="font-semibold flex items-center gap-2">
          <Ambulance size={18} className="text-red-600" /> Need an ambulance right now?
        </p>
        <p className="text-sm text-muted-foreground mt-1">108 is the free government ambulance service, open 24/7 across India.</p>
        <Call108Button className="mt-3" label="Call 108 now" />
      </div>

      <SectionLabel>Patient</SectionLabel>
      {summary ? (
        <PatientSnapshot
          fullName={summary.fullName}
          age={summary.age}
          gender={summary.gender}
          bloodGroup={summary.bloodGroup}
          identityVerified={summary.identityVerified}
        >
          {summary.allergies.length > 0 && (
            <span className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1">
              <ShieldAlert size={13} /> Allergic to {summary.allergies.join(", ")}
            </span>
          )}
        </PatientSnapshot>
      ) : summaryQuery.error ? (
        <ErrorState message={errorMessage(summaryQuery.error)} onRetry={() => void summaryQuery.refetch()} className="mt-0" />
      ) : (
        <LoadingState className="mt-4" />
      )}

      <SectionLabel>Your location</SectionLabel>
      {location.status === "error" ? (
        <ErrorState icon={LocateFixed} message={location.message} onRetry={retry} className="mt-0" />
      ) : (
        <Card>
          <InfoRow icon={<MapPin size={18} />} label={location.status === "ready" && location.source === "home" ? "Saved home address" : "Current location"}>
            {location.status === "locating" ? (
              <span className="flex items-center gap-1.5 font-normal"><Spinner className="size-3.5" /> Finding your location...</span>
            ) : location.source === "home" ? (
              homeAddress || "Home location from your profile"
            ) : (
              "Using your phone's GPS"
            )}
          </InfoRow>
        </Card>
      )}

      {coords && (
        <>
          <SectionLabel>Choose a hospital</SectionLabel>
          {error ? (
            <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} className="mt-0" />
          ) : hospitals === null ? (
            <LoadingState text="Finding emergency hospitals near you..." className="mt-4" />
          ) : hospitals.length === 0 ? (
            <Card className="text-sm text-muted-foreground">No hospitals found near you. Please call 108.</Card>
          ) : (
            <div role="radiogroup" aria-label="Hospital" className="flex flex-col gap-2">
              {!emergencyListed && (
                <p className="text-xs text-muted-foreground px-1">
                  No hospital nearby is listed with 24/7 emergency. Showing the nearest hospitals; please call before going.
                </p>
              )}
              {hospitals.map((h) => (
                <HospitalOption key={h.id} place={h} selected={h.id === selected?.id} onSelect={() => setSelectedId(h.id)} />
              ))}
            </div>
          )}
        </>
      )}

      <SectionLabel>Emergency contacts</SectionLabel>
      {profile ? <EmergencyContactList contacts={profile.emergencyContacts} /> : !profileQuery.error && <LoadingState className="mt-4" />}

      {/* Confirm bar */}
      <div className="fixed bottom-0 inset-x-0 z-20 bg-card/95 backdrop-blur border-t border-border pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-[480px] mx-auto p-3">
          <button
            type="button"
            disabled={!selected}
            onClick={() => selected && navigate(`/ambulance/confirm?hospital=${encodeURIComponent(selected.id)}`)}
            className="w-full h-12 rounded-xl bg-red-600 text-white font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed truncate px-4"
          >
            {selected ? `Confirm: ${selected.name}` : "Choose a hospital"}
          </button>
        </div>
      </div>
    </Page>
  );
};

export default AmbulanceBooking;
