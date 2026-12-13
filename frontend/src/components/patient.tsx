import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Phone, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, StatGrid } from "@/components/page";
import { formatBloodGroup, formatGender, formatPhone } from "@/lib/format";
import { cn, initials, telHref } from "@/lib/utils";
import type { Gender } from "@/types/api";

// Patient blocks shared by Profile, the medical card and the emergency screens.

interface PatientSnapshotProps {
  fullName: string;
  age: number | null;
  gender: Gender | null;
  bloodGroup: string | null;
  identityVerified: boolean;
  /** "XXXX XXXX 1234"; when given, shows the Aadhaar line with a Verify link if needed */
  aadhaarMasked?: string | null;
  /** Extra line under the name (a link, a note) */
  children?: ReactNode;
  className?: string;
}

/** Avatar, name, identity status and the age / gender / blood group row */
export function PatientSnapshot({ fullName, age, gender, bloodGroup, identityVerified, aadhaarMasked, children, className }: PatientSnapshotProps) {
  return (
    <Card className={className}>
      <div className="flex items-center gap-4">
        <div className="w-16 h-16 shrink-0 rounded-full bg-brand-soft text-brand text-xl font-semibold flex items-center justify-center">
          {initials(fullName)}
        </div>
        <div className="flex flex-col min-w-0 gap-1">
          <h2 className="font-semibold text-lg leading-tight truncate">{fullName}</h2>
          {identityVerified ? (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              {aadhaarMasked ? `Aadhaar: ${aadhaarMasked}` : "Identity"}
              <Badge className="bg-green-600 text-white rounded-full">Verified</Badge>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              Aadhaar: Not verified
              <Link to="/aadhaar">
                <Badge className="bg-amber-500 text-white rounded-full">Verify</Badge>
              </Link>
            </p>
          )}
          {children}
        </div>
      </div>
      <div className="mt-4 pt-4 border-t border-border">
        <StatGrid
          items={[
            { label: "Age", value: age ?? "—" },
            { label: "Gender", value: formatGender(gender) },
            { label: "Blood group", value: formatBloodGroup(bloodGroup), tone: "danger" },
          ]}
        />
      </div>
    </Card>
  );
}

export interface ContactSummary {
  id?: string;
  name: string;
  relationship: string;
  phone: string;
  isPrimary?: boolean;
}

/** Emergency contacts with one-tap call buttons, primary contact first */
export function EmergencyContactList({ contacts }: { contacts: ContactSummary[] }) {
  if (contacts.length === 0) {
    return (
      <Card className="text-sm text-muted-foreground flex items-center gap-3">
        <UserRound size={18} className="text-brand shrink-0" />
        No emergency contacts added yet.
      </Card>
    );
  }
  const sorted = [...contacts].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
  return (
    <Card className="divide-y divide-border py-1">
      {sorted.map((c) => (
        <div key={c.id ?? c.phone} className="flex items-center gap-3 py-3">
          <div className="w-10 h-10 shrink-0 rounded-full bg-brand-soft text-brand text-sm font-semibold flex items-center justify-center">
            {initials(c.name)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium truncate">
              {c.name}
              {c.isPrimary && <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-brand-soft text-brand">Primary</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              {c.relationship} · {formatPhone(c.phone)}
            </p>
          </div>
          <a
            href={telHref(c.phone)}
            aria-label={`Call ${c.name}`}
            className="w-10 h-10 shrink-0 rounded-full bg-brand text-white! flex items-center justify-center"
          >
            <Phone size={16} />
          </a>
        </div>
      ))}
    </Card>
  );
}

/** Red "Call 108" button (India's free ambulance number) */
export function Call108Button({ className, label = "Call 108" }: { className?: string; label?: string }) {
  return (
    <a
      href="tel:108"
      className={cn("h-12 rounded-xl bg-red-600 text-white! font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform", className)}
    >
      <Phone size={18} /> {label}
    </a>
  );
}
