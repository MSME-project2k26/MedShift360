# MedShift360 Backend API

Node.js + Express + Supabase (PostgreSQL) backend for registration, login, Aadhaar verification, patient profiles, live hospital search with bed availability, bed bookings, emergency requests, the hospital staff dashboard, medicine prices and the AI health assistant. Every response is JSON in one standard format, so the frontend can rely on it. Live changes are pushed to open apps over Server-Sent Events.

## 1. Setup

1. **Create a Supabase project** at https://supabase.com.
2. **Create the tables:** Supabase Dashboard → SQL Editor → paste and run each file in order:
   [001_auth_and_profiles.sql](supabase/migrations/001_auth_and_profiles.sql), then [002_hospitals_beds_bookings_emergencies.sql](supabase/migrations/002_hospitals_beds_bookings_emergencies.sql), then [003_medical_records_and_hospital_integration.sql](supabase/migrations/003_medical_records_and_hospital_integration.sql). Check with `npm run db:check`.
3. **Configure:**
   ```bash
   cd backend
   cp .env.example .env
   ```
   Fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (Dashboard → Project Settings → API). Generate each secret with:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
4. **Run:**
   ```bash
   npm install
   npm run dev     # auto-restarts on file changes
   npm test        # unit + API tests (no database needed)
   ```
   API base URL: `http://localhost:4000/api/v1`
5. **Load data:**
   ```bash
   npm run import:medicines                    # ~38,000 Indian medicines with MRP (downloads the open dataset)
   npm run seed:demo -- --lat 13.0827 --lng 80.2707   # optional: demo bed data at the 8 nearest real hospitals + a staff login
   ```
   Hospitals themselves are not imported: they are searched live (OpenStreetMap and the National Hospital Directory). A hospital is stored only when its beds are managed in MedShift360. To link a real hospital and create its staff login:
   ```bash
   npm run staff:create -- --hospital nhd-19204 --email staff@hospital.in --password "Strong@123" --name "Ward Desk" --beds general=120/96,icu=20/17
   ```
   The hospital id is the one in the app's URL (`/hospital/<id>`). Staff log in with email and password in the same app and land on the dashboard.
6. **Optional:** set `ANTHROPIC_API_KEY` to turn on the AI health assistant, and `BED_SIMULATOR=true` (development only) to make demo hospitals' bed counts change every 20 seconds.

**Development mode.** SMS and email are printed to the server console instead of being sent. With `OTP_DEV_ECHO=true`, every OTP response also contains `"devOtp": "123456"`, so the frontend can be tested without a phone. The mock Aadhaar provider always accepts OTP `123456`. The server **refuses to start** in production while any console or mock provider is still configured.

---

## 2. Response format

**Success**
```json
{
  "success": true,
  "message": "Login successful.",
  "data": { }
}
```

**Error**
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please enter a valid 10-digit Indian mobile number.",
    "details": [{ "field": "phone", "message": "Please enter a valid 10-digit Indian mobile number." }]
  }
}
```
- `error.code` is stable. Use it in frontend logic.
- `error.message` is plain language and safe to show directly to the user.

**Authentication.** Send `Authorization: Bearer <accessToken>`. When a request returns `401` with `TOKEN_EXPIRED`, call `POST /auth/token/refresh` and retry. Each refresh returns a **new** refresh token, so always store the latest one.

**Phone numbers** may be sent in any common Indian format (`9876543210`, `+91 98765 43210`, `09876543210`). They are always returned as `+919876543210`.

---

## 3. Endpoints

### 3.1 Registration

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register/email` | – | Register with email + password (phone optional) |
| POST | `/auth/register/phone/send-otp` | – | Step 1 of mobile registration (for users without email) |
| POST | `/auth/register/phone/verify` | – | Step 2: verify OTP and create the account |

**Register with email**
```http
POST /api/v1/auth/register/email
{
  "fullName": "Ramesh Kumar",
  "email": "ramesh@example.com",
  "password": "ramesh1955",
  "phone": "9876543210",
  "dateOfBirth": "1955-06-15",
  "gender": "male"
}
```
Response `201`:
```json
{
  "success": true,
  "message": "Registration successful. Please verify your email with the OTP we sent.",
  "data": {
    "user": {
      "id": "6f1c...",
      "fullName": "Ramesh Kumar",
      "email": "ramesh@example.com",
      "phone": "+919876543210",
      "role": "patient",
      "accountType": "self",
      "emailVerified": false,
      "phoneVerified": false,
      "hasPassword": true,
      "status": "active",
      "lastLoginAt": null,
      "createdAt": "2026-10-02T10:00:00.000Z"
    },
    "tokens": {
      "tokenType": "Bearer",
      "accessToken": "eyJhbGciOi...",
      "accessTokenExpiresIn": 1800,
      "refreshToken": "q8Xz...",
      "refreshTokenExpiresAt": "2026-11-01T10:00:00.000Z"
    },
    "emailVerification": { "sentTo": "ra****@example.com", "channel": "email", "expiresInSeconds": 300, "resendAfterSeconds": 30, "devOtp": "482913" },
    "nextSteps": ["verify_email", "verify_phone", "verify_aadhaar", "complete_profile"]
  }
}
```
Password rules: 8–72 characters, with at least one letter and one number. Special characters are not required, to keep it easy for elderly users.

**Register with mobile number (no email needed)**
```http
POST /api/v1/auth/register/phone/send-otp
{ "phone": "9876543210" }
```
```json
{ "success": true, "message": "OTP sent to your mobile number.",
  "data": { "sentTo": "+91 ******3210", "channel": "sms", "expiresInSeconds": 300, "resendAfterSeconds": 30, "devOtp": "104729" } }
```
```http
POST /api/v1/auth/register/phone/verify
{
  "phone": "9876543210",
  "otp": "104729",
  "fullName": "Lakshmi Devi",
  "dateOfBirth": "1950-03-21",
  "gender": "female"
}
```
`email` and `password` are optional here. If `email` is given, `password` is required. The response has the same shape as email registration (`user`, `tokens`, `nextSteps`).

### 3.2 Login

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/login/email` | – | Email + password |
| POST | `/auth/login/phone/send-otp` | – | Send login OTP |
| POST | `/auth/login/phone/verify` | – | Verify OTP and log in |

```http
POST /api/v1/auth/login/email
{ "email": "ramesh@example.com", "password": "ramesh1955" }
```
```http
POST /api/v1/auth/login/phone/send-otp
{ "phone": "9876543210" }

POST /api/v1/auth/login/phone/verify
{ "phone": "9876543210", "otp": "552190" }
```
A successful login returns:
```json
{
  "success": true,
  "message": "Login successful.",
  "data": {
    "user": { "...": "same as above" },
    "tokens": { "...": "same as above" },
    "aadhaar": { "status": "verified", "isVerified": true, "aadhaarMasked": "XXXX XXXX 4821", "verifiedAt": "...", "nameMatched": true },
    "nextSteps": ["complete_profile"]
  }
}
```
After 5 wrong passwords, the account is locked for 15 minutes (`423 ACCOUNT_LOCKED`). OTP login still works during the lock.

### 3.3 Session & password

| Method | Path | Auth | Body |
|---|---|---|---|
| POST | `/auth/token/refresh` | – | `{ "refreshToken": "..." }` → `{ tokens }` |
| POST | `/auth/logout` | – | `{ "refreshToken": "..." }` |
| POST | `/auth/logout-all` | ✔ | – (logs out every device) |
| GET | `/auth/me` | ✔ | – → `{ user, aadhaar, nextSteps }` |
| POST | `/auth/password/forgot` | – | `{ "email": "..." }` **or** `{ "phone": "..." }` |
| POST | `/auth/password/reset` | – | `{ "phone": "...", "otp": "123456", "newPassword": "..." }` (or `email`) |
| POST | `/auth/password/change` | ✔ | `{ "currentPassword": "...", "newPassword": "..." }`. OTP-only users omit `currentPassword` to set their first password |
| POST | `/auth/verify/email/send` | ✔ | `{}` to verify the current email, or `{ "email": "new@x.com" }` to add one |
| POST | `/auth/verify/email/confirm` | ✔ | `{ "otp": "123456", "email": "new@x.com" }` |
| POST | `/auth/verify/phone/send` | ✔ | `{}` or `{ "phone": "9876543210" }` to add a phone |
| POST | `/auth/verify/phone/confirm` | ✔ | `{ "otp": "123456", "phone": "9876543210" }` |

### 3.4 Profile, Aadhaar, emergency contacts

All of these routes exist under **`/users/me`** (your own account) **and** under **`/dependents/:patientId`** (an elderly person you look after as a caregiver).

| Method | Path | Purpose |
|---|---|---|
| GET | `/users/me/profile` | Full profile |
| PATCH | `/users/me/profile` | Update any profile fields |
| GET | `/users/me/medical-summary` | Emergency medical card |
| GET | `/users/me/aadhaar` | Aadhaar verification status |
| POST | `/users/me/aadhaar/send-otp` | `{ "aadhaarNumber": "2345 6789 0123", "consent": true }` |
| POST | `/users/me/aadhaar/verify-otp` | `{ "otp": "123456" }` |
| GET | `/users/me/emergency-contacts` | List (max 5) |
| POST | `/users/me/emergency-contacts` | `{ "name", "relationship", "phone", "isPrimary"?, "notifyOnEmergency"? }` |
| PATCH | `/users/me/emergency-contacts/:contactId` | Any of the above fields |
| DELETE | `/users/me/emergency-contacts/:contactId` | Remove |
| DELETE | `/users/me` | Delete account: `{ "confirm": "DELETE" }` |

**GET /users/me/profile** response:
```json
{
  "success": true,
  "message": "OK",
  "data": {
    "user": { "id": "...", "fullName": "Lakshmi Devi", "phone": "+919876543210", "...": "..." },
    "profile": {
      "dateOfBirth": "1950-03-21",
      "gender": "female",
      "bloodGroup": "B+",
      "heightCm": 152,
      "weightKg": 58.5,
      "addressLine1": "12, Gandhi Street",
      "addressLine2": null,
      "city": "Chennai",
      "district": "Chennai",
      "state": "Tamil Nadu",
      "pincode": "600017",
      "homeLatitude": 13.0418,
      "homeLongitude": 80.2341,
      "chronicConditions": ["Type 2 Diabetes", "Hypertension"],
      "allergies": ["Penicillin"],
      "currentMedications": [{ "name": "Metformin", "dosage": "500 mg", "frequency": "twice daily", "timing": "after food" }],
      "disabilities": [],
      "mobilityAid": "walker",
      "hearingImpaired": true,
      "visionImpaired": false,
      "livesAlone": true,
      "abhaNumber": "12345678901234",
      "pmjayId": null,
      "insuranceProvider": "Star Health",
      "insurancePolicyNumber": "SH-778812",
      "preferredLanguage": "ta",
      "preferredContactMethod": "call",
      "largeTextMode": true,
      "voiceAssistance": false,
      "age": 76,
      "isSeniorCitizen": true,
      "updatedAt": "2026-10-02T10:05:00.000Z"
    },
    "aadhaar": { "status": "verified", "isVerified": true, "aadhaarMasked": "XXXX XXXX 0123", "verifiedAt": "...", "nameMatched": true },
    "emergencyContacts": [
      { "id": "...", "name": "Suresh Kumar", "relationship": "Son", "phone": "+919812345678", "isPrimary": true, "notifyOnEmergency": true, "createdAt": "...", "updatedAt": "..." }
    ],
    "profileCompletion": { "percentage": 100, "missingFields": [] }
  }
}
```
Use `profileCompletion` to drive a progress bar and "complete your profile" prompts.

Allowed values:
- `gender`: `male | female | other | prefer_not_to_say`
- `bloodGroup`: `A+ A- B+ B- AB+ AB- O+ O- unknown`
- `mobilityAid`: `none | walking_stick | walker | wheelchair | bedridden`
- `preferredContactMethod`: `call | sms | whatsapp`

`PATCH /profile` accepts any subset of the fields above, plus `fullName`. Send `null` to clear an optional field.

**Aadhaar flow**
1. `POST /aadhaar/send-otp` with `consent: true`. UIDAI sends an OTP to the mobile number linked with the Aadhaar. The response is `{ "status": "otp_sent", "aadhaarMasked": "XXXX XXXX 0123", "expiresInSeconds": 600 }`.
2. `POST /aadhaar/verify-otp` → `{ "status": "verified", "isVerified": true, "nameMatched": true, ... }`.

The full Aadhaar number is **never stored, logged or returned**. Only a keyed hash (which stops one Aadhaar being linked to two accounts) and the last 4 digits are kept. If `dateOfBirth` or `gender` are missing from the profile, they are filled in from Aadhaar.

**GET /users/me/medical-summary** returns a compact emergency card. It is meant for paramedics, hospital admission screens or a printable QR card:
```json
{
  "patientId": "...", "fullName": "Lakshmi Devi", "age": 76, "gender": "female", "isSeniorCitizen": true,
  "bloodGroup": "B+", "chronicConditions": ["Type 2 Diabetes"], "allergies": ["Penicillin"],
  "currentMedications": [{ "name": "Metformin", "dosage": "500 mg" }],
  "mobilityAid": "walker", "hearingImpaired": true, "visionImpaired": false, "livesAlone": true,
  "preferredLanguage": "ta", "identityVerified": true,
  "insurance": { "abhaNumber": "12345678901234", "pmjayId": null, "provider": "Star Health", "policyNumber": "SH-778812" },
  "primaryEmergencyContact": { "name": "Suresh Kumar", "relationship": "Son", "phone": "+919812345678" },
  "generatedAt": "..."
}
```

### 3.5 Caregivers / family members

Many elderly people have no smartphone or email. A son, daughter or caregiver can register for them and manage their profile.

| Method | Path | Purpose |
|---|---|---|
| POST | `/dependents` | Register an elderly person (phone optional) |
| GET | `/dependents` | List people I manage |
| POST | `/dependents/link/send-otp` | Link an **existing** account: `{ "phone": "..." }`. The OTP goes to the elder's phone |
| POST | `/dependents/link/verify` | `{ "phone", "otp", "relationship" }`. The elder shares the OTP, which counts as their consent |
| DELETE | `/dependents/:patientId` | Stop managing this person |
| * | `/dependents/:patientId/profile` … | Same profile/Aadhaar/contacts routes as `/users/me` |
| GET | `/users/me/caregivers` | (Elder) who can manage my profile |
| DELETE | `/users/me/caregivers/:linkId` | (Elder) revoke a caregiver |

```http
POST /api/v1/dependents
Authorization: Bearer <caregiver token>
{
  "fullName": "Lakshmi Devi",
  "relationship": "Mother",
  "dateOfBirth": "1950-03-21",
  "gender": "female",
  "bloodGroup": "B+",
  "chronicConditions": ["Hypertension"],
  "mobilityAid": "walker",
  "livesAlone": true,
  "preferredLanguage": "ta"
}
```
Returns `201` with the same body as `GET /profile` for the new dependent. If the elder later gets a phone, they can log in themselves with OTP.

### 3.6 Nearby hospitals & suggested doctors (live)

Live data from **OpenStreetMap** through the free public Overpass API (no key). All routes need a bearer token.

| Method | Path | Purpose |
|---|---|---|
| GET | `/hospitals/nearby?lat=&lng=` | Government and private hospitals near a point, nearest first |
| GET | `/hospitals/:hospitalId?lat=&lng=` | One hospital or clinic (`lat`/`lng` optional, adds the distance) |
| GET | `/users/me/suggested-doctors?lat=&lng=` | Doctors, clinics and hospitals for the conditions in the profile |
| GET | `/dependents/:patientId/suggested-doctors` | The same for an elder I manage |

`/hospitals/nearby` query: `radiusKm` (1-50, default 10), `type` (`all` \| `government` \| `private`), `emergencyOnly` (`true` = only hospitals tagged with 24/7 emergency), `limit` (1-100, default 50).

```json
{
  "origin": { "lat": 13.0827, "lng": 80.2707 },
  "radiusKm": 10,
  "counts": { "all": 489, "government": 40, "private": 449 },
  "hospitals": [
    {
      "id": "way-123456",
      "name": "Rajiv Gandhi Government General Hospital",
      "kind": "hospital",
      "ownership": "government",
      "ownershipSource": "name",
      "distanceKm": 0.7,
      "address": "Park Town, Chennai, 600003",
      "phone": null,
      "emergency": null,
      "beds": null,
      "specialities": [],
      "openingHours": null,
      "website": null,
      "location": { "lat": 13.0806, "lng": 80.2770 },
      "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=13.0806,80.2770",
      "osmUrl": "https://www.openstreetmap.org/way/123456"
    }
  ],
  "source": { "name": "OpenStreetMap", "attribution": "© OpenStreetMap contributors", "license": "ODbL" }
}
```

- **Government or private.** Few Indian hospitals have an ownership tag in OpenStreetMap, so `ownershipSource` says how it was decided: `tagged` (OSM `operator:type`), `name` (for example "Govt", "Corporation", "ESI", "PHC", "Taluk" mean government; "Pvt Ltd" and "Nursing Home" mean private) or `assumed` (no government sign, treated as private). Fields not in the map data are `null`.
- **Suggested doctors.** Each chronic condition in the profile is mapped to specialties (diabetes and thyroid go to a diabetologist, high BP to a cardiologist, arthritis to an orthopaedic doctor, and so on; see `src/services/places/specialties.js`). Clinics match by their OSM speciality tag or by name ("Joseph Eye Clinic", "Diabetes Care Centre"). Seniors also get an elderly-care group, and patients with no conditions get general physicians. Without `lat`/`lng` the saved home location is used; with neither, the error is `LOCATION_REQUIRED`.
- **Reliability.** Mirrors are tried in order (`OVERPASS_URLS`). Results are reused for `PLACES_CACHE_TTL_SECONDS` per area. If every mirror fails, the last good result for that area (up to 24 hours old) is served, or else `502 PLACES_SERVICE_UNAVAILABLE`. Lookups are limited to 120 per 15 minutes per IP. Only the rounded location is sent to Overpass, never health data.

### 3.7 Live hospital data and bed availability

`/hospitals/nearby` and `/hospitals/:id` now merge two live sources and add live beds:

- **OpenStreetMap** (as above) and the **National Hospital Directory of India** (National Health Portal data, published as a public ArcGIS service, `HOSPITAL_DIRECTORY_URL`). Directory hospitals have ids like `nhd-19204`, are always `ownership: "government"`, and are dropped when OpenStreetMap already lists the same hospital (within 80 m, or 400 m with a similar name). If OpenStreetMap is down but the directory answers, the response has `partial: true` instead of failing.
- Every place has `source` (`osm` \| `nhd`), `sourceUrl` and `liveBeds`. `liveBeds` is `null` unless the hospital manages its beds in MedShift360:

```json
"liveBeds": {
  "hospitalId": "6b1c…",
  "acceptsBookings": true,
  "isDemo": false,
  "categories": [{ "category": "icu", "label": "ICU", "total": 20, "occupied": 17, "reserved": 1, "available": 2 }],
  "totals": { "total": 140, "occupied": 113, "reserved": 3, "available": 24 },
  "updatedAt": "2026-12-06T09:12:44Z"
}
```

- New query option `bedsOnly=true`: only hospitals reporting a free bed now. `counts.withLiveBeds` says how many results report beds.
- Bed categories: `general`, `icu`, `oxygen`, `ventilator`, `pediatric`, `maternity`, `emergency`. `available = total - occupied - reserved`; `reserved` beds are held for confirmed bookings and incoming emergencies.

### 3.8 Bed bookings

Routes exist under `/users/me/` and `/dependents/:patientId/`.

| Method | Path | Purpose |
|---|---|---|
| POST | `.../bookings` | Book a bed. Body: `hospitalId` (our id or the live id), `bedCategory`, `reason`, `admissionDate` (today to +3 days, IST), `notes?` |
| GET | `.../bookings` | My bookings, newest first |
| GET | `.../bookings/:bookingId` | One booking with its status history |
| POST | `.../bookings/:bookingId/cancel` | Cancel and free the bed |
| GET | `.../activity` | Bookings and emergencies together, plus `activeBooking` / `activeEmergency` (home screen) |

A booking is **confirmed immediately** when a bed is free; the database function `book_bed` locks the inventory row, so the last bed cannot go to two people (`409 NO_BED_AVAILABLE`). A patient can hold one confirmed bed at a time (`409 ACTIVE_BOOKING_EXISTS`). The bed is held until admission, cancellation, or expiry: `BOOKING_HOLD_HOURS` (default 6) after booking for today, or after 9 am IST on a later date. Expired holds are released every minute. Statuses: `confirmed → admitted → completed`, or `cancelled` / `rejected` / `expired`.

### 3.9 Emergency requests

| Method | Path | Purpose |
|---|---|---|
| POST | `.../emergencies` | Body: `lat`, `lng`, `condition`, `isConscious`, `breathingDifficulty`, `severeBleeding`, `locationNote?`, `description?`, `symptoms?` |
| GET | `.../emergencies` / `.../emergencies/:id` | List / one request with road route, ETA, status history and `nearbyEmergencyHospitals` |
| POST | `.../emergencies/:id/cancel` | Cancel (frees any held bed) |
| POST | `.../emergencies/:id/retry` | Search again after `no_hospital` |

`condition` is one of `chest_pain`, `stroke`, `breathing`, `unconscious`, `accident`, `bleeding`, `burns`, `poisoning`, `seizure`, `pregnancy`, `fall`, `high_fever`, `child_illness`, `other`.

Flow: **triage** (`src/services/triage.js`: priority 1 critical … 4 stable, raised for seniors and young children, and the bed types to look for) → nearest hospital within `EMERGENCY_SEARCH_RADIUS_KM` that has a free bed of a suitable type → that bed is **held** and the hospital's staff are alerted (`assigned`) → staff accept → `en_route` → `arrived` → `admitted`. If the hospital declines, or does not accept within `EMERGENCY_ACCEPT_TIMEOUT_SECONDS` (default 180), the bed is freed and the next hospital is tried. With no hospital, the status is `no_hospital`. The patient's emergency contacts get an SMS (with `MSG91_EMERGENCY_TEMPLATE_ID` when using MSG91). Road distance and ETA come from **OSRM** (`OSRM_URL`), with a straight-line estimate when it is down. 108 is always shown in the app; this does not replace it.

### 3.10 Hospital staff dashboard

All routes need a `hospital_staff` account linked to a hospital (`npm run staff:create`), otherwise `403 NOT_HOSPITAL_STAFF`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/staff/dashboard` | Hospital, beds, active emergencies, bookings, admissions and 7-day analytics |
| PATCH | `/staff/beds` | `{ "beds": [{ "category": "icu", "total": 20, "occupied": 17 }] }` - publishes to every open app |
| GET | `/staff/emergencies` / `/staff/bookings` / `/staff/admissions` | `?scope=active\|all` |
| POST | `/staff/emergencies/:id/accept` \| `en_route` \| `arrived` \| `admit` \| `decline` | Move an emergency forward, or pass it to the next hospital (`{ "note": "..." }` optional) |
| POST | `/staff/bookings/:id/admit` \| `reject` | Patient arrived, or decline the booking |
| POST | `/staff/admissions/:id/discharge` | Discharge and free the bed |
| GET | `/staff/analytics?days=7` | Occupancy trend (from `bed_inventory_history`), request and admission counts |

### 3.11 Live updates, notifications, medicines, AI assistant

| Method | Path | Purpose |
|---|---|---|
| GET | `/events` | Server-Sent Events stream (bearer token in the header). Events: `ready`, `notification`, `beds.updated`, `booking.updated`, `emergency.updated`, `admission.updated` |
| GET | `/notifications` | In-app notifications and `unreadCount` |
| POST | `/notifications/read` | `{ "ids": [1, 2] }`, or `{}` for all |
| GET | `/medicines/search?q=dolo` | Medicines by brand or ingredient, with MRP |
| GET | `/medicines/:id` | One medicine and up to 10 same-ingredient alternatives, cheapest first |
| POST | `/users/me/assistant/chat` | `{ "messages": [{ "role": "user", "content": "..." }] }` → `{ "reply" }`. Uses Claude (`AI_MODEL`, default `claude-opus-5-5`) with the patient's profile as context. `503 ASSISTANT_UNAVAILABLE` without `ANTHROPIC_API_KEY` |

The event stream is in-process: run one API instance, or put Redis pub/sub / Supabase Realtime behind `src/services/realtime.service.js` before scaling out. Medicine data: [Indian Medicine Dataset](https://github.com/junioralive/Indian-Medicine-Dataset) (MIT licence).

### 3.12 Medical records and the hospital system (HIS / CRM) connection

**Patient records** (`/users/me/...` and `/dependents/:patientId/...`):

| Method | Path | Purpose |
|---|---|---|
| GET | `.../documents` | My reports, prescriptions and scans |
| POST | `.../documents?kind=&title=&documentDate=` | Upload. The body is the raw file (`Content-Type: application/pdf`, `image/jpeg`, `image/png` or `image/webp`, max 5 MB). The file's first bytes must match its type. |
| GET | `.../documents/:id/file` | Download |
| DELETE | `.../documents/:id` | Delete |

**Consent-based sharing.** `POST .../emergencies` and `POST .../bookings` take `shareRecords` (default `true`). With consent, the hospital that receives the request can read the patient's profile, emergency contacts and documents (a row in `record_shares`). Access is revoked when the request is cancelled or passed to another hospital, and expires after 7 days. Every staff view is audit-logged.

**Hospital staff:**

| Method | Path | Purpose |
|---|---|---|
| GET | `/staff/patients/:patientId/record` | Shared health record (`403 RECORD_NOT_SHARED` without an active share) |
| GET | `/staff/documents/:id/file` | Open a shared report |
| GET / PUT | `/staff/integration` | The hospital system endpoint: `{ "endpointUrl", "enabled", "rotateSecret" }`. A new signing secret is returned once. |
| POST | `/staff/integration/test` | Send a test bundle |

**Push to the hospital's own system.** When an emergency is assigned, cancelled or redirected, or a booking is confirmed or cancelled, MedShift360 POSTs an **HL7 FHIR R4 Bundle** (Patient, Encounter, Observation, Condition, AllergyIntolerance, MedicationStatement, DocumentReference) to the endpoint, with `Content-Type: application/fhir+json` and these headers:
- `X-MedShift-Event`
- `X-MedShift-Delivery`
- `X-MedShift-Timestamp`
- `X-MedShift-Signature: sha256=<HMAC-SHA256 of "<timestamp>.<body>">`

Deliveries are retried up to 3 times and logged in `integration_events`; the dashboard shows each request's status. Reports are linked, not embedded: `GET /integrations/documents/:id?h=&exp=&sig=` serves them from signed URLs that expire after 24 hours and stop working when the share is revoked. Set `PUBLIC_API_URL` so these links point to the public API. In production the endpoint must be a public `https://` address.

**Simulator.** `node tools/hospital-his-simulator/server.js` (`HIS_SECRET`, `HIS_NAME`, `PORT`, default 4100) acts as a hospital system for development and demos: it verifies signatures and shows incoming patients live at http://localhost:4100. Point a hospital's integration at `http://localhost:4100/fhir`.

---

## 4. Error codes

| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid input (`details` lists each field) |
| 400 | `INVALID_JSON` | Body is not valid JSON |
| 400 | `OTP_INVALID` | Wrong OTP (`details.attemptsRemaining`) |
| 400 | `OTP_EXPIRED` | Expired or never requested |
| 400 | `OTP_ATTEMPTS_EXCEEDED` | 5 wrong tries; request a new OTP |
| 400 | `PASSWORD_NOT_SET` | Account only uses OTP login |
| 400 | `INVALID_AADHAAR` | Not a valid 12-digit Aadhaar (checksum is verified) |
| 400 | `AADHAAR_MOBILE_NOT_LINKED` | No mobile linked to the Aadhaar |
| 400 | `AADHAAR_OTP_INVALID` / `AADHAAR_OTP_EXPIRED` / `AADHAAR_OTP_ATTEMPTS_EXCEEDED` | Aadhaar OTP problems |
| 400 | `EMERGENCY_CONTACT_LIMIT` | More than 5 contacts |
| 401 | `AUTH_REQUIRED` / `INVALID_TOKEN` / `TOKEN_EXPIRED` | Missing, invalid or expired access token |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password |
| 401 | `INVALID_REFRESH_TOKEN` | Session ended; log in again |
| 403 | `ACCOUNT_SUSPENDED` / `NOT_A_CAREGIVER` / `FORBIDDEN` | Not allowed |
| 404 | `PHONE_NOT_REGISTERED` | OTP login for an unknown number |
| 409 | `EMAIL_ALREADY_REGISTERED` / `PHONE_ALREADY_REGISTERED` | Duplicate account |
| 409 | `AADHAAR_ALREADY_VERIFIED` / `AADHAAR_LINKED_TO_ANOTHER_ACCOUNT` | Aadhaar conflicts |
| 423 | `ACCOUNT_LOCKED` | Too many wrong passwords (`details.retryAfterSeconds`) |
| 429 | `OTP_COOLDOWN` | Resent too fast (`details.retryAfterSeconds`; use it for a countdown timer) |
| 429 | `OTP_LIMIT_REACHED` / `RATE_LIMITED` | Too many requests |
| 400 | `LOCATION_REQUIRED` | Suggested doctors without a device or saved home location |
| 404 | `HOSPITAL_NOT_FOUND` | Unknown hospital id |
| 400 | `HOSPITAL_NOT_BOOKABLE` | Hospital does not manage beds in MedShift360 |
| 400 | `INVALID_ADMISSION_DATE` / `INVALID_BED_COUNTS` | Booking date out of range; bed counts inconsistent |
| 409 | `NO_BED_AVAILABLE` | No free bed of that type (someone may have just taken it) |
| 409 | `ACTIVE_BOOKING_EXISTS` / `EMERGENCY_ALREADY_OPEN` | One confirmed booking / one open emergency per patient |
| 409 | `INVALID_STATE` | The booking or emergency has already moved on |
| 403 | `NOT_HOSPITAL_STAFF` | Staff route for an account not linked to a hospital |
| 503 | `ASSISTANT_UNAVAILABLE` | AI assistant not configured |
| 502 | `SMS_DELIVERY_FAILED` / `EMAIL_DELIVERY_FAILED` / `AADHAAR_SERVICE_UNAVAILABLE` / `PLACES_SERVICE_UNAVAILABLE` | Third-party service down |

---

## 5. Security notes

- Passwords are hashed with bcrypt (12 rounds). OTPs and refresh tokens are stored only as hashes.
- OTPs: 6 digits, valid for 5 minutes, single-use, at most 5 wrong attempts, 30-second resend cooldown, at most 5 per hour per number.
- Refresh tokens are rotated on every use. If an old refresh token is reused, all of that user's sessions are revoked.
- Supabase Row Level Security is on with no policies, so the public `anon` key cannot read anything. Only this backend (service-role key) can.
- Request bodies are never logged. Keys like `password`, `otp`, `aadhaar*` and `*token` are redacted from all logs.
- Important actions (login, Aadhaar verification, profile edits, caregiver changes, account deletion) are written to `audit_logs`.

## 6. Going to production

- **SMS:** use `SMS_PROVIDER=msg91` (recommended for India) or `SMS_PROVIDER=twilio`. Indian SMS requires **DLT registration** of your business, sender ID and every message template. With MSG91 the message text lives in the approved template and the backend only sends the variables. Setup:
  1. **DLT registration** on an operator portal (for example Jio TrueConnect, Airtel DLT or Vi). Register as a Principal Entity (needs PAN and a business or organisation document). You receive an **Entity ID**.
  2. On the DLT portal, register a 6-letter **Header** (sender ID), for example `MEDSFT`, of type *Transactional / Service-Implicit*.
  3. Register two **content templates**, category *Service Implicit*, linked to that header. `{#var#}` is DLT's variable placeholder:
     - OTP: `{#var#} is your MedShift360 verification code. It is valid for {#var#} minutes. Do not share it with anyone. - MedShift360`
     - Caregiver: `{#var#} wants to help manage your MedShift360 health profile. If you agree, share OTP {#var#} with them. Valid for {#var#} minutes. Ignore if you do not know them. - MedShift360`
  4. In **MSG91** (msg91.com), add the Entity ID and Header, then create two SMS templates with the *same text* and the DLT Template IDs, using MSG91 variables in place of `{#var#}`:
     - OTP: `##otp## is your MedShift360 verification code. It is valid for ##minutes## minutes. ...`
     - Caregiver: `##name## wants to help manage ... share OTP ##otp## with them. Valid for ##minutes## minutes. ...`

     The variable names must be exactly `otp`, `minutes` and `name`.
  5. In `.env`, set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `MSG91_CAREGIVER_TEMPLATE_ID` (the MSG91 template IDs), and `OTP_DEV_ECHO=false`.
- **Aadhaar:** real Aadhaar OTP e-KYC is only available through a UIDAI-licensed AUA/KUA or an authorised e-KYC partner. Add an adapter in `src/services/aadhaar/providers/` that implements the contract described in `providers/index.js`.
- **Housekeeping:** schedule `purge_expired_otps()` daily with Supabase Cron (see the bottom of the migration file).

## 7. Project structure

```
backend/
├── supabase/migrations/001_auth_and_profiles.sql   # users, profiles, Aadhaar, OTP, sessions, RLS
├── supabase/migrations/002_…_emergencies.sql        # hospitals, beds, bookings, emergencies, admissions,
│                                                    #   notifications, medicines + locking bed functions
├── scripts/                 # db:check, import:medicines, staff:create, seed:demo
├── src/
│   ├── server.js            # starts the HTTP server and background jobs (jobs.js)
│   ├── app.js               # express app, security middleware
│   ├── config/              # env validation, Supabase client
│   ├── routes/              # URL → controller mapping
│   ├── controllers/         # request/response handling
│   ├── services/            # business logic (OTP, tokens, Aadhaar, profile, caregivers, bookings,
│   │   │                    #   emergencies + triage, staff, realtime, routing, medicines, assistant)
│   │   └── places/          #   live hospitals/doctors (OpenStreetMap + National Hospital Directory)
│   ├── validators/          # Zod request schemas
│   ├── middleware/          # auth, validation, rate limits, errors
│   └── utils/               # phone/Aadhaar/age helpers, crypto, logger
└── tests/                   # node:test suites (npm test)
```
