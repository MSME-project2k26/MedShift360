import { Link } from "react-router-dom";
import { HeartPulse, Info, LocateFixed } from "lucide-react";
import { ErrorState, LoadingState, Page, PageHeader } from "@/components/page";
import { PlaceCard } from "@/components/PlaceCard";
import { useSuggestedDoctors } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { useCurrentLocation } from "@/lib/location";
import type { MatchedBy } from "@/types/api";

const MATCH_NOTE: Record<MatchedBy, string> = {
  speciality_tag: "Listed with this speciality",
  name: "Specialist clinic",
  multi_speciality: "Multi-speciality hospital",
  general: "General clinic",
};

/** Doctors, clinics and hospitals near the patient for the conditions in their profile. */
const Suggestion = () => {
  const { location, coords, located, retry } = useCurrentLocation();
  // Without a device location the backend falls back to the saved home location
  const { data, error, refetch } = useSuggestedDoctors(coords, 10, located);

  return (
    <Page>
      <PageHeader back title="Suggested doctors" subtitle="Specialists near you for your health conditions" />

      {!data && !error && <LoadingState text={located ? "Finding doctors near you..." : "Finding your location..."} />}

      {error && (
        <ErrorState
          icon={LocateFixed}
          message={errorMessage(error)}
          onRetry={() => void (location.status === "error" ? retry() : refetch())}
        />
      )}

      {data && (
        <>
          {/* Conditions the suggestions are based on */}
          <div className="rounded-2xl p-4 bg-brand-soft">
            <p className="text-sm font-semibold flex items-center gap-2">
              <HeartPulse size={16} className="text-brand" /> Your health conditions
            </p>
            {data.conditions.length ? (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {data.conditions.map((c) => (
                  <span key={c} className="text-xs px-2 py-1 rounded-lg bg-card">{c}</span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground mt-1">
                None added yet. <Link to="/profile" className="text-brand!">Add them in your profile</Link> for specialist suggestions.
              </p>
            )}
            {data.location.source === "home" && (
              <p className="text-xs text-muted-foreground mt-2">Near your saved home address.</p>
            )}
          </div>

          {data.suggestions.map((s) => (
            <section key={s.specialty.key} className="mt-7">
              <h2 className="font-semibold">{s.specialty.doctorTitle}</h2>
              <p className="text-sm text-muted-foreground">{s.reason}</p>

              <div className="mt-3 flex flex-col gap-3">
                {s.doctors.map((d) => (
                  <PlaceCard key={d.id} place={d} note={MATCH_NOTE[d.matchedBy]} />
                ))}
                {s.doctors.length === 0 && (
                  <p className="text-sm text-muted-foreground rounded-2xl bg-muted p-3">
                    No {s.specialty.label.toLowerCase()} clinic is listed within {data.radiusKm} km. The hospitals below can help.
                  </p>
                )}
              </div>

              {s.hospitals.length > 0 && (
                <>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mt-4 mb-2">Hospitals</p>
                  <div className="flex flex-col gap-3">
                    {s.hospitals.map((h) => (
                      <PlaceCard key={h.id} place={h} note={MATCH_NOTE[h.matchedBy]} />
                    ))}
                  </div>
                </>
              )}
            </section>
          ))}

          <p className="mt-7 text-xs text-muted-foreground flex gap-2">
            <Info size={14} className="shrink-0 mt-0.5" /> {data.disclaimer}
          </p>
          <p className="text-[11px] text-muted-foreground text-center mt-3">
            Live data from{" "}
            <a href={data.source.url} target="_blank" rel="noreferrer" className="underline">{data.source.attribution}</a>
          </p>
        </>
      )}

    </Page>
  );
};

export default Suggestion;
