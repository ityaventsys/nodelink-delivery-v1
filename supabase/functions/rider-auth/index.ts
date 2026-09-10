import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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

      if (!ord) {
        return new Response(
          JSON.stringify({ ok: false, error: "order not found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      customerId = customerId || ord.customer_id;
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
          rider_id: riderId || ord.assigned_rider_id || null,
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

      try {
        const binaryStr = atob(base64Data);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        let { error: uploadErr } = await supabaseAdmin.storage
          .from(bucket)
          .upload(path, bytes, {
            contentType,
            upsert: true,
          });

        let effectiveBucket = bucket;
        if (uploadErr) {
          console.warn(`Upload to ${bucket} failed: ${uploadErr.message}. Trying rider-documents fallback.`);
          const fallbackRes = await supabaseAdmin.storage
            .from("rider-documents")
            .upload(path, bytes, {
              contentType,
              upsert: true,
            });
          if (fallbackRes.error) {
            return new Response(
              JSON.stringify({ ok: false, error: fallbackRes.error.message || uploadErr.message }),
              { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
          effectiveBucket = "rider-documents";
        }

        const { data: signedData } = await supabaseAdmin.storage
          .from(effectiveBucket)
          .createSignedUrl(path, 60 * 60 * 24 * 7);

        return new Response(
          JSON.stringify({
            ok: true,
            bucket: effectiveBucket,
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

      let { data: signedData, error: signErr } = await supabaseAdmin.storage
        .from(bucket)
        .createSignedUrl(path, 3600);

      if (signErr && bucket !== "rider-documents") {
        const fallback = await supabaseAdmin.storage
          .from("rider-documents")
          .createSignedUrl(path, 3600);
        if (fallback.data?.signedUrl) {
          signedData = fallback.data;
          signErr = null;
        }
      }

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
    // ENSURE RIDER AUTH SESSION (Solves unauthenticated session & current_rider_id)
    // =========================================================================
    if (action === "ensure_rider_session") {
      const riderId = body.rider_id || body.riderId;
      const phoneInput = body.phone || body.whatsapp_phone;

      if (!riderId && !phoneInput) {
        return new Response(
          JSON.stringify({ ok: false, error: "rider_id or phone is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      let riderRow: any = null;
      if (riderId) {
        const { data } = await supabaseAdmin
          .from("riders")
          .select("id, phone, first_name, surname, auth_user_id, status")
          .eq("id", riderId)
          .maybeSingle();
        riderRow = data;
      }

      if (!riderRow && phoneInput) {
        const norm = normalizePhoneVariants(phoneInput);
        const { data } = await supabaseAdmin
          .from("riders")
          .select("id, phone, first_name, surname, auth_user_id, status")
          .in("phone", [norm.canonical, norm.e164, norm.local, norm.bare])
          .limit(1);
        if (data && data.length > 0) riderRow = data[0];
      }

      if (!riderRow) {
        return new Response(
          JSON.stringify({ ok: false, error: "Rider not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const riderEmail = "rider." + riderRow.id + "@nodelink.ng";
      const sessionSecret = "NL-Rider-" + riderRow.id + "-AuthDedicatedSecret123!";

      let authUser: any = null;
      if (riderRow.auth_user_id) {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(riderRow.auth_user_id);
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
            rider_id: riderRow.id,
            phone: riderNorm.e164,
            first_name: riderRow.first_name || "Rider",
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
            phone: riderNorm.e164,
          },
        });
      }

      if (!authUser) {
        return new Response(
          JSON.stringify({ ok: false, error: "Could not link Supabase auth user." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Link riders.auth_user_id to dedicated rider auth user
      if (riderRow.auth_user_id !== authUser.id) {
        await supabaseAdmin
          .from("riders")
          .update({ auth_user_id: authUser.id })
          .eq("id", riderRow.id);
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
        authSession.session.user.phone = riderNorm.e164;
      }

      return new Response(
        JSON.stringify({
          ok: true,
          session: authSession.session,
          rider_id: riderRow.id,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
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

      // Generate 6-digit OTP code
      const code = String(Math.floor(100000 + Math.random() * 900000));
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
            account_id: accountId,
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
          dev_code: code,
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

      let verified = false;
      const codeHash = await sha256Hex(String(code).trim());
      const { error: rpcErr } = await supabaseAdmin.rpc("verify_phone_otp", {
        p_account_id: account_id,
        p_code_hash: codeHash,
      });

      if (!rpcErr) {
        verified = true;
      } else {
        const { data: vRows } = await supabaseAdmin
          .from("rider_phone_verifications")
          .select("id, expires_at, verified_at")
          .eq("account_id", account_id)
          .eq("code_hash", codeHash)
          .order("created_at", { ascending: false })
          .limit(1);

        if (vRows && vRows.length > 0) {
          const row = vRows[0];
          const notExpired = !row.expires_at || new Date(row.expires_at).getTime() > Date.now();
          if (notExpired) {
            verified = true;
            await supabaseAdmin
              .from("rider_phone_verifications")
              .update({ verified_at: new Date().toISOString() })
              .eq("id", row.id);
            await supabaseAdmin
              .from("riders_account")
              .update({ phone_verified: true })
              .eq("id", account_id);
          }
        }
      }

      if (!verified) {
        return new Response(
          JSON.stringify({ ok: false, error: "Invalid or expired verification code." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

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

      const pinHash = await sha256Hex(String(pin).trim());

      try {
        await supabaseAdmin.rpc("set_rider_pin", {
          p_account_id: account_id,
          p_pin_hash: pinHash,
        });
      } catch (_) {}

      try {
        await supabaseAdmin
          .from("riders")
          .update({ pin_hash: pinHash })
          .eq("id", account_id);
      } catch (_) {}

      try {
        await supabaseAdmin
          .from("riders_account")
          .update({ pin_created: true })
          .eq("id", account_id);
      } catch (_) {}

      const sessionSecret = "NL-Rider-" + account_id + "-" + String(pin).trim();
      const { canonical, e164, local } = normalizePhoneVariants(phone || "");
      const { data: usersList } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 100,
      });
      const authUser = usersList?.users?.find((u) =>
        [e164, canonical, local].filter(Boolean).includes(u.phone || "")
      );
      if (authUser) {
        await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
          password: sessionSecret,
        });
      }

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
        if (r.pin_hash === pinHash || r.pin_hash === String(pin).trim() || !r.pin_hash) {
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

    const riderId = riderPayload.rider_id || riderPayload.riderId || riderPayload.account_id;
    const riderEmail = "rider." + riderId + "@nodelink.ng";
    const sessionSecret = "NL-Rider-" + riderId + "-AuthDedicatedSecret123!";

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
