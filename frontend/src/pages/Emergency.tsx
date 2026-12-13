import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Ambulance, LocateFixed, Phone, Siren } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import SmallMap, { type MapMarker } from "@/components/ui/smallMap";
import { ErrorState, LoadingState, Page, PageHeader } from "@/components/page";
import { PlaceCard } from "@/components/PlaceCard";
import { useNearbyHospitals } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { useCurrentLocation } from "@/lib/location";

type Filter = "all" | "government" | "private";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "government", label: "Government" },
  { key: "private", label: "Private" },
  { key: "all", label: "All" },
];

const Emergency = () => {
  const navigate = useNavigate();
  const { location, coords, retry } = useCurrentLocation();
  const [filter, setFilter] = useState<Filter>("all");
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [sliderKm, setSliderKm] = useState([10]);
  const [radiusKm, setRadiusKm] = useState(10); // applied when the slider is released

  // Previous results stay on screen while a new filter loads
  const { data, isFetching, error, refetch } = useNearbyHospitals(
    coords ? { ...coords, radiusKm, type: filter, emergencyOnly } : null,
  );

  const markers = useMemo<MapMarker[]>(
    () =>
      (data?.hospitals ?? []).map((h) => ({ id: h.id, lat: h.location.lat, lng: h.location.lng, label: h.name, tone: h.ownership })),
    [data],
  );

  return (
    <Page>
      <PageHeader title="Hospitals near you" subtitle="Live government and private hospitals around you" />

      {/* Emergency actions */}
      <div className="rounded-2xl p-4 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50">
        <p className="font-semibold flex items-center gap-2">
          <Siren size={18} className="text-red-600" /> Medical emergency?
        </p>
        <div className="grid grid-cols-2 gap-2 mt-3">
          <a href="tel:108" className="h-11 rounded-xl bg-red-600 text-white! font-semibold flex items-center justify-center gap-2">
            <Phone size={16} /> Call 108
          </a>
          <button
            type="button"
            onClick={() => navigate("/ambulance")}
            className="h-11 rounded-xl bg-white dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Ambulance size={16} /> Book ambulance
          </button>
        </div>
      </div>

      {location.status === "locating" && <LoadingState text="Finding your location..." className="mt-10" />}

      {location.status === "error" && <ErrorState icon={LocateFixed} message={location.message} onRetry={retry} />}

      {coords && (
        <>
          <div className="mt-4">
            <SmallMap center={coords} markers={markers} onSelect={(id) => navigate(`/hospital/${id}`)} />
            {location.status === "ready" && location.source === "home" && (
              <p className="text-xs text-muted-foreground mt-1.5">
                Showing hospitals near your saved home address. Turn on location for your current position.
              </p>
            )}
          </div>

          {/* Filters */}
          <div className="mt-5 grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted">
            {FILTERS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`h-9 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
                  filter === key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                }`}
              >
                {label}
                {data && <span className="ml-1 text-xs opacity-70">{data.counts[key]}</span>}
              </button>
            ))}
          </div>

          <label className="mt-3 flex items-center gap-2 text-sm cursor-pointer w-fit">
            <input type="checkbox" checked={emergencyOnly} onChange={(e) => setEmergencyOnly(e.target.checked)} className="size-4 accent-red-600" />
            Only hospitals listed with 24/7 emergency
          </label>

          <div className="mt-4">
            <div className="flex justify-between text-sm mb-2">
              <span className="font-medium">Distance</span>
              <span className="text-brand font-semibold">within {sliderKm[0]} km</span>
            </div>
            <Slider value={sliderKm} onValueChange={setSliderKm} onValueCommit={(v) => setRadiusKm(v[0])} min={1} max={50} step={1} />
          </div>

          {/* Results */}
          <div className="mt-5 flex flex-col gap-3">
            {isFetching && !data && <LoadingState className="mt-4" />}
            {error && !isFetching && <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} className="mt-0" />}
            {data && !error && (
              <>
                <p className="text-xs text-muted-foreground flex items-center gap-2">
                  {isFetching && <Spinner className="size-3.5" />}
                  {data.hospitals.length
                    ? `Nearest ${data.hospitals.length} of ${data.counts[filter]} hospitals within ${data.radiusKm} km`
                    : `No hospitals found within ${data.radiusKm} km. Try a larger distance.`}
                </p>
                {data.hospitals.map((h) => (
                  <PlaceCard key={h.id} place={h} />
                ))}
                <p className="text-[11px] text-muted-foreground text-center mt-2">
                  Live data from{" "}
                  <a href={data.source.url} target="_blank" rel="noreferrer" className="underline">
                    {data.source.attribution}
                  </a>
                  . Please call before visiting.
                </p>
              </>
            )}
          </div>

          <Link to="/suggestion" className="mt-5 block text-center text-sm text-brand font-medium">
            See doctors for your health conditions →
          </Link>
        </>
      )}

    </Page>
  );
};

export default Emergency;
