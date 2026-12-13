import { useMemo } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BellRing, Building2, ChevronRight, CircleCheck, IdCard, Info, Lightbulb, Sparkles, Stethoscope, TriangleAlert } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Card, ErrorState, LoadingState, Page, PageHeader, SectionLabel } from "@/components/page";
import { useNearbyHospitals, useProfile, useSuggestedDoctors } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { lifestyleTips, profileAlerts } from "@/lib/insights";
import { useCurrentLocation } from "@/lib/location";
import { formatDistance } from "@/lib/format";

/** One insight line: icon, bold title, text and an optional link */
function InsightRow({ icon, title, children, to, action }: { icon: ReactNode; title: string; children: ReactNode; to?: string; action?: string }) {
  return (
    <div className="flex gap-3 py-3 first:pt-0 last:pb-0">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{title}</p>
        <div className="text-muted-foreground">{children}</div>
        {to && action && (
          <Link to={to} className="inline-flex items-center gap-0.5 mt-1 text-sm">
            {action} <ChevronRight size={14} />
          </Link>
        )}
      </div>
    </div>
  );
}

const pending = (text: string) => (
  <span className="flex items-center gap-1.5">
    <Spinner className="size-3.5" /> {text}
  </span>
);

/** Personal health suggestions built from the patient's profile and live nearby places. */
const AiAssistant = () => {
  const { coords, located } = useCurrentLocation();
  const profileQuery = useProfile();
  // Same cache keys as Home and Hospitals, so these usually load instantly
  const hospitalsQuery = useNearbyHospitals(coords ? { ...coords, radiusKm: 10, limit: 10 } : null);
  const doctorsQuery = useSuggestedDoctors(coords, 10, located);

  const profile = profileQuery.data;
  const tips = useMemo(() => lifestyleTips(profile?.profile.chronicConditions ?? []), [profile]);
  const alerts = useMemo(() => (profile ? profileAlerts(profile) : []), [profile]);

  if (!profile) {
    return (
      <Page>
        <PageHeader back title="Health assistant" />
        {profileQuery.error ? (
          <ErrorState message={errorMessage(profileQuery.error)} onRetry={() => void profileQuery.refetch()} />
        ) : (
          <LoadingState text="Reading your health profile..." />
        )}
      </Page>
    );
  }

  const nearest = hospitalsQuery.data?.hospitals[0];
  const suggestion = doctorsQuery.data?.suggestions.find((s) => s.doctors.length > 0);
  const doctor = suggestion?.doctors[0];
  const { percentage } = profile.profileCompletion;

  return (
    <Page>
      <PageHeader back title="Health assistant" subtitle="Suggestions based on your health profile" />

      {/* Readiness summary */}
      <div className="relative overflow-hidden rounded-2xl p-5 text-white bg-linear-to-br from-brand to-brand-strong shadow-lg shadow-brand/25">
        <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-white/10" />
        <p className="relative text-sm text-white/80 flex items-center gap-2"><Sparkles size={16} /> Emergency readiness</p>
        <p className="relative text-4xl font-semibold mt-1">{percentage}%</p>
        <div className="relative mt-3 h-1.5 rounded-full bg-white/25 overflow-hidden">
          <div className="h-full bg-[#fff] rounded-full" style={{ width: `${percentage}%` }} />
        </div>
        <p className="relative text-sm text-white/80 mt-3">
          {alerts.length ? `${alerts.length} thing${alerts.length > 1 ? "s" : ""} to update before an emergency` : "Your profile is ready for an emergency"}
        </p>
      </div>

      <Link to="/medical-card" className="mt-3 rounded-2xl p-4 bg-card border border-border flex items-center gap-3 text-foreground!">
        <span className="w-10 h-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center"><IdCard size={20} /></span>
        <span className="flex-1">
          <span className="block font-semibold">Medical ID card</span>
          <span className="block text-xs text-muted-foreground font-normal">Your details for paramedics</span>
        </span>
        <ChevronRight size={18} className="text-muted-foreground" />
      </Link>

      <SectionLabel>Insights for you</SectionLabel>
      <Card className="divide-y divide-border bg-linear-to-br from-brand-soft to-card">
        <InsightRow icon={<Lightbulb size={20} className="text-brand" />} title="Lifestyle tips">
          <ul className="list-disc pl-4 space-y-1 mt-0.5">
            {tips.map((tip) => <li key={tip}>{tip}</li>)}
          </ul>
        </InsightRow>

        <InsightRow
          icon={<Building2 size={20} className="text-brand" />}
          title="Nearest hospital"
          to={nearest ? `/hospital/${nearest.id}` : undefined}
          action="View hospital"
        >
          {nearest
            ? `${nearest.name}, ${nearest.distanceKm !== null ? `${formatDistance(nearest.distanceKm)} away` : "distance unknown"}`
            : located && !coords
              ? "Turn on location to find hospitals near you."
              : hospitalsQuery.isError
                ? "Could not load hospitals right now."
                : hospitalsQuery.data
                  ? "No hospitals found within 10 km."
                  : pending("Finding the nearest hospital...")}
        </InsightRow>

        <InsightRow
          icon={<Stethoscope size={20} className="text-brand" />}
          title="Doctor suggestion"
          to={doctor ? `/hospital/${doctor.id}` : "/suggestion"}
          action={doctor ? "View clinic" : "See suggestions"}
        >
          {doctor && suggestion
            ? `${suggestion.specialty.doctorTitle}: ${doctor.name}${doctor.distanceKm !== null ? `, ${formatDistance(doctor.distanceKm)} away` : ""}`
            : doctorsQuery.isError
              ? errorMessage(doctorsQuery.error)
              : doctorsQuery.data
                ? "No matching clinic found nearby yet."
                : pending("Matching doctors to your conditions...")}
        </InsightRow>
      </Card>

      <SectionLabel>Alerts</SectionLabel>
      <Card className="divide-y divide-border">
        {alerts.length === 0 ? (
          <InsightRow icon={<CircleCheck size={20} className="text-green-600" />} title="All set">
            Your emergency details are complete.
          </InsightRow>
        ) : (
          alerts.map((a) => (
            <InsightRow
              key={a.id}
              icon={a.tone === "warning" ? <TriangleAlert size={20} className="text-amber-500" /> : <BellRing size={20} className="text-brand" />}
              title={a.title}
              to={a.to}
              action={a.action}
            >
              {a.text}
            </InsightRow>
          ))
        )}
      </Card>

      <p className="mt-6 text-xs text-muted-foreground flex gap-2">
        <Info size={14} className="shrink-0 mt-0.5" />
        These suggestions are general guidance from your profile, not a diagnosis. Please consult a doctor for medical advice.
      </p>
    </Page>
  );
};

export default AiAssistant;
