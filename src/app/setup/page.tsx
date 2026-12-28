"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, Database, KeyRound, ShieldCheck, ArrowRight, Lock } from "lucide-react";
import { BrandMark, Button, Card, Field, Input } from "@/components/ui";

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

interface SetupStatus {
  supabaseConfigured: boolean;
  serviceRoleConfigured: boolean;
  schemaReady?: boolean;
  adminExists: boolean;
  setupSecretConfigured?: boolean;
  verification?: SchemaVerification | null;
  error?: string;
}

export default function SetupPage() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [setupSecret, setSetupSecret] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const checkStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/setup/admin", { cache: "no-store" });
      const data = (await res.json()) as SetupStatus;
      setStatus(data);
    } catch {
      setStatus({
        supabaseConfigured: false,
        serviceRoleConfigured: false,
        adminExists: false,
        error: "Could not inspect system status.",
      });
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    checkStatus();
  }, []);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/setup/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          email,
          phone,
          password,
          setup_secret: setupSecret,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || "Failed to create Admin account.");
      } else {
        setSubmitSuccess(data.message || "Admin account created!");
        await checkStatus();
      }
    } catch {
      setSubmitError("Network error while creating Admin account.");
    } finally {
      setSubmitting(false);
    }
  };

  const StatusRow = ({ ok, label, detail }: { ok: boolean; label: string; detail: string }) => (
    <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      {ok ? (
        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="text-xs text-slate-600 mt-0.5 break-words">{detail}</p>
      </div>
    </div>
  );

  const MiniCheck = ({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) => (
    <div className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-800">{label}</p>
        {detail && <p className="text-[11px] text-slate-500 break-words mt-0.5">{detail}</p>}
      </div>
    </div>
  );

  const v = status?.verification;

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10" />
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
                System Setup
              </h1>
              <p className="text-xs text-slate-500">
                College Uniform Inventory &amp; Sales Management System
              </p>
            </div>
          </div>
          <Link href="/login">
            <Button variant="outline" size="sm">
              Go to Login
            </Button>
          </Link>
        </div>

        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-blue-700" />
              <h2 className="text-base font-bold text-slate-900">Environment &amp; Database Checklist</h2>
            </div>
            <Button variant="ghost" size="sm" onClick={checkStatus} loading={loadingStatus}>
              Refresh
            </Button>
          </div>

          {status && (
            <div className="space-y-2.5">
              <StatusRow
                ok={status.supabaseConfigured}
                label="Supabase Public Credentials"
                detail={
                  status.supabaseConfigured
                    ? "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY detected."
                    : "Copy .env.example to .env.local and add NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY."
                }
              />
              <StatusRow
                ok={status.serviceRoleConfigured}
                label="Service Role Key (Server-Only)"
                detail={
                  status.serviceRoleConfigured
                    ? "SUPABASE_SERVICE_ROLE_KEY detected for server-only setup & agent management."
                    : "Add SUPABASE_SERVICE_ROLE_KEY to .env.local so the Admin can create and manage agent accounts."
                }
              />
              <StatusRow
                ok={Boolean(status.schemaReady)}
                label="PostgreSQL Schema & RLS"
                detail={
                  status.schemaReady
                    ? "Tables, least-privilege grants, RLS, policies, functions, triggers, and single-admin constraint verified."
                    : status.error || "Run supabase/migrations/001_initial_schema.sql and 002_fix_grants.sql in your Supabase SQL Editor."
                }
              />

              {v && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-blue-700" />
                      Live Database Verification ({v.source === "rpc" ? "Catalog Audit" : "Fallback Probe"})
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <MiniCheck
                      ok={v.tablesOk}
                      label="Required Tables (8/8)"
                      detail={v.tablesOk ? "All tables present" : `Missing: ${v.missingTables.join(", ")}`}
                    />
                    <MiniCheck
                      ok={v.privilegesOk}
                      label="Least-Privilege Grants"
                      detail={
                        v.privilegesOk
                          ? "service_role & authenticated ok; anon & sales write blocked"
                          : v.missingPrivileges.slice(0, 3).join(", ") +
                            (v.missingPrivileges.length > 3 ? ` (+${v.missingPrivileges.length - 3} more)` : "")
                      }
                    />
                    <MiniCheck
                      ok={v.rlsOk}
                      label="RLS Enabled on Tables"
                      detail={
                        v.source === "probe"
                          ? "Run 002_fix_grants.sql to inspect"
                          : v.rlsOk
                          ? "Enabled on all 8 tables"
                          : `Disabled: ${v.missingRls.join(", ")}`
                      }
                    />
                    <MiniCheck
                      ok={v.policiesOk}
                      label="RLS Security Policies (17/17)"
                      detail={
                        v.source === "probe"
                          ? "Run 002_fix_grants.sql to inspect"
                          : v.policiesOk
                          ? "All required policies present"
                          : `Missing: ${v.missingPolicies.slice(0, 2).join(", ")}`
                      }
                    />
                    <MiniCheck
                      ok={v.functionsOk}
                      label="Database Functions & RPCs"
                      detail={
                        v.source === "probe"
                          ? "Needs verify_system_schema()"
                          : v.functionsOk
                          ? "All 10 functions verified"
                          : `Missing: ${v.missingFunctions.join(", ")}`
                      }
                    />
                    <MiniCheck
                      ok={v.triggersOk && v.singleAdminIndexOk && v.sequenceOk}
                      label="Triggers, Index & Sequence"
                      detail={
                        v.source === "probe"
                          ? "Run 002_fix_grants.sql to inspect"
                          : v.triggersOk && v.singleAdminIndexOk && v.sequenceOk
                          ? "only_one_admin_idx & triggers verified"
                          : [
                              !v.triggersOk ? `Triggers: ${v.missingTriggers.join(", ")}` : "",
                              !v.singleAdminIndexOk ? "Missing only_one_admin_idx" : "",
                              !v.sequenceOk ? "Missing sale_txn_seq" : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")
                      }
                    />
                  </div>
                </div>
              )}

              <StatusRow
                ok={status.adminExists}
                label="Single Admin Account"
                detail={
                  status.adminExists
                    ? "Configured! Exactly one Admin account exists (enforced by database constraint)."
                    : "Not created yet. Use the bootstrap form below once PostgreSQL Schema & RLS passes."
                }
              />
            </div>
          )}
        </Card>

        {status?.supabaseConfigured && status?.serviceRoleConfigured && status?.schemaReady && !status?.adminExists && (
          <Card className="p-6">
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck className="h-5 w-5 text-blue-700" />
              <h2 className="text-base font-bold text-slate-900">Create the Single Admin Account</h2>
            </div>
            <p className="text-xs text-slate-500 mb-5">
              This one-time setup uses <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">SETUP_SECRET</code> from{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">.env.local</code>. Once created, a second Admin cannot be added.
            </p>

            {submitError && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {submitError}
              </div>
            )}
            {submitSuccess && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
                {submitSuccess}
              </div>
            )}

            <form onSubmit={handleCreateAdmin} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Admin Full Name" required>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Rajesh Sharma" required />
              </Field>
              <Field label="Phone Number">
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
              </Field>
              <Field label="Admin Email" required>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@uniforms.com" required />
              </Field>
              <Field label="Password (min 8 chars)" required>
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
              </Field>
              <Field label="SETUP_SECRET" required className="sm:col-span-2" hint="Must match SETUP_SECRET inside .env.local.">
                <div className="relative">
                  <Input
                    type="password"
                    value={setupSecret}
                    onChange={(e) => setSetupSecret(e.target.value)}
                    placeholder="Enter SETUP_SECRET"
                    required
                  />
                  <KeyRound className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </Field>
              <div className="sm:col-span-2 flex justify-end pt-1">
                <Button type="submit" loading={submitting} size="lg">
                  Create Admin Account
                </Button>
              </div>
            </form>
          </Card>
        )}

        {status?.adminExists && (
          <Card className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-emerald-200 bg-emerald-50/50">
            <div>
              <h2 className="text-base font-bold text-emerald-900">Your system is ready!</h2>
              <p className="text-xs text-emerald-800 mt-0.5">
                Sign in with your Admin credentials to add colleges, products, inventory, and agent accounts.
              </p>
            </div>
            <Link href="/login">
              <Button variant="success">
                Open Sign In <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </Card>
        )}

        <Card className="p-6 space-y-3 text-xs text-slate-600 leading-relaxed">
          <h3 className="text-sm font-bold text-slate-900">Quick Setup Steps</h3>
          <ol className="list-decimal list-inside space-y-1.5">
            <li>Create a Supabase project and copy your Project URL, Publishable/Anon Key, and Secret/Service Role Key.</li>
            <li>
              Copy <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">.env.example</code> to{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">.env.local</code>, fill in the keys and a random{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">SETUP_SECRET</code>, then restart the dev server.
            </li>
            <li>
              Open Supabase <strong>SQL Editor</strong> and execute{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">supabase/migrations/001_initial_schema.sql</code> (once) and{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">supabase/migrations/002_fix_grants.sql</code>.
            </li>
            <li>Return to this page, click <strong>Refresh</strong>, create the single Admin account, and then log in.</li>
          </ol>
        </Card>
      </div>
    </div>
  );
}
