-- ============================================================================
-- TrustVault Private Storage Bucket Migration (Supabase Storage)
-- Ensures the document storage bucket is strictly PRIVATE (public = false)
-- and denies direct public/anonymous object access.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'storage') THEN
    BEGIN
      INSERT INTO storage.buckets (id, name, public, file_size_limit)
      VALUES ('trustvault-documents', 'trustvault-documents', FALSE, 4194304)
      ON CONFLICT (id) DO UPDATE
        SET public = FALSE,
            file_size_limit = 4194304;
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Deny direct client reads/writes; all file bytes are served exclusively by
    -- TrustVault server API routes after server-side permission checks.
    BEGIN
      DROP POLICY IF EXISTS "TrustVault deny client storage access" ON storage.objects;
      CREATE POLICY "TrustVault deny client storage access"
        ON storage.objects
        FOR ALL
        TO anon, authenticated
        USING (bucket_id <> 'trustvault-documents')
        WITH CHECK (bucket_id <> 'trustvault-documents');
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;
  END IF;
END
$$;
