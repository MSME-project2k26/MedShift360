import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, Siren, Sparkles, MapPin, ChevronRight, CalendarDays, X, Stethoscope, Building2 } from "lucide-react";
import { FaCapsules, FaHospital } from "react-icons/fa";
import { IoDocumentText } from "react-icons/io5";
import { RiRobot2Line } from "react-icons/ri";
import { Spinner } from "@/components/ui/spinner";
import { Page, SectionHeader } from "@/components/page";
import { OwnershipBadge } from "@/components/PlaceCard";
import { SosDialog } from "@/components/SosDialog";
import { useNearbyHospitals, useSuggestedDoctors } from "@/hooks/queries";
import { useAuth } from "@/lib/auth";
import { useCurrentLocation } from "@/lib/location";
import { initials } from "@/lib/utils";
import type { DoctorSuggestions, Place } from "@/types/api";
import { formatDistance } from "@/lib/format";

/** A suggested clinic with the kind of doctor it was picked for */
type SuggestedDoctor = Place & { doctorTitle: string };

/** e.g. "28 Sept 2026" for the date `days` days before today */
function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" });
}

// Sample appointments until the bookings API exists. Dates are relative to
// today so the section always looks recent. Newest first.
const recentActivity = [
  { id: 3, hospital: "MGM Hospital", visit: "Thyroid Checkup", date: daysAgo(2) },
  { id: 2, hospital: "Apollo Hospital", visit: "Cardiac Checkup", date: daysAgo(6) },
  { id: 1, hospital: "MGM Hospital", visit: "General Checkup", date: daysAgo(13) },
];

const quickActions = [
  { to: "/hospital", label: "Hospitals", icon: FaHospital },
  { to: "/pharmacy", label: "Pharmacy", icon: FaCapsules },
  { to: "/insurance", label: "Insurance", icon: IoDocumentText },
  { to: "/assistant", label: "AI Help", icon: RiRobot2Line },
];

const scrollRow = "flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 -mx-4 px-4 pb-1";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Top three clinics per specialty, without repeats */
function flattenDoctors(data: DoctorSuggestions): SuggestedDoctor[] {
  const seen = new Set<string>();
  const list: SuggestedDoctor[] = [];
  for (const s of data.suggestions) {
    for (const d of s.doctors.slice(0, 3)) {
      if (!seen.has(d.id)) list.push({ ...d, doctorTitle: s.specialty.doctorTitle });
      seen.add(d.id);
    }
  }
  return list;
}

function SectionStatus({ loading, text }: { loading: boolean; text: string }) {
  return (
    <p className="text-sm text-muted-foreground flex items-center gap-2">
      {loading && <Spinner className="size-4 text-brand" />}
      {text}
    </p>
  );
}

const Home = () => {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [sosOpen, setSosOpen] = useState(false);
  const { coords, located } = useCurrentLocation();

  // Failures just leave a section empty; the Hospitals and Suggestions pages show the error
  const hospitalsQuery = useNearbyHospitals(coords ? { ...coords, radiusKm: 10, limit: 10 } : null);
  const doctorsQuery = useSuggestedDoctors(coords, 10, located);

  // null = still loading; [] = nothing to show (no location, error or no results)
  const hospitals = useMemo<Place[] | null>(() => {
    if (!coords) return located ? [] : null;
    return hospitalsQuery.data?.hospitals ?? (hospitalsQuery.isError ? [] : null);
  }, [coords, located, hospitalsQuery.data, hospitalsQuery.isError]);
  const doctors = useMemo(
    () => (doctorsQuery.data ? flattenDoctors(doctorsQuery.data) : doctorsQuery.isError ? [] : null),
    [doctorsQuery.data, doctorsQuery.isError],
  );

  // Filtering waits for typing to pause, so the input never lags
  const q = useDeferredValue(query.trim().toLowerCase());
  const matchedHospitals = useMemo(
    () => (hospitals ?? []).filter((h) => !q || `${h.name} ${h.address ?? ""} ${h.ownership}`.toLowerCase().includes(q)),
    [hospitals, q],
  );
  const matchedDoctors = useMemo(
    () => (doctors ?? []).filter((d) => !q || `${d.name} ${d.doctorTitle} ${d.address ?? ""}`.toLowerCase().includes(q)),
    [doctors, q],
  );
  const firstName = user?.fullName.split(" ")[0] ?? "";

  return (
    <Page>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-muted-foreground">{greeting()},</p>
          <h1 className="text-xl font-semibold">{firstName || "Welcome"}</h1>
        </div>
        <Link
          to="/profile"
          aria-label="Profile"
          className="w-11 h-11 rounded-full bg-brand-soft text-brand! font-semibold flex items-center justify-center"
        >
          {user ? initials(user.fullName) : null}
        </Link>
      </div>

      {/* Search */}
      <label className="mt-5 flex items-center gap-2 h-12 px-4 rounded-xl bg-muted text-muted-foreground focus-within:ring-2 focus-within:ring-brand">
        <Search size={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search hospitals, doctors..."
          className="flex-1 bg-transparent outline-none border-0! shadow-none! text-foreground placeholder:text-muted-foreground text-[15px] [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="cursor-pointer">
            <X size={18} />
          </button>
        )}
      </label>

      {!q && (
        <>
          {/* Emergency */}
          <div className="mt-5 rounded-2xl p-4 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 flex items-center gap-4">
            <div className="w-12 h-12 shrink-0 rounded-full bg-red-600 text-white flex items-center justify-center">
              <Siren size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold">Medical emergency?</p>
              <p className="text-sm text-muted-foreground">Get the nearest ambulance now</p>
            </div>
            <button
              type="button"
              onClick={() => setSosOpen(true)}
              className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold cursor-pointer active:scale-95 transition-transform"
            >
              SOS
            </button>
          </div>

          {/* Quick actions */}
          <div className="grid grid-cols-4 gap-3 mt-5">
            {quickActions.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className="flex flex-col items-center gap-2 text-foreground!">
                <span className="w-14 h-14 rounded-2xl bg-brand-soft text-brand flex items-center justify-center">
                  <Icon size={22} />
                </span>
                <span className="text-xs font-medium">{label}</span>
              </Link>
            ))}
          </div>

          {/* AI assistant */}
          <Link
            to="/assistant"
            className="mt-6 rounded-2xl p-4 flex items-center gap-4 text-white! bg-linear-to-br from-brand to-brand-strong"
          >
            <div className="flex-1">
              <p className="font-semibold flex items-center gap-2"><Sparkles size={16} /> Stay healthy with AI</p>
              <p className="text-sm text-white/80 mt-1">Get personalised health suggestions</p>
            </div>
            <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
              <ChevronRight size={20} />
            </span>
          </Link>

          {/* Recent activity */}
          <SectionHeader title="Recent Activity" />
          <div className={scrollRow}>
            {recentActivity.map((item) => (
              <div key={item.id} className="snap-start shrink-0 w-60 rounded-2xl p-4 bg-card border border-border">
                <p className="font-semibold">{item.hospital}</p>
                <p className="text-sm text-muted-foreground">{item.visit}</p>
                <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-lg bg-brand-soft text-brand">
                  <CalendarDays size={14} /> {item.date}
                </p>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Hospitals */}
      <SectionHeader title={q ? `Hospitals (${matchedHospitals.length})` : "Hospitals Near You"} to="/hospital" />
      {hospitals === null ? (
        <SectionStatus loading text="Finding hospitals near you..." />
      ) : matchedHospitals.length === 0 ? (
        <SectionStatus
          loading={false}
          text={q ? `No hospitals match "${query}".` : coords ? "No hospitals found within 10 km." : "Turn on location to see hospitals near you."}
        />
      ) : (
        <div className={scrollRow}>
          {matchedHospitals.map((hospital) => (
            <Link
              key={hospital.id}
              to={`/hospital/${hospital.id}`}
              className="snap-start shrink-0 w-64 rounded-2xl overflow-hidden bg-card border border-border text-foreground! active:scale-[0.98] transition-transform"
            >
              <div className="h-20 bg-brand-soft text-brand flex items-center justify-center">
                <FaHospital size={30} />
              </div>
              <div className="p-3">
                <p className="font-semibold leading-tight line-clamp-2">{hospital.name}</p>
                <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground font-normal">
                  <span className="flex items-center gap-1 shrink-0"><MapPin size={13} /> {hospital.distanceKm !== null ? formatDistance(hospital.distanceKm) : "—"}</span>
                  <OwnershipBadge place={hospital} />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Doctors */}
      <SectionHeader title={q ? `Doctors (${matchedDoctors.length})` : "Suggested Doctors"} to="/suggestion" />
      {doctors === null ? (
        <SectionStatus loading text="Finding doctors for your health conditions..." />
      ) : matchedDoctors.length === 0 ? (
        <SectionStatus loading={false} text={q ? `No doctors match "${query}".` : "No doctors found near you yet."} />
      ) : (
        <div className={scrollRow}>
          {matchedDoctors.map((doctor) => (
            <Link
              key={doctor.id}
              to={`/hospital/${doctor.id}`}
              className="snap-start shrink-0 w-40 rounded-2xl p-3 bg-card border border-border flex flex-col items-center text-center text-foreground! active:scale-[0.98] transition-transform"
            >
              <span className="w-14 h-14 rounded-full bg-brand-soft text-brand flex items-center justify-center">
                {doctor.kind === "hospital" ? <Building2 size={24} /> : <Stethoscope size={24} />}
              </span>
              <p className="font-semibold text-sm mt-2 leading-tight line-clamp-2">{doctor.name}</p>
              <p className="text-xs text-muted-foreground font-normal mt-0.5">{doctor.doctorTitle}</p>
              <p className="text-xs font-semibold text-brand mt-1">{doctor.distanceKm !== null && formatDistance(doctor.distanceKm)}</p>
            </Link>
          ))}
        </div>
      )}

      <SosDialog open={sosOpen} onOpenChange={setSosOpen} />
    </Page>
  );
};

export default Home;
