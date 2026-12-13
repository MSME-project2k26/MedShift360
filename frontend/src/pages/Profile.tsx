import { Link } from "react-router-dom";
import { Accessibility, ChevronRight, HeartPulse, House, IdCard, Mail, MapPin, Phone, Pill, Settings, ShieldAlert, Sparkles } from "lucide-react";
import { Card, ErrorState, HeaderIconLink, InfoRow, LoadingState, Page, PageHeader, SectionLabel } from "@/components/page";
import { EmergencyContactList, PatientSnapshot } from "@/components/patient";
import { useProfile } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { formatMedications, formatMobility, formatPhone, listOrEmpty, NOT_ADDED } from "@/lib/format";

const settingsLink = <HeaderIconLink to="/settings" label="Settings" icon={Settings} />;

const Profile = () => {
  const { data, error, refetch } = useProfile();

  if (!data) {
    return (
      <Page>
        <PageHeader title="Profile" action={settingsLink} />
        {error ? <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} /> : <LoadingState />}
      </Page>
    );
  }

  const { user, profile, aadhaar, emergencyContacts, profileCompletion } = data;
  const address = [profile.addressLine1, profile.addressLine2, profile.city, profile.state, profile.pincode].filter(Boolean).join(", ");
  const area = [profile.district || profile.city, profile.state].filter(Boolean).join(", ");

  return (
    <Page>
      <PageHeader title="Profile" action={settingsLink} />

      <PatientSnapshot
        fullName={user.fullName}
        age={profile.age}
        gender={profile.gender}
        bloodGroup={profile.bloodGroup}
        identityVerified={aadhaar.isVerified}
        aadhaarMasked={aadhaar.aadhaarMasked}
      >
        <Link to="/suggestion" className="text-sm flex items-center gap-1 w-max">
          View suggested doctors <ChevronRight size={16} />
        </Link>
      </PatientSnapshot>

      <div className="grid grid-cols-2 gap-3 mt-3">
        <div className="rounded-2xl p-4 bg-brand-soft">
          <p className="text-xs text-muted-foreground">Profile complete</p>
          <p className="text-2xl font-semibold text-brand">{profileCompletion.percentage}%</p>
          <div
            role="progressbar"
            aria-valuenow={profileCompletion.percentage}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Profile completion"
            className="mt-2 h-1.5 rounded-full bg-card overflow-hidden"
          >
            <div className="h-full bg-brand rounded-full" style={{ width: `${profileCompletion.percentage}%` }} />
          </div>
        </div>
        <Link to="/medical-card" className="rounded-2xl p-4 bg-card border border-border flex flex-col justify-between text-foreground!">
          <IdCard size={24} className="text-brand" />
          <span className="font-semibold leading-tight flex items-center justify-between">
            Medical ID card <ChevronRight size={16} className="text-muted-foreground" />
          </span>
        </Link>
      </div>

      <SectionLabel>Health information</SectionLabel>
      <Card className="divide-y divide-border">
        <InfoRow icon={<HeartPulse size={18} />} label="Medical conditions">{listOrEmpty(profile.chronicConditions)}</InfoRow>
        <InfoRow icon={<Pill size={18} />} label="Current medications">{formatMedications(profile.currentMedications)}</InfoRow>
        <InfoRow icon={<ShieldAlert size={18} />} label="Allergies">{listOrEmpty(profile.allergies)}</InfoRow>
        {profile.mobilityAid && profile.mobilityAid !== "none" && (
          <InfoRow icon={<Accessibility size={18} />} label="Mobility">{formatMobility(profile.mobilityAid)}</InfoRow>
        )}
      </Card>

      <SectionLabel>Personal details</SectionLabel>
      <Card className="divide-y divide-border">
        <InfoRow icon={<House size={18} />} label="Residential address">{address || NOT_ADDED}</InfoRow>
        <InfoRow icon={<MapPin size={18} />} label="Area">{area || NOT_ADDED}</InfoRow>
        {user.phone && <InfoRow icon={<Phone size={18} />} label="Mobile">{formatPhone(user.phone)}</InfoRow>}
        {user.email && <InfoRow icon={<Mail size={18} />} label="Email">{user.email}</InfoRow>}
      </Card>

      <SectionLabel>Emergency contacts</SectionLabel>
      <EmergencyContactList contacts={emergencyContacts} />

      <Link
        to="/assistant"
        className="mt-6 rounded-2xl p-4 flex items-center gap-4 text-white! bg-linear-to-br from-brand to-brand-strong"
      >
        <div className="flex-1">
          <p className="font-semibold flex items-center gap-2"><Sparkles size={16} /> Health insights</p>
          <p className="text-sm text-white/80 mt-1">Tips and alerts based on your profile</p>
        </div>
        <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
          <ChevronRight size={20} />
        </span>
      </Link>
    </Page>
  );
};

export default Profile;
