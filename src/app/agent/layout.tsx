"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ShoppingBag, Boxes, History, LogOut } from "lucide-react";
import { BrandMark } from "@/components/ui";
import { useAuth } from "@/components/providers/AuthProvider";
import { cn } from "@/lib/format";

const TABS = [
  { href: "/agent", label: "Home", icon: Home, exact: true },
  { href: "/agent/sell", label: "New Sale", icon: ShoppingBag },
  { href: "/agent/stock", label: "Stock", icon: Boxes },
  { href: "/agent/history", label: "History", icon: History },
];

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { profile, signOut } = useAuth();

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Compact mobile-first sticky header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/agent" className="flex items-center gap-2.5">
            <BrandMark className="h-8 w-8" />
            <div className="leading-tight">
              <p className="text-sm font-extrabold tracking-tight text-slate-900">
                UniformOps
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                Agent Mobile
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline text-xs font-semibold text-slate-700">
              {profile?.full_name}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors cursor-pointer"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden xs:inline">Exit</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main scrollable mobile-first content */}
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 mb-safe-nav">
        {children}
      </main>

      {/* Fixed bottom navigation bar */}
      <nav
        aria-label="Agent navigation"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white/98 backdrop-blur pb-safe shadow-[0_-4px_16px_rgba(15,23,42,0.05)]"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-4 px-2 pt-1.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = isActive(tab.href, tab.exact);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  "flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] font-semibold transition-all active:scale-95",
                  active ? "text-blue-700" : "text-slate-500 hover:text-slate-800"
                )}
              >
                <div
                  className={cn(
                    "flex h-8 w-12 items-center justify-center rounded-full transition-colors",
                    active ? "bg-blue-50" : "bg-transparent"
                  )}
                >
                  <Icon className={cn("h-5 w-5", active && "stroke-[2.5]")} />
                </div>
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
