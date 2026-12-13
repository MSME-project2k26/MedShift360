// Shapes returned by the MedShift360 backend (see backend/README.md)

export type Gender = "male" | "female" | "other" | "prefer_not_to_say";

export interface User {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: string;
  accountType: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  hasPassword: boolean;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Tokens {
  tokenType: "Bearer";
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface AadhaarStatus {
  status: "not_started" | "otp_sent" | "verified" | "failed";
  isVerified: boolean;
  aadhaarMasked: string | null;
  verifiedAt?: string | null;
  nameMatched?: boolean | null;
  failureReason?: string;
}

export interface OtpSent {
  sentTo: string;
  channel: "sms" | "email";
  expiresInSeconds: number;
  resendAfterSeconds: number;
  devOtp?: string;
}

export interface AadhaarOtpSent {
  status: "otp_sent";
  aadhaarMasked: string;
  expiresInSeconds: number;
}

export interface AuthResult {
  user: User;
  tokens: Tokens;
  aadhaar?: AadhaarStatus;
  nextSteps: string[];
}

export interface MeResult {
  user: User;
  aadhaar: AadhaarStatus;
  nextSteps: string[];
}

export interface Medication {
  name: string;
  dosage?: string;
  frequency?: string;
  timing?: string;
}

export interface PatientProfile {
  dateOfBirth: string | null;
  gender: Gender | null;
  bloodGroup: string | null;
  heightCm: number | null;
  weightKg: number | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  pincode: string | null;
  homeLatitude: number | null;
  homeLongitude: number | null;
  chronicConditions: string[];
  allergies: string[];
  currentMedications: Medication[];
  mobilityAid: string | null;
  hearingImpaired: boolean;
  visionImpaired: boolean;
  livesAlone: boolean;
  abhaNumber: string | null;
  pmjayId: string | null;
  insuranceProvider: string | null;
  insurancePolicyNumber: string | null;
  preferredLanguage: string | null;
  age: number | null;
  isSeniorCitizen: boolean;
  updatedAt: string;
}

export interface EmergencyContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  isPrimary: boolean;
  notifyOnEmergency: boolean;
}

export interface ProfileResult {
  user: User;
  profile: PatientProfile;
  aadhaar: AadhaarStatus;
  emergencyContacts: EmergencyContact[];
  profileCompletion: { percentage: number; missingFields: string[] };
}

/** GET /users/me/medical-summary: compact emergency card for paramedics and admission desks */
export interface MedicalSummary {
  patientId: string;
  fullName: string;
  age: number | null;
  gender: Gender | null;
  isSeniorCitizen: boolean;
  bloodGroup: string | null;
  chronicConditions: string[];
  allergies: string[];
  currentMedications: Medication[];
  mobilityAid: string | null;
  hearingImpaired: boolean;
  visionImpaired: boolean;
  livesAlone: boolean;
  preferredLanguage: string | null;
  identityVerified: boolean;
  insurance: { abhaNumber: string | null; pmjayId: string | null; provider: string | null; policyNumber: string | null };
  primaryEmergencyContact: { name: string; relationship: string; phone: string } | null;
  generatedAt: string;
}

export type InsuranceFields = Pick<PatientProfile, "insuranceProvider" | "insurancePolicyNumber" | "abhaNumber" | "pmjayId">;

// ---------- Nearby hospitals & doctors (live OpenStreetMap data) ----------

export interface LatLng {
  lat: number;
  lng: number;
}

export type Ownership = "government" | "private";

export interface Place {
  /** e.g. "node-123456" */
  id: string;
  name: string;
  /** Name in the local script, when different */
  localName: string | null;
  kind: "hospital" | "clinic" | "doctor" | "dentist";
  ownership: Ownership;
  /** "tagged" in the map data, inferred from the "name", or "assumed" (no government signal) */
  ownershipSource: "tagged" | "name" | "assumed";
  operator: string | null;
  location: LatLng;
  distanceKm: number | null;
  address: string | null;
  district: string | null;
  state: string | null;
  pincode: string | null;
  phone: string | null;
  emergencyPhone: string | null;
  website: string | null;
  email: string | null;
  openingHours: string | null;
  /** true / false when listed, null when the map data does not say */
  emergency: boolean | null;
  beds: number | null;
  specialities: string[];
  wheelchair: string | null;
  description: string | null;
  directionsUrl: string;
  osmUrl: string;
}

export interface DataSource {
  name: string;
  attribution: string;
  license: string;
  url: string;
}

export interface NearbyHospitals {
  origin: LatLng;
  radiusKm: number;
  counts: { all: number; government: number; private: number };
  hospitals: Place[];
  source: DataSource;
}

export interface HospitalDetailResult {
  hospital: Place;
  source: DataSource;
}

export type MatchedBy = "speciality_tag" | "name" | "multi_speciality" | "general";

export interface SuggestedPlace extends Place {
  matchedBy: MatchedBy;
}

export interface DoctorSuggestion {
  specialty: { key: string; label: string; doctorTitle: string };
  forConditions: string[];
  reason: string;
  doctors: SuggestedPlace[];
  hospitals: SuggestedPlace[];
}

export interface DoctorSuggestions {
  conditions: string[];
  location: LatLng & { source: "device" | "home" };
  radiusKm: number;
  suggestions: DoctorSuggestion[];
  disclaimer: string;
  source: DataSource;
  generatedAt: string;
}
