-- Vayora Link Production Schema (Supabase Postgres 17+)
-- All application traffic runs through the server backend using the service_role/secret key.
-- RLS is enabled on every public table and public anon/authenticated access is revoked by default.

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'passenger',
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  gender TEXT NOT NULL DEFAULT 'prefer_not_to_say',
  profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
  kyc_verified BOOLEAN NOT NULL DEFAULT FALSE,
  kyc_method TEXT NOT NULL DEFAULT '',
  women_only_preferred BOOLEAN NOT NULL DEFAULT FALSE,
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  auto_share_night_trips BOOLEAN NOT NULL DEFAULT TRUE,
  preferred_cab_category TEXT NOT NULL DEFAULT 'sedan',
  max_wait_minutes INTEGER NOT NULL DEFAULT 20,
  default_solo_fallback BOOLEAN NOT NULL DEFAULT TRUE,
  preferred_payment_method TEXT NOT NULL DEFAULT 'upi',
  corporate_email TEXT NOT NULL DEFAULT '',
  saved_places JSONB NOT NULL DEFAULT '[]'::jsonb,
  driver_profile JSONB,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS users_email_lower_idx ON public.users (LOWER(email));
CREATE INDEX IF NOT EXISTS users_phone_idx ON public.users (phone);
CREATE INDEX IF NOT EXISTS users_role_idx ON public.users (role);

CREATE TABLE IF NOT EXISTS public.sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON public.sessions (user_id);

CREATE TABLE IF NOT EXISTS public.custom_flights (
  flight_number TEXT PRIMARY KEY,
  airline TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  airport_code TEXT NOT NULL DEFAULT '',
  terminal TEXT NOT NULL DEFAULT 'T1',
  flight_type TEXT NOT NULL DEFAULT 'domestic',
  scheduled_arrival_time TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS custom_flights_airport_code_idx ON public.custom_flights (airport_code);

CREATE TABLE IF NOT EXISTS public.bookings (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  pool_id TEXT,
  flight_number TEXT NOT NULL DEFAULT '',
  airport_code TEXT NOT NULL DEFAULT '',
  travel_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'BOOKED',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS bookings_user_id_idx ON public.bookings (user_id);
CREATE INDEX IF NOT EXISTS bookings_pool_id_idx ON public.bookings (pool_id);
CREATE INDEX IF NOT EXISTS bookings_flight_number_idx ON public.bookings (flight_number);
CREATE INDEX IF NOT EXISTS bookings_airport_code_idx ON public.bookings (airport_code);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON public.bookings (status);

CREATE TABLE IF NOT EXISTS public.pools (
  id TEXT PRIMARY KEY,
  primary_booking_id TEXT,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  airport_code TEXT NOT NULL DEFAULT '',
  terminal TEXT NOT NULL DEFAULT '',
  cab_category TEXT NOT NULL DEFAULT 'sedan',
  status TEXT NOT NULL DEFAULT 'POOL_MATCHED',
  women_only BOOLEAN NOT NULL DEFAULT FALSE,
  share_token TEXT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pools_user_id_idx ON public.pools (user_id);
CREATE INDEX IF NOT EXISTS pools_airport_code_idx ON public.pools (airport_code);
CREATE INDEX IF NOT EXISTS pools_status_idx ON public.pools (status);
CREATE INDEX IF NOT EXISTS pools_share_token_idx ON public.pools (share_token) WHERE share_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.sos_incidents (
  id TEXT PRIMARY KEY,
  pool_id TEXT REFERENCES public.pools(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  passenger_name TEXT NOT NULL DEFAULT '',
  emergency_contact TEXT NOT NULL DEFAULT '',
  airport_code TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS sos_incidents_pool_id_idx ON public.sos_incidents (pool_id);
CREATE INDEX IF NOT EXISTS sos_incidents_user_id_idx ON public.sos_incidents (user_id);
CREATE INDEX IF NOT EXISTS sos_incidents_status_idx ON public.sos_incidents (status);

CREATE TABLE IF NOT EXISTS public.complaints (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL DEFAULT 'Guest',
  contact_email TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Ride Experience',
  booking_ref TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS complaints_user_id_idx ON public.complaints (user_id);
CREATE INDEX IF NOT EXISTS complaints_status_idx ON public.complaints (status);

CREATE TABLE IF NOT EXISTS public.corporate_policies (
  domain TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  company_name TEXT NOT NULL,
  min_cab_category TEXT NOT NULL DEFAULT 'sedan',
  enforce_women_only_at_night BOOLEAN NOT NULL DEFAULT TRUE,
  consolidated_billing BOOLEAN NOT NULL DEFAULT TRUE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.b2b_dispatches (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.app_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row-Level Security on every exposed table and lock down public Data API roles
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_flights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sos_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.b2b_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_kv ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.users,
  public.sessions,
  public.custom_flights,
  public.bookings,
  public.pools,
  public.sos_incidents,
  public.complaints,
  public.corporate_policies,
  public.b2b_dispatches,
  public.app_kv
FROM anon, authenticated;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE
  public.users,
  public.sessions,
  public.custom_flights,
  public.bookings,
  public.pools,
  public.sos_incidents,
  public.complaints,
  public.corporate_policies,
  public.b2b_dispatches,
  public.app_kv
TO service_role;

-- Bootstrap system administrator row if absent (password should be rotated in production)
INSERT INTO public.users (
  id, role, full_name, phone, email, password_hash, gender,
  profile_completed, kyc_verified, kyc_method, women_only_preferred,
  auto_share_night_trips, preferred_cab_category, max_wait_minutes,
  default_solo_fallback, preferred_payment_method, saved_places, data
)
VALUES (
  'usr-admin',
  'admin',
  'Vayora Link Ops Admin',
  '+91 98000 00001',
  'admin@vayoralink.live',
  'seedadmin:a97ab6c3d32026efe2b437c8f9e7931de0c78b61bb896cd4d5bb2ae1a28125e1',
  'prefer_not_to_say',
  TRUE,
  TRUE,
  'System Administrator',
  FALSE,
  TRUE,
  'sedan',
  20,
  TRUE,
  'upi',
  '[]'::jsonb,
  jsonb_build_object(
    'id', 'usr-admin',
    'role', 'admin',
    'fullName', 'Vayora Link Ops Admin',
    'phone', '+91 98000 00001',
    'email', 'admin@vayoralink.live',
    'passwordHash', 'seedadmin:a97ab6c3d32026efe2b437c8f9e7931de0c78b61bb896cd4d5bb2ae1a28125e1',
    'gender', 'prefer_not_to_say',
    'profileCompleted', TRUE,
    'kycVerified', TRUE,
    'kycMethod', 'System Administrator',
    'womenOnlyPreferred', FALSE,
    'emergencyContactName', '',
    'emergencyContactPhone', '',
    'autoShareNightTrips', TRUE,
    'preferredCabCategory', 'sedan',
    'maxWaitMinutes', 20,
    'defaultSoloFallback', TRUE,
    'preferredPaymentMethod', 'upi',
    'corporateEmail', '',
    'savedPlaces', '[]'::jsonb
  )
)
ON CONFLICT (id) DO NOTHING;
