"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";

const errorCodes = [
  "no_price",
  "unavailable",
  "provider_error",
  "same_plan",
  "invalid_currency",
  "not_found",
] as const;

function useBilling() {
  const t = useTranslations("billing.errors");
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function post(path: string, body: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, locale }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok) {
        const code = errorCodes.find((c) => c === data.error);
        setError(t(code ?? "generic"));
        return;
      }
      if (data.url) window.location.assign(data.url);
      else router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return { post, busy, error };
}

/** "Buy" / "Choose plan" / "Pay online": starts a checkout and goes to the payment page. */
export function CheckoutButton({
  body,
  label,
  variant = "primary",
  testId,
}: {
  body:
    | { kind: "pack"; packId: string }
    | { kind: "plan"; planKey: string }
    | { kind: "invoice"; invoiceId: string };
  label: string;
  variant?: "primary" | "outline" | "accent";
  testId?: string;
}) {
  const { post, busy, error } = useBilling();
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant={variant}
        disabled={busy}
        onClick={() => post("/api/billing/checkout", body)}
        data-testid={testId}
      >
        {label}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function CancelSubscription() {
  const t = useTranslations("billing");
  const { post, busy, error } = useBilling();
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => {
          if (window.confirm(t("cancelConfirm"))) void post("/api/billing/cancel");
        }}
        data-testid="cancel-subscription"
      >
        {t("cancel")}
      </Button>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

export function CurrencySelect({ value, options }: { value: string; options: string[] }) {
  const t = useTranslations("billing");
  const { post, busy, error } = useBilling();
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      {t("currency")}
      <Select
        value={value}
        disabled={busy}
        onChange={(e) => void post("/api/billing/currency", { currency: e.target.value })}
        className="h-8 w-24"
        data-testid="currency"
      >
        {options.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </Select>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </label>
  );
}

/** The test provider's "bank page" (development, CI and staging without merchant accounts). */
export function MockPay({ paymentId, returnUrl }: { paymentId: string; returnUrl: string }) {
  const t = useTranslations("billing.mock");
  const [busy, setBusy] = useState(false);
  async function pay(status: "paid" | "failed") {
    setBusy(true);
    await fetch("/api/billing/mock-pay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId, status }),
    });
    window.location.assign(status === "paid" ? returnUrl : returnUrl.replace("paid=1", "failed=1"));
  }
  return (
    <div className="flex gap-2">
      <Button disabled={busy} onClick={() => void pay("paid")} data-testid="mock-pay">
        {t("pay")}
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => void pay("failed")}>
        {t("decline")}
      </Button>
    </div>
  );
}
