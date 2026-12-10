-- ============================================================================
-- TrustVault Security Hardening Migration
-- Adds:
--   1. PostgreSQL-backed auth rate-limiting table (serverless-safe)
--   2. Append-only server-HMAC audit checkpoints (prevents full chain rewrite)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS public.audit_checkpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq_end BIGINT NOT NULL,
  tip_entry_hash TEXT NOT NULL,
  checkpoint_hmac TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT audit_checkpoints_hash_len CHECK (length(tip_entry_hash) = 64 AND length(checkpoint_hmac) = 64)
);

-- Lock audit_checkpoints strictly append-only using the existing immutability trigger
DROP TRIGGER IF EXISTS trg_audit_checkpoints_prevent_update ON public.audit_checkpoints;
CREATE TRIGGER trg_audit_checkpoints_prevent_update
  BEFORE UPDATE ON public.audit_checkpoints
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_audit_checkpoints_prevent_delete ON public.audit_checkpoints;
CREATE TRIGGER trg_audit_checkpoints_prevent_delete
  BEFORE DELETE ON public.audit_checkpoints
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.audit_checkpoints ENABLE ROW LEVEL SECURITY;

    EXECUTE 'REVOKE ALL ON public.auth_rate_limits FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON public.audit_checkpoints FROM anon';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_checkpoints FROM authenticated';

    DROP POLICY IF EXISTS audit_checkpoints_select_owner_or_admin ON public.audit_checkpoints;
    CREATE POLICY audit_checkpoints_select_owner_or_admin ON public.audit_checkpoints
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.role = 'admin'
        )
      );
  END IF;
END
$$;
