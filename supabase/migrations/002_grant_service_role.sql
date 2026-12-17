-- Grant service_role access to all Vayora Link tables while keeping anon/authenticated revoked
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
