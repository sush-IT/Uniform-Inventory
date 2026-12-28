import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isServiceRoleConfigured, isSupabaseConfigured } from "@/lib/supabase/env";
import { timingSafeEqualSecret, verifySameOrigin } from "@/lib/security/http";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { setupAdminSchema } from "@/lib/validation";

const EXPECTED_TABLES = [
  { name: "profiles", selectCol: "id" },
  { name: "colleges", selectCol: "id" },
  { name: "agent_colleges", selectCol: "agent_id" },
  { name: "products", selectCol: "id" },
  { name: "college_products", selectCol: "id" },
  { name: "inventory", selectCol: "id" },
  { name: "stock_movements", selectCol: "id" },
  { name: "sales", selectCol: "id" },
] as const;

interface SchemaVerification {
  tablesOk: boolean;
  missingTables: string[];
  privilegesOk: boolean;
  missingPrivileges: string[];
  rlsOk: boolean;
  missingRls: string[];
  policiesOk: boolean;
  missingPolicies: string[];
  functionsOk: boolean;
  missingFunctions: string[];
  triggersOk: boolean;
  missingTriggers: string[];
  singleAdminIndexOk: boolean;
  sequenceOk: boolean;
  salesDirectWriteBlocked: boolean;
  anonBlocked: boolean;
  adminExists: boolean;
  adminCount: number;
  allOk: boolean;
  source: "rpc" | "probe";
}

export async function GET() {
  const supabaseConfigured = isSupabaseConfigured();
  const serviceRoleConfigured = isServiceRoleConfigured();
  const setupSecretConfigured = Boolean(process.env.SETUP_SECRET);

  if (!supabaseConfigured || !serviceRoleConfigured) {
    return NextResponse.json({
      supabaseConfigured,
      serviceRoleConfigured,
      schemaReady: false,
      adminExists: false,
      setupSecretConfigured,
      verification: null,
    });
  }

  try {
    const admin = createAdminSupabaseClient();

    // Primary check: service_role-only catalog verification RPC
    const { data: rpcData, error: rpcErr } = await admin.rpc("verify_system_schema");

    if (!rpcErr && rpcData) {
      const v = rpcData as Omit<SchemaVerification, "source">;
      const summaryErrors: string[] = [];
      if (!v.tablesOk) summaryErrors.push(`Missing tables: ${v.missingTables.join(", ")}`);
      if (!v.privilegesOk) summaryErrors.push(`Privilege issues: ${v.missingPrivileges.join(", ")}`);
      if (!v.rlsOk) summaryErrors.push(`RLS disabled: ${v.missingRls.join(", ")}`);
      if (!v.policiesOk) summaryErrors.push(`Missing policies: ${v.missingPolicies.join(", ")}`);
      if (!v.functionsOk) summaryErrors.push(`Missing functions: ${v.missingFunctions.join(", ")}`);
      if (!v.triggersOk) summaryErrors.push(`Missing triggers: ${v.missingTriggers.join(", ")}`);
      if (!v.singleAdminIndexOk) summaryErrors.push("Missing unique index: only_one_admin_idx");
      if (!v.sequenceOk) summaryErrors.push("Missing sequence: sale_txn_seq");

      return NextResponse.json({
        supabaseConfigured,
        serviceRoleConfigured,
        schemaReady: Boolean(v.allOk),
        adminExists: Boolean(v.adminExists),
        setupSecretConfigured,
        verification: { ...v, source: "rpc" as const },
        error: summaryErrors.length > 0 ? summaryErrors.join(" | ") : undefined,
      });
    }

    // Fallback probe when verify_system_schema() has not been installed yet
    const deniedTables: string[] = [];
    const missingTables: string[] = [];
    let adminCount = 0;

    for (const table of EXPECTED_TABLES) {
      const { error, count } = await admin
        .from(table.name)
        .select(table.selectCol, { count: "exact" })
        .limit(1);

      if (error) {
        if (error.code === "42501" || error.message?.includes("permission denied")) {
          deniedTables.push(`service_role:SELECT:${table.name}`);
        } else if (error.code === "42P01" || error.code === "PGRST205") {
          missingTables.push(table.name);
        } else {
          deniedTables.push(`${table.name} (${error.code || error.message})`);
        }
      } else if (table.name === "profiles") {
        const { count: c } = await admin
          .from("profiles")
          .select("id", { count: "exact" })
          .eq("role", "admin")
          .limit(1);
        adminCount = c ?? (count ? 0 : 0);
      }
    }

    const tablesOk = missingTables.length === 0;
    const privilegesOk = deniedTables.length === 0;
    const missingFunctions = rpcErr ? ["verify_system_schema (run 002_fix_grants.sql)"] : [];

    const detail =
      deniedTables.length > 0
        ? `Permission denied (42501) for service_role on ${deniedTables.length} table(s). Run supabase/migrations/002_fix_grants.sql in Supabase SQL Editor.`
        : missingTables.length > 0
        ? `Missing required table(s): ${missingTables.join(", ")}. Run supabase/migrations/001_initial_schema.sql first.`
        : "Run supabase/migrations/002_fix_grants.sql to enable full RLS/policy/trigger verification.";

    const verification: SchemaVerification = {
      tablesOk,
      missingTables,
      privilegesOk,
      missingPrivileges: deniedTables,
      rlsOk: false,
      missingRls: [],
      policiesOk: false,
      missingPolicies: [],
      functionsOk: false,
      missingFunctions,
      triggersOk: false,
      missingTriggers: [],
      singleAdminIndexOk: false,
      sequenceOk: false,
      salesDirectWriteBlocked: false,
      anonBlocked: false,
      adminExists: adminCount > 0,
      adminCount,
      allOk: false,
      source: "probe",
    };

    return NextResponse.json({
      supabaseConfigured,
      serviceRoleConfigured,
      schemaReady: false,
      adminExists: adminCount > 0,
      setupSecretConfigured,
      verification,
      error: detail,
    });
  } catch (err) {
    return NextResponse.json({
      supabaseConfigured,
      serviceRoleConfigured,
      schemaReady: false,
      adminExists: false,
      setupSecretConfigured,
      verification: null,
      error: err instanceof Error ? err.message : "Failed to inspect setup status.",
    });
  }
}

export async function POST(request: Request) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const rl = checkRateLimit({
    key: `setup-admin:${getClientIp(request)}`,
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) {
    return NextResponse.json(
      { error: "Supabase credentials and SUPABASE_SERVICE_ROLE_KEY must be configured in .env.local first." },
      { status: 503 }
    );
  }

  const configuredSecret = process.env.SETUP_SECRET;
  if (!configuredSecret) {
    return NextResponse.json(
      { error: "SETUP_SECRET is not set in .env.local. Set it temporarily to bootstrap the single Admin account." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = setupAdminSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  if (!timingSafeEqualSecret(parsed.data.setup_secret, configuredSecret)) {
    return NextResponse.json({ error: "Invalid setup secret." }, { status: 403 });
  }

  const admin = createAdminSupabaseClient();

  // Strictly enforce ONE Admin account
  const { count, error: countErr } = await admin
    .from("profiles")
    .select("id", { count: "exact" })
    .eq("role", "admin")
    .limit(1);

  if (countErr) {
    return NextResponse.json(
      {
        error:
          countErr.code === "42501"
            ? "Permission denied for table profiles (42501). Run supabase/migrations/002_fix_grants.sql in Supabase SQL Editor first."
            : countErr.message || "Failed to verify existing Admin accounts.",
      },
      { status: 500 }
    );
  }

  if ((count ?? 0) > 0) {
    return NextResponse.json(
      { error: "An Admin account already exists. Only one Admin account is permitted." },
      { status: 409 }
    );
  }

  const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      full_name: parsed.data.full_name,
      role: "admin",
    },
  });

  if (authErr || !createdAuth.user) {
    return NextResponse.json(
      { error: authErr?.message || "Failed to create Admin user." },
      { status: 400 }
    );
  }

  const { error: profileErr } = await admin.from("profiles").insert({
    id: createdAuth.user.id,
    email: parsed.data.email,
    full_name: parsed.data.full_name,
    phone: parsed.data.phone || null,
    role: "admin",
    is_active: true,
    all_colleges_access: true,
    allow_price_override: true,
  });

  if (profileErr) {
    // Clean up auth user if profile insert fails (e.g., unique admin index violation)
    await admin.auth.admin.deleteUser(createdAuth.user.id);
    return NextResponse.json(
      { error: profileErr.message },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    message: "Single Admin account created successfully. You can now sign in.",
  });
}
