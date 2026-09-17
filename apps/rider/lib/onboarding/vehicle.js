import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

export async function saveVehicle(accountId, fields) {
  const { error } = await supabase
    .from('rider_vehicle_details')
    .upsert({ riders_account_id: accountId, ...fields }, { onConflict: 'riders_account_id' });

  if (error) throw error;

  await onboardingStore.advanceStep('vehicle');
}

export const VEHICLE_TYPES = ['motorcycle', 'tricycle', 'bicycle', 'van', 'car'];
