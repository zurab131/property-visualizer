"use server";

import { revalidatePath } from "next/cache";
import { getRegion } from "@/config/region";
import { limitKeys } from "@/config/plans";
import { routing } from "@/i18n/routing";
import { requireAdmin } from "@/server/admin";
import {
  addPaymentRule,
  adjustCredits,
  deletePaymentRule,
  savePack,
  savePlan,
  setOperationPrices,
  setOrganizationPlan,
} from "@/server/admin-service";
import { confirmInvoice, createInvoice, voidInvoice } from "@/server/billing/service";
import { setAiDailyLimitUsd, setFxRates } from "@/server/billing/settings";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Number(str(f, k).replace(",", "."));
const optNum = (f: FormData, k: string) => (str(f, k) === "" ? null : num(f, k));
const bool = (f: FormData, k: string) => f.get(k) === "on";
const locale = (f: FormData) => {
  const l = str(f, "locale");
  return (routing.locales as readonly string[]).includes(l) ? l : routing.defaultLocale;
};
const done = (f: FormData, path: string) => revalidatePath(`/${locale(f)}/app/admin${path}`);

function pricesFrom(f: FormData) {
  return Object.fromEntries(getRegion().currencies.map((c) => [c, optNum(f, `price_${c}`)]));
}

export async function adjustCreditsAction(f: FormData) {
  const admin = await requireAdmin();
  await adjustCredits(str(f, "orgId"), { amount: num(f, "amount"), note: str(f, "note") }, admin.user.id);
  done(f, `/organizations/${str(f, "orgId")}`);
}

export async function setOrgPlanAction(f: FormData) {
  const admin = await requireAdmin();
  const until = str(f, "contractUntil");
  await setOrganizationPlan(
    str(f, "orgId"),
    {
      plan: str(f, "plan"),
      contractUntil: until ? new Date(`${until}T23:59:59Z`) : null,
      limits: Object.fromEntries(limitKeys.map((k) => [k, optNum(f, k)])),
    },
    admin.user.id,
  );
  done(f, `/organizations/${str(f, "orgId")}`);
}

export async function createInvoiceAction(f: FormData) {
  const admin = await requireAdmin();
  await createInvoice(
    str(f, "orgId"),
    {
      description: str(f, "description"),
      amount: num(f, "amount"),
      currency: str(f, "currency"),
      credits: optNum(f, "credits") ?? 0,
      planKey: str(f, "planKey") || null,
      months: optNum(f, "months"),
      dueDays: optNum(f, "dueDays") ?? 14,
    },
    admin.user.id,
  );
  done(f, `/organizations/${str(f, "orgId")}`);
}

export async function confirmInvoiceAction(f: FormData) {
  const admin = await requireAdmin();
  await confirmInvoice(str(f, "invoiceId"), admin.user.id);
  done(f, `/organizations/${str(f, "orgId")}`);
}

export async function voidInvoiceAction(f: FormData) {
  const admin = await requireAdmin();
  await voidInvoice(str(f, "invoiceId"), admin.user.id);
  done(f, `/organizations/${str(f, "orgId")}`);
}

export async function savePlanAction(f: FormData) {
  const admin = await requireAdmin();
  await savePlan(
    {
      key: str(f, "key"),
      name: Object.fromEntries(routing.locales.map((l) => [l, str(f, `name_${l}`)])),
      monthlyCredits: num(f, "monthlyCredits"),
      publishedTours: num(f, "publishedTours"),
      seats: num(f, "seats"),
      watermark: bool(f, "watermark"),
      embed: bool(f, "embed"),
      branding: bool(f, "branding"),
      public: bool(f, "public"),
      active: bool(f, "active"),
      position: num(f, "position") || 0,
      prices: pricesFrom(f),
    },
    admin.user.id,
  );
  done(f, "/plans");
}

export async function savePackAction(f: FormData) {
  const admin = await requireAdmin();
  await savePack(
    {
      key: str(f, "key"),
      credits: num(f, "credits"),
      active: bool(f, "active"),
      position: num(f, "position") || 0,
      prices: pricesFrom(f),
    },
    admin.user.id,
  );
  done(f, "/plans");
}

export async function addRuleAction(f: FormData) {
  const admin = await requireAdmin();
  await addPaymentRule(
    {
      country: str(f, "country").toUpperCase() || null,
      currency: str(f, "currency").toUpperCase() || null,
      provider: str(f, "provider"),
      priority: num(f, "priority") || 100,
    },
    admin.user.id,
  );
  done(f, "/plans");
}

export async function deleteRuleAction(f: FormData) {
  const admin = await requireAdmin();
  await deletePaymentRule(str(f, "ruleId"), admin.user.id);
  done(f, "/plans");
}

export async function setPricesAction(f: FormData) {
  const admin = await requireAdmin();
  const values: Record<string, number> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("opt_")) values[k.slice(4)] = Number(v);
  await setOperationPrices(str(f, "operation"), values, admin.user.id);
  done(f, "/pricing");
}

export async function saveSettingsAction(f: FormData) {
  await requireAdmin();
  await setAiDailyLimitUsd(num(f, "aiDailyLimit"));
  const fx: Record<string, number> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("fx_") && String(v).trim()) fx[k.slice(3)] = Number(v);
  await setFxRates(fx);
  done(f, "/settings");
}
