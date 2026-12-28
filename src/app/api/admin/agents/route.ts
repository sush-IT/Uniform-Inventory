import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { requireActiveAdmin } from "@/lib/security/auth";
import { safeClientError, verifySameOrigin } from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { createAgentSchema } from "@/lib/validation";

export async function GET() {
  const auth = await requireActiveAdmin();
  if ("error" in auth && auth.error) return auth.error;

  const { data: agents, error } = await auth.supabase
    .from("profiles")
    .select("*")
    .eq("role", "agent")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[api/admin/agents] list error:", error.code || error.message);
    return NextResponse.json({ error: safeClientError(error, "Failed to load agents.") }, { status: 500 });
  }

  const { data: assignments } = await auth.supabase
    .from("agent_colleges")
    .select("agent_id, college_id, colleges(id, name, code)");

  const byAgent = new Map<string, { ids: string[]; colleges: { id: string; name: string; code: string }[] }>();
  for (const row of assignments ?? []) {
    if (!byAgent.has(row.agent_id)) {
      byAgent.set(row.agent_id, { ids: [], colleges: [] });
    }
    const entry = byAgent.get(row.agent_id)!;
    entry.ids.push(row.college_id);
    const col = row.colleges as unknown as { id: string; name: string; code: string } | null;
    if (col) entry.colleges.push(col);
  }

  const enriched = (agents ?? []).map((a) => ({
    ...a,
    assigned_college_ids: byAgent.get(a.id)?.ids ?? [],
    assigned_colleges: byAgent.get(a.id)?.colleges ?? [],
  }));

  return NextResponse.json({ agents: enriched });
}

export async function POST(request: Request) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const auth = await requireActiveAdmin();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `agent-create:${auth.userId}`,
    limit: 20,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const body = await request.json().catch(() => null);
  const parsed = createAgentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid agent details." },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminSupabaseClient();

    const { data: authData, error: authErr } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.full_name,
        role: "agent",
      },
    });

    if (authErr || !authData.user) {
      return NextResponse.json(
        { error: authErr?.message || "Could not create agent account." },
        { status: 400 }
      );
    }

    const { error: profileErr } = await admin.from("profiles").insert({
      id: authData.user.id,
      email: parsed.data.email,
      full_name: parsed.data.full_name,
      phone: parsed.data.phone || null,
      role: "agent",
      is_active: parsed.data.is_active,
      all_colleges_access: parsed.data.all_colleges_access,
      allow_price_override: parsed.data.allow_price_override,
    });

    if (profileErr) {
      await admin.auth.admin.deleteUser(authData.user.id);
      return NextResponse.json({ error: profileErr.message }, { status: 400 });
    }

    if (!parsed.data.all_colleges_access && parsed.data.assigned_college_ids.length > 0) {
      const inserts = parsed.data.assigned_college_ids.map((college_id) => ({
        agent_id: authData.user.id,
        college_id,
      }));
      const { error: assignErr } = await admin.from("agent_colleges").insert(inserts);
      if (assignErr) {
        return NextResponse.json({ error: assignErr.message }, { status: 400 });
      }
    }

    return NextResponse.json({ ok: true, id: authData.user.id }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create agent." },
      { status: 500 }
    );
  }
}
