"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ShieldCheck, Smartphone, Eye, EyeOff, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginSchema } from "@/lib/validation";
import { safeRedirectPath } from "@/lib/security/http";
import { BrandMark, Button, Field, Input } from "@/components/ui";
import { useAuth } from "@/components/providers/AuthProvider";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshProfile } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "inactive"
      ? "Your account has been deactivated. Contact the Admin."
      : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Check your email and password.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (signInErr || !data.user) {
        setError(signInErr?.message || "Invalid email or password.");
        setLoading(false);
        return;
      }

      const { data: profile, error: profErr } = await supabase
        .from("profiles")
        .select("role, is_active")
        .eq("id", data.user.id)
        .maybeSingle();

      if (profErr || !profile) {
        await supabase.auth.signOut();
        setError(
          "No active user profile was found for this account. Ensure the Admin has completed setup."
        );
        setLoading(false);
        return;
      }

      if (!profile.is_active) {
        await supabase.auth.signOut();
        setError("Your account is deactivated. Please contact the Admin.");
        setLoading(false);
        return;
      }

      await refreshProfile();
      const target = safeRedirectPath(
        searchParams.get("next"),
        profile.role === "admin" ? "admin" : "agent"
      );
      router.replace(target);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left value panel (desktop) */}
      <div className="hidden lg:flex lg:w-[46%] xl:w-[44%] flex-col justify-between bg-slate-900 text-white p-12 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <BrandMark className="bg-blue-600 h-10 w-10" />
          <div>
            <p className="text-base font-extrabold tracking-tight leading-none">
              UniformOps
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              College Uniform Supply Platform
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h1 className="text-3xl xl:text-4xl font-extrabold tracking-tight leading-[1.15]">
            College-wise uniform stock, synced in real time.
          </h1>
          <p className="text-slate-300 text-sm leading-relaxed">
            One unified platform for manufacturing operations and field sales.
            Every college maintains its own independent size-wise inventory with
            atomic oversell protection.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2">
            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
              <ShieldCheck className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Desktop Admin Control</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Analytics, college setup, product matrices, stock adjustments &amp; Excel exports.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
              <Smartphone className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Mobile-First Agent App</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Fast tap-friendly sales entry on smartphones with instant stock deduction.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          College Uniform Inventory &amp; Sales Management System
        </p>
      </div>

      {/* Right login card */}
      <div className="flex-1 flex flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden justify-center">
            <BrandMark className="h-11 w-11" />
            <div>
              <p className="text-lg font-extrabold tracking-tight text-slate-900 leading-none">
                UniformOps
              </p>
              <p className="text-xs text-slate-500 mt-1">
                College Uniform Inventory &amp; Sales
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
            <div className="mb-6">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                Sign in to your account
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Admins open the desktop dashboard; agents open the mobile sales app automatically.
              </p>
            </div>

            {error && (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <Field label="Email Address" required>
                <Input
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-12 text-base sm:text-sm"
                  required
                />
              </Field>

              <Field label="Password" required>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-12 pr-11 text-base sm:text-sm"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>

              <Button
                type="submit"
                size="lg"
                loading={loading}
                className="w-full h-12 mt-2"
              >
                Sign In
              </Button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>First time deploying?</span>
              <Link href="/setup" className="font-semibold text-blue-700 hover:underline">
                System Setup
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
          Loading sign-in...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
