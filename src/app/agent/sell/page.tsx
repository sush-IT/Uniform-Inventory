"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  Minus,
  Plus,
  ShoppingBag,
  AlertCircle,
  RotateCcw,
  Trash2,
  User,
  CreditCard,
  Download,
  Printer,
  Mail,
  ExternalLink,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/components/providers/AuthProvider";
import { useRealtimeTables } from "@/hooks/useRealtimeTables";
import { useToast } from "@/components/providers/ToastProvider";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  RealtimeBadge,
  Select,
  Skeleton,
} from "@/components/ui";
import { EMAIL_STATUS_META, sortSizes } from "@/lib/constants";
import {
  displaySize,
  formatCurrency,
  formatNumber,
} from "@/lib/format";
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type College,
  type CollegeProduct,
  type InventoryRow,
  type PaymentMethod,
  type PaymentStatus,
  type RecordSaleInvoiceResult,
} from "@/lib/types";

interface CartLine {
  uid: string;
  product_id: string;
  product_name: string;
  size: string;
  quantity: number;
  unit_price: number;
}

function newKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function SellPosForm() {
  const searchParams = useSearchParams();
  const { profile } = useAuth();
  const toast = useToast();

  const [colleges, setColleges] = useState<College[]>([]);
  const [collegeProducts, setCollegeProducts] = useState<CollegeProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [loadingColleges, setLoadingColleges] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(false);

  // College & item builder
  const [selectedCollegeId, setSelectedCollegeId] = useState(searchParams.get("college") || "");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unitPriceInput, setUnitPriceInput] = useState("");

  // Multi-item cart
  const [cart, setCart] = useState<CartLine[]>([]);

  // Student / customer details
  const [studentName, setStudentName] = useState("");
  const [studentPhone, setStudentPhone] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [studentIdNumber, setStudentIdNumber] = useState("");
  const [classDepartment, setClassDepartment] = useState("");

  // Payment & billing
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("Paid");
  const [discountInput, setDiscountInput] = useState("0");
  const [notes, setNotes] = useState("");

  // Submission & confirmation
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => newKey());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receiptResult, setReceiptResult] = useState<RecordSaleInvoiceResult | null>(null);
  const [retryingEmail, setRetryingEmail] = useState(false);

  const canOverridePrice = Boolean(
    profile?.role === "admin" || profile?.allow_price_override
  );

  const loadColleges = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("colleges")
        .select("*")
        .eq("is_active", true)
        .order("name");
      const list = (data as College[]) ?? [];
      setColleges(list);
      setSelectedCollegeId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id ?? "";
      });
    } finally {
      setLoadingColleges(false);
    }
  }, []);

  const loadCollegeCatalog = useCallback(async (colId: string) => {
    if (!colId) {
      setCollegeProducts([]);
      setInventory([]);
      return;
    }
    setLoadingProducts(true);
    try {
      const supabase = createClient();
      const [cpRes, invRes] = await Promise.all([
        supabase
          .from("college_products")
          .select("*, product:products(*)")
          .eq("college_id", colId)
          .eq("is_active", true),
        supabase.from("inventory").select("*").eq("college_id", colId),
      ]);

      const cps = ((cpRes.data as unknown as CollegeProduct[]) ?? []).filter(
        (cp) => cp.product?.is_active !== false
      );
      cps.sort((a, b) => (a.product?.name || "").localeCompare(b.product?.name || ""));
      setCollegeProducts(cps);
      setInventory((invRes.data as unknown as InventoryRow[]) ?? []);
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    loadColleges();
  }, [loadColleges]);

  useEffect(() => {
    loadCollegeCatalog(selectedCollegeId);
  }, [selectedCollegeId, loadCollegeCatalog]);

  const rtStatus = useRealtimeTables(
    ["inventory", "college_products"],
    () => loadCollegeCatalog(selectedCollegeId),
    200
  );

  const selectedCollege = useMemo(
    () => colleges.find((c) => c.id === selectedCollegeId) ?? null,
    [colleges, selectedCollegeId]
  );

  const selectedCp = useMemo(
    () => collegeProducts.find((cp) => cp.product_id === selectedProductId) ?? null,
    [collegeProducts, selectedProductId]
  );

  const stockByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of inventory) {
      map.set(`${r.product_id}::${r.size}`, r.quantity);
    }
    return map;
  }, [inventory]);

  const reservedByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      const k = `${line.product_id}::${line.size}`;
      map.set(k, (map.get(k) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const totalByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of inventory) {
      map.set(r.product_id, (map.get(r.product_id) ?? 0) + r.quantity);
    }
    return map;
  }, [inventory]);

  const sizeOptions = useMemo(() => {
    if (!selectedCp) return [];
    return sortSizes(selectedCp.sizes ?? []).map((size) => {
      const key = `${selectedCp.product_id}::${size}`;
      const live = stockByKey.get(key) ?? 0;
      const inCart = reservedByKey.get(key) ?? 0;
      return { size, live, available: Math.max(0, live - inCart) };
    });
  }, [selectedCp, stockByKey, reservedByKey]);

  const availableToAdd = useMemo(() => {
    if (!selectedCp || !selectedSize) return 0;
    const key = `${selectedCp.product_id}::${selectedSize}`;
    return Math.max(0, (stockByKey.get(key) ?? 0) - (reservedByKey.get(key) ?? 0));
  }, [selectedCp, selectedSize, stockByKey, reservedByKey]);

  const handleSelectCollege = (colId: string) => {
    if (colId === selectedCollegeId) return;
    setSelectedCollegeId(colId);
    setSelectedProductId("");
    setSelectedSize("");
    setQuantity(1);
    setUnitPriceInput("");
    setCart([]);
    setErrorMsg(null);
    setIdempotencyKey(newKey());
  };

  const handleSelectProduct = (cp: CollegeProduct) => {
    setSelectedProductId(cp.product_id);
    setUnitPriceInput(String(cp.selling_price));
    setQuantity(1);
    setErrorMsg(null);

    if (!cp.has_sizes) {
      setSelectedSize("STANDARD");
    } else {
      const sorted = sortSizes(cp.sizes ?? []);
      const firstAvail = sorted.find((sz) => {
        const key = `${cp.product_id}::${sz}`;
        return (stockByKey.get(key) ?? 0) - (reservedByKey.get(key) ?? 0) > 0;
      });
      setSelectedSize(firstAvail || sorted[0] || "");
    }
  };

  const handleAddToBill = () => {
    setErrorMsg(null);
    if (!selectedCp || !selectedSize) {
      setErrorMsg("Select a uniform product and size first.");
      return;
    }
    if (quantity <= 0) {
      setErrorMsg("Quantity must be at least 1.");
      return;
    }
    if (quantity > availableToAdd) {
      setErrorMsg(`Only ${availableToAdd} more available in stock for ${displaySize(selectedSize)}.`);
      return;
    }
    const price = canOverridePrice
      ? Number(unitPriceInput || selectedCp.selling_price)
      : Number(selectedCp.selling_price);
    if (Number.isNaN(price) || price < 0) {
      setErrorMsg("Enter a valid selling price.");
      return;
    }

    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (l) =>
          l.product_id === selectedCp.product_id &&
          l.size === selectedSize &&
          l.unit_price === price
      );
      if (existingIdx >= 0) {
        return prev.map((item, i) =>
          i === existingIdx ? { ...item, quantity: item.quantity + quantity } : item
        );
      }
      return [
        ...prev,
        {
          uid: newKey(),
          product_id: selectedCp.product_id,
          product_name: selectedCp.product?.name || "Uniform Item",
          size: selectedSize,
          quantity,
          unit_price: price,
        },
      ];
    });

    setQuantity(1);
    toast.success("Added to bill", `${selectedCp.product?.name} (${displaySize(selectedSize)}) × ${quantity}`);
  };

  const updateCartQty = (uid: string, delta: number) => {
    setCart((prev) =>
      prev.map((line) => {
        if (line.uid !== uid) return line;
        const key = `${line.product_id}::${line.size}`;
        const liveStock = stockByKey.get(key) ?? 0;
        const otherReserved = (reservedByKey.get(key) ?? 0) - line.quantity;
        const maxQty = Math.max(1, liveStock - otherReserved);
        const nextQty = Math.min(Math.max(1, line.quantity + delta), maxQty);
        return { ...line, quantity: nextQty };
      })
    );
  };

  const removeCartLine = (uid: string) => {
    setCart((prev) => prev.filter((l) => l.uid !== uid));
  };

  const subtotal = useMemo(
    () => cart.reduce((sum, l) => sum + l.quantity * l.unit_price, 0),
    [cart]
  );

  const discountAmount = useMemo(() => {
    if (!canOverridePrice) return 0;
    const val = Number(discountInput || 0);
    if (Number.isNaN(val) || val < 0) return 0;
    return Math.min(val, subtotal);
  }, [canOverridePrice, discountInput, subtotal]);

  const grandTotal = Math.max(0, subtotal - discountAmount);

  const handleConfirmSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedCollegeId) {
      setErrorMsg("Select a college.");
      return;
    }
    if (!studentName.trim() || studentName.trim().length < 2) {
      setErrorMsg("Enter the student / customer name.");
      return;
    }
    if (!studentPhone.trim() || studentPhone.trim().length < 6) {
      setErrorMsg("Enter a valid student mobile number.");
      return;
    }
    if (cart.length === 0) {
      setErrorMsg("Add at least one uniform item to the bill before confirming.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotency_key: idempotencyKey,
          college_id: selectedCollegeId,
          student_name: studentName.trim(),
          student_phone: studentPhone.trim(),
          student_email: studentEmail.trim() || "",
          student_id_number: studentIdNumber.trim() || "",
          class_department: classDepartment.trim() || "",
          payment_method: paymentMethod,
          payment_reference: paymentReference.trim() || "",
          payment_status: paymentStatus,
          discount_amount: discountAmount,
          notes: notes.trim() || "",
          items: cart.map((l) => ({
            product_id: l.product_id,
            size: l.size,
            quantity: l.quantity,
            unit_price: canOverridePrice ? l.unit_price : undefined,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not complete the sale.");
        toast.error("Sale failed", data.error);
        await loadCollegeCatalog(selectedCollegeId);
        return;
      }

      setReceiptResult(data as RecordSaleInvoiceResult);

      if (data.duplicate) {
        toast.info("Duplicate sale prevented", "Returned the already recorded receipt.");
      } else if (data.email?.status === "sent") {
        toast.success("Sale confirmed & receipt emailed!", `Receipt ${data.invoice.receipt_number}`);
      } else if (data.email?.status === "failed" || data.email?.status === "not_configured") {
        toast.info(
          "Sale confirmed (email pending)",
          `Stock deducted cleanly. ${data.email.error || "Retry email anytime from the receipt."}`
        );
      } else {
        toast.success("Sale confirmed!", `Receipt ${data.invoice.receipt_number} generated.`);
      }

      await loadCollegeCatalog(selectedCollegeId);
    } catch {
      setErrorMsg("Network error. If unsure, retry — duplicate deduction is automatically prevented.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryEmail = async () => {
    if (!receiptResult?.invoice?.id) return;
    setRetryingEmail(true);
    try {
      const res = await fetch(`/api/receipts/${receiptResult.invoice.id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          override_email: receiptResult.invoice.student_email || studentEmail.trim() || "",
        }),
      });
      const data = await res.json();
      setReceiptResult((prev) =>
        prev
          ? {
              ...prev,
              invoice: {
                ...prev.invoice,
                email_status: data.status || (res.ok ? "sent" : "failed"),
                email_error: data.error || null,
              },
              email: data,
            }
          : prev
      );
      if (res.ok && data.status === "sent") {
        toast.success("Email sent!", data.message || "PDF receipt delivered.");
      } else {
        toast.error("Retry failed", data.error || "Check RESEND_API_KEY configuration.");
      }
    } finally {
      setRetryingEmail(false);
    }
  };

  const resetForNextBill = () => {
    setReceiptResult(null);
    setCart([]);
    setStudentName("");
    setStudentPhone("");
    setStudentEmail("");
    setStudentIdNumber("");
    setClassDepartment("");
    setPaymentReference("");
    setDiscountInput("0");
    setNotes("");
    setSelectedProductId("");
    setSelectedSize("");
    setQuantity(1);
    setErrorMsg(null);
    setIdempotencyKey(newKey());
  };

  if (loadingColleges) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12" />
        <Skeleton className="h-44" />
        <Skeleton className="h-44" />
      </div>
    );
  }

  if (colleges.length === 0) {
    return (
      <EmptyState
        icon={<Building2 className="h-6 w-6" />}
        title="No colleges available"
        description="Contact the Admin to assign colleges to your account before billing sales."
      />
    );
  }

  const emailMeta = receiptResult
    ? EMAIL_STATUS_META[receiptResult.invoice.email_status] ?? EMAIL_STATUS_META.skipped
    : null;

  return (
    <form onSubmit={handleConfirmSale} className="space-y-5 pb-8">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Sales &amp; POS Billing
          </h1>
          <p className="text-xs text-slate-500">
            Multi-item bill • PDF receipt • Auto email via Resend
          </p>
        </div>
        <RealtimeBadge status={rtStatus} />
      </div>

      {/* Step 1: College */}
      <Card className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
          1. Select College
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {colleges.map((c) => {
            const active = c.id === selectedCollegeId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleSelectCollege(c.id)}
                className={`flex min-h-[54px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer active:scale-[0.985] ${
                  active
                    ? "border-blue-700 bg-blue-50 ring-2 ring-blue-600/15"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-blue-700">{c.code}</p>
                  <p className="truncate text-sm font-bold text-slate-900">{c.name}</p>
                </div>
                {active && <CheckCircle2 className="h-5 w-5 text-blue-700 shrink-0" />}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Step 2: Student Details */}
      <Card className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
          <User className="h-3.5 w-3.5" /> 2. Student / Customer Details
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Student Name" required>
            <Input
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="Full name"
              className="h-11 text-base sm:text-sm"
              required
            />
          </Field>
          <Field label="Mobile Number" required>
            <Input
              type="tel"
              value={studentPhone}
              onChange={(e) => setStudentPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="h-11 text-base sm:text-sm"
              required
            />
          </Field>
          <Field
            label="Email Address"
            hint="PDF receipt is automatically emailed here"
            className="sm:col-span-2"
          >
            <Input
              type="email"
              value={studentEmail}
              onChange={(e) => setStudentEmail(e.target.value)}
              placeholder="student@college.edu"
              className="h-11 text-base sm:text-sm"
            />
          </Field>
          <Field label="Student ID (Optional)">
            <Input
              value={studentIdNumber}
              onChange={(e) => setStudentIdNumber(e.target.value)}
              placeholder="Roll / ID No."
              className="h-11 text-base sm:text-sm"
            />
          </Field>
          <Field label="Class / Department (Optional)">
            <Input
              value={classDepartment}
              onChange={(e) => setClassDepartment(e.target.value)}
              placeholder="e.g. B.Sc. CS — Year 1"
              className="h-11 text-base sm:text-sm"
            />
          </Field>
        </div>
      </Card>

      {/* Step 3: Add Uniform Products to Cart */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
            3. Add Uniform Items ({selectedCollege?.code})
          </p>
          <span className="text-xs text-slate-500">{collegeProducts.length} available</span>
        </div>

        {loadingProducts ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : collegeProducts.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
            No products configured for this college yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {collegeProducts.map((cp) => {
              const active = cp.product_id === selectedProductId;
              const stockTotal = totalByProduct.get(cp.product_id) ?? 0;
              return (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => handleSelectProduct(cp)}
                  disabled={stockTotal <= 0}
                  className={`min-h-[64px] rounded-xl border p-3 text-left transition-all cursor-pointer active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed ${
                    active
                      ? "border-blue-700 bg-blue-50 ring-2 ring-blue-600/15"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {cp.product?.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatCurrency(cp.selling_price)} · {cp.product?.category}
                      </p>
                    </div>
                    <Badge tone={stockTotal <= 0 ? "red" : stockTotal <= 10 ? "amber" : "green"}>
                      {formatNumber(stockTotal)}
                    </Badge>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {selectedCp && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-3">
            <p className="text-xs font-bold text-slate-800">
              Select Size for {selectedCp.product?.name}
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {sizeOptions.map(({ size, available }) => {
                const active = selectedSize === size;
                const disabled = available <= 0;
                return (
                  <button
                    key={size}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSelectedSize(size);
                      setQuantity(1);
                    }}
                    className={`flex min-h-[56px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${
                      active
                        ? "border-blue-700 bg-blue-700 text-white"
                        : "border-slate-200 bg-white text-slate-900"
                    }`}
                  >
                    <span className="text-sm font-extrabold">{displaySize(size)}</span>
                    <span
                      className={`text-[10px] font-semibold tabular-nums ${
                        active ? "text-blue-100" : disabled ? "text-rose-500" : "text-emerald-700"
                      }`}
                    >
                      {disabled ? "Out" : `${available} left`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 cursor-pointer"
                  aria-label="Decrease qty"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, availableToAdd)}
                  value={quantity}
                  onChange={(e) => {
                    const val = parseInt(e.target.value || "1", 10);
                    if (!Number.isNaN(val)) {
                      setQuantity(Math.min(Math.max(1, val), Math.max(1, availableToAdd)));
                    }
                  }}
                  className="h-11 w-14 rounded-xl border border-slate-200 bg-white text-center text-base font-extrabold tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(availableToAdd, q + 1))}
                  disabled={quantity >= availableToAdd}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 disabled:opacity-40 cursor-pointer"
                  aria-label="Increase qty"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {canOverridePrice && (
                <Field label="Unit Price" className="w-28">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={unitPriceInput}
                    onChange={(e) => setUnitPriceInput(e.target.value)}
                    className="h-11 font-bold tabular-nums"
                  />
                </Field>
              )}

              <Button
                type="button"
                onClick={handleAddToBill}
                disabled={availableToAdd <= 0}
                className="h-11 flex-1 sm:flex-none"
              >
                <Plus className="h-4 w-4" />
                Add to Bill
              </Button>
            </div>
          </div>
        )}

        {/* Current bill items */}
        {cart.length > 0 && (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex items-center justify-between px-3.5 py-2 bg-slate-100/80 rounded-t-xl">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Bill Items ({cart.length})
              </span>
              <span className="text-xs font-bold text-slate-900 tabular-nums">
                {formatCurrency(subtotal)}
              </span>
            </div>
            {cart.map((line) => (
              <div key={line.uid} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {line.product_name}
                  </p>
                  <p className="text-xs text-slate-500">
                    Size {displaySize(line.size)} · {formatCurrency(line.unit_price)} each
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateCartQty(line.uid, -1)}
                    className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-7 text-center text-sm font-extrabold tabular-nums">
                    {line.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateCartQty(line.uid, 1)}
                    className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCartLine(line.uid)}
                    className="ml-1 p-1.5 text-rose-500 hover:text-rose-700 cursor-pointer"
                    aria-label="Remove item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Step 4: Payment & Billing Summary */}
      <Card className="p-4 space-y-4">
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
          <CreditCard className="h-3.5 w-3.5" /> 4. Payment &amp; Billing Summary
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Payment Method" required>
            <Select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="h-11"
            >
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Payment Status" required>
            <Select
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
              className="h-11"
            >
              {PAYMENT_STATUSES.map((ps) => (
                <option key={ps} value={ps}>
                  {ps}
                </option>
              ))}
            </Select>
          </Field>
          {paymentMethod !== "Cash" && (
            <Field label="Payment Reference / Transaction ID" className="sm:col-span-2">
              <Input
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="UPI Ref / Card Approval / Bank Txn ID"
                className="h-11 text-base sm:text-sm"
              />
            </Field>
          )}
          {canOverridePrice && (
            <Field label="Discount Amount" hint="Authorized override only">
              <Input
                type="number"
                step="0.01"
                min="0"
                max={subtotal}
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                className="h-11 tabular-nums"
              />
            </Field>
          )}
          <Field label="Notes (Optional)" className={canOverridePrice ? "" : "sm:col-span-2"}>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any remark for receipt..."
              className="h-11 text-base sm:text-sm"
            />
          </Field>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="rounded-2xl bg-slate-900 p-4 text-white space-y-2.5">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Subtotal ({cart.reduce((s, l) => s + l.quantity, 0)} units)</span>
            <span className="tabular-nums font-semibold">{formatCurrency(subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="flex justify-between text-xs text-amber-300">
              <span>Discount</span>
              <span className="tabular-nums font-semibold">- {formatCurrency(discountAmount)}</span>
            </div>
          )}
          <div className="flex items-end justify-between border-t border-white/10 pt-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Grand Total
            </span>
            <span className="text-2xl font-extrabold tabular-nums">
              {formatCurrency(grandTotal)}
            </span>
          </div>

          <Button
            type="submit"
            size="lg"
            loading={submitting}
            disabled={cart.length === 0 || submitting}
            className="w-full h-14 text-base bg-emerald-600 hover:bg-emerald-500 rounded-xl mt-2"
          >
            <ShoppingBag className="h-5 w-5" />
            Confirm Sale &amp; Generate Receipt
          </Button>
          {studentEmail.trim() && (
            <p className="text-center text-[11px] text-slate-400">
              PDF receipt will be automatically emailed to {studentEmail.trim()}
            </p>
          )}
        </div>
      </Card>

      {/* Post-sale receipt modal */}
      <Modal
        open={Boolean(receiptResult)}
        onClose={resetForNextBill}
        title="Sale Confirmed & Receipt Ready!"
        description="Inventory updated atomically across all connected devices."
        maxWidth="max-w-md"
      >
        {receiptResult && (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-2xl bg-emerald-50 border border-emerald-200 p-5 text-center">
              <CheckCircle2 className="h-12 w-12 text-emerald-600" />
              <p className="mt-2 font-mono text-xs font-bold text-emerald-800">
                {receiptResult.invoice.receipt_number}
              </p>
              <p className="mt-1 text-3xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(receiptResult.invoice.grand_total)}
              </p>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                <Badge tone="green">{receiptResult.invoice.payment_method}</Badge>
                {emailMeta && <Badge tone={emailMeta.tone}>{emailMeta.label}</Badge>}
              </div>
              {receiptResult.duplicate && (
                <Badge tone="amber" className="mt-2">
                  Duplicate prevented (existing receipt returned)
                </Badge>
              )}
            </div>

            {receiptResult.invoice.email_error && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <p>
                  <strong>Email status:</strong> {receiptResult.invoice.email_error}
                </p>
                <p className="text-[11px] text-amber-800">
                  The sale is completely saved &amp; stock is deducted. You can retry email delivery now or later.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  loading={retryingEmail}
                  onClick={handleRetryEmail}
                  className="bg-white"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Retry Sending Email
                </Button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <Link href={`/receipt/${receiptResult.invoice.id}`} className="w-full">
                <Button variant="outline" className="w-full">
                  <ExternalLink className="h-4 w-4" />
                  View Receipt
                </Button>
              </Link>
              <a
                href={`/api/receipts/${receiptResult.invoice.id}/pdf?download=1`}
                className="w-full"
              >
                <Button variant="outline" className="w-full">
                  <Download className="h-4 w-4" />
                  Download PDF
                </Button>
              </a>
            </div>
            <Link
              href={`/receipt/${receiptResult.invoice.id}`}
              target="_blank"
              className="block"
            >
              <Button variant="secondary" className="w-full">
                <Printer className="h-4 w-4" />
                Open Printable Invoice
              </Button>
            </Link>

            <Button size="lg" className="w-full h-12" onClick={resetForNextBill}>
              <RotateCcw className="h-4 w-4" />
              Start New Bill
            </Button>
          </div>
        )}
      </Modal>
    </form>
  );
}

export default function AgentSellPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <SellPosForm />
    </Suspense>
  );
}
