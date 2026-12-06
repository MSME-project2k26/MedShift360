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
  /** National Hospital Directory facility type, e.g. "District Hospital" */
  facilityType: string | null;
  directionsUrl: string;
  /** "osm" = OpenStreetMap, "nhd" = National Hospital Directory (government) */
  source: "osm" | "nhd";
  sourceUrl: string;
  osmUrl: string | null;
  /** Live bed availability; null when the hospital does not report beds in MedShift360 */
  liveBeds?: LiveBeds | null;
}

// ---------- Beds ----------

export type BedCategory = "general" | "icu" | "oxygen" | "ventilator" | "pediatric" | "maternity" | "emergency";

export interface BedCount {
  category: BedCategory;
  label: string;
  total: number;
  occupied: number;
  reserved: number;
  available: number;
}

export interface BedAvailability {
  categories: BedCount[];
  totals: { total: number; occupied: number; reserved: number; available: number };
  updatedAt: string | null;
}

export interface LiveBeds extends BedAvailability {
  hospitalId: string;
  acceptsBookings: boolean;
  isDemo: boolean;
}

/** Short hospital summary inside bookings and emergencies */
export interface HospitalSummary {
  id: string;
  externalId: string;
  name: string;
  address: string | null;
  district: string | null;
  phone: string | null;
  emergencyPhone: string | null;
  ownership: Ownership;
  location: LatLng;
  directionsUrl: string;
  acceptsBookings: boolean;
  isDemo: boolean;
}

/** Patient details shown to hospital staff */
export interface PatientSummary {
  id: string;
  fullName: string;
  phone: string | null;
  dateOfBirth: string | null;
  gender: Gender | null;
  bloodGroup: string | null;
  chronicConditions: string[];
  allergies: string[];
  currentMedications: Medication[];
  mobilityAid: string | null;
}

export interface StatusStep {
  from: string | null;
  to: string;
  note: string | null;
  at: string;
}

// ---------- Bookings ----------

export type BookingStatus = "confirmed" | "admitted" | "completed" | "cancelled" | "rejected" | "expired";

export interface Booking {
  id: string;
  reference: string;
  status: BookingStatus;
  bedCategory: BedCategory;
  bedCategoryLabel: string;
  reason: string;
  admissionDate: string;
  notes: string | null;
  staffNote: string | null;
  shareRecords: boolean;
  hisSync?: IntegrationEvent | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  hospital: HospitalSummary;
  history?: StatusStep[];
  patient?: PatientSummary;
}

export interface CreateBookingInput {
  hospitalId: string;
  bedCategory: BedCategory;
  reason: string;
  admissionDate: string;
  notes?: string;
  shareRecords?: boolean;
}

// ---------- Emergencies ----------

export type EmergencyStatus =
  | "searching"
  | "assigned"
  | "accepted"
  | "en_route"
  | "arrived"
  | "admitted"
  | "no_hospital"
  | "cancelled"
  | "closed";

export type EmergencyCondition =
  | "chest_pain"
  | "stroke"
  | "breathing"
  | "unconscious"
  | "accident"
  | "bleeding"
  | "burns"
  | "poisoning"
  | "seizure"
  | "pregnancy"
  | "fall"
  | "high_fever"
  | "child_illness"
  | "other";

export interface Route {
  distanceKm: number;
  durationMinutes: number;
  /** [lat, lng] points */
  geometry: [number, number][];
  estimated: boolean;
}

export interface Emergency {
  id: string;
  reference: string;
  status: EmergencyStatus;
  statusText: string;
  priority: 1 | 2 | 3 | 4;
  priorityLabel: string;
  condition: EmergencyCondition;
  conditionLabel: string;
  symptoms: string[];
  description: string | null;
  isConscious: boolean;
  breathingDifficulty: boolean;
  severeBleeding: boolean;
  location: LatLng;
  locationNote: string | null;
  bedCategory: BedCategory | null;
  bedCategoryLabel: string | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  assignedAt: string | null;
  staffNote: string | null;
  hospitalsTried: number;
  /** Patient consented to share their health record with the hospital */
  shareRecords: boolean;
  /** Staff view: last delivery to the hospital's own system */
  hisSync?: IntegrationEvent | null;
  createdAt: string;
  updatedAt: string;
  hospital: HospitalSummary | null;
  patient?: PatientSummary;
}

export interface EmergencyDetail extends Emergency {
  route: Route | null;
  history: StatusStep[];
  nearbyEmergencyHospitals: Place[];
}

export interface CreateEmergencyInput extends LatLng {
  condition: EmergencyCondition;
  locationNote?: string;
  symptoms?: string[];
  description?: string;
  isConscious: boolean;
  breathingDifficulty: boolean;
  severeBleeding: boolean;
  shareRecords?: boolean;
}

export type ActivityItem =
  | { kind: "booking"; id: string; at: string; status: string; booking: Booking }
  | { kind: "emergency"; id: string; at: string; status: string; emergency: Emergency };

export interface Activity {
  activeEmergency: Emergency | null;
  activeBooking: Booking | null;
  items: ActivityItem[];
}

// ---------- Notifications ----------

export interface AppNotification {
  id: number;
  type: string;
  title: string;
  body: string;
  data: { bookingId?: string; emergencyId?: string; admissionId?: string };
  readAt: string | null;
  createdAt: string;
}

export interface NotificationList {
  notifications: AppNotification[];
  unreadCount: number;
}

// ---------- Medicines ----------

export interface Medicine {
  id: number;
  name: string;
  manufacturer: string | null;
  priceInr: number | null;
  packSize: string | null;
  composition: string | null;
  type: string | null;
}

export interface MedicineSource {
  name: string;
  attribution: string;
  url: string;
}

export interface MedicineSearch {
  query: string;
  medicines: Medicine[];
  source: MedicineSource;
}

export interface MedicineDetail {
  medicine: Medicine;
  alternatives: Medicine[];
  note: string;
  source: MedicineSource;
}

// ---------- AI assistant ----------

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatReply {
  reply: string;
  refused: boolean;
  truncated?: boolean;
}

// ---------- Medical records ----------

export type DocumentKind = "lab_report" | "prescription" | "discharge_summary" | "scan" | "vaccination" | "other";

export interface MedicalDocument {
  id: string;
  kind: DocumentKind;
  kindLabel: string;
  title: string;
  documentDate: string | null;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

/** A patient's health record as shared with a hospital */
export interface SharedHealthRecord {
  patient: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    dateOfBirth: string | null;
    age: number | null;
    gender: Gender | null;
    bloodGroup: string | null;
    heightCm: number | null;
    weightKg: number | null;
    address: string | null;
    chronicConditions: string[];
    allergies: string[];
    currentMedications: Medication[];
    disabilities: string[];
    mobilityAid: string | null;
    hearingImpaired: boolean;
    visionImpaired: boolean;
    livesAlone: boolean;
    abhaNumber: string | null;
    pmjayId: string | null;
    insuranceProvider: string | null;
    preferredLanguage: string | null;
  };
  emergencyContacts: { name: string; relationship: string; phone: string; isPrimary: boolean }[];
  documents: MedicalDocument[];
}

// ---------- Hospital system (HIS / CRM) integration ----------

export interface IntegrationEvent {
  id: number;
  event: string;
  entityType: "emergency" | "booking" | "test";
  entityId: string | null;
  status: "delivered" | "failed";
  httpStatus: number | null;
  error: string | null;
  attempts: number;
  durationMs: number | null;
  resourceCount: number | null;
  createdAt: string;
}

export interface IntegrationConfig {
  endpointUrl: string;
  enabled: boolean;
  secretHint: string;
  /** Only returned when the secret is new */
  secret?: string;
  updatedAt: string;
}

// ---------- Staff dashboard ----------

export interface Admission {
  id: string;
  status: "admitted" | "discharged";
  bedCategory: BedCategory;
  bedCategoryLabel: string;
  from: "emergency" | "booking" | "walk_in";
  admittedAt: string;
  dischargedAt: string | null;
  dischargeNote: string | null;
  patient: PatientSummary | null;
}

export interface StaffAnalytics {
  days: number;
  availability: BedAvailability;
  occupancyPercent: number | null;
  occupancyTrend: { date: string; occupancyPercent: number | null }[];
  bookings: { total: number; byStatus: Record<string, number> };
  emergencies: { total: number; byStatus: Record<string, number>; byPriority: Record<string, number> };
  admissions: number;
  discharges: number;
}

export interface StaffDashboard {
  staff: { role: "staff" | "admin"; designation: string | null };
  hospital: HospitalSummary;
  beds: BedAvailability;
  emergencies: Emergency[];
  bookings: Booking[];
  admissions: Admission[];
  analytics: StaffAnalytics;
  integration: { config: IntegrationConfig | null; events: IntegrationEvent[] };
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
  counts: { all: number; government: number; private: number; withLiveBeds: number };
  hospitals: Place[];
  /** true when OpenStreetMap was unreachable and only government directory hospitals are listed */
  partial: boolean;
  source: DataSource;
  sources: DataSource[];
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
