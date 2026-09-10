import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

export async function savePayout(accountId, fields) {
  const { bank_name, account_number, account_name } = fields;
  const { error } = await supabase
    .from('rider_payout_accounts')
    .upsert(
      {
        riders_account_id: accountId,
        bank_name,
        account_number,
        account_name,
        payout_method: 'bank_transfer',
      },
      { onConflict: 'riders_account_id' }
    );

  if (error) throw error;

  await onboardingStore.advanceStep('payout');
}
