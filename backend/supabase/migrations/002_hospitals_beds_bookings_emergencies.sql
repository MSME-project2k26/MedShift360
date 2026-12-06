-- =====================================================================
-- MedShift360 - Migration 002
-- Hospitals, staff, live bed inventory, bed bookings, emergency
-- requests, admissions, notifications, status history and medicines.
--
-- Run AFTER 001 in: Supabase Dashboard -> SQL Editor -> New query -> Run
--
-- Bed counts are only ever changed by the functions at the bottom of
-- this file. Each one locks the inventory row (SELECT ... FOR UPDATE)
-- so two patients can never be given the same last bed.
-- =====================================================================

create extension if not exists pg_trgm;

-- Custom SQLSTATEs raised by the functions below (mapped in src/utils/db.js)
--   MSB01 no bed of that category is free
--   MSB02 hospital does not take bookings through MedShift360
--   MSB03 record is not in a state that allows this action
--   MSB04 record not found
--   MSB05 bed counts would become inconsistent

-- ---------------------------------------------------------------------
-- HOSPITALS
-- A hospital is stored the first time it matters to us (a staff account
-- is linked, or it is seeded). `external_id` is the id used by the live
-- sources: "node-123" (OpenStreetMap) or "nhd-19204" (National Hospital
-- Directory), so live search results can be joined to bed availability.
-- ---------------------------------------------------------------------
create table public.hospitals (
  id                uuid primary key default gen_random_uuid(),
  external_id       text not null unique,
  source            text not null check (source in ('osm', 'nhd', 'manual')),
  name              text not null check (char_length(name) between 2 and 200),
  address           text,
  district          text,
  state             text,
  pincode           text,
  latitude          double precision not null check (latitude between -90 and 90),
  longitude         double precision not null check (longitude between -180 and 180),
  phone             text,
  emergency_phone   text,
  ownership         text not null default 'private' check (ownership in ('government', 'private')),
  facility_type     text,
  has_emergency     boolean not null default false,
  -- true once hospital staff manage live bed counts in MedShift360
  accepts_bookings  boolean not null default false,
  -- seeded by scripts/seed-demo.js; shown with a "Demo" label in the app
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index hospitals_location_idx on public.hospitals (latitude, longitude) where accepts_bookings;

create trigger hospitals_set_updated_at
before update on public.hospitals
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- HOSPITAL STAFF (a hospital_staff user works at exactly one hospital)
-- ---------------------------------------------------------------------
create table public.hospital_staff (
  user_id      uuid primary key references public.users(id) on delete cascade,
  hospital_id  uuid not null references public.hospitals(id) on delete cascade,
  staff_role   text not null default 'staff' check (staff_role in ('staff', 'admin')),
  designation  text,
  created_at   timestamptz not null default now()
);

create index hospital_staff_hospital_idx on public.hospital_staff (hospital_id);

-- ---------------------------------------------------------------------
-- BED INVENTORY (one row per hospital and bed category)
-- available = total - occupied - reserved
-- ---------------------------------------------------------------------
create table public.bed_inventory (
  hospital_id  uuid not null references public.hospitals(id) on delete cascade,
  category     text not null check (category in
                 ('general', 'icu', 'oxygen', 'ventilator', 'pediatric', 'maternity', 'emergency')),
  total        integer not null default 0 check (total >= 0),
  occupied     integer not null default 0 check (occupied >= 0),
  reserved     integer not null default 0 check (reserved >= 0),
  updated_by   uuid references public.users(id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (hospital_id, category),
  constraint bed_inventory_counts check (occupied + reserved <= total)
);

create trigger bed_inventory_set_updated_at
before update on public.bed_inventory
for each row execute function public.set_updated_at();

-- Occupancy history for analytics (one row per change)
create table public.bed_inventory_history (
  id           bigint generated always as identity primary key,
  hospital_id  uuid not null references public.hospitals(id) on delete cascade,
  category     text not null,
  total        integer not null,
  occupied     integer not null,
  reserved     integer not null,
  recorded_at  timestamptz not null default now()
);

create index bed_inventory_history_idx on public.bed_inventory_history (hospital_id, recorded_at desc);

create or replace function public.record_bed_history()
returns trigger
language plpgsql
as $$
begin
  insert into public.bed_inventory_history (hospital_id, category, total, occupied, reserved)
  values (new.hospital_id, new.category, new.total, new.occupied, new.reserved);
  return new;
end;
$$;

create trigger bed_inventory_record_history
after insert or update on public.bed_inventory
for each row execute function public.record_bed_history();

-- ---------------------------------------------------------------------
-- BOOKINGS (non-emergency bed reservations)
-- A booking is confirmed immediately when a bed is free; the bed is held
-- (reserved) until the patient is admitted, cancels, or the hold expires.
-- ---------------------------------------------------------------------
create table public.bookings (
  id              uuid primary key default gen_random_uuid(),
  reference       text not null unique,
  patient_id      uuid not null references public.users(id) on delete cascade,
  booked_by       uuid not null references public.users(id) on delete cascade,
  hospital_id     uuid not null references public.hospitals(id) on delete restrict,
  bed_category    text not null,
  status          text not null default 'confirmed' check (status in
                    ('confirmed', 'admitted', 'completed', 'cancelled', 'rejected', 'expired')),
  reason          text not null check (char_length(reason) between 3 and 500),
  admission_date  date not null,
  notes           text,
  staff_note      text,
  expires_at      timestamptz not null,
  decided_by      uuid references public.users(id) on delete set null,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- A patient can hold only one confirmed bed at a time
create unique index bookings_one_active_key on public.bookings (patient_id) where status = 'confirmed';
create index bookings_patient_idx on public.bookings (patient_id, created_at desc);
create index bookings_hospital_idx on public.bookings (hospital_id, status, created_at desc);
create index bookings_expiry_idx on public.bookings (expires_at) where status = 'confirmed';

create trigger bookings_set_updated_at
before update on public.bookings
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- EMERGENCY REQUESTS
-- ---------------------------------------------------------------------
create table public.emergency_requests (
  id                      uuid primary key default gen_random_uuid(),
  reference               text not null unique,
  patient_id              uuid not null references public.users(id) on delete cascade,
  requested_by            uuid not null references public.users(id) on delete cascade,
  latitude                double precision not null check (latitude between -90 and 90),
  longitude               double precision not null check (longitude between -180 and 180),
  location_note           text,
  condition               text not null,
  symptoms                text[] not null default '{}',
  description             text,
  is_conscious            boolean not null default true,
  breathing_difficulty    boolean not null default false,
  severe_bleeding         boolean not null default false,
  -- 1 = critical, 2 = serious, 3 = urgent, 4 = stable
  priority                smallint not null check (priority between 1 and 4),
  status                  text not null default 'searching' check (status in
                            ('searching', 'assigned', 'accepted', 'en_route', 'arrived',
                             'admitted', 'no_hospital', 'cancelled', 'closed')),
  assigned_hospital_id    uuid references public.hospitals(id) on delete set null,
  bed_category            text,
  bed_reserved            boolean not null default false,
  attempted_hospital_ids  uuid[] not null default '{}',
  assigned_at             timestamptz,
  distance_km             numeric(6,1),
  eta_minutes             integer,
  staff_note              text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- One open emergency per patient
create unique index emergency_requests_one_open_key on public.emergency_requests (patient_id)
  where status in ('searching', 'assigned', 'accepted', 'en_route', 'arrived');
create index emergency_requests_patient_idx on public.emergency_requests (patient_id, created_at desc);
create index emergency_requests_hospital_idx on public.emergency_requests (assigned_hospital_id, status, priority);

create trigger emergency_requests_set_updated_at
before update on public.emergency_requests
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- ADMISSIONS
-- ---------------------------------------------------------------------
create table public.admissions (
  id              uuid primary key default gen_random_uuid(),
  patient_id      uuid not null references public.users(id) on delete cascade,
  hospital_id     uuid not null references public.hospitals(id) on delete restrict,
  bed_category    text not null,
  booking_id      uuid references public.bookings(id) on delete set null,
  emergency_id    uuid references public.emergency_requests(id) on delete set null,
  status          text not null default 'admitted' check (status in ('admitted', 'discharged')),
  admitted_by     uuid references public.users(id) on delete set null,
  admitted_at     timestamptz not null default now(),
  discharged_by   uuid references public.users(id) on delete set null,
  discharged_at   timestamptz,
  discharge_note  text
);

create index admissions_hospital_idx on public.admissions (hospital_id, status, admitted_at desc);
create index admissions_patient_idx on public.admissions (patient_id, admitted_at desc);

-- ---------------------------------------------------------------------
-- STATUS HISTORY (every status change of bookings, emergencies, admissions)
-- ---------------------------------------------------------------------
create table public.status_history (
  id           bigint generated always as identity primary key,
  entity_type  text not null check (entity_type in ('booking', 'emergency', 'admission')),
  entity_id    uuid not null,
  from_status  text,
  to_status    text not null,
  changed_by   uuid references public.users(id) on delete set null,
  note         text,
  created_at   timestamptz not null default now()
);

create index status_history_entity_idx on public.status_history (entity_type, entity_id, created_at);

-- ---------------------------------------------------------------------
-- NOTIFICATIONS (in-app; SMS copies are sent by the backend)
-- ---------------------------------------------------------------------
create table public.notifications (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.users(id) on delete cascade,
  type         text not null,
  title        text not null,
  body         text not null,
  data         jsonb not null default '{}'::jsonb,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- ---------------------------------------------------------------------
-- MEDICINES (imported by scripts/import-medicines.js)
-- ---------------------------------------------------------------------
create table public.medicines (
  id               bigint generated always as identity primary key,
  source           text not null,
  source_id        text not null,
  name             text not null,
  manufacturer     text,
  price_inr        numeric(10,2),
  pack_size        text,
  composition      text,
  -- composition with strengths removed and sorted, for finding alternatives
  composition_key  text,
  medicine_type    text,
  is_discontinued  boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (source, source_id)
);

create index medicines_name_trgm_idx on public.medicines using gin (name gin_trgm_ops);
create index medicines_composition_trgm_idx on public.medicines using gin (composition gin_trgm_ops);
create index medicines_composition_key_idx on public.medicines (composition_key, price_inr);

-- =====================================================================
-- FUNCTIONS
-- =====================================================================

-- Short human-readable reference, e.g. BK-7Q2M9X
create or replace function public.new_reference(prefix text)
returns text
language sql
as $$
  select prefix || '-' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8));
$$;

create or replace function public.log_status(
  p_entity_type text, p_entity_id uuid, p_from text, p_to text, p_by uuid, p_note text default null)
returns void
language sql
as $$
  insert into public.status_history (entity_type, entity_id, from_status, to_status, changed_by, note)
  values (p_entity_type, p_entity_id, p_from, p_to, p_by, p_note);
$$;

-- Moves counts on one inventory row. Raises MSB05 if the result is inconsistent.
create or replace function public.adjust_beds(
  p_hospital uuid, p_category text, p_occupied_delta integer, p_reserved_delta integer)
returns void
language plpgsql
as $$
declare
  inv public.bed_inventory;
begin
  select * into inv from public.bed_inventory
  where hospital_id = p_hospital and category = p_category
  for update;
  if not found then
    raise exception 'No % beds are set up at this hospital', p_category using errcode = 'MSB05';
  end if;
  if inv.occupied + p_occupied_delta < 0 or inv.reserved + p_reserved_delta < 0
     or inv.occupied + p_occupied_delta + inv.reserved + p_reserved_delta > inv.total then
    raise exception 'Bed counts would become inconsistent' using errcode = 'MSB05';
  end if;
  update public.bed_inventory
  set occupied = occupied + p_occupied_delta, reserved = reserved + p_reserved_delta
  where hospital_id = p_hospital and category = p_category;
end;
$$;

-- Staff set the total and occupied counts for one category.
create or replace function public.set_bed_inventory(
  p_hospital uuid, p_category text, p_total integer, p_occupied integer, p_by uuid)
returns public.bed_inventory
language plpgsql
as $$
declare
  inv public.bed_inventory;
begin
  insert into public.bed_inventory (hospital_id, category, total, occupied, updated_by)
  values (p_hospital, p_category, 0, 0, p_by)
  on conflict (hospital_id, category) do nothing;

  select * into inv from public.bed_inventory
  where hospital_id = p_hospital and category = p_category
  for update;

  if p_occupied + inv.reserved > p_total then
    raise exception '% beds are held for incoming patients; total must be at least occupied + held', inv.reserved
      using errcode = 'MSB05';
  end if;

  update public.bed_inventory
  set total = p_total, occupied = p_occupied, updated_by = p_by
  where hospital_id = p_hospital and category = p_category
  returning * into inv;
  return inv;
end;
$$;

-- Books (and holds) one bed. Confirmed immediately or fails with MSB01/MSB02.
create or replace function public.book_bed(
  p_patient uuid, p_booked_by uuid, p_hospital uuid, p_category text,
  p_reason text, p_admission_date date, p_notes text, p_expires_at timestamptz)
returns public.bookings
language plpgsql
as $$
declare
  inv public.bed_inventory;
  bk public.bookings;
begin
  if not exists (select 1 from public.hospitals where id = p_hospital and accepts_bookings) then
    raise exception 'This hospital does not take bookings through MedShift360' using errcode = 'MSB02';
  end if;

  select * into inv from public.bed_inventory
  where hospital_id = p_hospital and category = p_category
  for update;
  if not found or inv.total - inv.occupied - inv.reserved <= 0 then
    raise exception 'No % bed is free right now', p_category using errcode = 'MSB01';
  end if;

  insert into public.bookings
    (reference, patient_id, booked_by, hospital_id, bed_category, reason, admission_date, notes, expires_at)
  values
    (public.new_reference('BK'), p_patient, p_booked_by, p_hospital, p_category, p_reason,
     p_admission_date, p_notes, p_expires_at)
  returning * into bk;

  update public.bed_inventory set reserved = reserved + 1
  where hospital_id = p_hospital and category = p_category;

  perform public.log_status('booking', bk.id, null, 'confirmed', p_booked_by);
  return bk;
end;
$$;

-- Ends a confirmed booking without admission (cancelled / rejected / expired) and frees the bed.
create or replace function public.release_booking(p_booking uuid, p_status text, p_by uuid, p_note text default null)
returns public.bookings
language plpgsql
as $$
declare
  bk public.bookings;
begin
  if p_status not in ('cancelled', 'rejected', 'expired') then
    raise exception 'Invalid status %', p_status using errcode = 'MSB03';
  end if;
  select * into bk from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'MSB04';
  end if;
  if bk.status <> 'confirmed' then
    raise exception 'This booking is already %', bk.status using errcode = 'MSB03';
  end if;

  perform public.adjust_beds(bk.hospital_id, bk.bed_category, 0, -1);
  update public.bookings
  set status = p_status, staff_note = coalesce(p_note, staff_note), decided_by = p_by, decided_at = now()
  where id = p_booking
  returning * into bk;
  perform public.log_status('booking', bk.id, 'confirmed', p_status, p_by, p_note);
  return bk;
end;
$$;

-- Patient arrived: held bed becomes occupied and an admission is opened.
create or replace function public.admit_booking(p_booking uuid, p_by uuid)
returns public.admissions
language plpgsql
as $$
declare
  bk public.bookings;
  adm public.admissions;
begin
  select * into bk from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'MSB04';
  end if;
  if bk.status <> 'confirmed' then
    raise exception 'This booking is already %', bk.status using errcode = 'MSB03';
  end if;

  perform public.adjust_beds(bk.hospital_id, bk.bed_category, 1, -1);
  update public.bookings set status = 'admitted', decided_by = p_by, decided_at = now() where id = p_booking;
  insert into public.admissions (patient_id, hospital_id, bed_category, booking_id, admitted_by)
  values (bk.patient_id, bk.hospital_id, bk.bed_category, bk.id, p_by)
  returning * into adm;
  perform public.log_status('booking', bk.id, 'confirmed', 'admitted', p_by);
  perform public.log_status('admission', adm.id, null, 'admitted', p_by);
  return adm;
end;
$$;

-- Holds a bed for an emergency at one hospital, trying categories in order.
-- Returns the category held, or null when none is free.
create or replace function public.assign_emergency(
  p_emergency uuid, p_hospital uuid, p_categories text[], p_distance_km numeric, p_eta integer)
returns text
language plpgsql
as $$
declare
  em public.emergency_requests;
  cat text;
  inv public.bed_inventory;
begin
  select * into em from public.emergency_requests where id = p_emergency for update;
  if not found then
    raise exception 'Emergency not found' using errcode = 'MSB04';
  end if;
  if em.status not in ('searching', 'no_hospital') then
    raise exception 'This emergency is already %', em.status using errcode = 'MSB03';
  end if;

  foreach cat in array p_categories loop
    select * into inv from public.bed_inventory
    where hospital_id = p_hospital and category = cat
    for update;
    if found and inv.total - inv.occupied - inv.reserved > 0 then
      update public.bed_inventory set reserved = reserved + 1 where hospital_id = p_hospital and category = cat;
      update public.emergency_requests
      set status = 'assigned', assigned_hospital_id = p_hospital, bed_category = cat, bed_reserved = true,
          assigned_at = now(), distance_km = p_distance_km, eta_minutes = p_eta,
          attempted_hospital_ids = array_append(attempted_hospital_ids, p_hospital)
      where id = p_emergency;
      perform public.log_status('emergency', p_emergency, em.status, 'assigned', null);
      return cat;
    end if;
  end loop;
  return null;
end;
$$;

-- Frees the bed held for an emergency and returns it to 'searching' (hospital declined or timed out),
-- or closes it ('cancelled' / 'closed').
create or replace function public.release_emergency(p_emergency uuid, p_status text, p_by uuid, p_note text default null)
returns public.emergency_requests
language plpgsql
as $$
declare
  em public.emergency_requests;
  old_status text;
begin
  if p_status not in ('searching', 'cancelled', 'closed', 'no_hospital') then
    raise exception 'Invalid status %', p_status using errcode = 'MSB03';
  end if;
  select * into em from public.emergency_requests where id = p_emergency for update;
  if not found then
    raise exception 'Emergency not found' using errcode = 'MSB04';
  end if;
  if em.status in ('admitted', 'cancelled', 'closed') then
    raise exception 'This emergency is already %', em.status using errcode = 'MSB03';
  end if;
  old_status := em.status;

  if em.bed_reserved then
    perform public.adjust_beds(em.assigned_hospital_id, em.bed_category, 0, -1);
  end if;
  update public.emergency_requests
  set status = p_status, bed_reserved = false, staff_note = coalesce(p_note, staff_note),
      assigned_hospital_id = case when p_status = 'searching' then null else assigned_hospital_id end,
      bed_category = case when p_status = 'searching' then null else bed_category end,
      assigned_at = case when p_status = 'searching' then null else assigned_at end
  where id = p_emergency
  returning * into em;
  perform public.log_status('emergency', p_emergency, old_status, p_status, p_by, p_note);
  return em;
end;
$$;

-- Hospital staff move an assigned emergency forward: accepted -> en_route -> arrived.
create or replace function public.advance_emergency(p_emergency uuid, p_hospital uuid, p_status text, p_by uuid, p_note text default null)
returns public.emergency_requests
language plpgsql
as $$
declare
  em public.emergency_requests;
  allowed text[];
  old_status text;
begin
  select * into em from public.emergency_requests where id = p_emergency for update;
  if not found or em.assigned_hospital_id is distinct from p_hospital then
    raise exception 'Emergency not found' using errcode = 'MSB04';
  end if;
  allowed := case p_status
    when 'accepted' then array['assigned']
    when 'en_route' then array['assigned', 'accepted']
    when 'arrived'  then array['assigned', 'accepted', 'en_route']
    else array[]::text[] end;
  if not em.status = any(allowed) then
    raise exception 'This emergency is already %', em.status using errcode = 'MSB03';
  end if;
  old_status := em.status;

  update public.emergency_requests
  set status = p_status, staff_note = coalesce(p_note, staff_note)
  where id = p_emergency
  returning * into em;
  perform public.log_status('emergency', p_emergency, old_status, p_status, p_by, p_note);
  return em;
end;
$$;

-- Patient admitted from an emergency: held bed becomes occupied.
create or replace function public.admit_emergency(p_emergency uuid, p_hospital uuid, p_by uuid)
returns public.admissions
language plpgsql
as $$
declare
  em public.emergency_requests;
  adm public.admissions;
begin
  select * into em from public.emergency_requests where id = p_emergency for update;
  if not found or em.assigned_hospital_id is distinct from p_hospital then
    raise exception 'Emergency not found' using errcode = 'MSB04';
  end if;
  if em.status not in ('assigned', 'accepted', 'en_route', 'arrived') then
    raise exception 'This emergency is already %', em.status using errcode = 'MSB03';
  end if;

  perform public.adjust_beds(em.assigned_hospital_id, em.bed_category, 1, case when em.bed_reserved then -1 else 0 end);
  update public.emergency_requests set status = 'admitted', bed_reserved = false where id = p_emergency;
  insert into public.admissions (patient_id, hospital_id, bed_category, emergency_id, admitted_by)
  values (em.patient_id, em.assigned_hospital_id, em.bed_category, em.id, p_by)
  returning * into adm;
  perform public.log_status('emergency', em.id, em.status, 'admitted', p_by);
  perform public.log_status('admission', adm.id, null, 'admitted', p_by);
  return adm;
end;
$$;

-- Discharge frees the bed.
create or replace function public.discharge_admission(p_admission uuid, p_hospital uuid, p_by uuid, p_note text default null)
returns public.admissions
language plpgsql
as $$
declare
  adm public.admissions;
begin
  select * into adm from public.admissions where id = p_admission for update;
  if not found or adm.hospital_id <> p_hospital then
    raise exception 'Admission not found' using errcode = 'MSB04';
  end if;
  if adm.status <> 'admitted' then
    raise exception 'This patient is already discharged' using errcode = 'MSB03';
  end if;

  perform public.adjust_beds(adm.hospital_id, adm.bed_category, -1, 0);
  update public.admissions
  set status = 'discharged', discharged_by = p_by, discharged_at = now(), discharge_note = p_note
  where id = p_admission
  returning * into adm;
  if adm.booking_id is not null then
    update public.bookings set status = 'completed' where id = adm.booking_id and status = 'admitted';
  end if;
  if adm.emergency_id is not null then
    update public.emergency_requests set status = 'closed' where id = adm.emergency_id and status = 'admitted';
  end if;
  perform public.log_status('admission', adm.id, 'admitted', 'discharged', p_by, p_note);
  return adm;
end;
$$;

-- Releases beds held by bookings whose hold has run out. Returns the expired bookings.
create or replace function public.expire_bookings()
returns setof public.bookings
language plpgsql
as $$
declare
  bk_id uuid;
begin
  for bk_id in
    select id from public.bookings where status = 'confirmed' and expires_at < now() order by expires_at limit 200
  loop
    return next public.release_booking(bk_id, 'expired', null, 'Bed hold expired');
  end loop;
end;
$$;

-- Hospitals taking bookings within p_radius_km that have a free bed in any of p_categories,
-- nearest first (straight-line distance).
create or replace function public.hospitals_with_free_beds(
  p_lat double precision, p_lng double precision, p_radius_km double precision,
  p_categories text[], p_exclude uuid[] default '{}')
returns table (hospital_id uuid, distance_km double precision)
language sql
stable
as $$
  with candidates as (
    select h.id,
      6371 * 2 * asin(sqrt(
        power(sin(radians(h.latitude - p_lat) / 2), 2) +
        cos(radians(p_lat)) * cos(radians(h.latitude)) * power(sin(radians(h.longitude - p_lng) / 2), 2)
      )) as distance_km
    from public.hospitals h
    where h.accepts_bookings
      and not (h.id = any(p_exclude))
      -- bounding box first so the distance is computed for few rows
      and h.latitude between p_lat - p_radius_km / 111.0 and p_lat + p_radius_km / 111.0
      and h.longitude between p_lng - p_radius_km / (111.0 * greatest(cos(radians(p_lat)), 0.01))
                          and p_lng + p_radius_km / (111.0 * greatest(cos(radians(p_lat)), 0.01))
      and exists (
        select 1 from public.bed_inventory b
        where b.hospital_id = h.id and b.category = any(p_categories)
          and b.total - b.occupied - b.reserved > 0
      )
  )
  select id, distance_km from candidates where distance_km <= p_radius_km order by distance_km limit 10;
$$;

-- Lists matching medicines, best name match first.
create or replace function public.search_medicines(p_query text, p_limit integer default 20)
returns setof public.medicines
language sql
stable
as $$
  select * from public.medicines
  where not is_discontinued
    and (name ilike '%' || p_query || '%' or composition ilike '%' || p_query || '%')
  order by (name ilike p_query || '%') desc, similarity(name, p_query) desc, price_inr nulls last
  limit p_limit;
$$;

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY: only the backend (service_role) can access these.
-- ---------------------------------------------------------------------
alter table public.hospitals             enable row level security;
alter table public.hospital_staff        enable row level security;
alter table public.bed_inventory         enable row level security;
alter table public.bed_inventory_history enable row level security;
alter table public.bookings              enable row level security;
alter table public.emergency_requests    enable row level security;
alter table public.admissions            enable row level security;
alter table public.status_history        enable row level security;
alter table public.notifications         enable row level security;
alter table public.medicines             enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;
grant execute on all functions in schema public to service_role;
