import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Viewer3d } from "@/components/three/viewer-loader";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { assetRepo } from "@/server/assets/service";
import { catalogRepo } from "@/server/catalog";
import { floorplanRepo } from "@/server/floorplan/service";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { styleOptions } from "@/server/styles";

export default function ModelPage({ params }: PageProps<"/[locale]/app/units/[unitId]/3d">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Model params={params} />
    </Suspense>
  );
}

async function Model({ params }: { params: Promise<{ locale: string; unitId: string }> }) {
  const locale = await resolveLocale(params);
  const { unitId } = await params;
  const session = await requirePageSession(locale, `/app/units/${unitId}/3d`);
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const unit = await catalogRepo(ctx).unit(unitId);
  if (!unit) notFound();
  const [current, assets, styles] = await Promise.all([
    floorplanRepo(ctx).current(unit.id),
    assetRepo(ctx).list(unit.id),
    styleOptions(locale),
  ]);
  const t = await getTranslations("viewer");
  const title = unit.project.kind === "single" ? unit.project.name : unit.name;
  const photos = assets
    .filter((a) => a.kind === "photo" && a.status === "ready")
    .map((a) => ({ id: a.id, name: a.originalName }));

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-4 text-sm text-muted" aria-label="Breadcrumb">
        <Link href={`/app/units/${unit.id}`} className="hover:text-foreground">
          ← {title}
        </Link>
        <Link href={`/app/units/${unit.id}/plan`} className="hover:text-foreground">
          {t("editPlan")}
        </Link>
      </nav>
      <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
      {current.plan && current.plan.walls.length > 0 ? (
        <Viewer3d plan={current.plan} styles={styles} photos={photos} />
      ) : (
        <div className="rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          <p>{t("noPlan")}</p>
          <Link
            href={`/app/units/${unit.id}/plan`}
            className="mt-3 inline-block underline underline-offset-4"
          >
            {t("editPlan")}
          </Link>
        </div>
      )}
    </div>
  );
}
