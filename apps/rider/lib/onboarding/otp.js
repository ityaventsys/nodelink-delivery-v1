import * as Crypto from 'expo-crypto';
import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

async function sha256Hex(message) {
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    message,
    { encoding: Crypto.CryptoEncoding.HEX }
  );
  return digest;
}

export async function verifyOtp(accountId, code) {
  const hash = await sha256Hex(code);

  const { data: account, error } = await supabase.rpc('verify_phone_otp', {
    p_account_id: accountId,
    p_code_hash: hash,
  });

  if (error) throw error;

  await onboardingStore.setAccount(account);

  return account;
}
