// Supabase "Send SMS Hook" — invoked by GoTrue every time a phone OTP needs
// to go out (both `signInWithOtp({ phone })` and OTP resends).
//
// Supabase generates and verifies the OTP itself; this function's only job
// is delivery. The client never talks to Termii directly and the Termii API
// key never ships in the app — it lives only in this function's secrets.
//
// Setup (once per Supabase project):
//   1. Deploy:      npx supabase functions deploy send-sms-hook --no-verify-jwt
//   2. Set secrets: npx supabase secrets set TERMII_API_KEY=... TERMII_SENDER_ID=NodeLink
//   3. Dashboard -> Authentication -> Hooks -> Send SMS hook -> HTTPS ->
//      point it at this function's URL, click "Generate secret", then:
//        npx supabase secrets set SEND_SMS_HOOK_SECRET=v1,whsec_<generated>
//   4. Enable Phone provider under Authentication -> Providers (any "SMS
//      provider" selection there is irrelevant once this hook is on — it
//      only supplies OTP generation/verification, not delivery).
//
// Local dev: supabase/config.toml needs:
//   [auth.hook.send_sms]
//   enabled = true
//   uri = "http://host.docker.internal:54321/functions/v1/send-sms-hook"
//   secret = "env(SEND_SMS_HOOK_SECRET)"

import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';

const TERMII_API_KEY = Deno.env.get('TERMII_API_KEY');
const TERMII_SENDER_ID = Deno.env.get('TERMII_SENDER_ID') ?? 'NodeLink';
const HOOK_SECRET = Deno.env.get('SEND_SMS_HOOK_SECRET');

function hookError(httpCode: number, message: string) {
  return new Response(JSON.stringify({ error: { http_code: httpCode, message } }), {
    status: httpCode,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (!TERMII_API_KEY || !HOOK_SECRET) {
    console.error('Missing TERMII_API_KEY or SEND_SMS_HOOK_SECRET secret');
    return hookError(500, 'server not configured');
  }

  const payload = await req.text();

  // Verify this request really came from Supabase Auth, not a random caller.
  let event: { user: { phone?: string }; sms: { otp: string } };
  try {
    const base64Secret = HOOK_SECRET.replace('v1,whsec_', '');
    const wh = new Webhook(base64Secret);
    event = wh.verify(payload, Object.fromEntries(req.headers)) as typeof event;
  } catch (err) {
    console.error('Send SMS hook signature verification failed', err);
    return hookError(401, 'invalid webhook signature');
  }

  const phone = event.user?.phone;
  const otp = event.sms?.otp;

  if (!phone || !otp) {
    return hookError(400, 'missing phone or otp in hook payload');
  }

  // Termii wants international format with no leading "+".
  const to = phone.replace(/^\+/, '');

  const termiiRes = await fetch('https://api.ng.termii.com/api/sms/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: TERMII_API_KEY,
      to,
      from: TERMII_SENDER_ID,
      sms: `Your NodeLink verification code is ${otp}. This code expires shortly. Do not share it with anyone.`,
      type: 'plain',
      channel: 'generic',
    }),
  });

  if (!termiiRes.ok) {
    const body = await termiiRes.text();
    console.error('Termii send failed', termiiRes.status, body);
    return hookError(500, 'sms provider rejected the message');
  }

  // Empty 200 body = success, per the Send SMS Hook contract.
  return new Response(JSON.stringify({}), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
