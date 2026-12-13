import type { ReactNode } from "react";
import { Accessibility, Ear, Eye, HeartPulse, Home, Languages, Pill, Printer, ShieldAlert, ShieldCheck } from "lucide-react";
import { Card, ErrorState, InfoRow, LoadingState, Page, PageHeader, SectionLabel } from "@/components/page";
import { EmergencyContactList, PatientSnapshot } from "@/components/patient";
import { useMedicalSummary } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { formatAbha, formatDateTime, formatMedications, formatMobility, listOrEmpty, NOT_ADDED } from "@/lib/format";

const LANGUAGES: Record<string, string> = {
  en: "English", hi: "Hindi", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam",
  mr: "Marathi", bn: "Bengali", gu: "Gujarati", pa: "Punjabi", or: "Odia", ur: "Urdu",
};

const printButton = (
  <button
    type="button"
    onClick={() => window.print()}
    aria-label="Print card"
    className="w-10 h-10 shrink-0 rounded-full bg-card border border-border flex items-center justify-center cursor-pointer print:hidden"
  >
    <Printer size={18} />
  </button>
);

/** Emergency medical card for paramedics and hospital admission desks (GET /users/me/medical-summary). */
const MedicalCard = () => {
  const { data, error, refetch } = useMedicalSummary();

  if (!data) {
    return (
      <Page>
        <PageHeader back title="Medical ID card" />
        {error ? <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} /> : <LoadingState />}
      </Page>
    );
  }

  const { insurance } = data;
  const needs = [
    data.hearingImpaired && { icon: <Ear size={18} />, text: "Hard of hearing. Please speak clearly or write." },
    data.visionImpaired && { icon: <Eye size={18} />, text: "Vision impaired. Please read documents aloud." },
    data.livesAlone && { icon: <Home size={18} />, text: "Lives alone." },
  ].filter(Boolean) as { icon: ReactNode; text: string }[];

  return (
    <Page>
      <PageHeader back title="Medical ID card" subtitle="Show this to paramedics or the admission desk" action={printButton} />

      <div className="rounded-2xl overflow-hidden border border-red-200 dark:border-red-900/60">
        <p className="px-4 py-2 bg-red-600 text-white text-sm font-semibold flex items-center gap-2">
          <HeartPulse size={16} /> Emergency medical information
        </p>
        <PatientSnapshot
          fullName={data.fullName}
          age={data.age}
          gender={data.gender}
          bloodGroup={data.bloodGroup}
          identityVerified={data.identityVerified}
          className="rounded-none border-0"
        >
          {data.isSeniorCitizen && <span className="text-xs text-muted-foreground">Senior citizen</span>}
        </PatientSnapshot>
      </div>

      <SectionLabel>Medical</SectionLabel>
      <Card className="divide-y divide-border">
        <InfoRow icon={<ShieldAlert size={18} />} label="Allergies">
          <span className={data.allergies.length ? "text-red-600 dark:text-red-400" : undefined}>{listOrEmpty(data.allergies)}</span>
        </InfoRow>
        <InfoRow icon={<HeartPulse size={18} />} label="Conditions">{listOrEmpty(data.chronicConditions)}</InfoRow>
        <InfoRow icon={<Pill size={18} />} label="Medications">{formatMedications(data.currentMedications)}</InfoRow>
        <InfoRow icon={<Accessibility size={18} />} label="Mobility">{formatMobility(data.mobilityAid)}</InfoRow>
        {data.preferredLanguage && (
          <InfoRow icon={<Languages size={18} />} label="Preferred language">
            {LANGUAGES[data.preferredLanguage] ?? data.preferredLanguage}
          </InfoRow>
        )}
      </Card>

      {needs.length > 0 && (
        <>
          <SectionLabel>Care needs</SectionLabel>
          <Card className="divide-y divide-border">
            {needs.map((n) => (
              <InfoRow key={n.text} icon={n.icon} label="Note">{n.text}</InfoRow>
            ))}
          </Card>
        </>
      )}

      <SectionLabel>Emergency contact</SectionLabel>
      <EmergencyContactList contacts={data.primaryEmergencyContact ? [{ ...data.primaryEmergencyContact, isPrimary: true }] : []} />

      <SectionLabel>Insurance</SectionLabel>
      <Card className="divide-y divide-border">
        <InfoRow icon={<ShieldCheck size={18} />} label="Provider and policy">
          {insurance.provider || insurance.policyNumber
            ? [insurance.provider, insurance.policyNumber].filter(Boolean).join(" · ")
            : NOT_ADDED}
        </InfoRow>
        <InfoRow icon={<ShieldCheck size={18} />} label="ABHA number">
          {insurance.abhaNumber ? formatAbha(insurance.abhaNumber) : NOT_ADDED}
        </InfoRow>
        {insurance.pmjayId && <InfoRow icon={<ShieldCheck size={18} />} label="PM-JAY ID">{insurance.pmjayId}</InfoRow>}
      </Card>

      <p className="text-[11px] text-muted-foreground text-center mt-5">Generated {formatDateTime(data.generatedAt)}</p>
    </Page>
  );
};

export default MedicalCard;
