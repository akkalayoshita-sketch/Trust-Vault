-- ============================================================================
-- TrustVault Session Revocation Table (Server-Side Logout Enforcement)
-- Ensures logged-out session cookies cannot be replayed in standalone mode.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.revoked_sessions (
  jti UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_sessions_user_id
  ON public.revoked_sessions (user_id, revoked_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    ALTER TABLE public.revoked_sessions ENABLE ROW LEVEL SECURITY;
    EXECUTE 'REVOKE ALL ON public.revoked_sessions FROM anon, authenticated';
  END IF;
END
$$;
