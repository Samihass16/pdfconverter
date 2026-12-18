/**
 * Optional future Supabase Auth scaffolding.
 * DocForge Studio does not require registration for any PDF tool.
 */
export const isAuthEnabled = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);

export function getAuthConfig() {
  return {
    enabled: isAuthEnabled,
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  };
}
