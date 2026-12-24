import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminFrame, input, td, th, thEnd } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { limitKeys } from "@/config/plans";
import { getRegion } from "@/config/region";
import { formatMoney } from "@/lib/format";
import { resolveLocale } from "@/lib/locale-params";
import { organizationDetail } from "@/server/admin-service";
import { orgPlan, parseLimits } from "@/server/billing/plans";
import { db } from "@/server/db";
import {
  adjustCreditsAction,
  confirmInvoiceAction,
  createInvoiceAction,
  setOrgPlanAction,
  voidInvoiceAction,
} from "../../actions";

export default function OrganizationPage({ params }: PageProps<"/[locale]/app/admin/organizations/[orgId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Organization params={params} />
    </Suspense>
  );
}

async function Organization({ params }: { params: Promise<{ locale: string; orgId: string }> }) {
  const locale = await resolveLocale(params);
  const { orgId } = await params;
  return (
    <AdminFrame active="organizations">
      <Detail orgId={orgId} locale={locale} />
    </AdminFrame>
  );
}

async function Detail({ orgId, locale }: { orgId: string; locale: string }) {
  const org = await organizationDetail(orgId);
  if (!org) notFound();
  const t = await getTranslations("admin.org");
  const format = await getFormatter();
  const [plans, effective] = await Promise.all([
    db.billingPlan.findMany({ orderBy: { position: "asc" }, select: { key: true } }),
    orgPlan(org.id),
  ]);
  const overrides = parseLimits(org.limits);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  const money = (a: { toString(): string }, c: string) => formatMoney(Number(a.toString()), c, locale);
  const hidden = (
    <>
      <input type="hidden" name="orgId" value={org.id} />
      <input type="hidden" name="locale" value={locale} />
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-serif text-3xl font-light" data-testid="admin-org-name">
          {org.name}
        </h2>
        <p className="text-sm text-muted">
          {org.country} · {org.billingCurrency} · {t("balance", { count: org.creditBalance })} ·{" "}
          {t("planNow", { plan: effective.key })}
          {org.subscription &&
            ` · ${t("subscription", { status: org.subscription.status, provider: org.subscription.provider })}`}
        </p>
        <p className="mt-1 text-sm text-muted">
          {org.members.map((m) => `${m.user.email} (${m.role})`).join(", ")}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h3 className="mb-3 font-medium">{t("credits.title")}</h3>
          <form
            action={adjustCreditsAction}
            className="flex flex-wrap items-end gap-2"
            data-testid="admin-adjust"
          >
            {hidden}
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t("credits.amount")}
              <input name="amount" type="number" required className={`${input} w-28`} />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted">
              {t("credits.note")}
              <input name="note" required maxLength={200} className={input} />
            </label>
            <Button type="submit" size="sm">
              {t("credits.apply")}
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted">{t("credits.hint")}</p>
        </Card>

        <Card>
          <h3 className="mb-3 font-medium">{t("plan.title")}</h3>
          <form action={setOrgPlanAction} className="flex flex-col gap-3" data-testid="admin-plan">
            {hidden}
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-col gap-1 text-xs text-muted">
                {t("plan.plan")}
                <select name="plan" defaultValue={org.plan} className={input}>
                  {plans.map((p) => (
                    <option key={p.key}>{p.key}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                {t("plan.contractUntil")}
                <input
                  name="contractUntil"
                  type="date"
                  defaultValue={org.contractUntil?.toISOString().slice(0, 10) ?? ""}
                  className={input}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-3">
              {limitKeys.map((k) => (
                <label key={k} className="flex flex-col gap-1 text-xs text-muted">
                  {t(`plan.limits.${k}`)}
                  <input
                    name={k}
                    type="number"
                    min={0}
                    defaultValue={overrides[k] ?? ""}
                    placeholder={String(effective[k])}
                    className={`${input} w-28`}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-muted">{t("plan.hint")}</p>
            <Button type="submit" size="sm" className="self-start">
              {t("save")}
            </Button>
          </form>
        </Card>
      </div>

      <Card>
        <h3 className="mb-3 font-medium">{t("invoices.title")}</h3>
        <form
          action={createInvoiceAction}
          className="mb-4 flex flex-wrap items-end gap-2"
          data-testid="admin-invoice"
        >
          {hidden}
          <label className="flex flex-1 flex-col gap-1 text-xs text-muted">
            {t("invoices.description")}
            <input name="description" required maxLength={200} className={input} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("invoices.amount")}
            <input name="amount" required inputMode="decimal" className={`${input} w-28`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("invoices.currency")}
            <select name="currency" defaultValue={org.billingCurrency} className={input}>
              {getRegion().currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("invoices.credits")}
            <input name="credits" type="number" min={0} className={`${input} w-24`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("invoices.plan")}
            <select name="planKey" defaultValue="" className={input}>
              <option value="">—</option>
              {plans.map((p) => (
                <option key={p.key}>{p.key}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("invoices.months")}
            <input name="months" type="number" min={1} max={60} className={`${input} w-20`} />
          </label>
          <Button type="submit" size="sm">
            {t("invoices.create")}
          </Button>
        </form>
        <table className="w-full text-sm" data-testid="admin-invoices">
          <tbody>
            {org.invoices.map((i) => (
              <tr key={i.id} className="border-t border-border">
                <td className={td}>{i.number}</td>
                <td className={td}>{i.description}</td>
                <td className={`${td} tabular-nums`}>{money(i.amount, i.currency)}</td>
                <td className={td}>
                  {i.credits > 0 && t("invoices.withCredits", { count: i.credits })}
                  {i.planKey && ` ${i.planKey} × ${i.months}`}
                </td>
                <td className={td}>
                  {t(
                    `invoices.status.${i.status === "paid" ? "paid" : i.status === "void" ? "void" : "open"}`,
                  )}
                  {i.paidAt && ` · ${date(i.paidAt)}`}
                </td>
                <td className={`${td} text-end`}>
                  {i.status === "open" && (
                    <span className="inline-flex gap-2">
                      <form action={confirmInvoiceAction}>
                        {hidden}
                        <input type="hidden" name="invoiceId" value={i.id} />
                        <Button type="submit" size="sm" variant="accent" data-testid="confirm-invoice">
                          {t("invoices.confirm")}
                        </Button>
                      </form>
                      <form action={voidInvoiceAction}>
                        {hidden}
                        <input type="hidden" name="invoiceId" value={i.id} />
                        <Button type="submit" size="sm" variant="ghost">
                          {t("invoices.void")}
                        </Button>
                      </form>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h3 className="mb-3 font-medium">{t("payments")}</h3>
          <table className="w-full text-sm">
            <tbody>
              {org.payments.map((p) => (
                <tr key={p.id} className="border-t border-border first:border-0">
                  <td className={`${td} whitespace-nowrap text-muted`}>{date(p.createdAt)}</td>
                  <td className={td}>
                    {p.provider} · {p.kind}
                  </td>
                  <td className={`${td} tabular-nums`}>{money(p.amount, p.currency)}</td>
                  <td className={td}>{p.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <h3 className="mb-3 font-medium">{t("ledger")}</h3>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t("date")}</th>
                <th className={th}>{t("type")}</th>
                <th className={thEnd}>±</th>
                <th className={thEnd}>=</th>
              </tr>
            </thead>
            <tbody>
              {org.creditEntries.map((e) => (
                <tr key={e.id} className="border-t border-border">
                  <td className={`${td} whitespace-nowrap text-muted`}>{date(e.createdAt)}</td>
                  <td className={td}>
                    {e.type}
                    {e.note && <span className="text-muted"> · {e.note}</span>}
                  </td>
                  <td className={`${td} text-end tabular-nums`}>{e.amount}</td>
                  <td className={`${td} text-end tabular-nums`}>{e.balanceAfter}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
