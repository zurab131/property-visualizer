import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AddBuildingForm, AddFloorsForm, AddUnitForm } from "@/components/app/catalog-forms";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { catalogRepo } from "@/server/catalog";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";

export default function ProjectPage({ params }: PageProps<"/[locale]/app/projects/[projectId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Project params={params} />
    </Suspense>
  );
}

async function Project({ params }: { params: Promise<{ locale: string; projectId: string }> }) {
  const locale = await resolveLocale(params);
  const { projectId } = await params;
  const session = await requirePageSession(locale, `/app/projects/${projectId}`);
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const project = await catalogRepo(ctx).projectTree(projectId);
  if (!project) notFound();
  if (project.kind === "single" && project.units[0]) redirect(`/${locale}/app/units/${project.units[0].id}`);

  const t = await getTranslations("catalog");
  const canEdit = can(ctx.role, "project", "update");

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/app" className="text-sm text-muted hover:text-foreground">
          {t("back")}
        </Link>
        <h1 className="mt-3 font-serif text-4xl font-light">{project.name}</h1>
      </div>

      {project.buildings.length === 0 && <p className="text-muted">{t("noBuildings")}</p>}

      {project.buildings.map((building) => (
        <Card key={building.id}>
          <h2 className="font-serif text-2xl font-light" data-testid="building-name">
            {building.name}
          </h2>
          {building.floors.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t("noFloors")}</p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {[...building.floors].reverse().map((floor) => (
                <li key={floor.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <span className="w-24 shrink-0 text-sm text-muted">
                    {t("floor", { level: floor.level })}
                  </span>
                  <div className="flex flex-1 flex-wrap gap-2">
                    {floor.units.length === 0 && !canEdit && (
                      <span className="text-xs text-faint">{t("noUnits")}</span>
                    )}
                    {floor.units.map((unit) => (
                      <Link
                        key={unit.id}
                        href={`/app/units/${unit.id}`}
                        className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:border-accent hover:text-accent"
                        title={t("files", { count: unit._count.assets })}
                      >
                        {unit.name}
                      </Link>
                    ))}
                  </div>
                  {canEdit && <AddUnitForm floorId={floor.id} />}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-5 border-t border-border pt-5">
              <AddFloorsForm buildingId={building.id} />
            </div>
          )}
        </Card>
      ))}

      {canEdit && (
        <Card>
          <AddBuildingForm projectId={project.id} />
        </Card>
      )}
    </div>
  );
}
