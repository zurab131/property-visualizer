import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { LeadsList } from "@/components/tour/leads-list";
import { resolveLocale } from "@/lib/locale-params";
import { db } from "@/server/db";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { leadRows } from "@/server/tours/lead-rows";
import { leadRepo } from "@/server/tours/service";

export default function LeadsPage({ params }: PageProps<"/[locale]/app/leads">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Leads params={params} />
    </Suspense>
  );
}

async function Leads({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requirePageSession(locale, "/app/leads");
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const [leads, org] = await Promise.all([
    leadRepo(ctx).list({ take: 200 }),
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { country: true } }),
  ]);
  const t = await getTranslations("leads");
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
        <p className="text-sm text-muted">{t("subtitle")}</p>
      </div>
      <LeadsList leads={await leadRows(leads, locale, org.country)} />
    </div>
  );
}
