import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFrame, td, th, thEnd } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { formatMoney } from "@/lib/format";
import { resolveLocale } from "@/lib/locale-params";
import { dailyReport } from "@/server/admin-service";
import { aiDailyLimitUsd } from "@/server/billing/settings";
import { spendToday } from "@/server/spend-limit";

export default function AdminPage({ params }: PageProps<"/[locale]/app/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview params={params} />
    </Suspense>
  );
}

async function Overview({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  return (
    <AdminFrame active="overview">
      <Report locale={locale} />
    </AdminFrame>
  );
}

async function Report({ locale }: { locale: string }) {
  const t = await getTranslations("admin.overview");
  const [rows, spent, limit] = await Promise.all([dailyReport(30), spendToday(), aiDailyLimitUsd()]);
  const usd = (v: number) => formatMoney(v, "USD", locale);
  const sum = (k: "revenueUsd" | "aiCostUsd" | "marginUsd" | "creditsSold" | "creditsSpent" | "jobs") =>
    rows.reduce((s, r) => s + r[k], 0);
  const totals = [
    { label: t("revenue"), value: usd(sum("revenueUsd")) },
    { label: t("aiCost"), value: usd(sum("aiCostUsd")) },
    { label: t("margin"), value: usd(sum("revenueUsd") - sum("aiCostUsd")) },
    { label: t("aiToday"), value: `${usd(spent)} / ${usd(limit)}` },
  ];
  return (
    <>
      <Card>
        <p className="mb-4 text-sm text-muted">{t("period")}</p>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="admin-totals">
          {totals.map((x) => (
            <div key={x.label}>
              <dt className="text-xs text-muted">{x.label}</dt>
              <dd className="font-serif text-2xl font-light tabular-nums">{x.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums" data-testid="admin-days">
            <thead>
              <tr>
                <th className={th}>{t("day")}</th>
                <th className={thEnd}>{t("revenue")}</th>
                <th className={thEnd}>{t("aiCost")}</th>
                <th className={thEnd}>{t("margin")}</th>
                <th className={thEnd}>{t("creditsSold")}</th>
                <th className={thEnd}>{t("creditsSpent")}</th>
                <th className={thEnd}>{t("jobs")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day} className="border-t border-border">
                  <td className={td}>{r.day}</td>
                  <td className={`${td} text-end`}>{usd(r.revenueUsd)}</td>
                  <td className={`${td} text-end`}>{usd(r.aiCostUsd)}</td>
                  <td className={`${td} text-end ${r.marginUsd < 0 ? "text-red-700" : ""}`}>
                    {usd(r.marginUsd)}
                  </td>
                  <td className={`${td} text-end`}>{r.creditsSold}</td>
                  <td className={`${td} text-end`}>{r.creditsSpent}</td>
                  <td className={`${td} text-end`}>{r.jobs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">{t("note")}</p>
      </Card>
    </>
  );
}
