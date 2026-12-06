import type {
  AadhaarOtpSent,
  AadhaarStatus,
  Activity,
  Admission,
  BedAvailability,
  BedCategory,
  Booking,
  ChatMessage,
  ChatReply,
  CreateBookingInput,
  CreateEmergencyInput,
  DocumentKind,
  Emergency,
  IntegrationConfig,
  IntegrationEvent,
  MedicalDocument,
  SharedHealthRecord,
  EmergencyDetail,
  MedicineDetail,
  MedicineSearch,
  NotificationList,
  StaffAnalytics,
  StaffDashboard,
  AuthResult,
  DoctorSuggestions,
  EmergencyContact,
  Gender,
  HospitalDetailResult,
  LatLng,
  NearbyHospitals,
  PatientProfile,
  MeResult,
  OtpSent,
  ProfileResult,
  Tokens,
} from "@/types/api";

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1").replace(/\/$/, "");

const ACCESS_KEY = "ms360.accessToken";
const REFRESH_KEY = "ms360.refreshToken";

/** Fired when the session can no longer be refreshed, so the app can go back to login. */
export const SESSION_EXPIRED_EVENT = "ms360:session-expired";

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// ---------- token storage ----------

export const tokenStore = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  save(tokens: Tokens) {
    localStorage.setItem(ACCESS_KEY, tokens.accessToken);
    localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

// ---------- request core ----------

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function rawRequest<T>(method: Method, path: string, body?: unknown, auth = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && tokenStore.access) headers.Authorization = `Bearer ${tokenStore.access}`;

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "Unable to reach the server. Please check your connection.", 0);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const err = json?.error;
    throw new ApiError(
      err?.code || "UNKNOWN_ERROR",
      err?.message || "Something went wrong. Please try again.",
      res.status,
      err?.details,
    );
  }
  return json.data as T;
}

// Several requests may hit TOKEN_EXPIRED at once; refresh only once.
let refreshing: Promise<void> | null = null;

function refreshSession(): Promise<void> {
  if (!refreshing) {
    const refreshToken = tokenStore.refresh;
    refreshing = (async () => {
      if (!refreshToken) throw new ApiError("AUTH_REQUIRED", "Please log in again.", 401);
      // The backend rotates refresh tokens, so always store the new pair
      const { tokens } = await rawRequest<{ tokens: Tokens }>("POST", "/auth/token/refresh", { refreshToken });
      tokenStore.save(tokens);
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

/** Authenticated request that refreshes the access token once on TOKEN_EXPIRED. */
async function authRequest<T>(method: Method, path: string, body?: unknown): Promise<T> {
  try {
    return await rawRequest<T>(method, path, body, true);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "TOKEN_EXPIRED") throw err;
  }

  try {
    await refreshSession();
  } catch (err) {
    tokenStore.clear();
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    throw err;
  }
  return rawRequest<T>(method, path, body, true);
}

// ---------- endpoints ----------

/** { a: 1, b: undefined } -> "?a=1" */
function queryString(params: Record<string, string | number | boolean | undefined>) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined) as [string, string | number | boolean][];
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : "";
}

export interface NearbyHospitalsInput extends LatLng {
  radiusKm?: number;
  type?: "all" | "government" | "private";
  emergencyOnly?: boolean;
  /** Only hospitals reporting a free bed right now */
  bedsOnly?: boolean;
  limit?: number;
}

export interface RegisterPhoneInput {
  phone: string;
  otp: string;
  fullName: string;
  dateOfBirth?: string;
  gender?: Gender;
}

export const api = {
  // Registration
  registerPhoneSendOtp: (phone: string) => rawRequest<OtpSent>("POST", "/auth/register/phone/send-otp", { phone }),
  registerPhoneVerify: (input: RegisterPhoneInput) =>
    rawRequest<AuthResult>("POST", "/auth/register/phone/verify", input),

  // Login
  loginEmail: (email: string, password: string) =>
    rawRequest<AuthResult>("POST", "/auth/login/email", { email, password }),
  loginPhoneSendOtp: (phone: string) => rawRequest<OtpSent>("POST", "/auth/login/phone/send-otp", { phone }),
  loginPhoneVerify: (phone: string, otp: string) =>
    rawRequest<AuthResult>("POST", "/auth/login/phone/verify", { phone, otp }),

  // Session
  me: () => authRequest<MeResult>("GET", "/auth/me"),
  logout: (refreshToken: string) => rawRequest<null>("POST", "/auth/logout", { refreshToken }),

  // Profile
  getProfile: () => authRequest<ProfileResult>("GET", "/users/me/profile"),
  /** Send only the fields to change; null clears an optional field. */
  updateProfile: (patch: Partial<PatientProfile> & { fullName?: string }) =>
    authRequest<ProfileResult>("PATCH", "/users/me/profile", patch),

  // Aadhaar verification (for the logged-in user)
  aadhaarStatus: () => authRequest<AadhaarStatus>("GET", "/users/me/aadhaar"),
  aadhaarSendOtp: (aadhaarNumber: string) =>
    authRequest<AadhaarOtpSent>("POST", "/users/me/aadhaar/send-otp", { aadhaarNumber, consent: true }),
  aadhaarVerifyOtp: (otp: string) => authRequest<AadhaarStatus>("POST", "/users/me/aadhaar/verify-otp", { otp }),

  // Emergency contacts
  addEmergencyContact: (contact: { name: string; relationship: string; phone: string; isPrimary?: boolean }) =>
    authRequest<{ contact: EmergencyContact }>("POST", "/users/me/emergency-contacts", contact),

  // Live hospitals and doctors (OpenStreetMap)
  nearbyHospitals: (input: NearbyHospitalsInput) =>
    authRequest<NearbyHospitals>("GET", `/hospitals/nearby${queryString({ ...input })}`),
  /** `from` adds the distance to the hospital */
  hospital: (id: string, from?: LatLng | null) =>
    authRequest<HospitalDetailResult>("GET", `/hospitals/${encodeURIComponent(id)}${queryString({ lat: from?.lat, lng: from?.lng })}`),
  /** Without a location the backend uses the home location saved in the profile */
  suggestedDoctors: (from?: LatLng | null, radiusKm?: number) =>
    authRequest<DoctorSuggestions>("GET", `/users/me/suggested-doctors${queryString({ lat: from?.lat, lng: from?.lng, radiusKm })}`),

  // Bed bookings
  createBooking: (input: CreateBookingInput) => authRequest<{ booking: Booking }>("POST", "/users/me/bookings", input),
  bookings: () => authRequest<{ bookings: Booking[] }>("GET", "/users/me/bookings"),
  booking: (id: string) => authRequest<{ booking: Booking }>("GET", `/users/me/bookings/${id}`),
  cancelBooking: (id: string) => authRequest<{ booking: Booking }>("POST", `/users/me/bookings/${id}/cancel`),

  // Emergency requests
  createEmergency: (input: CreateEmergencyInput) =>
    authRequest<{ emergency: EmergencyDetail }>("POST", "/users/me/emergencies", input),
  emergency: (id: string) => authRequest<{ emergency: EmergencyDetail }>("GET", `/users/me/emergencies/${id}`),
  cancelEmergency: (id: string) => authRequest<{ emergency: EmergencyDetail }>("POST", `/users/me/emergencies/${id}/cancel`),
  retryEmergency: (id: string) => authRequest<{ emergency: EmergencyDetail }>("POST", `/users/me/emergencies/${id}/retry`),

  activity: () => authRequest<Activity>("GET", "/users/me/activity"),

  // Notifications
  notifications: () => authRequest<NotificationList>("GET", "/notifications"),
  /** No ids marks everything as read */
  markNotificationsRead: (ids: number[] = []) => authRequest<NotificationList>("POST", "/notifications/read", { ids }),

  // Medicines
  searchMedicines: (q: string) => authRequest<MedicineSearch>("GET", `/medicines/search${queryString({ q })}`),
  medicine: (id: number) => authRequest<MedicineDetail>("GET", `/medicines/${id}`),

  // AI assistant
  assistantChat: (messages: ChatMessage[]) => authRequest<ChatReply>("POST", "/users/me/assistant/chat", { messages }),

  // Hospital staff dashboard
  staffDashboard: () => authRequest<StaffDashboard>("GET", "/staff/dashboard"),
  staffSetBeds: (beds: { category: BedCategory; total: number; occupied: number }[]) =>
    authRequest<{ beds: BedAvailability }>("PATCH", "/staff/beds", { beds }),
  staffEmergencyAction: (id: string, action: "accept" | "en_route" | "arrived" | "admit" | "decline", note?: string) =>
    authRequest<{ emergency: Emergency }>("POST", `/staff/emergencies/${id}/${action}`, { note }),
  staffBookingAction: (id: string, action: "admit" | "reject", note?: string) =>
    authRequest<{ booking: Booking }>("POST", `/staff/bookings/${id}/${action}`, { note }),
  staffAdmissions: () => authRequest<{ admissions: Admission[] }>("GET", "/staff/admissions"),
  staffDischarge: (id: string, note?: string) => authRequest<null>("POST", `/staff/admissions/${id}/discharge`, { note }),
  staffAnalytics: (days = 7) => authRequest<StaffAnalytics>("GET", `/staff/analytics?days=${days}`),
};

/** fetch() with the access token, refreshing it once if it expired. For file uploads and downloads. */
async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () =>
    fetch(`${BASE_URL}${path}`, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${tokenStore.access ?? ""}` } }).catch(() => {
      throw new ApiError("NETWORK_ERROR", "Unable to reach the server. Please check your connection.", 0);
    });
  let res = await send();
  if (res.status === 401) {
    await refreshSession();
    res = await send();
  }
  return res;
}

/** Turns an error JSON body into an ApiError. */
async function failure(res: Response): Promise<ApiError> {
  const json = await res.json().catch(() => null);
  return new ApiError(json?.error?.code || "UNKNOWN_ERROR", json?.error?.message || "Something went wrong. Please try again.", res.status);
}

async function blobFrom(path: string): Promise<Blob> {
  const res = await authFetch(path);
  if (!res.ok) throw await failure(res);
  return res.blob();
}

export const records = {
  list: () => authRequest<{ documents: MedicalDocument[] }>("GET", "/users/me/documents"),
  /** Uploads the raw file; the type comes from the file itself */
  upload: async (file: File, meta: { kind: DocumentKind; title: string; documentDate?: string }) => {
    const res = await authFetch(`/users/me/documents${queryString({ ...meta })}`, {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw await failure(new Response(JSON.stringify(json), { status: res.status }));
    return json.data as { document: MedicalDocument };
  },
  remove: (id: string) => authRequest<null>("DELETE", `/users/me/documents/${id}`),
  file: (id: string) => blobFrom(`/users/me/documents/${id}/file`),

  // Hospital staff: records shared with their hospital
  staffRecord: (patientId: string) => authRequest<SharedHealthRecord>("GET", `/staff/patients/${patientId}/record`),
  staffFile: (id: string) => blobFrom(`/staff/documents/${id}/file`),

  // Hospital system (HIS / CRM) connection
  integration: () => authRequest<{ config: IntegrationConfig | null; events: IntegrationEvent[] }>("GET", "/staff/integration"),
  saveIntegration: (input: { endpointUrl: string; enabled: boolean; rotateSecret?: boolean }) =>
    authRequest<{ config: IntegrationConfig }>("PUT", "/staff/integration", input),
  testIntegration: () => authRequest<{ event: IntegrationEvent | null }>("POST", "/staff/integration/test"),
};

/** Opens a file (from records.file / staffFile) in a new tab. */
export function openBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Opens the live-updates stream (Server-Sent Events) with the current access token. */
export async function openEventStream(signal: AbortSignal): Promise<Response> {
  const open = () =>
    fetch(`${BASE_URL}/events`, {
      headers: { Accept: "text/event-stream", Authorization: `Bearer ${tokenStore.access ?? ""}` },
      signal,
    });
  let res = await open();
  if (res.status === 401) {
    await refreshSession();
    res = await open();
  }
  return res;
}

/** User-facing text for any error (backend messages are plain language and safe to show). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong. Please try again.";
}
