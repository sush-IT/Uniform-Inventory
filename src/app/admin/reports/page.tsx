"use client";

import React, { useEffect, useState } from "react";
import {
  FileSpreadsheet,
  Boxes,
  Building2,
  ReceiptText,
  Users,
  Download,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import type { College, Profile } from "@/lib/types";

export default function AdminReportsPage() {
  const [colleges, setColleges] = useState<College[]>([]);
  const [agents, setAgents] = useState<Profile[]>([]);

  const [collegeId, setCollegeId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  useEffect(() => {
    const supabase = createClient();
    Promise.all([
      supabase.from("colleges").select("*").order("name"),
      supabase.from("profiles").select("*").eq("role", "agent").order("full_name"),
    ]).then(([c, a]) => {
      setColleges((c.data as College[]) ?? []);
      setAgents((a.data as Profile[]) ?? []);
    });
  }, []);

  const buildUrl = (type: string) => {
    const sp = new URLSearchParams();
    if (collegeId && type !== "agent-sales") sp.set("college_id", collegeId);
    if (agentId && (type === "sales" || type === "agent-sales")) sp.set("agent_id", agentId);
    if (fromDate && type.includes("sales")) sp.set("from", fromDate);
    if (toDate && type.includes("sales")) sp.set("to", toDate);
    const qs = sp.toString();
    return `/api/export/${type}${qs ? `?${qs}` : ""}`;
  };

  const REPORTS = [
    {
      type: "inventory",
      title: "Complete Inventory Report",
      description:
        "All colleges, products, sizes, available stock, low-stock highlights, unit prices, total stock value, and Excel SUM formulas.",
      icon: <Boxes className="h-5 w-5" />,
      tone: "bg-blue-50 text-blue-700 border-blue-200",
    },
    {
      type: "college-inventory",
      title: "College-wise Inventory Workbook",
      description:
        "Multi-sheet Excel workbook with a College Summary tab plus an individual dedicated tab for each college's uniform stock.",
      icon: <Building2 className="h-5 w-5" />,
      tone: "bg-violet-50 text-violet-700 border-violet-200",
    },
    {
      type: "sales",
      title: "Sales Transactions Report",
      description:
        "Line-by-line sales ledger including Transaction ID, college, agent, product, size, qty, unit price, total amount, and date/time.",
      icon: <ReceiptText className="h-5 w-5" />,
      tone: "bg-emerald-50 text-emerald-700 border-emerald-200",
    },
    {
      type: "agent-sales",
      title: "Agent-wise Sales Report",
      description:
        "Performance summary ranked by revenue per agent (orders, units, average order value) plus full detailed transactions sheet.",
      icon: <Users className="h-5 w-5" />,
      tone: "bg-amber-50 text-amber-700 border-amber-200",
    },
    {
      type: "college-sales",
      title: "College-wise Sales Report",
      description:
        "Revenue & unit breakdown grouped by college alongside a complete transaction audit sheet with styled totals.",
      icon: <FileSpreadsheet className="h-5 w-5" />,
      tone: "bg-rose-50 text-rose-700 border-rose-200",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Excel Export"
        description="Generate professionally formatted .xlsx workbooks powered by ExcelJS with styled headers, borders, currency formatting, and SUM totals."
      />

      <Card className="p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3">Optional Export Filters</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Field label="College">
            <Select value={collegeId} onChange={(e) => setCollegeId(e.target.value)}>
              <option value="">All Colleges</option>
              {colleges.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Agent (Sales reports)">
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">All Agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From Date (Sales reports)">
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </Field>
          <Field label="To Date (Sales reports)">
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </Field>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {REPORTS.map((r) => (
          <Card key={r.type} className="p-5 flex flex-col justify-between gap-5">
            <div>
              <div className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border ${r.tone}`}>
                {r.icon}
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-900">{r.title}</h3>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                {r.description}
              </p>
            </div>
            <a href={buildUrl(r.type)} className="w-full">
              <Button className="w-full">
                <Download className="h-4 w-4" />
                Download .xlsx
              </Button>
            </a>
          </Card>
        ))}
      </div>
    </div>
  );
}
