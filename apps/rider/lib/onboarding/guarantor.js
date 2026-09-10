import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

export async function saveGuarantors(accountId, guarantors) {
  const { error: delError } = await supabase
    .from('rider_guarantors')
    .delete()
    .eq('riders_account_id', accountId);

  if (delError) throw delError;

  const toInsert = guarantors.map((g) => ({ ...g, riders_account_id: accountId }));
  const { error: insError } = await supabase
    .from('rider_guarantors')
    .insert(toInsert);

  if (insError) throw insError;

  await onboardingStore.advanceStep('guarantor');
}
