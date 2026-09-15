import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

export async function savePin(accountId, pin) {
  // PRD: Preferred (safe):
  // - Edge Function or existing RPC: set_rider_pin_from_plain that bcrypts inside the function 
  //   and calls the same logic as portal.
  // We'll call `set_rider_pin_from_plain` as the PRD suggests it's the preferred approach.
  
  const { error } = await supabase.rpc('set_rider_pin_from_plain', {
    p_account_id: accountId,
    p_pin: pin,
  });

  if (error) throw error;

  // RPC submits the application server-side.
  // Locally we advance to pin_created so the splash resume routes to complete screen.
  await onboardingStore.advanceStep('pin_created');
}

export async function verifyPin(accountId, pin) {
  const { data, error } = await supabase.rpc('verify_rider_pin', {
    p_account_id: accountId,
    p_pin: pin,
  });

  if (error) throw error;
  return data;
}
