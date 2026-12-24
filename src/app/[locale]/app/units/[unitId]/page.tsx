import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { UnitWorkspace } from "@/components/workspace/unit-workspace";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { assetRepo } from "@/server/assets/service";
import { catalogRepo } from "@/server/catalog";
import { credits } from "@/server/credits";
import { priceRows } from "@/server/pricing";
import { getAi } from "@/server/ai";
import { styleOptions } from "@/server/styles";
import { floorplanPrice, floorplanRepo } from "@/server/floorplan/service";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";

export default function UnitPage({ params }: PageProps<"/[locale]/app/units/[unitId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Unit params={params} />
    </Suspense>
  );
}

async function Unit({ params }: { params: Promise<{ locale: string; unitId: string }> }) {
  const locale = await resolveLocale(params);
  const { unitId } = await params;
  const session = await requirePageSession(locale, `/app/units/${unitId}`);
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const unit = await catalogRepo(ctx).unit(unitId);
  if (!unit) notFound();
  const [assets, prices, balance, styles, planPrices, plan] = await Promise.all([
    assetRepo(ctx).list(unit.id),
    priceRows("renovation"),
    credits.balance(ctx.organizationId),
    styleOptions(locale),
    priceRows("floorplan"),
    floorplanRepo(ctx).current(unit.id),
  ]);
  const t = await getTranslations("catalog");
  const tPlan = await getTranslations("floorplan");
  const single = unit.project.kind === "single";

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/app" className="hover:text-foreground">
          {t("back")}
        </Link>
        {!single && (
          <>
            <span aria-hidden>/</span>
            <Link href={`/app/projects/${unit.project.id}`} className="hover:text-foreground">
              {unit.project.name}
            </Link>
            {unit.building && <span>/ {unit.building.name}</span>}
            {unit.floor && <span>/ {t("floor", { level: unit.floor.level })}</span>}
          </>
        )}
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-4xl font-light">{single ? unit.project.name : unit.name}</h1>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link
            href={`/app/units/${unit.id}/tour`}
            className="underline underline-offset-4"
            data-testid="tour-link"
          >
            {tPlan("publicTour")}
          </Link>
          <Link
            href={`/app/units/${unit.id}/plan`}
            className="underline underline-offset-4"
            data-testid="plan-link"
          >
            {plan.versions.length ? tPlan("openEditor") : tPlan("drawManually")}
          </Link>
          {plan.plan && plan.plan.walls.length > 0 && (
            <Link
              href={`/app/units/${unit.id}/3d`}
              className="rounded-full bg-accent px-4 py-2 text-accent-foreground"
              data-testid="open-3d"
            >
              {tPlan("open3d")}
            </Link>
          )}
        </div>
      </div>
      <UnitWorkspace
        unitId={unit.id}
        rooms={unit.rooms.map(({ id, name, type }) => ({ id, name, type }))}
        initialAssets={assets}
        canEdit={can(ctx.role, "project", "update")}
        prices={prices}
        balance={balance}
        styles={styles}
        simulated={!getAi().imageEdit.paid}
        planPrice={floorplanPrice(planPrices).credits}
        hasPlan={plan.versions.length > 0}
      />
    </div>
  );
}
