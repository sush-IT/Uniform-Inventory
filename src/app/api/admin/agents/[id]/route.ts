import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { requireActiveAdmin } from "@/lib/security/auth";
import { isValidUuid, safeClientError, verifySameOrigin } from "@/lib/security/http";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { updateAgentSchema } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const auth = await requireActiveAdmin();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `agent-update:${auth.userId}`,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid agent identifier." }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  const parsed = updateAgentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminSupabaseClient();

    // Ensure target is an agent, never modify the sole admin here
    const { data: target } = await admin
      .from("profiles")
      .select("id, role")
      .eq("id", id)
      .maybeSingle();

    if (!target || target.role !== "agent") {
      return NextResponse.json({ error: "Agent account not found." }, { status: 404 });
    }

    const profileUpdates: Record<string, unknown> = {};
    if (parsed.data.full_name !== undefined) profileUpdates.full_name = parsed.data.full_name;
    if (parsed.data.phone !== undefined) profileUpdates.phone = parsed.data.phone || null;
    if (parsed.data.all_colleges_access !== undefined) {
      profileUpdates.all_colleges_access = parsed.data.all_colleges_access;
    }
    if (parsed.data.allow_price_override !== undefined) {
      profileUpdates.allow_price_override = parsed.data.allow_price_override;
    }
    if (parsed.data.is_active !== undefined) {
      profileUpdates.is_active = parsed.data.is_active;
    }

    if (Object.keys(profileUpdates).length > 0) {
      const { error } = await admin.from("profiles").update(profileUpdates).eq("id", id);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }

    if (parsed.data.password) {
      const { error: pwErr } = await admin.auth.admin.updateUserById(id, {
        password: parsed.data.password,
      });
      if (pwErr) {
        return NextResponse.json({ error: pwErr.message }, { status: 400 });
      }
    }

    if (parsed.data.is_active !== undefined) {
      await admin.auth.admin.updateUserById(id, {
        ban_duration: parsed.data.is_active ? "none" : "876000h",
      });
    }

    if (parsed.data.assigned_college_ids !== undefined) {
      await admin.from("agent_colleges").delete().eq("agent_id", id);
      if (
        !parsed.data.all_colleges_access &&
        parsed.data.assigned_college_ids.length > 0
      ) {
        const inserts = parsed.data.assigned_college_ids.map((college_id) => ({
          agent_id: id,
          college_id,
        }));
        const { error: assignErr } = await admin.from("agent_colleges").insert(inserts);
        if (assignErr) {
          return NextResponse.json({ error: assignErr.message }, { status: 400 });
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update agent." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const auth = await requireActiveAdmin();
  if ("error" in auth && auth.error) return auth.error;

  const rl = checkRateLimit({
    key: `agent-delete:${auth.userId}`,
    limit: 15,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid agent identifier." }, { status: 400 });
  }
  try {
    const admin = createAdminSupabaseClient();
    const { data: target } = await admin
      .from("profiles")
      .select("id, role")
      .eq("id", id)
      .maybeSingle();

    if (!target || target.role !== "agent") {
      return NextResponse.json({ error: "Agent not found." }, { status: 404 });
    }

    const { count: salesCount } = await admin
      .from("sales")
      .select("id", { count: "exact", head: true })
      .eq("agent_id", id);

    if ((salesCount ?? 0) > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete agent with ${salesCount} recorded sale(s). Deactivate the account instead to preserve sales history.`,
        },
        { status: 409 }
      );
    }

    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) {
      return NextResponse.json(
        { error: safeClientError(error, "Failed to delete agent.") },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete agent." },
      { status: 500 }
    );
  }
}
