import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { LeadsList } from "@/components/tour/leads-list";
import { TourAdmin } from "@/components/tour/tour-admin";
import { TourReport } from "@/components/tour/tour-report";
import { getRegion } from "@/config/region";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { catalogRepo } from "@/server/catalog";
import { db } from "@/server/db";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";
import { styleOptions } from "@/server/styles";
import { leadRows } from "@/server/tours/lead-rows";
import { leadRepo, tourRepo } from "@/server/tours/service";

export default function UnitTourPage({ params }: PageProps<"/[locale]/app/units/[unitId]/tour">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UnitTour params={params} />
    </Suspense>
  );
}

async function UnitTour({ params }: { params: Promise<{ locale: string; unitId: string }> }) {
  const locale = await resolveLocale(params);
  const { unitId } = await params;
  const session = await requirePageSession(locale, `/app/units/${unitId}/tour`);
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const unit = await catalogRepo(ctx).unit(unitId);
  if (!unit) notFound();
  const repo = tourRepo(ctx);
  const [{ tour, entitlements }, styles, org] = await Promise.all([
    repo.forUnit(unit.id),
    styleOptions(locale),
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { country: true } }),
  ]);
  const canLeads = can(ctx.role, "lead", "read");
  const [report, leads] =
    tour && canLeads
      ? await Promise.all([repo.report(tour.id), leadRepo(ctx).list({ tourId: tour.id })])
      : [null, []];
  const t = await getTranslations("tourAdmin");
  const title = unit.project.kind === "single" ? unit.project.name : unit.name;

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-4 text-sm text-muted" aria-label="Breadcrumb">
        <Link href={`/app/units/${unit.id}`} className="hover:text-foreground">
          ← {title}
        </Link>
      </nav>
      <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
      <TourAdmin
        unitId={unit.id}
        tour={tour}
        entitlements={entitlements}
        styles={styles}
        currencies={getRegion().currencies}
        origin={process.env.BETTER_AUTH_URL ?? ""}
        canEdit={can(ctx.role, "project", "update")}
      />
      {report && <TourReport report={report} locale={locale} />}
      {tour && canLeads && (
        <section className="flex flex-col gap-3">
          <h2 className="font-serif text-2xl font-light">{t("leadsTitle")}</h2>
          <LeadsList leads={await leadRows(leads, locale, org.country)} showUnit={false} />
        </section>
      )}
    </div>
  );
}
