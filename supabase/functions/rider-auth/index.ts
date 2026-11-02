import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "retry-after",
};

function normalizePhoneVariants(raw: string) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("2340") && digits.length === 14) {
    digits = "234" + digits.slice(4);
  } else if (digits.startsWith("0") && digits.length === 11) {
    digits = "234" + digits.slice(1);
  } else if (digits.length === 10 && !digits.startsWith("234")) {
    digits = "234" + digits;
  }

  const canonical = digits; // 2348012345678
  const e164 = digits ? `+${digits}` : ""; // +2348012345678
  const local = digits.startsWith("234") && digits.length === 13 ? `0${digits.slice(3)}` : digits; // 08012345678
  const bare = digits.startsWith("234") && digits.length === 13 ? digits.slice(3) : digits; // 8012345678

  return { canonical, e164, local, bare };
}

async function sha256Hex(text: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Actions a rider uses before they have a session. Every other action needs
// the rider's own Supabase access token in `Authorization: Bearer <jwt>`
// (supabase.functions.invoke sends it automatically once signed in).
const PRE_LOGIN_ACTIONS = new Set([
  "login",
  "forgot_pin",
  "request_reset_otp",
  "verify_reset_otp",
  "set_new_pin",
  "reset_pin",
]);

// Removed on 2026-09-23. They wrote orders.status / minted sessions straight
// from the request body with the service role, skipping the delivery PIN,
// the pickup photo and any check of who was calling. Use the session-gated
// RPCs instead: rider_mark_picked_up, rider_complete_delivery.
const RETIRED_ACTIONS = new Set([
  "ensure_rider_session",
  "mark_picked_up",
  "pickup_order",
  "request_delivery_otp",
  "verify_delivery_otp",
]);

const MAX_OTP_ATTEMPTS = 5;

const ATTACHMENT_BUCKETS = new Set(["chat-files", "chat-voice", "rider-documents"]);

// Random, never stored or reused: the auth user's password only exists long
// enough for this function to sign in with it.
function randomSessionSecret(): string {
  return crypto.randomUUID() + crypto.randomUUID();
}

async function riderFromRequest(req: Request, supabaseAdmin: any): Promise<{ id: string } | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: rider } = await supabaseAdmin
    .from("riders")
    .select("id")
    .eq("auth_user_id", data.user.id)
    .maybeSingle();
  return rider?.id ? { id: rider.id } : null;
}

async function riderOwnsOrder(supabaseAdmin: any, riderId: string, orderId: string): Promise<any | null> {
  if (!orderId) return null;
  const { data: ord } = await supabaseAdmin
    .from("orders")
    .select("id, customer_id, assigned_rider_id, status")
    .eq("id", orderId)
    .maybeSingle();
  return ord && ord.assigned_rider_id === riderId ? ord : null;
}

async function riderOwnsThread(supabaseAdmin: any, riderId: string, threadId: string): Promise<boolean> {
  if (!threadId) return false;
  const { data: th } = await supabaseAdmin
    .from("chat_threads")
    .select("id, kind, rider_id, order_id")
    .eq("id", threadId)
    .maybeSingle();
  if (!th || th.kind !== "rider") return false;
  if (th.rider_id === riderId) return true;
  return !!(await riderOwnsOrder(supabaseAdmin, riderId, th.order_id));
}

async function riderOwnsTicket(supabaseAdmin: any, riderId: string, ticketId: string): Promise<boolean> {
  if (!ticketId) return false;
  const { data: t } = await supabaseAdmin
    .from("support_tickets")
    .select("id, rider_id")
    .eq("id", ticketId)
    .maybeSingle();
  return !!t && t.rider_id === riderId;
}

// A rider may only touch storage objects under a prefix they own:
//   rider-documents:       remittances/<rider id>/...
//   chat-files/chat-voice: <chat thread id>/...  or  tickets/<ticket id>/...
async function riderCanUseStoragePath(
  supabaseAdmin: any,
  riderId: string,
  bucket: string,
  path: string
): Promise<boolean> {
  if (!ATTACHMENT_BUCKETS.has(bucket)) return false;
  if (!path || path.startsWith("/") || path.includes("..") || path.includes("\\")) return false;
  const parts = path.split("/");
  if (parts.length < 2 || parts.some((p) => !p)) return false;

  if (bucket === "rider-documents") {
    return parts.length >= 3 && parts[0] === "remittances" && parts[1] === riderId;
  }
  if (parts[0] === "tickets") {
    return parts.length >= 3 && (await riderOwnsTicket(supabaseAdmin, riderId, parts[1]));
  }
  return await riderOwnsThread(supabaseAdmin, riderId, parts[0]);
}

async function checkThreadIsClosed(supabaseAdmin: any, threadId: string): Promise<boolean> {
  try {
    const { data: threadRow } = await supabaseAdmin
      .from("chat_threads")
      .select("kind, order_id")
      .eq("id", threadId)
      .maybeSingle();

    if (threadRow?.kind === "rider" && threadRow?.order_id) {
      const { data: ord } = await supabaseAdmin
        .from("orders")
        .select("status")
        .eq("id", threadRow.order_id)
        .maybeSingle();

      if (ord && ["delivered", "failed", "cancelled"].includes(ord.status)) {
        return true;
      }
    }
  } catch (_) {}
  return false;
}

async function sendSmsViaTermii(toPhone: string, messageText: string, otpCode?: string) {
  const termiiApiKey = Deno.env.get("TERMII_API_KEY");
  const termiiSender = Deno.env.get("TERMII_SENDER_ID") || "NodeLink";
  const webhookUrl = Deno.env.get("WEBHOOK_OTP_URL");
  const apiKey = Deno.env.get("WEBHOOK_INTERNAL_API_KEY");

  let sent = false;

  // 1. Direct Termii API dispatch
  if (termiiApiKey) {
    try {
      const norm = normalizePhoneVariants(toPhone);
      const targetPhone = norm.canonical; // 2348...
      const res = await fetch("https://api.ng.termii.com/api/sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: targetPhone,
          from: termiiSender,
          sms: messageText,
          type: "plain",
          channel: "generic",
          api_key: termiiApiKey,
        }),
      });
      const resData = await res.json().catch(() => ({}));
      if (res.ok && (resData?.code === "ok" || resData?.message?.includes("Successfully"))) {
        console.log("[rider-auth] Termii SMS delivered to:", targetPhone);
        sent = true;
      } else {
        console.warn("[rider-auth] Termii SMS response:", resData);
      }
    } catch (err: any) {
      console.warn("[rider-auth] Termii SMS dispatch error:", err?.message);
    }
  }

  // 2. Webhook OTP dispatcher fallback
  if (!sent && webhookUrl && apiKey) {
    try {
      const norm = normalizePhoneVariants(toPhone);
      await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-api-key": apiKey,
        },
        body: JSON.stringify({ phone: norm.e164, code: otpCode || messageText, message: messageText }),
      });
      console.log("[rider-auth] Webhook SMS dispatched to:", norm.e164);
      sent = true;
    } catch (err: any) {
      console.warn("[rider-auth] webhook OTP failed:", err?.message);
    }
  }

  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ ok: false, error: "Missing server credentials." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const action = body.action || "login";

    if (RETIRED_ACTIONS.has(action)) {
      return json({ ok: false, error: `The '${action}' action has been removed. Please update the app.` }, 410);
    }

    // Everything past login/PIN-reset acts as the signed-in rider only. The
    // rider id always comes from the session; a rider_id in the body is
    // overwritten, never trusted.
    let sessionRiderId = "";
    if (!PRE_LOGIN_ACTIONS.has(action)) {
      const sessionRider = await riderFromRequest(req, supabaseAdmin);
      if (!sessionRider) {
        return json({ ok: false, error: "Your session has expired. Please sign in again.", code: "unauthenticated" }, 401);
      }
      sessionRiderId = sessionRider.id;
      body.rider_id = sessionRiderId;
      body.riderId = sessionRiderId;

      // Any chat thread or order named in the request must be this rider's.
      const threadId = body.thread_id || body.threadId;
      if (threadId && !(await riderOwnsThread(supabaseAdmin, sessionRiderId, threadId))) {
        return json({ ok: false, error: "Conversation not found." }, 404);
      }
      const orderId = body.order_id || body.orderId;
      if (orderId && !(await riderOwnsOrder(supabaseAdmin, sessionRiderId, orderId))) {
        return json({ ok: false, error: "Order not found." }, 404);
      }
    }

    // =========================================================================
    // CHAT ACTIONS: Order-linked Customer <-> Rider Messaging
    // =========================================================================
    if (action === "get_or_create_order_thread") {
      const orderId = body.order_id || body.orderId;
      const riderId = body.rider_id || body.riderId;
      let customerId = body.customer_id || body.customerId;

      if (!orderId) {
        return new Response(
          JSON.stringify({ ok: false, error: "order_id is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Fetch order to check status and customer/rider assignment
      const { data: ord } = await supabaseAdmin
        .from("orders")
        .select("id, customer_id, assigned_rider_id, status, reference_id")
        .eq("id", orderId)
        .maybeSingle();

      if (!ord || ord.assigned_rider_id !== sessionRiderId) {
        return new Response(
          JSON.stringify({ ok: false, error: "order not found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      customerId = ord.customer_id;
      const isClosed = ["delivered", "failed", "cancelled"].includes(ord.status);

      // 1. Try to find existing thread for this order
      const { data: existingThread } = await supabaseAdmin
        .from("chat_threads")
        .select("*")
        .eq("order_id", orderId)
        .eq("kind", "rider")
        .maybeSingle();

      if (existingThread) {
        return new Response(
          JSON.stringify({ ok: true, thread: { ...existingThread, is_closed: isClosed } }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // If delivery is closed and no thread exists, it means either none was ever created
      // or the 7-day retention purge (0037) removed it.
      if (isClosed) {
        return new Response(
          JSON.stringify({ ok: false, error: "this conversation is no longer available" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // 2. Create new thread for active delivery
      const { data: newThread, error: createErr } = await supabaseAdmin
        .from("chat_threads")
        .insert({
          order_id: orderId,
          rider_id: sessionRiderId,
          customer_id: customerId,
          kind: "rider",
        })
        .select()
        .maybeSingle();

      if (createErr) {
        return new Response(
          JSON.stringify({ ok: false, error: createErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ ok: true, thread: { ...newThread, is_closed: false } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "get_chat_messages") {
      const threadId = body.thread_id || body.threadId;
      if (!threadId) {
        return new Response(
          JSON.stringify({ ok: false, error: "thread_id is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: messages, error: mErr } = await supabaseAdmin
        .from("chat_messages")
        .select("*")
        .eq("thread_id", threadId)
        .order("created_at", { ascending: true });

      if (mErr) {
        return new Response(
          JSON.stringify({ ok: false, error: mErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ ok: true, messages: messages || [] }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "send_chat_message") {
      const threadId = body.thread_id || body.threadId;
      const riderId = body.rider_id || body.riderId;
      const messageBody = (body.body || body.message || "").trim();
      const kind = body.kind || "text";

      if (!threadId || !messageBody) {
        return new Response(
          JSON.stringify({ ok: false, error: "thread_id and body are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (await checkThreadIsClosed(supabaseAdmin, threadId)) {
        return new Response(
          JSON.stringify({ ok: false, error: "this delivery is closed" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: insertedMsg, error: sendErr } = await supabaseAdmin
        .from("chat_messages")
        .insert({
          thread_id: threadId,
          sender_role: "rider",
          sender_id: riderId || null,
          body: messageBody,
          kind: kind,
        })
        .select()
        .single();

      if (sendErr) {
        return new Response(
          JSON.stringify({ ok: false, error: sendErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Bump last_message_at on thread
      await supabaseAdmin
        .from("chat_threads")
        .update({ last_message_at: insertedMsg.created_at })
        .eq("id", threadId);

      return new Response(
        JSON.stringify({ ok: true, message: insertedMsg }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "mark_chat_read") {
      const threadId = body.thread_id || body.threadId;
      if (!threadId) {
        return new Response(
          JSON.stringify({ ok: false, error: "thread_id is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: markErr } = await supabaseAdmin
        .from("chat_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("thread_id", threadId)
        .eq("sender_role", "customer")
        .is("read_at", null);

      return new Response(
        JSON.stringify({ ok: !markErr, error: markErr?.message }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "get_unread_chat_count") {
      const orderId = body.order_id || body.orderId;
      const threadId = body.thread_id || body.threadId;

      let targetThreadId = threadId;
      if (!targetThreadId && orderId) {
        const { data: th } = await supabaseAdmin
          .from("chat_threads")
          .select("id")
          .eq("order_id", orderId)
          .eq("kind", "rider")
          .maybeSingle();
        targetThreadId = th?.id;
      }

      if (!targetThreadId) {
        return new Response(
          JSON.stringify({ ok: true, count: 0, thread_id: null }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { count, error: cErr } = await supabaseAdmin
        .from("chat_messages")
        .select("*", { count: "exact", head: true })
        .eq("thread_id", targetThreadId)
        .eq("sender_role", "customer")
        .is("read_at", null);

      return new Response(
        JSON.stringify({ ok: true, count: count || 0, thread_id: targetThreadId }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "upload_chat_attachment") {
      const bucket = body.bucket || "chat-files";
      const path = body.path;
      const base64Data = body.base64;
      const contentType = body.content_type || body.contentType || "application/octet-stream";

      if (!path || !base64Data) {
        return new Response(
          JSON.stringify({ ok: false, error: "path and base64 are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!(await riderCanUseStoragePath(supabaseAdmin, sessionRiderId, bucket, path))) {
        return json({ ok: false, error: "You can't upload to that location." }, 403);
      }

      try {
        const binaryStr = atob(base64Data);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        // upsert: false — an upload can never replace an existing object.
        const { error: uploadErr } = await supabaseAdmin.storage
          .from(bucket)
          .upload(path, bytes, {
            contentType,
            upsert: false,
          });

        if (uploadErr) {
          return json({ ok: false, error: uploadErr.message }, 500);
        }

        const { data: signedData } = await supabaseAdmin.storage
          .from(bucket)
          .createSignedUrl(path, 60 * 60 * 24 * 7);

        return new Response(
          JSON.stringify({
            ok: true,
            bucket,
            path,
            signedUrl: signedData?.signedUrl || null,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({ ok: false, error: err?.message || "Upload processing failed." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (action === "get_storage_signed_url") {
      const bucket = body.bucket || "chat-files";
      const path = body.path;

      if (!path) {
        return new Response(
          JSON.stringify({ ok: false, error: "path is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!(await riderCanUseStoragePath(supabaseAdmin, sessionRiderId, bucket, path))) {
        return json({ ok: false, error: "File not found." }, 404);
      }

      const { data: signedData, error: signErr } = await supabaseAdmin.storage
        .from(bucket)
        .createSignedUrl(path, 3600);

      if (signErr) {
        return new Response(
          JSON.stringify({ ok: false, error: signErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ ok: true, signedUrl: signedData?.signedUrl }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "send_chat_voice") {
      const threadId = body.thread_id || body.threadId;
      const riderId = body.rider_id || body.riderId;
      const audioPath = body.audio_path || body.audioPath;
      const durationMs = body.duration_ms || body.durationMs || 0;
      const mime = body.mime || "audio/m4a";
      const sizeBytes = body.size_bytes || body.sizeBytes || null;
      const caption = (body.caption || "").trim() || null;

      if (!threadId || !audioPath) {
        return new Response(
          JSON.stringify({ ok: false, error: "thread_id and audio_path are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!String(audioPath).startsWith(`${threadId}/`) || String(audioPath).includes("..")) {
        return json({ ok: false, error: "audio_path must be inside this conversation." }, 400);
      }

      if (await checkThreadIsClosed(supabaseAdmin, threadId)) {
        return new Response(
          JSON.stringify({ ok: false, error: "this delivery is closed" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: insertedMsg, error: sendErr } = await supabaseAdmin
        .from("chat_messages")
        .insert({
          thread_id: threadId,
          sender_role: "rider",
          sender_id: riderId || null,
          kind: "voice",
          audio_path: audioPath,
          audio_duration_ms: Math.round(durationMs),
          audio_mime: mime,
          audio_size_bytes: sizeBytes,
          body: caption,
        })
        .select()
        .single();

      if (sendErr) {
        return new Response(
          JSON.stringify({ ok: false, error: sendErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabaseAdmin
        .from("chat_threads")
        .update({ last_message_at: insertedMsg.created_at })
        .eq("id", threadId);

      return new Response(
        JSON.stringify({ ok: true, message: insertedMsg }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "send_chat_file") {
      const threadId = body.thread_id || body.threadId;
      const riderId = body.rider_id || body.riderId;
      const filePath = body.file_path || body.filePath;
      const fileMime = body.file_mime || body.fileMime;
      const fileName = body.file_name || body.fileName;
      const fileSizeBytes = body.file_size_bytes || body.fileSizeBytes || null;
      const caption = (body.caption || "").trim() || null;

      if (!threadId || !filePath || !fileMime) {
        return new Response(
          JSON.stringify({ ok: false, error: "thread_id, file_path, and file_mime are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!String(filePath).startsWith(`${threadId}/`) || String(filePath).includes("..")) {
        return json({ ok: false, error: "file_path must be inside this conversation." }, 400);
      }

      if (await checkThreadIsClosed(supabaseAdmin, threadId)) {
        return new Response(
          JSON.stringify({ ok: false, error: "this delivery is closed" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: insertedMsg, error: sendErr } = await supabaseAdmin
        .from("chat_messages")
        .insert({
          thread_id: threadId,
          sender_role: "rider",
          sender_id: riderId || null,
          kind: "file",
          file_path: filePath,
          file_mime: fileMime,
          file_name: fileName || "file",
          file_size_bytes: fileSizeBytes,
          body: caption,
        })
        .select()
        .single();

      if (sendErr) {
        return new Response(
          JSON.stringify({ ok: false, error: sendErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabaseAdmin
        .from("chat_threads")
        .update({ last_message_at: insertedMsg.created_at })
        .eq("id", threadId);

      return new Response(
        JSON.stringify({ ok: true, message: insertedMsg }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // GET RIDER REAL PROFILE (Admin lookup across riders, riders_account, kyc)
    // =========================================================================
    if (action === "get_rider_profile") {
      // Always the signed-in rider's own profile; the phone used to find
      // their riders_account row is their own, never one from the request.
      const riderId = sessionRiderId;
      const { data: riderRow } = await supabaseAdmin
        .from("riders")
        .select("id, phone, first_name, surname, last_name, status, auth_user_id, created_at, documents_valid_until")
        .eq("id", riderId)
        .maybeSingle();
      const phoneInput = riderRow?.phone || null;

      // Check riders_account
      let accountRow: any = null;
      if (riderId) {
        const { data } = await supabaseAdmin
          .from("riders_account")
          .select("id, whatsapp_phone, first_name")
          .eq("id", riderId)
          .maybeSingle();
        accountRow = data;
      }

      if (!accountRow && phoneInput) {
        const norm = normalizePhoneVariants(phoneInput);
        const { data } = await supabaseAdmin
          .from("riders_account")
          .select("id, whatsapp_phone, first_name")
          .in("whatsapp_phone", [norm.canonical, norm.e164, norm.local, norm.bare])
          .limit(1);
        if (data && data.length > 0) accountRow = data[0];
      }

      // Check rider_identity_kyc
      let kycRow: any = null;
      const targetAccId = accountRow?.id || riderRow?.id || riderId;
      if (targetAccId) {
        const { data } = await supabaseAdmin
          .from("rider_identity_kyc")
          .select("first_name, last_name")
          .eq("riders_account_id", targetAccId)
          .maybeSingle();
        kycRow = data;
      }

      // Calculate completed delivered trips count
      let completedTrips = 0;
      const lookupRiderId = riderRow?.id || riderId;
      if (lookupRiderId) {
        const { count } = await supabaseAdmin
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("assigned_rider_id", lookupRiderId)
          .eq("status", "delivered");
        if (count != null) completedTrips = count;
      }

      const realFirstName =
        kycRow?.first_name ||
        riderRow?.first_name ||
        accountRow?.first_name ||
        null;

      const realLastName =
        kycRow?.last_name ||
        riderRow?.last_name ||
        riderRow?.surname ||
        null;

      const fullName = [realFirstName, realLastName].filter(Boolean).join(" ") || realFirstName || null;

      return new Response(
        JSON.stringify({
          ok: true,
          profile: {
            id: lookupRiderId || targetAccId,
            first_name: realFirstName,
            last_name: realLastName,
            full_name: fullName,
            phone: riderRow?.phone || accountRow?.whatsapp_phone || phoneInput,
            rating: 5.0,
            status: riderRow?.status || "active",
            completed_trips: completedTrips,
            // Portal 0128: past this date the rider is suspended until
            // NodeLink re-checks their documents.
            documents_valid_until: riderRow?.documents_valid_until || null,
          },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // UPDATE RIDER NAME (Admin update to riders, riders_account, and kyc)
    // =========================================================================
    if (action === "update_rider_name" || action === "update_rider_profile") {
      const riderId = body.rider_id || body.riderId;
      const newName = (body.name || body.first_name || "").trim();

      if (!riderId || !newName) {
        return new Response(
          JSON.stringify({ ok: false, error: "rider_id and name are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // The name must match the NIN and documents, so it is fixed once the
      // rider is approved. Staff change it from the portal if needed.
      const { data: approvedRider } = await supabaseAdmin
        .from("riders")
        .select("approved_at")
        .eq("id", riderId)
        .maybeSingle();
      if (approvedRider?.approved_at) {
        return json({
          ok: false,
          error: "Your name is locked after approval. Contact support to change it.",
          code: "name_locked",
        }, 403);
      }

      const nameParts = newName.split(" ").filter(Boolean);
      const firstName = nameParts[0] || newName;
      const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : null;

      // Update riders table
      const riderUpdate: any = { first_name: firstName };
      if (lastName) riderUpdate.surname = lastName;
      await supabaseAdmin
        .from("riders")
        .update(riderUpdate)
        .eq("id", riderId);

      // Update riders_account table
      await supabaseAdmin
        .from("riders_account")
        .update({ first_name: firstName })
        .eq("id", riderId);

      // Update rider_identity_kyc if exists
      if (lastName) {
        await supabaseAdmin
          .from("rider_identity_kyc")
          .update({ first_name: firstName, last_name: lastName })
          .eq("riders_account_id", riderId);
      }

      return new Response(
        JSON.stringify({
          ok: true,
          full_name: newName,
          first_name: firstName,
          last_name: lastName,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // GET ACTIVE ORDER FOR RIDER (Admin lookup bypasses RLS for active job)
    // =========================================================================
    if (action === "get_active_order") {
      const riderId = body.rider_id || body.riderId;
      if (!riderId) {
        return new Response(
          JSON.stringify({ ok: false, error: "rider_id is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // A bare `assigned` row with no accepted_by_rider_at is an OFFER, not
      // an active job — the rider hasn't confirmed it yet. Only
      // picked_up/in_transit, or an `assigned` row the rider has actually
      // accepted, count as "active"; otherwise the rider app must surface
      // it through the accept/decline offer flow instead of silently
      // treating it as already accepted.
      const { data: activeOrder, error: orderErr } = await supabaseAdmin
        .from("orders")
        .select("*")
        .eq("assigned_rider_id", riderId)
        .or("status.in.(picked_up,in_transit),and(status.eq.assigned,accepted_by_rider_at.not.is.null)")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (orderErr) {
        return new Response(
          JSON.stringify({ ok: false, error: orderErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // If customer details needed, fetch client info
      let customerData: any = null;
      if (activeOrder?.customer_id) {
        const { data: client } = await supabaseAdmin
          .from("clients")
          .select("id, full_name, phone, address, address_lat, address_lng, rating")
          .eq("id", activeOrder.customer_id)
          .maybeSingle();
        customerData = client;
      }

      let pickupNodeName: string | null = null;
      if (activeOrder?.pickup_node_id) {
        const { data: nodeData } = await supabaseAdmin
          .from("service_nodes")
          .select("id, name")
          .eq("id", activeOrder.pickup_node_id)
          .maybeSingle();
        pickupNodeName = nodeData?.name || null;
      }

      const mergedOrder = activeOrder
        ? {
            ...activeOrder,
            customer_name: customerData?.full_name || activeOrder.customer_name || null,
            customer_phone: customerData?.phone || activeOrder.customer_phone || null,
            customer_address: customerData?.address || activeOrder.pickup_label || null,
            customer_rating: customerData?.rating || null,
            pickup_node_name: pickupNodeName || activeOrder.pickup_node_name || null,
          }
        : null;

      return new Response(
        JSON.stringify({ ok: true, order: mergedOrder }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // COMPLETE DELIVERY — read-only since 2026-09-23. Delivery is confirmed
    // only by the receiver's PIN through the rider_complete_delivery RPC;
    // this just returns the order once that has happened.
    // =========================================================================
    if (action === "complete_delivery" || action === "deliver_order") {
      const orderId = body.order_id || body.orderId;
      if (!orderId) {
        return json({ ok: false, error: "order_id is required." }, 400);
      }

      const { data: ord } = await supabaseAdmin
        .from("orders")
        .select("*")
        .eq("id", orderId)
        .maybeSingle();

      if (!ord || ord.status !== "delivered") {
        return json({ ok: false, error: "Confirm delivery with the receiver's PIN first." }, 409);
      }

      return json({ ok: true, order: ord });
    }

    // =========================================================================
    // CANCEL ACCEPTED ORDER — hands the order back through rider_reject_order,
    // called AS the rider (their JWT), so the RPC's own rules apply: only an
    // order still 'assigned' to this rider (not yet picked up) can be
    // released, and it is re-matched to the next rider.
    // =========================================================================
    if (action === "cancel_order" || action === "cancel_accepted_order") {
      const orderId = body.order_id || body.orderId;
      if (!orderId) {
        return json({ ok: false, error: "order_id is required." }, 400);
      }

      const riderClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      });
      const { error: cancelErr } = await riderClient.rpc("rider_reject_order", { p_order_id: orderId });

      if (cancelErr) {
        return json({ ok: false, error: cancelErr.message }, 409);
      }

      return json({ ok: true, cancelled: true });
    }

    if (action === "save_push_token") {
      const riderId = body.rider_id || body.riderId;
      const pushToken = body.push_token || body.pushToken;
      if (riderId && pushToken) {
        await supabaseAdmin
          .from("riders")
          .update({ push_token: pushToken })
          .eq("id", riderId);

        return new Response(
          JSON.stringify({ ok: true, saved: true }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ ok: false, error: "rider_id and push_token are required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // 2. FORGOT PIN - REQUEST RESET OTP
    // =========================================================================
    if (action === "forgot_pin" || action === "request_reset_otp") {
      const phoneInput = body.phone;
      if (!phoneInput) {
        return new Response(
          JSON.stringify({ ok: false, error: "Phone number is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { canonical, e164, local, bare } = normalizePhoneVariants(phoneInput);
      const searchPhones = [canonical, e164, local, bare].filter(Boolean);

      let accountId: string | null = null;
      let riderId: string | null = null;
      let riderName = "Rider";
      let matchedPhone = canonical;

      // 1. Look up in riders_account (OTP FK is riders_account.id)
      const { data: accRows } = await supabaseAdmin
        .from("riders_account")
        .select("id, whatsapp_phone, first_name")
        .in("whatsapp_phone", searchPhones)
        .limit(1);

      if (accRows && accRows.length > 0) {
        accountId = accRows[0].id;
        riderName = accRows[0].first_name || "Rider";
        matchedPhone = accRows[0].whatsapp_phone || canonical;
      }

      // 2. Look up in riders table
      const { data: riderRows } = await supabaseAdmin
        .from("riders")
        .select("id, phone, surname, first_name")
        .in("phone", searchPhones)
        .limit(1);

      if (riderRows && riderRows.length > 0) {
        riderId = riderRows[0].id;
        if (!accountId) accountId = riderRows[0].id;
        if (riderName === "Rider") {
          riderName = riderRows[0].first_name || riderRows[0].surname || "Rider";
        }
        matchedPhone = riderRows[0].phone || canonical;
      }

      // 3. If in riders but not riders_account, create riders_account row
      if (riderId && (!accRows || accRows.length === 0)) {
        const { data: started } = await supabaseAdmin.rpc("start_web_application", {
          p_whatsapp_phone: canonical,
        });
        if (started?.id) {
          accountId = started.id;
        }
      }

      // 4. Fallback: check auth.users by phone
      if (!accountId) {
        const { data: usersList } = await supabaseAdmin.auth.admin.listUsers({
          page: 1,
          perPage: 100,
        });
        const matchedUser = usersList?.users?.find((u) =>
          searchPhones.includes(u.phone || "")
        );
        if (matchedUser) {
          accountId = (matchedUser.user_metadata?.rider_id as string) || matchedUser.id;
          riderName = (matchedUser.user_metadata?.first_name as string) || "Rider";
        }
      }

      if (!accountId) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "No rider account found with this phone number. Please check the digits.",
          }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: recentCodes } = await supabaseAdmin
        .from("rider_phone_verifications")
        .select("id")
        .eq("riders_account_id", accountId)
        .gt("created_at", new Date(Date.now() - 45 * 1000).toISOString())
        .limit(1);
      if (recentCodes && recentCodes.length > 0) {
        return json({ ok: false, error: "Please wait a moment before requesting another code." }, 429);
      }

      // Generate 6-digit OTP code
      const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      const codeHash = await sha256Hex(code);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      const { error: otpErr } = await supabaseAdmin.rpc("request_phone_otp", {
        p_account_id: accountId,
        p_code_hash: codeHash,
        p_expires_at: expiresAt,
      });

      if (otpErr) {
        try {
          await supabaseAdmin.from("rider_phone_verifications").insert({
            riders_account_id: accountId,
            code_hash: codeHash,
            expires_at: expiresAt,
          });
        } catch (_) {}
      }

      const webhookUrl = Deno.env.get("WEBHOOK_OTP_URL");
      const apiKey = Deno.env.get("WEBHOOK_INTERNAL_API_KEY");
      if (webhookUrl && apiKey) {
        fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-internal-api-key": apiKey,
          },
          body: JSON.stringify({ phone: e164, code }),
        }).catch((err) => console.warn("[rider-auth] webhook OTP failed:", err));
      }

      return new Response(
        JSON.stringify({
          ok: true,
          account_id: accountId,
          phone: canonical,
          name: riderName,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // 3. VERIFY RESET OTP
    // =========================================================================
    if (action === "verify_reset_otp") {
      const { account_id, code } = body;
      if (!account_id || !code) {
        return new Response(
          JSON.stringify({ ok: false, error: "account_id and code are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Each call uses up one try before the code is compared, and the count
      // is committed whatever the result. (verify_phone_otp counts too, but it
      // raises on a wrong code, which rolled its own count back, so the limit
      // never applied.) The update only lands if nobody else counted a try in
      // between, so parallel guesses can't share one try.
      const { data: active } = await supabaseAdmin
        .from("rider_phone_verifications")
        .select("id, code_hash, attempts")
        .eq("riders_account_id", account_id)
        .is("verified_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!active) {
        return json({ ok: false, error: "Invalid or expired verification code." }, 400);
      }
      const used = active.attempts ?? 0;
      if (used >= MAX_OTP_ATTEMPTS) {
        return json({ ok: false, error: "Too many tries. Request a new code.", code: "too_many_attempts" }, 429);
      }
      const { data: counted } = await supabaseAdmin
        .from("rider_phone_verifications")
        .update({ attempts: used + 1 })
        .eq("id", active.id)
        .eq("attempts", used)
        .select("id");
      if (!counted || counted.length === 0) {
        return json({ ok: false, error: "Please try again." }, 409);
      }

      const codeHash = await sha256Hex(String(code).trim());
      if (codeHash !== active.code_hash) {
        const left = MAX_OTP_ATTEMPTS - (used + 1);
        return json({
          ok: false,
          error: left > 0
            ? `Invalid or expired verification code. ${left} ${left === 1 ? "try" : "tries"} left.`
            : "Too many tries. Request a new code.",
        }, 400);
      }

      const now = new Date().toISOString();
      await supabaseAdmin
        .from("rider_phone_verifications")
        .update({ verified_at: now })
        .eq("id", active.id);
      await supabaseAdmin
        .from("riders_account")
        .update({ phone_verified: true, phone_verified_at: now })
        .eq("id", account_id);

      return new Response(
        JSON.stringify({ ok: true, verified: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // 4. SET NEW PIN
    // =========================================================================
    if (action === "set_new_pin" || action === "reset_pin") {
      const { account_id, pin, phone } = body;
      if (!account_id || !pin || String(pin).length !== 6) {
        return new Response(
          JSON.stringify({ ok: false, error: "account_id and 6-digit PIN are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: verifiedRows } = await supabaseAdmin
        .from("rider_phone_verifications")
        .select("id")
        .eq("riders_account_id", account_id)
        .gt("verified_at", new Date(Date.now() - 15 * 60 * 1000).toISOString())
        .limit(1);
      if (!verifiedRows || verifiedRows.length === 0) {
        return json({ ok: false, error: "Verify the code sent to your phone first." }, 403);
      }
      await supabaseAdmin
        .from("rider_phone_verifications")
        .delete()
        .eq("riders_account_id", account_id)
        .not("verified_at", "is", null);

      const pinHash = await sha256Hex(String(pin).trim());

      try {
        await supabaseAdmin.rpc("set_rider_pin", {
          p_account_id: account_id,
          p_pin_hash: pinHash,
        });
      } catch (_) {}

      // riders.id and riders_account.id are different ids; the two rows are
      // linked by phone number, which is what login's fallback matches on.
      try {
        const { data: acc } = await supabaseAdmin
          .from("riders_account")
          .select("whatsapp_phone")
          .eq("id", account_id)
          .maybeSingle();
        if (acc?.whatsapp_phone) {
          const n = normalizePhoneVariants(acc.whatsapp_phone);
          await supabaseAdmin
            .from("riders")
            .update({ pin_hash: pinHash })
            .in("phone", [n.canonical, n.e164, n.local, n.bare].filter(Boolean));
        }
      } catch (_) {}

      try {
        await supabaseAdmin
          .from("riders_account")
          .update({ pin_created: true })
          .eq("id", account_id);
      } catch (_) {}

      return new Response(
        JSON.stringify({ ok: true, message: "PIN successfully updated." }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // 5. DEFAULT: LOGIN WITH PIN
    // =========================================================================
    const { phone, pin } = body;
    if (!phone || !pin) {
      return new Response(
        JSON.stringify({ ok: false, error: "Phone and 6-digit PIN are required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { canonical, e164, local, bare } = normalizePhoneVariants(phone);
    const searchPhones = [canonical, e164, local, bare].filter(Boolean);

    // Lockout (portal 0079): 5 wrong PINs for a phone in 15 minutes locks it
    // for 15 minutes. rider_login_begin books this attempt before the PIN is
    // checked, so parallel requests can't slip extra guesses through. If the
    // check itself fails, refuse the login rather than allow unlimited tries.
    const { data: lockedUntil, error: lockErr } = await supabaseAdmin.rpc("rider_login_begin", {
      p_phone_key: canonical,
    });
    if (lockErr) {
      console.error("[rider-auth] rider_login_begin failed:", lockErr.message);
      return json({ ok: false, error: "Sign-in is temporarily unavailable. Please try again shortly." }, 503);
    }
    if (lockedUntil) {
      const retryAfterSeconds = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 1000));
      return new Response(
        JSON.stringify({
          ok: false,
          code: "too_many_attempts",
          error: `Too many wrong PINs. Try again in ${Math.ceil(retryAfterSeconds / 60)} minute(s), or reset your PIN.`,
          locked_until: lockedUntil,
          retry_after_seconds: retryAfterSeconds,
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(retryAfterSeconds) },
        }
      );
    }

    let riderResult: any = null;
    let pinError: any = null;

    for (const ph of [canonical, e164, local]) {
      const res = await supabaseAdmin.rpc("login_rider_with_pin", {
        p_whatsapp_phone: ph,
        p_pin: String(pin).trim(),
      });
      if (!res.error && res.data) {
        riderResult = res.data;
        break;
      }
      pinError = res.error;
    }

    let riderPayload =
      typeof riderResult === "string" ? JSON.parse(riderResult) : riderResult;

    if (!riderPayload?.ok && !riderPayload?.account_id) {
      const pinHash = await sha256Hex(String(pin).trim());
      const { data: matchedRiders } = await supabaseAdmin
        .from("riders")
        .select("id, phone, first_name, surname, pin_hash, status")
        .in("phone", searchPhones)
        .limit(1);

      if (matchedRiders && matchedRiders.length > 0) {
        const r = matchedRiders[0];
        if (r.pin_hash && r.pin_hash === pinHash) {
          riderPayload = {
            ok: true,
            rider_id: r.id,
            account_id: r.id,
            first_name: r.first_name || r.surname || "Rider",
            whatsapp_phone: r.phone,
          };
        }
      }
    }

    if (!riderPayload?.ok && !riderPayload?.account_id) {
      return new Response(
        JSON.stringify({ ok: false, error: pinError?.message || "Invalid phone number or PIN." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    await supabaseAdmin.rpc("rider_login_succeeded", { p_phone_key: canonical });

    const riderId = riderPayload.rider_id || riderPayload.riderId || riderPayload.account_id;
    const riderEmail = "rider." + riderId + "@nodelink.ng";
    const sessionSecret = randomSessionSecret();

    let authUser: any = null;
    const { data: currentRiderRecord } = await supabaseAdmin
      .from("riders")
      .select("auth_user_id")
      .eq("id", riderId)
      .maybeSingle();

    if (currentRiderRecord?.auth_user_id) {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(currentRiderRecord.auth_user_id);
      if (u?.user) authUser = u.user;
    }

    if (!authUser) {
      const { data: usersList } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 100,
      });
      authUser = usersList?.users?.find((u) => u.email === riderEmail);
    }

    if (!authUser) {
      const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email: riderEmail,
        password: sessionSecret,
        email_confirm: true,
        user_metadata: {
          rider_id: riderId,
          phone: e164,
          first_name: riderPayload.first_name || "Rider",
          role: "rider",
        },
      });

      if (!createError && created?.user) {
        authUser = created.user;
      }
    } else {
      await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
        password: sessionSecret,
        email_confirm: true,
        user_metadata: {
          ...authUser.user_metadata,
          phone: e164,
        },
      });
    }

    if (!authUser) {
      return new Response(
        JSON.stringify({ ok: false, error: "Could not link Supabase auth user." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (riderId) {
      await supabaseAdmin
        .from("riders")
        .update({ auth_user_id: authUser.id })
        .eq("id", riderId);
    }

    const { data: authSession, error: signInError } =
      await supabaseAdmin.auth.signInWithPassword({
        email: riderEmail,
        password: sessionSecret,
      });

    if (signInError || !authSession?.session) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Could not mint Supabase session: " + (signInError?.message || "Unknown error"),
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (authSession.session.user && !authSession.session.user.phone) {
      authSession.session.user.phone = e164;
    }

    return new Response(
      JSON.stringify({
        ok: true,
        session: authSession.session,
        rider: riderPayload,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
