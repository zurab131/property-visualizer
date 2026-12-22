import { getFormatter, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { resolveLocale } from "@/lib/locale-params";
import { credits } from "@/server/credits";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";
import { priceRows } from "@/server/pricing";

const entryTypes = ["grant", "purchase", "charge", "refund", "expire", "adjust"] as const;

export default function BillingPage({ params }: PageProps<"/[locale]/app/billing">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Billing params={params} />
    </Suspense>
  );
}

async function Billing({ params }: { params: Promise<{ locale: string }> }) {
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
  const [balance, rows] = await Promise.all([credits.balance(ctx.organizationId), priceRows("renovation")]);
  const canSeeHistory = can(ctx.role, "billing", "read");
  const history = canSeeHistory ? await credits.history(ctx.organizationId) : [];
  const price = (option: string) => rows.find((r) => r.option === option)?.credits ?? 0;

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
      <Card>
        <p className="caps text-xs text-faint">{t("balance")}</p>
        <p className="mt-2 font-serif text-5xl font-light tabular-nums" data-testid="billing-balance">
          {t("credits", { count: balance })}
        </p>
        <p className="mt-4 text-sm text-muted">{t("buySoon")}</p>
      </Card>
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
