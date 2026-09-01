import { supabase } from './supabaseClient';

/**
 * Dev-only sign-in shortcuts, gated by __DEV__. Both are documented in
 * DEVELOPMENT.md under "Dev login (no SMS)". Remove the buttons that call
 * these (see app/(auth)/sign-up.js) before any preview/store build.
 */

/**
 * No Supabase session at all — just lets you past the auth gate to poke
 * around Home. Anything that needs auth.uid() (order create, RLS-guarded
 * reads) will fail until you use consoleLogin instead.
 */
export function skipOtp(router) {
  if (!__DEV__) return;
  router.replace('/(main)');
}

/**
 * Real Supabase session via signInWithPassword, using a dev user you create
 * once in the Supabase dashboard (Auth -> Users). Needs
 * EXPO_PUBLIC_DEV_EMAIL / EXPO_PUBLIC_DEV_PASSWORD in apps/client/.env.
 */
export async function consoleLogin(router) {
  if (!__DEV__) return { error: 'dev-only' };

  const email = process.env.EXPO_PUBLIC_DEV_EMAIL;
  const password = process.env.EXPO_PUBLIC_DEV_PASSWORD;

  if (!email || !password) {
    return { error: 'Set EXPO_PUBLIC_DEV_EMAIL / EXPO_PUBLIC_DEV_PASSWORD in apps/client/.env' };
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { error: error.message };
  }

  console.log('[devAuth] session id:', data.session?.access_token?.slice(0, 12) + '…');
  router.replace('/(main)');
  return { error: null };
}
