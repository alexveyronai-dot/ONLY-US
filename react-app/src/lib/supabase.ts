import { createClient } from "@supabase/supabase-js";
import type { Database } from "../types/database";

declare global {
  interface Window { ONLY_US_CONFIG?: { url?: string; anonKey?: string } }
}

const config = window.ONLY_US_CONFIG;
if (!config?.url || !config.anonKey) throw new Error("Supabase configuration is missing.");

export const supabaseUrl = config.url;
export const supabasePublishableKey = config.anonKey;

export const supabase = createClient<Database>(config.url, config.anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.localStorage },
});
