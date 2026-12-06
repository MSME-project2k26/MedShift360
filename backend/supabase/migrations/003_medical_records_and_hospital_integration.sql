-- =====================================================================
-- MedShift360 - Migration 003
-- Medical records (patient-uploaded reports), consent-based sharing of
-- records with a hospital during an emergency or booking, and the
-- connection to each hospital's own system (HIS/CRM) over HL7 FHIR.
--
-- Run AFTER 002 in: Supabase Dashboard -> SQL Editor -> New query -> Run
-- =====================================================================

-- ---------------------------------------------------------------------
-- MEDICAL DOCUMENTS (lab reports, prescriptions, discharge summaries, scans)
-- Stored in the database (max 5 MB each) so they can be shared and
-- audited in one place. Move to object storage when volumes grow.
-- ---------------------------------------------------------------------
create table public.medical_documents (
  id              uuid primary key default gen_random_uuid(),
  patient_id      uuid not null references public.users(id) on delete cascade,
  uploaded_by     uuid not null references public.users(id) on delete cascade,
  kind            text not null check (kind in
                    ('lab_report', 'prescription', 'discharge_summary', 'scan', 'vaccination', 'other')),
  title           text not null check (char_length(title) between 2 and 120),
  document_date   date,
  mime_type       text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes      integer not null check (size_bytes between 1 and 5242880),
  sha256          text not null,
  content         bytea not null,
  created_at      timestamptz not null default now()
);

create index medical_documents_patient_idx on public.medical_documents (patient_id, created_at desc);

-- ---------------------------------------------------------------------
-- RECORD SHARES
-- A hospital can see a patient's profile and documents only while a share
-- exists: created when the patient consents during an emergency or booking,
-- revoked when the request is cancelled or passed to another hospital,
-- and expiring automatically.
-- ---------------------------------------------------------------------
create table public.record_shares (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.users(id) on delete cascade,
  hospital_id  uuid not null references public.hospitals(id) on delete cascade,
  reason       text not null check (reason in ('emergency', 'booking')),
  source_id    uuid not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  unique (hospital_id, reason, source_id)
);

create index record_shares_lookup_idx on public.record_shares (hospital_id, patient_id) where revoked_at is null;

-- Consent captured with each request (default: share)
alter table public.emergency_requests add column share_records boolean not null default true;
alter table public.bookings add column share_records boolean not null default true;

-- ---------------------------------------------------------------------
-- HOSPITAL SYSTEM INTEGRATION (HIS / CRM)
-- Each hospital can register an HTTPS endpoint. MedShift360 POSTs an
-- HL7 FHIR R4 Bundle (patient, conditions, allergies, medicines,
-- documents, encounter) whenever an emergency or booking reaches it,
-- signed with HMAC-SHA256 in the X-MedShift-Signature header.
-- ---------------------------------------------------------------------
create table public.hospital_integrations (
  hospital_id    uuid primary key references public.hospitals(id) on delete cascade,
  endpoint_url   text not null check (endpoint_url ~ '^https?://'),
  secret         text not null,
  enabled        boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger hospital_integrations_set_updated_at
before update on public.hospital_integrations
for each row execute function public.set_updated_at();

create table public.integration_events (
  id             bigint generated always as identity primary key,
  hospital_id    uuid not null references public.hospitals(id) on delete cascade,
  event          text not null,
  entity_type    text not null check (entity_type in ('emergency', 'booking', 'test')),
  entity_id      uuid,
  status         text not null check (status in ('delivered', 'failed')),
  http_status    integer,
  error          text,
  attempts       integer not null default 1,
  duration_ms    integer,
  resource_count integer,
  created_at     timestamptz not null default now()
);

create index integration_events_hospital_idx on public.integration_events (hospital_id, created_at desc);
create index integration_events_entity_idx on public.integration_events (entity_type, entity_id);

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY: backend (service_role) only
-- ---------------------------------------------------------------------
alter table public.medical_documents     enable row level security;
alter table public.record_shares         enable row level security;
alter table public.hospital_integrations enable row level security;
alter table public.integration_events    enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant all on public.medical_documents, public.record_shares, public.hospital_integrations, public.integration_events to service_role;
