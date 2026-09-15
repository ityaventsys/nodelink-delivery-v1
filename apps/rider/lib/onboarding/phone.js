import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';
import { toE164Ng, toNgPhone } from '@nodelink/shared';

export async function startOnboarding(phone, firstName) {
  const canonicalPhone =
    typeof toNgPhone === 'function'
      ? toNgPhone(phone)
      : (() => {
          let d = String(phone || '').replace(/\D/g, '');
          if (d.startsWith('0') && d.length === 11) d = '234' + d.slice(1);
          else if (d.length === 10 && !d.startsWith('234')) d = '234' + d;
          return d;
        })();
  const e164Phone =
    typeof toE164Ng === 'function' ? toE164Ng(phone) : (canonicalPhone ? `+${canonicalPhone}` : '');

  let { data: account, error } = await supabase.rpc('start_web_application', {
    p_whatsapp_phone: canonicalPhone,
  });

  if (error) {
    const fallback = await supabase.rpc('start_web_application', {
      p_whatsapp_phone: e164Phone,
    });
    if (!fallback.error && fallback.data) {
      account = fallback.data;
      error = null;
    }
  }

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
