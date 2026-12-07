-- ============================================================================
-- TrustVault Initial Schema Migration (PostgreSQL 15+ & Supabase Compatible)
-- Enforces:
--   - Private-by-default document storage metadata
--   - Explicit per-user view/download sharing with instant revocation
--   - Append-only, hash-chained, tamper-evident audit trail (DB triggers + RLS)
-- ============================================================================

-- 1. User Profiles (extends auth.users in Supabase; standalone in local mode)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  password_hash TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT profiles_email_normalized CHECK (email = lower(btrim(email)) AND length(email) >= 3 AND length(email) <= 320),
  CONSTRAINT profiles_full_name_valid CHECK (length(btrim(full_name)) >= 1 AND length(full_name) <= 120),
  CONSTRAINT profiles_role_valid CHECK (role IN ('user', 'admin'))
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (email);

-- 2. Documents (private by default)
CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  sha256_checksum TEXT NOT NULL,
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT documents_title_valid CHECK (length(btrim(title)) >= 1 AND length(title) <= 200),
  CONSTRAINT documents_description_valid CHECK (length(description) <= 2000),
  CONSTRAINT documents_filename_valid CHECK (length(btrim(original_filename)) >= 1 AND length(original_filename) <= 255),
  CONSTRAINT documents_size_valid CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  CONSTRAINT documents_checksum_valid CHECK (length(sha256_checksum) = 64)
);

CREATE INDEX IF NOT EXISTS idx_documents_owner_active
  ON public.documents (owner_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- 3. Document Shares (per-user view/download access with immediate revocation)
CREATE TABLE IF NOT EXISTS public.document_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  shared_with_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  granted_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  permission TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL,
  revoked_by_user_id UUID NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  CONSTRAINT document_shares_permission_valid CHECK (permission IN ('view', 'download'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_document_shares_active_unique
  ON public.document_shares (document_id, shared_with_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_document_shares_recipient_active
  ON public.document_shares (shared_with_user_id, created_at DESC)
  WHERE revoked_at IS NULL;

-- 4. Tamper-Evident Append-Only Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  document_id UUID NULL REFERENCES public.documents(id) ON DELETE RESTRICT,
  document_title TEXT NULL,
  target_user_id UUID NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_email TEXT NULL,
  permission_level TEXT NULL,
  idempotency_key TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT audit_logs_action_valid CHECK (
    action IN ('register', 'login', 'logout', 'upload', 'share', 'revoke', 'view', 'download', 'delete', 'access_denied')
  ),
  CONSTRAINT audit_logs_permission_valid CHECK (
    permission_level IS NULL OR permission_level IN ('view', 'download')
  ),
  CONSTRAINT audit_logs_hashes_nonempty CHECK (length(prev_hash) = 64 AND length(entry_hash) = 64)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_logs_idempotency
  ON public.audit_logs (
    actor_id,
    action,
    COALESCE(document_id, '00000000-0000-0000-0000-000000000000'::uuid),
    idempotency_key
  )
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_document_seq
  ON public.audit_logs (document_id, seq DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_seq
  ON public.audit_logs (actor_id, seq DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_seq
  ON public.audit_logs (action, seq DESC);

-- 5. Database-Level Immutability Enforcement on audit_logs (G5 Hard Gate)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'TrustVault security policy: audit_logs is strictly append-only; % is prohibited.', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_prevent_update ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_prevent_update
  BEFORE UPDATE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_prevent_delete ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_prevent_delete
  BEFORE DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 6. Automatically keep updated_at fresh on mutable tables
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_documents_updated_at ON public.documents;
CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_document_shares_updated_at ON public.document_shares;
CREATE TRIGGER trg_document_shares_updated_at
  BEFORE UPDATE ON public.document_shares
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- 7. Supabase Row-Level Security & Role Privileges (applied automatically on Supabase)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    -- Enable RLS on all public tables so direct PostgREST access is locked down
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.document_shares ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

    -- Explicitly revoke all mutation permissions on audit_logs from client roles
    EXECUTE 'REVOKE ALL ON public.audit_logs FROM anon';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM authenticated';

    -- Profiles: users can only read their own profile via Supabase client
    DROP POLICY IF EXISTS profiles_select_self ON public.profiles;
    CREATE POLICY profiles_select_self ON public.profiles
      FOR SELECT TO authenticated
      USING (id = auth.uid());

    -- Documents: only owner or active non-revoked recipient can select
    DROP POLICY IF EXISTS documents_select_authorized ON public.documents;
    CREATE POLICY documents_select_authorized ON public.documents
      FOR SELECT TO authenticated
      USING (
        deleted_at IS NULL
        AND (
          owner_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.document_shares s
            WHERE s.document_id = documents.id
              AND s.shared_with_user_id = auth.uid()
              AND s.revoked_at IS NULL
          )
        )
      );

    -- Document shares: owner or recipient can view active share row
    DROP POLICY IF EXISTS document_shares_select_authorized ON public.document_shares;
    CREATE POLICY document_shares_select_authorized ON public.document_shares
      FOR SELECT TO authenticated
      USING (
        shared_with_user_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.documents d
          WHERE d.id = document_shares.document_id
            AND d.owner_id = auth.uid()
        )
      );

    -- Audit logs: read-only for document owners or admins (never anon, never UPDATE/DELETE)
    DROP POLICY IF EXISTS audit_logs_select_owner_or_admin ON public.audit_logs;
    CREATE POLICY audit_logs_select_owner_or_admin ON public.audit_logs
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.role = 'admin'
        )
        OR EXISTS (
          SELECT 1 FROM public.documents d
          WHERE d.id = audit_logs.document_id AND d.owner_id = auth.uid()
        )
        OR (audit_logs.actor_id = auth.uid() AND audit_logs.action IN ('register', 'login', 'logout'))
      );
  END IF;
END
$$;
