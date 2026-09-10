import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';
import { toE164Ng } from '@nodelink/shared';

export async function startOnboarding(phone, firstName) {
  const normalizedPhone = toE164Ng(phone);

  const { data: account, error } = await supabase.rpc('start_web_application', {
    p_whatsapp_phone: normalizedPhone,
  });

  if (error) throw error;

  if (firstName && account?.id) {
    const { error: updateError } = await supabase
      .from('riders_account')
      .update({ first_name: firstName })
      .eq('id', account.id);
    if (updateError) throw updateError;
  }

  await onboardingStore.setAccount(account);

  return account;
}

export async function updateFirstName(accountId, firstName) {
  const { error } = await supabase
    .from('riders_account')
    .update({ first_name: firstName })
    .eq('id', accountId);
  if (error) throw error;
}
