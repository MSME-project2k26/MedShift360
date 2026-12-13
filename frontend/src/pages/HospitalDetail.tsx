import { useParams } from "react-router-dom";
import { Accessibility, BedDouble, Clock, Globe, Mail, MapPin, Navigation, Phone, Siren, Stethoscope, Building2 } from "lucide-react";
import SmallMap from "@/components/ui/smallMap";
import { BackButton, Card, ErrorState, InfoRow, LoadingState, Page } from "@/components/page";
import { EmergencyBadge, OwnershipBadge } from "@/components/PlaceCard";
import { useHospital } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { formatDistance, prettify } from "@/lib/format";
import { useCurrentLocation } from "@/lib/location";
import { telHref } from "@/lib/utils";

const KIND_LABEL = { hospital: "Hospital", clinic: "Clinic", doctor: "Doctor's clinic", dentist: "Dental clinic" };

const HospitalDetail = () => {
  const { id = "" } = useParams();
  const { coords, located } = useCurrentLocation();
  // Wait for the location fix (or its failure) so the distance can be shown
  const { data, error, refetch } = useHospital(id, coords, located);

  if (!data) {
    return (
      <Page>
        <BackButton />
        {error ? <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} /> : <LoadingState />}
      </Page>
    );
  }

  const h = data.hospital;
  const phones = h.phone ? h.phone.split(/[;,/]/).map((p) => p.trim()).filter(Boolean) : [];

  return (
    <Page>
      <BackButton />

      <div className="mt-4 flex gap-3">
        <span className="w-14 h-14 shrink-0 rounded-2xl bg-brand-soft text-brand flex items-center justify-center">
          {h.kind === "hospital" ? <Building2 size={26} /> : <Stethoscope size={26} />}
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-tight">{h.name}</h1>
          {h.localName && <p className="text-sm text-muted-foreground">{h.localName}</p>}
          <div className="flex flex-wrap gap-1.5 mt-2">
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted">{KIND_LABEL[h.kind]}</span>
            {h.kind === "hospital" && <OwnershipBadge place={h} />}
            {h.emergency && <EmergencyBadge />}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-5">
        {phones.length ? (
          <a href={telHref(phones[0])} className="h-11 rounded-xl bg-brand text-white! font-semibold flex items-center justify-center gap-2">
            <Phone size={16} /> Call
          </a>
        ) : (
          <a href="tel:108" className="h-11 rounded-xl bg-red-600 text-white! font-semibold flex items-center justify-center gap-2">
            <Siren size={16} /> Call 108
          </a>
        )}
        <a
          href={h.directionsUrl}
          target="_blank"
          rel="noreferrer"
          className="h-11 rounded-xl bg-brand-soft text-brand! font-semibold flex items-center justify-center gap-2"
        >
          <Navigation size={16} /> Directions
        </a>
      </div>

      <SmallMap center={h.location} className="mt-4" />

      <Card className="mt-4 divide-y divide-border">
        <InfoRow icon={<MapPin size={18} />} label={h.distanceKm !== null ? `Address · ${formatDistance(h.distanceKm)} away` : "Address"}>
          {h.address || [h.district, h.state, h.pincode].filter(Boolean).join(", ") || "Not listed"}
        </InfoRow>
        {phones.length > 0 && (
          <InfoRow icon={<Phone size={18} />} label="Phone">
            <div className="flex flex-col">
              {phones.map((p) => (
                <a key={p} href={telHref(p)} className="text-brand!">{p}</a>
              ))}
            </div>
          </InfoRow>
        )}
        {h.emergencyPhone && (
          <InfoRow icon={<Siren size={18} />} label="Emergency phone">
            <a href={telHref(h.emergencyPhone)} className="text-brand!">{h.emergencyPhone}</a>
          </InfoRow>
        )}
        {h.openingHours && (
          <InfoRow icon={<Clock size={18} />} label="Opening hours">
            {h.openingHours === "24/7" ? "Open 24 hours" : h.openingHours}
          </InfoRow>
        )}
        {h.beds !== null && (
          <InfoRow icon={<BedDouble size={18} />} label="Beds">{h.beds}</InfoRow>
        )}
        {h.specialities.length > 0 && (
          <InfoRow icon={<Stethoscope size={18} />} label="Specialities">
            <div className="flex flex-wrap gap-1.5 mt-1">
              {h.specialities.map((s) => (
                <span key={s} className="text-xs px-2 py-1 rounded-lg bg-brand-soft text-brand">{prettify(s)}</span>
              ))}
            </div>
          </InfoRow>
        )}
        {h.wheelchair && (
          <InfoRow icon={<Accessibility size={18} />} label="Wheelchair access">
            {h.wheelchair === "yes" ? "Yes" : h.wheelchair === "no" ? "No" : prettify(h.wheelchair)}
          </InfoRow>
        )}
        {h.website && (
          <InfoRow icon={<Globe size={18} />} label="Website">
            <a href={h.website.startsWith("http") ? h.website : `https://${h.website}`} target="_blank" rel="noreferrer" className="text-brand!">
              {h.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </a>
          </InfoRow>
        )}
        {h.email && (
          <InfoRow icon={<Mail size={18} />} label="Email">
            <a href={`mailto:${h.email}`} className="text-brand!">{h.email}</a>
          </InfoRow>
        )}
        {h.operator && <InfoRow icon={<Building2 size={18} />} label="Run by">{h.operator}</InfoRow>}
      </Card>

      {h.description && <p className="mt-4 text-sm text-muted-foreground">{h.description}</p>}

      <p className="text-[11px] text-muted-foreground text-center mt-5">
        {h.ownershipSource === "assumed" && "Ownership is not listed for this hospital. "}
        Details from{" "}
        <a href={h.osmUrl} target="_blank" rel="noreferrer" className="underline">{data.source.attribution}</a>. Please call to
        confirm before visiting.
      </p>

    </Page>
  );
};

export default HospitalDetail;
