import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFrame, input, td, th, thEnd } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { listOrganizations } from "@/server/admin-service";

export default function OrganizationsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/app/admin/organizations">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Organizations params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Organizations({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await resolveLocale(params);
  const q = String((await searchParams).q ?? "").slice(0, 100);
  return (
    <AdminFrame active="organizations">
      <List q={q} />
    </AdminFrame>
  );
}

async function List({ q }: { q: string }) {
  const t = await getTranslations("admin.orgs");
  const format = await getFormatter();
  const orgs = await listOrganizations(q || undefined);
  return (
    <Card>
      <form className="mb-4 flex gap-2">
        <input
          name="q"
          defaultValue={q}
          placeholder={t("search")}
          aria-label={t("search")}
          className={`${input} w-64`}
        />
        <button type="submit" className="text-sm underline underline-offset-4">
          {t("find")}
        </button>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="admin-orgs">
          <thead>
            <tr>
              <th className={th}>{t("name")}</th>
              <th className={th}>{t("country")}</th>
              <th className={th}>{t("plan")}</th>
              <th className={thEnd}>{t("balance")}</th>
              <th className={thEnd}>{t("members")}</th>
              <th className={thEnd}>{t("projects")}</th>
              <th className={th}>{t("created")}</th>
            </tr>
          </thead>
          <tbody>
            {orgs.map((o) => (
              <tr key={o.id} className="border-t border-border">
                <td className={td}>
                  <Link href={`/app/admin/organizations/${o.id}`} className="underline underline-offset-4">
                    {o.name}
                  </Link>
                </td>
                <td className={td}>{o.country}</td>
                <td className={td}>
                  {o.plan}
                  {o.contractUntil && <span className="text-muted"> · {t("contract")}</span>}
                </td>
                <td className={`${td} text-end tabular-nums`}>{o.creditBalance}</td>
                <td className={`${td} text-end tabular-nums`}>{o._count.members}</td>
                <td className={`${td} text-end tabular-nums`}>{o._count.projects}</td>
                <td className={`${td} whitespace-nowrap text-muted`}>
                  {format.dateTime(o.createdAt, { dateStyle: "medium" })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
