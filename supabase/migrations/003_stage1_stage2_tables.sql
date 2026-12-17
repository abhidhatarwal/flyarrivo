-- Optional normalized tables for Stage 1 & Stage 2 operational records
-- Note: Vayora Link automatically persists these collections via app_kv if dedicated tables are not yet applied.

CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY,
  pool_id TEXT REFERENCES public.pools(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'gateway',
  provider_order_id TEXT,
  provider_payment_id TEXT,
  amount_inr INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'CREATED',
  refund_status TEXT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pool_messages (
  id TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL REFERENCES public.pools(id) ON DELETE CASCADE,
  sender_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  sender_label TEXT NOT NULL DEFAULT 'Traveler',
  sender_role TEXT NOT NULL DEFAULT 'passenger',
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  recipient TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'internal',
  delivered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pool_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payments, public.pool_messages, public.notifications FROM anon, authenticated;
GRANT ALL ON TABLE public.payments, public.pool_messages, public.notifications TO service_role;
