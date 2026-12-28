"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Plus,
  Building2,
  Search,
  Edit3,
  Trash2,
  Settings2,
  Phone,
  MapPin,
  User,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { collegeSchema } from "@/lib/validation";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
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
  RealtimeBadge,
  Skeleton,
  Textarea,
} from "@/components/ui";
import { extractErrorMessage, formatNumber } from "@/lib/format";
import type { College } from "@/lib/types";

interface CollegeSummary {
  productCount: number;
  stockUnits: number;
}

const emptyForm = {
  name: "",
  code: "",
  address: "",
  city: "",
  contact_person: "",
  phone: "",
  email: "",
  logo_url: "",
  notes: "",
  is_active: true,
};

export default function AdminCollegesPage() {
  const toast = useToast();
  const [colleges, setColleges] = useState<College[]>([]);
  const [summaries, setSummaries] = useState<Map<string, CollegeSummary>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<College | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<College | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const supabase = createClient();
      const [colRes, cpRes, invRes] = await Promise.all([
        supabase.from("colleges").select("*").order("name", { ascending: true }),
        supabase.from("college_products").select("college_id"),
        supabase.from("inventory").select("college_id, quantity"),
      ]);

      setColleges((colRes.data as College[]) ?? []);

      const map = new Map<string, CollegeSummary>();
      for (const cp of cpRes.data ?? []) {
        const cur = map.get(cp.college_id) ?? { productCount: 0, stockUnits: 0 };
        cur.productCount += 1;
        map.set(cp.college_id, cur);
      }
      for (const inv of invRes.data ?? []) {
        const cur = map.get(inv.college_id) ?? { productCount: 0, stockUnits: 0 };
        cur.stockUnits += inv.quantity;
        map.set(inv.college_id, cur);
      }
      setSummaries(map);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rtStatus = useRealtimeTables(["colleges", "college_products", "inventory"], loadData);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return colleges;
    return colleges.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.city || "").toLowerCase().includes(q) ||
        (c.contact_person || "").toLowerCase().includes(q)
    );
  }, [colleges, search]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (college: College) => {
    setEditing(college);
    setForm({
      name: college.name,
      code: college.code,
      address: college.address ?? "",
      city: college.city ?? "",
      contact_person: college.contact_person ?? "",
      phone: college.phone ?? "",
      email: college.email ?? "",
      logo_url: college.logo_url ?? "",
      notes: college.notes ?? "",
      is_active: college.is_active,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsed = collegeSchema.safeParse(form);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || "Please check the form fields.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        name: parsed.data.name,
        code: parsed.data.code,
        address: parsed.data.address || null,
        city: parsed.data.city || null,
        contact_person: parsed.data.contact_person || null,
        phone: parsed.data.phone || null,
        email: parsed.data.email || null,
        logo_url: parsed.data.logo_url || null,
        notes: parsed.data.notes || null,
        is_active: parsed.data.is_active,
      };

      if (editing) {
        const { error } = await supabase.from("colleges").update(payload).eq("id", editing.id);
        if (error) throw error;
        toast.success("College updated", `${payload.name} details saved.`);
      } else {
        const { error } = await supabase.from("colleges").insert(payload);
        if (error) throw error;
        toast.success("College added", `${payload.name} is ready for product assignment.`);
      }

      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("delete_college_safe", {
        p_college_id: deleteTarget.id,
      });
      if (error) throw error;
      toast.success("College deleted", `${deleteTarget.name} has been removed.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      toast.error("Cannot delete college", extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Colleges"
        description="Manage college accounts and configure independent uniform catalogs and stock for each campus."
        actions={
          <>
            <RealtimeBadge status={rtStatus} />
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add College
            </Button>
          </>
        }
      />

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <Input
          placeholder="Search colleges by name, code, city, or contact..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title={search ? "No colleges match your search" : "No colleges added yet"}
          description={
            search
              ? "Try a different keyword or clear the search filter."
              : "Add your first college to assign uniform products and track separate inventory."
          }
          action={
            !search && (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add First College
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((college) => {
            const sum = summaries.get(college.id) ?? { productCount: 0, stockUnits: 0 };
            return (
              <Card key={college.id} className="p-5 flex flex-col justify-between gap-4 hover:border-blue-300 transition-colors">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 border border-blue-200">
                          {college.code}
                        </span>
                        <Badge tone={college.is_active ? "green" : "neutral"}>
                          {college.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </div>
                      <h3 className="mt-2 text-base font-bold text-slate-900 truncate">
                        {college.name}
                      </h3>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                    {(college.city || college.address) && (
                      <p className="flex items-start gap-2">
                        <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">
                          {[college.address, college.city].filter(Boolean).join(", ")}
                        </span>
                      </p>
                    )}
                    {college.contact_person && (
                      <p className="flex items-center gap-2">
                        <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>{college.contact_person}</span>
                      </p>
                    )}
                    {college.phone && (
                      <p className="flex items-center gap-2">
                        <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>{college.phone}</span>
                      </p>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 p-3 border border-slate-100">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">Products</p>
                      <p className="text-base font-extrabold text-slate-900 tabular-nums">
                        {formatNumber(sum.productCount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">Total Stock</p>
                      <p className="text-base font-extrabold text-blue-700 tabular-nums">
                        {formatNumber(sum.stockUnits)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Link href={`/admin/colleges/${college.id}`} className="flex-1">
                    <Button variant="primary" size="sm" className="w-full">
                      <Settings2 className="h-3.5 w-3.5" />
                      Configure Uniforms
                    </Button>
                  </Link>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEdit(college)}
                    aria-label={`Edit ${college.name}`}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteTarget(college)}
                    className="text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                    aria-label={`Delete ${college.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit College Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit College" : "Add New College"}
        description="Store contact information and keep college-wise uniform stock isolated."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="College Name" required className="sm:col-span-2">
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. ABC College of Science"
                required
              />
            </Field>
            <Field label="Short Code" required hint="Unique, e.g. ABC">
              <Input
                value={form.code}
                onChange={(e) =>
                  setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                }
                placeholder="ABC"
                maxLength={20}
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Contact Person">
              <Input
                value={form.contact_person}
                onChange={(e) => setForm((f) => ({ ...f, contact_person: e.target.value }))}
                placeholder="Full name"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="office@college.edu"
              />
            </Field>
            <Field label="City">
              <Input
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                placeholder="City"
              />
            </Field>
          </div>

          <Field label="Address">
            <Input
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              placeholder="Street address, campus location"
            />
          </Field>

          <Field label="College Logo URL (Optional)" hint="PNG or JPG URL shown on generated PDF receipts.">
            <Input
              type="url"
              value={form.logo_url}
              onChange={(e) => setForm((f) => ({ ...f, logo_url: e.target.value }))}
              placeholder="https://example.com/college-logo.png"
            />
          </Field>

          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Uniform delivery instructions, billing preferences, etc."
            />
          </Field>

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Active (available for sales transactions)
          </label>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Save Changes" : "Create College"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete College?"
        message={`This will permanently remove "${deleteTarget?.name}" and its un-sold inventory configuration. Colleges with existing sales history are protected and cannot be deleted (deactivate instead).`}
      />
    </div>
  );
}
