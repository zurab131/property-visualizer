import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { AcceptInvitationForm } from "@/components/app/forms";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { auth } from "@/server/auth";
import { getSession } from "@/server/org-context";

export default function InvitePage({ params }: PageProps<"/[locale]/invite/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Invite params={params} />
    </Suspense>
  );
}

async function Invite({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const t = await getTranslations();
  const session = await getSession();
  const next = encodeURIComponent(`/${locale}/invite/${id}`);

  if (!session) {
    return (
      <AuthShell title={t("auth.signInTitle")}>
        <p className="mb-6 text-muted">{t("invite.signInFirst")}</p>
        <div className="flex flex-col gap-3">
          <Link href={`/sign-in?next=${next}`} className={buttonVariants()}>
            {t("auth.signIn")}
          </Link>
          <Link href={`/sign-up?next=${next}`} className={buttonVariants({ variant: "outline" })}>
            {t("auth.signUp")}
          </Link>
        </div>
      </AuthShell>
    );
  }

  const invitation = await auth.api
    .getInvitation({ query: { id }, headers: await headers() })
    .catch(() => null);

  if (!invitation) {
    return (
      <AuthShell title={t("invite.title", { organization: "…" })}>
        <p className="text-muted">{t("invite.notFound")}</p>
      </AuthShell>
    );
  }

  const role = (["owner", "admin", "editor", "viewer"] as const).find((r) => r === invitation.role);
  return (
    <AuthShell title={t("invite.title", { organization: invitation.organizationName })}>
      <p className="mb-6 text-muted">
        {t("invite.text", {
          inviter: invitation.inviterEmail,
          role: role ? t(`app.roles.${role}`) : String(invitation.role),
        })}
      </p>
      <AcceptInvitationForm invitationId={invitation.id} />
    </AuthShell>
  );
}
