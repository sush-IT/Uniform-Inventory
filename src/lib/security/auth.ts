import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface AuthenticatedContext {
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>;
  userId: string;
  email: string | undefined;
  role: "admin" | "agent";
  fullName: string;
  error?: undefined;
}

export async function requireAuthenticatedUser(): Promise<
  AuthenticatedContext | { error: NextResponse }
> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      error: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("role, is_active, full_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profErr || !profile || !profile.is_active) {
    return {
      error: NextResponse.json(
        { error: "Your account is inactive or unauthorized." },
        { status: 403 }
      ),
    };
  }

  return {
    supabase,
    userId: user.id,
    email: user.email,
    role: profile.role === "admin" ? "admin" : "agent",
    fullName: profile.full_name,
  };
}

export async function requireActiveAdmin(): Promise<
  AuthenticatedContext | { error: NextResponse }
> {
  const auth = await requireAuthenticatedUser();
  if ("error" in auth) return auth;

  if (auth.role !== "admin") {
    return {
      error: NextResponse.json({ error: "Admin access required." }, { status: 403 }),
    };
  }

  return auth;
}
