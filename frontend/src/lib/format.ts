import type { Gender, Medication } from "@/types/api";

/** Placeholder for optional profile fields the patient has not filled in */
export const NOT_ADDED = "Not added";

const GENDER_LABELS: Record<Gender, string> = {
  male: "Male",
  female: "Female",
  other: "Other",
  prefer_not_to_say: "—",
};

const MOBILITY_LABELS: Record<string, string> = {
  none: "No aid needed",
  walking_stick: "Walking stick",
  walker: "Walker",
  wheelchair: "Wheelchair",
  bedridden: "Bedridden",
};

/** Profile field names (from `profileCompletion.missingFields`) in plain words */
const FIELD_LABELS: Record<string, string> = {
  dateOfBirth: "Date of birth",
  gender: "Gender",
  bloodGroup: "Blood group",
  addressLine1: "Address",
  city: "City",
  state: "State",
  pincode: "Pincode",
  chronicConditions: "Health conditions",
  allergies: "Allergies",
  emergencyContacts: "Emergency contact",
  aadhaarVerification: "Aadhaar verification",
};

export const formatGender = (gender: Gender | null) => (gender ? GENDER_LABELS[gender] : "—");

export const formatBloodGroup = (group: string | null) => (group && group !== "unknown" ? group : "—");

export const formatMobility = (aid: string | null) => (aid ? (MOBILITY_LABELS[aid] ?? prettify(aid)) : NOT_ADDED);

export const listOrEmpty = (items: string[]) => (items.length ? items.join(", ") : NOT_ADDED);

export const formatMedications = (meds: Medication[]) =>
  meds.length ? meds.map((m) => (m.dosage ? `${m.name} (${m.dosage})` : m.name)).join(", ") : NOT_ADDED;

/** "+919876543210" -> "+91 98765 43210" */
export const formatPhone = (phone: string) => phone.replace(/^\+91(\d{5})(\d{5})$/, "+91 $1 $2");

/** "12345678901234" -> "12-3456-7890-1234" (ABHA card format) */
export const formatAbha = (abha: string) => abha.replace(/^(\d{2})(\d{4})(\d{4})(\d{4})$/, "$1-$2-$3-$4");

/** "multi speciality" / "cardiac_surgery" -> "Multi speciality" / "Cardiac surgery" */
export function prettify(value: string) {
  const text = value.trim().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "chronicConditions" -> "Health conditions" (falls back to "Chronic conditions") */
export function fieldLabel(field: string) {
  return FIELD_LABELS[field] ?? prettify(field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
}

/** "₹3,099" */
export const formatRupees = (amount: number) =>
  amount.toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** "12 Dec 2026, 4:30 pm" */
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** 0.04 -> "Under 100 m", 0.6 -> "600 m", 3.3 -> "3.3 km". The backend rounds to 0.1 km. */
export function formatDistance(km: number) {
  if (km < 0.1) return "Under 100 m";
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km} km`;
}
