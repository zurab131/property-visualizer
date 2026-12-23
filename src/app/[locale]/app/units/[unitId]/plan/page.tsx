import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { PlanEditor } from "@/components/floorplan/plan-editor";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { assetRepo } from "@/server/assets/service";
import { catalogRepo } from "@/server/catalog";
import { floorplanRepo } from "@/server/floorplan/service";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";

export default function PlanPage({ params }: PageProps<"/[locale]/app/units/[unitId]/plan">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Plan params={params} />
    </Suspense>
  );
}

async function Plan({ params }: { params: Promise<{ locale: string; unitId: string }> }) {
  const locale = await resolveLocale(params);
  const { unitId } = await params;
  const session = await requirePageSession(locale, `/app/units/${unitId}/plan`);
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const unit = await catalogRepo(ctx).unit(unitId);
  if (!unit) notFound();
  const [current, assets] = await Promise.all([
    floorplanRepo(ctx).current(unit.id),
    assetRepo(ctx).list(unit.id),
  ]);
  const photos = assets
    .filter((a) => a.kind === "photo" && a.status === "ready")
    .map((a) => ({ id: a.id, name: a.originalName }));
  const t = await getTranslations("floorplan");
  const assetId = current.plan?.source?.assetId;
  const title = unit.project.kind === "single" ? unit.project.name : unit.name;

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm text-muted" aria-label="Breadcrumb">
        <Link href={`/app/units/${unit.id}`} className="hover:text-foreground">
          ← {title}
        </Link>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-4xl font-light">{t("editorTitle")}</h1>
        {current.plan && (
          <Link
            href={`/app/units/${unit.id}/3d`}
            className="rounded-full bg-accent px-4 py-2 text-sm text-accent-foreground"
            data-testid="open-3d"
          >
            {t("open3d")}
          </Link>
        )}
      </div>
      <PlanEditor
        unitId={unit.id}
        initialPlan={current.plan}
        initialVersions={current.versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() }))}
        unitArea={current.unitArea}
        backgroundUrl={assetId ? `/api/assets/${assetId}/file?variant=display` : null}
        canEdit={can(ctx.role, "project", "update")}
        photos={photos}
      />
    </div>
  );
}
