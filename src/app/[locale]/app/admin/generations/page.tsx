import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFrame, td, th, thEnd } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { recentJobs } from "@/server/admin-service";

const statuses = ["queued", "paused", "processing", "done", "failed"] as const;

export default function GenerationsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/app/admin/generations">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Generations params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Generations({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await resolveLocale(params);
  const raw = String((await searchParams).status ?? "");
  const status = statuses.find((s) => s === raw);
  return (
    <AdminFrame active="generations">
      <Jobs status={status} />
    </AdminFrame>
  );
}

async function Jobs({ status }: { status?: string }) {
  const t = await getTranslations("admin.jobs");
  const format = await getFormatter();
  const jobs = await recentJobs(status);
  return (
    <Card>
      <nav className="mb-4 flex flex-wrap gap-3 text-sm">
        <Link
          href="/app/admin/generations"
          className={!status ? "underline underline-offset-4" : "text-muted"}
        >
          {t("all")}
        </Link>
        {statuses.map((s) => (
          <Link
            key={s}
            href={`/app/admin/generations?status=${s}`}
            className={status === s ? "underline underline-offset-4" : "text-muted"}
          >
            {s}
          </Link>
        ))}
      </nav>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="admin-jobs">
          <thead>
            <tr>
              <th className={th}>{t("created")}</th>
              <th className={th}>{t("organization")}</th>
              <th className={th}>{t("operation")}</th>
              <th className={th}>{t("status")}</th>
              <th className={thEnd}>{t("credits")}</th>
              <th className={thEnd}>{t("cost")}</th>
              <th className={th}>{t("provider")}</th>
              <th className={thEnd}>{t("duration")}</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id} className="border-t border-border">
                <td className={`${td} whitespace-nowrap text-muted`}>
                  {format.dateTime(j.createdAt, { dateStyle: "short", timeStyle: "short" })}
                </td>
                <td className={td}>
                  <Link
                    href={`/app/admin/organizations/${j.organization.id}`}
                    className="underline underline-offset-4"
                  >
                    {j.organization.name}
                  </Link>
                </td>
                <td className={td}>{j.operation}</td>
                <td className={td}>
                  {j.status}
                  {j.error && <span className="text-red-700"> · {j.error}</span>}
                </td>
                <td className={`${td} text-end tabular-nums`}>{j.creditsCharged}</td>
                <td className={`${td} text-end tabular-nums`}>
                  {j.providerCostUsd !== null ? `$${Number(j.providerCostUsd).toFixed(3)}` : "—"}
                </td>
                <td className={td}>{[j.provider, j.model].filter(Boolean).join(" · ") || "—"}</td>
                <td className={`${td} text-end tabular-nums`}>
                  {j.durationMs !== null ? `${(j.durationMs / 1000).toFixed(1)} s` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
