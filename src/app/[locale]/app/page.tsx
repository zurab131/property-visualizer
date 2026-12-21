import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CreateOrganizationForm, CreateProjectForm } from "@/components/app/forms";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { countryCodes } from "@/config/countries";
import { getRegion } from "@/config/region";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { resolveLocale } from "@/lib/locale-params";
import { db } from "@/server/db";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can } from "@/server/permissions";
import { projectRepo } from "@/server/projects";

export default function DashboardPage({ params }: PageProps<"/[locale]/app">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard params={params} />
    </Suspense>
  );
}

async function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requirePageSession(locale, "/app");
  const t = await getTranslations("app");

  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    return <CreateOrganization locale={locale} />;
  }

  const [organization, projects] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true } }),
    projectRepo(ctx).list(),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="font-serif text-4xl font-light">{organization.name}</h1>
        <p className="mt-2 text-sm text-muted">{t("role", { role: t(`roles.${ctx.role}`) })}</p>
      </div>
      <Card>
        <h2 className="mb-4 text-lg font-medium">{t("projects.title")}</h2>
        {projects.length === 0 ? (
          <p className="text-sm text-muted">{t("projects.empty")}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="project-list">
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  href={
                    p.kind === "single" && p.units[0]
                      ? `/app/units/${p.units[0].id}`
                      : `/app/projects/${p.id}`
                  }
                  className="flex items-baseline justify-between gap-4 py-3 hover:text-accent"
                >
                  <span>{p.name}</span>
                  <span className="text-xs text-muted">
                    {t(`projects.kinds.${p.kind === "single" ? "single" : "development"}`)}
                    {p.kind !== "single" && <> · {t("projects.units", { count: p._count.units })}</>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 border-t border-border pt-6">
          {can(ctx.role, "project", "create") ? (
            <CreateProjectForm />
          ) : (
            <p className="text-sm text-muted">{t("projects.readOnly")}</p>
          )}
        </div>
      </Card>
    </div>
  );
}

async function CreateOrganization({ locale }: { locale: Locale }) {
  const t = await getTranslations("app.createOrg");
  const region = getRegion();
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const countries = countryCodes
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
      <p className="mt-3 mb-8 text-muted">{t("text")}</p>
      <CreateOrganizationForm
        countries={countries}
        currencies={region.currencies}
        defaultCountry={region.defaultCountry}
      />
    </div>
  );
}
