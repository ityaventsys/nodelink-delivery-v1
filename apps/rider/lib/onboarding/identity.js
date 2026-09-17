import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

export async function saveIdentity(accountId, fields) {
  const { error } = await supabase
    .from('rider_identity_kyc')
    .upsert({ riders_account_id: accountId, ...fields }, { onConflict: 'riders_account_id' });

  if (error) throw error;

  await onboardingStore.advanceStep('identity');
}

export const ID_TYPES = ['nin_slip', 'voters_card', 'drivers_license', 'international_passport'];
