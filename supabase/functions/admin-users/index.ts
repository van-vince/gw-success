// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  // The function independently validates the caller's JWT and admin role.
  // A wildcard avoids browser preflight failures when the deployed app's host
  // differs from a stale APP_URL; APP_URL is only used for invite redirects.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const response = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return response({ error: "Authentication is required." }, 401);
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const appUrl = Deno.env.get("APP_URL") ?? request.headers.get("Origin");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !appUrl) {
    return response({ error: "Admin function environment is not configured." }, 500);
  }

  const token = authorization.slice("Bearer ".length);
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
  if (callerError || !callerData.user) return response({ error: "Invalid session." }, 401);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerProfile, error: roleError } = await adminClient
    .from("users")
    .select("role")
    .eq("id", callerData.user.id)
    .maybeSingle();
  if (roleError) return response({ error: "Could not verify administrator role." }, 500);
  if (callerProfile?.role !== "admin") return response({ error: "Administrator access is required." }, 403);

  let body: { action?: string; email?: string; userId?: string };
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }

  if (body.action === "invite") {
    const email = body.email?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return response({ error: "A valid email address is required." }, 400);
    }
    const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${appUrl.replace(/\/$/, "")}/accept-invite`,
    });
    if (error) return response({ error: error.message }, 400);
    return response({ invited: true, userId: data.user.id });
  }

  if (body.action === "remove") {
    const userId = body.userId;
    if (!userId) return response({ error: "A user ID is required." }, 400);
    if (userId === callerData.user.id) return response({ error: "You cannot remove your own account." }, 400);

    const { data: target, error: targetError } = await adminClient
      .from("users")
      .select("id, role")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) return response({ error: targetError.message }, 500);
    if (!target) return response({ error: "User not found." }, 404);

    if (target.role === "admin") {
      const { count, error: countError } = await adminClient
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin");
      if (countError) return response({ error: countError.message }, 500);
      if ((count ?? 0) <= 1) return response({ error: "The last administrator cannot be removed." }, 400);
    }

    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (error) return response({ error: error.message }, 400);
    return response({ removed: true });
  }

  return response({ error: "Unsupported action." }, 400);
});
