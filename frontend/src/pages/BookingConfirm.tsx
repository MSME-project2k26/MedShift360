import type { ReactNode } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { CircleCheck, IdCard, Info, MessageSquareText, Navigation, Phone, Share2 } from "lucide-react";
import { Card, ErrorState, LoadingState, Page, PageHeader } from "@/components/page";
import { Call108Button } from "@/components/patient";
import { PlaceCard } from "@/components/PlaceCard";
import { useHospital, useProfile } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCurrentLocation } from "@/lib/location";
import { telHref } from "@/lib/utils";
import type { LatLng } from "@/types/api";
import { formatDistance } from "@/lib/format";

const canShare = typeof navigator !== "undefined" && "share" in navigator;

function Step({ n, title, text, children }: { n: number; title: string; text: string; children: ReactNode }) {
  return (
    <Card className="flex gap-3">
      <span className="w-7 h-7 shrink-0 rounded-full bg-red-600 text-white text-sm font-semibold flex items-center justify-center">{n}</span>
      <div className="flex-1 min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
        <div className="mt-3">{children}</div>
      </div>
    </Card>
  );
}

const secondaryBtn = "h-11 rounded-xl bg-brand-soft text-brand! font-semibold flex items-center justify-center gap-2 cursor-pointer w-full";

function emergencyMessage(name: string, hospital: string, at: LatLng | null) {
  const where = at ? ` My location: https://maps.google.com/?q=${at.lat},${at.lng}` : "";
  return `EMERGENCY: ${name} needs medical help and is going to ${hospital}.${where}`;
}

/** Next steps after choosing a hospital on the emergency screen. */
const BookingConfirm = () => {
  const [params] = useSearchParams();
  const id = params.get("hospital") ?? "";
  const { user } = useAuth();
  const { coords, located } = useCurrentLocation();
  const { data, error, refetch } = useHospital(id, coords, located);
  const { data: profile } = useProfile();

  if (!id) return <Navigate to="/ambulance" replace />;

  if (!data) {
    return (
      <Page nav={false}>
        <PageHeader back title="Emergency plan" />
        {error ? <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} /> : <LoadingState />}
      </Page>
    );
  }

  const h = data.hospital;
  const hospitalPhone = h.emergencyPhone ?? h.phone;
  const contact = profile?.emergencyContacts.find((c) => c.isPrimary) ?? profile?.emergencyContacts[0];
  const message = emergencyMessage(user?.fullName ?? "I", h.name, coords);

  const share = () => {
    navigator.share({ title: "Emergency", text: message }).catch(() => undefined);
  };

  return (
    <Page nav={false}>
      <PageHeader back title="Emergency plan ready" subtitle="Follow these steps now" />

      <div className="flex items-center gap-3 rounded-2xl p-4 bg-green-50 dark:bg-green-950/40 border border-green-100 dark:border-green-900/50">
        <CircleCheck size={28} className="text-green-600 shrink-0" />
        <p className="text-sm">
          Heading to <span className="font-semibold">{h.name}</span>
          {h.distanceKm !== null && <>, {formatDistance(h.distanceKm)} away</>}.
        </p>
      </div>

      <div className="mt-4 flex flex-col gap-3">
        <Step n={1} title="Call an ambulance" text={`Tell 108 your location and that you are going to ${h.name}.`}>
          <Call108Button />
        </Step>

        <Step n={2} title="Alert the hospital" text="Call ahead so the emergency team can get ready.">
          {hospitalPhone ? (
            <a href={telHref(hospitalPhone)} className={secondaryBtn}>
              <Phone size={16} /> Call hospital
            </a>
          ) : (
            <p className="text-sm text-muted-foreground rounded-xl bg-muted p-3">This hospital has no phone number listed.</p>
          )}
        </Step>

        <Step n={3} title="Tell your family" text="Send your location and the hospital name.">
          <div className="flex flex-col gap-2">
            {contact && (
              <a href={`sms:${contact.phone}?&body=${encodeURIComponent(message)}`} className={secondaryBtn}>
                <MessageSquareText size={16} /> Text {contact.name}
              </a>
            )}
            {canShare && (
              <button type="button" onClick={share} className={secondaryBtn}>
                <Share2 size={16} /> Share location
              </button>
            )}
            {!contact && !canShare && <p className="text-sm text-muted-foreground">Add an emergency contact to message them quickly.</p>}
          </div>
        </Step>

        <Step n={4} title="Get directions" text="Open the route in your maps app.">
          <a href={h.directionsUrl} target="_blank" rel="noreferrer" className={secondaryBtn}>
            <Navigation size={16} /> Directions
          </a>
        </Step>
      </div>

      <h2 className="font-semibold mt-7 mb-3">Hospital</h2>
      <PlaceCard place={h} />

      <Link to="/medical-card" className="mt-3 rounded-2xl p-4 bg-card border border-border flex items-center gap-3 text-foreground!">
        <IdCard size={20} className="text-brand" />
        <span className="flex-1 font-semibold">Show your medical ID card</span>
      </Link>

      <p className="mt-6 text-xs text-muted-foreground flex gap-2">
        <Info size={14} className="shrink-0 mt-0.5" />
        MedShift360 cannot send an ambulance yet. Calling 108 connects you to the nearest government ambulance.
      </p>

      <Link to="/home" className="signup-btn block text-center text-white!">Back to home</Link>
    </Page>
  );
};

export default BookingConfirm;
