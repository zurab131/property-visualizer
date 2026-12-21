import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { cancelInvitationAction } from "@/app/[locale]/app/actions";
import { InviteForm } from "@/components/app/forms";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { resolveLocale } from "@/lib/locale-params";
import { db } from "@/server/db";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";
import { can, invitableRoles } from "@/server/permissions";

export default function TeamPage({ params }: PageProps<"/[locale]/app/team">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Team params={params} />
    </Suspense>
  );
}

async function Team({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requirePageSession(locale, "/app/team");
  const t = await getTranslations();

  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }

  const [members, invitations] = await Promise.all([
    db.member.findMany({
      where: { organizationId: ctx.organizationId },
      select: { id: true, role: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.invitation.findMany({
      where: { organizationId: ctx.organizationId, status: "pending", expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const canInvite = can(ctx.role, "invitation", "create");
  const roleLabel = (role: string | null) =>
    role && ["owner", "admin", "editor", "viewer"].includes(role)
      ? t(`app.roles.${role as "owner" | "admin" | "editor" | "viewer"}`)
      : (role ?? "");

  return (
    <div className="flex flex-col gap-8">
      <h1 className="font-serif text-4xl font-light">{t("team.title")}</h1>
      <Card>
        <h2 className="mb-4 text-lg font-medium">{t("team.members")}</h2>
        <ul className="divide-y divide-border" data-testid="member-list">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>
                {m.user.name} <span className="text-muted">· {m.user.email}</span>
                {m.user.id === session.user.id && <span className="text-muted"> ({t("team.you")})</span>}
              </span>
              <span className="rounded-full border border-border px-2.5 py-0.5 text-xs">
                {roleLabel(m.role)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {canInvite && (
        <Card>
          <h2 className="mb-4 text-lg font-medium">{t("team.invite.title")}</h2>
          <InviteForm roles={invitableRoles.map((r) => ({ value: r, label: roleLabel(r) }))} />
          <h3 className="mt-8 mb-3 text-sm font-medium">{t("team.pending")}</h3>
          {invitations.length === 0 ? (
            <p className="text-sm text-muted">{t("team.noPending")}</p>
          ) : (
            <ul className="divide-y divide-border" data-testid="invitation-list">
              {invitations.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    {inv.email} <span className="text-muted">· {roleLabel(inv.role)}</span>
                  </span>
                  <form action={cancelInvitationAction}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <Button type="submit" variant="ghost" size="sm">
                      {t("team.cancel")}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
