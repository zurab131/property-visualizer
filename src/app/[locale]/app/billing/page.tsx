import { getFormatter, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { CancelSubscription, CheckoutButton, CurrencySelect } from "@/components/billing/billing-actions";
import { Alert, Card } from "@/components/ui/field";
import { formatMoney } from "@/lib/format";
import { orgPlan, seatsUsed } from "@/server/billing/plans";
import { billingCatalog, billingCurrencies, billingRepo } from "@/server/billing/service";
import { db } from "@/server/db";
import { resolveLocale } from "@/lib/locale-params";
import { credits } from "@/server/credits";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";
import { priceRows } from "@/server/pricing";

const entryTypes = ["grant", "purchase", "charge", "refund", "expire", "adjust"] as const;

const paymentKinds = ["pack", "subscription", "renewal", "invoice"] as const;
const paymentStatuses = ["pending", "paid", "failed", "refunded"] as const;
const paymentKind = (k: string) => paymentKinds.find((x) => x === k) ?? "pack";
const paymentStatus = (s: string) => paymentStatuses.find((x) => x === s) ?? "pending";

export default function BillingPage({ params, searchParams }: PageProps<"/[locale]/app/billing">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Billing params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Billing({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await resolveLocale(params);
  const session = await requirePageSession(locale, "/app/billing");
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const t = await getTranslations("billing");
  const format = await getFormatter();
  const canSeeHistory = can(ctx.role, "billing", "read");
  const canManage = can(ctx.role, "billing", "manage");
  const [balance, rows, plan, published, seats] = await Promise.all([
    credits.balance(ctx.organizationId),
    priceRows("renovation"),
    orgPlan(ctx.organizationId),
    db.tour.count({ where: { organizationId: ctx.organizationId, published: true } }),
    seatsUsed(ctx.organizationId),
  ]);
  const overview = canSeeHistory ? await billingRepo(ctx).overview() : null;
  const currency = overview?.org.billingCurrency ?? "USD";
  const [catalog, currencies] = await Promise.all([billingCatalog(currency, locale), billingCurrencies()]);
  const history = canSeeHistory ? await credits.history(ctx.organizationId) : [];
  const price = (option: string) => rows.find((r) => r.option === option)?.credits ?? 0;
  const money = (amount: number | string, cur = currency) => formatMoney(Number(amount), cur, locale);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  const sub = overview?.subscription;
  const activeSub = sub && ["active", "past_due"].includes(sub.status) ? sub : null;
  const query = await searchParams;
  const openInvoices = overview?.invoices.filter((i) => i.status === "open") ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
        {canManage && !activeSub && currencies.length > 1 && (
          <CurrencySelect value={currency} options={[...currencies]} />
        )}
      </div>
      {query.paid === "1" && <Alert tone="success">{t("paidNotice")}</Alert>}
      {query.failed === "1" && <Alert>{t("failedNotice")}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <p className="caps text-xs text-faint">{t("balance")}</p>
          <p className="mt-2 font-serif text-5xl font-light tabular-nums" data-testid="billing-balance">
            {t("credits", { count: balance })}
          </p>
        </Card>
        <Card data-testid="current-plan">
          <p className="caps text-xs text-faint">{t("plan")}</p>
          <p className="mt-2 font-serif text-3xl font-light" data-testid="plan-name">
            {plan.name[locale] ?? plan.name.en ?? plan.key}
          </p>
          <ul className="mt-3 flex flex-col gap-1 text-sm text-muted">
            <li>{t("usage.tours", { used: published, limit: plan.publishedTours })}</li>
            <li>{t("usage.seats", { used: seats, limit: plan.seats })}</li>
            {plan.watermark && <li>{t("features.watermark")}</li>}
          </ul>
          {activeSub && (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm" data-testid="subscription">
              <span>
                {activeSub.status === "past_due"
                  ? t("subscription.pastDue")
                  : activeSub.cancelAtPeriodEnd
                    ? t("subscription.ends", { date: date(activeSub.currentPeriodEnd!) })
                    : t("subscription.renews", {
                        date: date(activeSub.currentPeriodEnd!),
                        price: money(activeSub.amount.toString(), activeSub.currency),
                      })}
              </span>
              {canManage && !activeSub.cancelAtPeriodEnd && <CancelSubscription />}
            </div>
          )}
          {overview?.org.contractUntil && (
            <p className="mt-3 text-sm">{t("contractUntil", { date: date(overview.org.contractUntil) })}</p>
          )}
        </Card>
      </div>

      {openInvoices.length > 0 && (
        <Card data-testid="open-invoices">
          <h2 className="mb-4 text-lg font-medium">{t("invoices.open")}</h2>
          <ul className="flex flex-col gap-3">
            {openInvoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">{i.number}</span> · {i.description} ·{" "}
                  {t("invoices.due", { date: date(i.dueAt) })}
                </span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{money(i.amount.toString(), i.currency)}</span>
                  {canManage && (
                    <CheckoutButton
                      body={{ kind: "invoice", invoiceId: i.id }}
                      label={t("invoices.pay")}
                      variant="accent"
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{t("invoices.transfer")}</p>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("packs.title")}</h2>
        <div className="grid gap-3 sm:grid-cols-3" data-testid="packs">
          {catalog.packs
            .filter((p) => p.price !== null)
            .map((p) => (
              <Card key={p.id} className="flex flex-col gap-3" data-testid="pack">
                <p className="font-serif text-3xl font-light tabular-nums">
                  {t("credits", { count: p.credits })}
                </p>
                <p className="text-sm text-muted">
                  {money(p.price!)} ·{" "}
                  {t("packs.perCredit", { price: money(Math.round((p.price! / p.credits) * 100) / 100) })}
                </p>
                {canManage && (
                  <CheckoutButton
                    body={{ kind: "pack", packId: p.id }}
                    label={t("packs.buy")}
                    testId={`buy-${p.key}`}
                  />
                )}
              </Card>
            ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("plans.title")}</h2>
        <div className="grid gap-3 sm:grid-cols-3" data-testid="plans">
          {catalog.plans
            .filter((p) => p.public && p.price !== null)
            .map((p) => {
              const current = plan.key === p.key && Boolean(activeSub);
              return (
                <Card key={p.id} className="flex flex-col gap-3" data-testid="plan">
                  <p className="font-serif text-2xl font-light">{p.name}</p>
                  <p className="text-sm">
                    <span className="text-xl tabular-nums">{money(p.price!)}</span> {t("plans.perMonth")}
                  </p>
                  <ul className="flex flex-col gap-1 text-sm text-muted">
                    <li>{t("plans.credits", { count: p.monthlyCredits })}</li>
                    <li>{t("plans.tours", { count: p.publishedTours })}</li>
                    <li>{t("plans.seats", { count: p.seats })}</li>
                    {p.embed && <li>{t("features.embed")}</li>}
                    {p.branding && <li>{t("features.branding")}</li>}
                  </ul>
                  {current ? (
                    <p className="text-sm text-accent">{t("plans.current")}</p>
                  ) : (
                    canManage && (
                      <CheckoutButton
                        body={{ kind: "plan", planKey: p.key }}
                        label={activeSub ? t("plans.switch") : t("plans.choose")}
                        variant="outline"
                        testId={`plan-${p.key}`}
                      />
                    )
                  )}
                </Card>
              );
            })}
        </div>
        <p className="text-xs text-muted">{t("plans.note")}</p>
      </section>

      <Card>
        <h2 className="mb-4 text-lg font-medium">{t("prices")}</h2>
        <dl className="divide-y divide-border text-sm">
          <div className="flex justify-between gap-4 py-2">
            <dt>{t("priceRenovation")}</dt>
            <dd className="tabular-nums">{t("credits", { count: price("base") })}</dd>
          </div>
          <div className="flex justify-between gap-4 py-2">
            <dt>{t("priceHd")}</dt>
            <dd className="tabular-nums">+{t("credits", { count: price("hd") })}</dd>
          </div>
        </dl>
      </Card>

      {overview && overview.payments.length > 0 && (
        <Card>
          <h2 className="mb-4 text-lg font-medium">{t("payments.title")}</h2>
          <table className="w-full text-sm" data-testid="payments">
            <tbody>
              {overview.payments.map((p) => (
                <tr key={p.id} className="border-t border-border first:border-0">
                  <td className="py-2 whitespace-nowrap text-muted">{date(p.createdAt)}</td>
                  <td className="py-2">{t(`payments.kinds.${paymentKind(p.kind)}`)}</td>
                  <td className="py-2 text-end tabular-nums">{money(p.amount.toString(), p.currency)}</td>
                  <td className="py-2 text-end">{t(`payments.statuses.${paymentStatus(p.status)}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card>
        <h2 className="mb-4 text-lg font-medium">{t("history")}</h2>
        {!canSeeHistory ? (
          <p className="text-sm text-muted">{t("forbidden")}</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-muted">{t("noHistory")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="ledger">
              <thead className="text-muted">
                <tr>
                  <th className="py-2 text-start font-normal">{t("date")}</th>
                  <th className="py-2 text-start font-normal">{t("operation")}</th>
                  <th className="py-2 text-end font-normal">{t("amount")}</th>
                  <th className="py-2 text-end font-normal">{t("after")}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => {
                  const type = entryTypes.find((k) => k === entry.type);
                  return (
                    <tr key={entry.id} className="border-t border-border">
                      <td className="py-2 whitespace-nowrap text-muted">
                        {format.dateTime(entry.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                      </td>
                      <td className="py-2">
                        {type ? t(`types.${type}`) : entry.type}
                        {entry.note === "welcome" && (
                          <span className="text-muted"> · {t("notes.welcome")}</span>
                        )}
                        {entry.note === "pack" && (
                          <span className="text-muted"> · {t("payments.kinds.pack")}</span>
                        )}
                        {(entry.note === "subscription" || entry.note === "renewal") && (
                          <span className="text-muted"> · {t("payments.kinds.subscription")}</span>
                        )}
                      </td>
                      <td className={`py-2 text-end tabular-nums ${entry.amount < 0 ? "" : "text-accent"}`}>
                        {entry.amount > 0 ? `+${entry.amount}` : entry.amount}
                      </td>
                      <td className="py-2 text-end text-muted tabular-nums">{entry.balanceAfter}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
