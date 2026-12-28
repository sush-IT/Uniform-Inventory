"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Users,
  Edit3,
  Trash2,
  Phone,
  Mail,
  ShieldOff,
  CheckCircle2,
  Building2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers/ToastProvider";
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import type { AgentWithAssignments, College } from "@/lib/types";

interface AgentFormState {
  full_name: string;
  email: string;
  phone: string;
  password: string;
  all_colleges_access: boolean;
  allow_price_override: boolean;
  assigned_college_ids: string[];
  is_active: boolean;
}

const emptyForm: AgentFormState = {
  full_name: "",
  email: "",
  phone: "",
  password: "",
  all_colleges_access: false,
  allow_price_override: false,
  assigned_college_ids: [],
  is_active: true,
};

export default function AdminAgentsPage() {
  const toast = useToast();
  const [agents, setAgents] = useState<AgentWithAssignments[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgentWithAssignments | null>(null);
  const [form, setForm] = useState<AgentFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AgentWithAssignments | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [agentsRes, colRes] = await Promise.all([
        fetch("/api/admin/agents", { cache: "no-store" }),
        supabase.from("colleges").select("*").eq("is_active", true).order("name"),
      ]);
      if (agentsRes.ok) {
        const json = await agentsRes.json();
        setAgents(json.agents ?? []);
      }
      setColleges((colRes.data as College[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (agent: AgentWithAssignments) => {
    setEditing(agent);
    setForm({
      full_name: agent.full_name,
      email: agent.email,
      phone: agent.phone ?? "",
      password: "",
      all_colleges_access: agent.all_colleges_access,
      allow_price_override: agent.allow_price_override,
      assigned_college_ids: agent.assigned_college_ids ?? [],
      is_active: agent.is_active,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const toggleCollege = (id: string) => {
    setForm((prev) => ({
      ...prev,
      assigned_college_ids: prev.assigned_college_ids.includes(id)
        ? prev.assigned_college_ids.filter((c) => c !== id)
        : [...prev.assigned_college_ids, id],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      const res = editing
        ? await fetch(`/api/admin/agents/${editing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              full_name: form.full_name,
              phone: form.phone,
              password: form.password || undefined,
              all_colleges_access: form.all_colleges_access,
              allow_price_override: form.allow_price_override,
              assigned_college_ids: form.assigned_college_ids,
              is_active: form.is_active,
            }),
          })
        : await fetch("/api/admin/agents", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(form),
          });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to save agent account.");
        return;
      }

      toast.success(
        editing ? "Agent updated" : "Agent account created",
        editing
          ? `${form.full_name}'s permissions are updated.`
          : `${form.full_name} can now log in from any smartphone.`
      );
      setModalOpen(false);
      await loadData();
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (agent: AgentWithAssignments) => {
    const res = await fetch(`/api/admin/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: !agent.is_active }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error("Failed to update status", json.error);
      return;
    }
    toast.success(
      agent.is_active ? "Agent deactivated" : "Agent reactivated",
      `${agent.full_name} access updated.`
    );
    await loadData();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/agents/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Cannot delete agent", json.error);
        return;
      }
      toast.success("Agent deleted", `${deleteTarget.full_name} removed.`);
      setDeleteTarget(null);
      await loadData();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Agents"
        description="Create individual login accounts, assign colleges, and control selling-price override permissions."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Agent
          </Button>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-52" />
          ))}
        </div>
      ) : agents.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No sales agents created yet"
          description="Add sales agents so they can log in from their smartphones and record college-wise uniform sales."
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create First Agent
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {agents.map((agent) => (
            <Card key={agent.id} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white">
                      {agent.full_name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-slate-900">
                        {agent.full_name}
                      </h3>
                      <p className="truncate text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Mail className="h-3 w-3 shrink-0" />
                        {agent.email}
                      </p>
                    </div>
                  </div>
                  <Badge tone={agent.is_active ? "green" : "red"}>
                    {agent.is_active ? "Active" : "Disabled"}
                  </Badge>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {agent.phone && (
                    <Badge tone="neutral">
                      <Phone className="h-3 w-3" /> {agent.phone}
                    </Badge>
                  )}
                  <Badge tone={agent.allow_price_override ? "amber" : "neutral"}>
                    {agent.allow_price_override ? "Price Edit Allowed" : "Fixed Pricing"}
                  </Badge>
                </div>

                <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                    <Building2 className="h-3 w-3" /> College Access
                  </p>
                  {agent.all_colleges_access ? (
                    <p className="text-xs font-semibold text-blue-700">
                      All active colleges
                    </p>
                  ) : agent.assigned_colleges.length === 0 ? (
                    <p className="text-xs text-amber-700">No colleges assigned yet</p>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {agent.assigned_colleges.map((c) => (
                        <span
                          key={c.id}
                          className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                        >
                          {c.code}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => openEdit(agent)}>
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toggleActive(agent)}
                  title={agent.is_active ? "Deactivate agent" : "Reactivate agent"}
                >
                  {agent.is_active ? (
                    <ShieldOff className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(agent)}
                  className="text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                  title="Delete agent"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Agent — ${editing.full_name}` : "Create Sales Agent Account"}
        description="Agents only access assigned colleges and the mobile sales workflow — never Admin controls."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name" required>
              <Input
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                placeholder="e.g. Amit Verma"
                required
              />
            </Field>
            <Field label="Phone Number">
              <Input
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+91 98765 43210"
              />
            </Field>
          </div>

          <Field label="Login Email" required>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="agent@uniforms.com"
              disabled={Boolean(editing)}
              required
            />
          </Field>

          <Field
            label={editing ? "Reset Password (leave blank to keep current)" : "Initial Password (min 8 chars)"}
            required={!editing}
          >
            <Input
              type="password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              minLength={editing ? undefined : 8}
              placeholder={editing ? "••••••••" : "Minimum 8 characters"}
              required={!editing}
            />
          </Field>

          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allow_price_override}
                onChange={(e) =>
                  setForm((f) => ({ ...f, allow_price_override: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Allow agent to adjust selling price during checkout
            </label>
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.all_colleges_access}
                onChange={(e) =>
                  setForm((f) => ({ ...f, all_colleges_access: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Grant access to all active colleges
            </label>
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Account active
            </label>
          </div>

          {!form.all_colleges_access && (
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700">Assign Colleges</p>
              {colleges.length === 0 ? (
                <p className="text-xs text-slate-500">Add active colleges first to assign them.</p>
              ) : (
                <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {colleges.map((c) => {
                    const checked = form.assigned_college_ids.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-50 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 text-sm text-slate-800">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCollege(c.id)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-700"
                          />
                          {c.name}
                        </span>
                        <span className="text-[11px] font-bold text-blue-700">{c.code}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Save Changes" : "Create Agent"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Agent Account?"
        message={`Delete "${deleteTarget?.full_name}"? Agents with existing sales history cannot be deleted and should be deactivated instead.`}
      />
    </div>
  );
}
