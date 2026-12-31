import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let _secretsAdminClient: SupabaseClient | null = null;

/**
 * Returns a server-only service-role Supabase client for reading encrypted
 * credential columns (`whatsapp_config`, `ai_configs`, `webhook_endpoints`)
 * AFTER the caller has already been authenticated and authorized (`accountId`
 * resolved via `getCurrentAccount()` / `requireRole()`).
 *
 * Falls back to the caller-supplied client ONLY when
 * `SUPABASE_SERVICE_ROLE_KEY` is absent (e.g., mocked Vitest route tests).
 */
export function getSecretsAdminClient(fallbackDb: SupabaseClient): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('ci.example.supabase.co')) {
    return fallbackDb;
  }
  if (!_secretsAdminClient) {
    _secretsAdminClient = createClient(url, key);
  }
  return _secretsAdminClient;
}
