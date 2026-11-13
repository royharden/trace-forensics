import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** Hosted Supabase stays optional. Local sample replay does not need it. */
export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error("Hosted Supabase is not configured. Use a bundled sample for local replay.");
  }
  return supabase;
}
