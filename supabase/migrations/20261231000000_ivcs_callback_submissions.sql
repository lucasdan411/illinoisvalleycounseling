-- IVCS callback form backup (A1 Strategic Supabase: srxlvmzmujkqmrnazykf)
-- Apply via Supabase dashboard SQL editor or: supabase db push (linked project)
-- RLS enabled with no policies: anon/authenticated cannot access; service_role bypasses RLS.

CREATE TABLE IF NOT EXISTS public.ivcs_callback_submissions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  phone text NOT NULL,
  office text,
  interest text,
  preferred_time text,
  page text,
  form_location text,
  email_status text NOT NULL DEFAULT 'pending'
    CHECK (email_status IN ('pending', 'sent', 'failed', 'skipped_spam', 'storage_failed')),
  email_error text,
  email_attempts smallint NOT NULL DEFAULT 0,
  client_ip_hash text
);

CREATE INDEX IF NOT EXISTS ivcs_callback_submissions_created_at_idx
  ON public.ivcs_callback_submissions (created_at DESC);

CREATE INDEX IF NOT EXISTS ivcs_callback_submissions_rate_idx
  ON public.ivcs_callback_submissions (client_ip_hash, created_at DESC)
  WHERE client_ip_hash IS NOT NULL;

ALTER TABLE public.ivcs_callback_submissions ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.ivcs_callback_submissions IS
  'Callback requests from illinoisvalleycounseling.com; written by Cloudflare Pages Function with service_role only.';
-- Match production grants: service_role can read and write; public roles cannot.
REVOKE ALL ON TABLE public.ivcs_callback_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ivcs_callback_submissions TO service_role;
