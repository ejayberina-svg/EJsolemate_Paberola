import 'server-only';
import { createClient } from '@supabase/supabase-js';

// Privileged client bypasses RLS. Authorize the caller and scope every
// operation to the permitted organization before using this client.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key || /[<>]/.test(url + key) ||
      /placeholder|your[_-]|project-ref/i.test(url + key)) {
    throw new Error('Missing or invalid Supabase environment variables');
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
