import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SkipLink } from "@/components/skip-link";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";
import { Suspense } from "react";
import { credits } from "@/server/credits";
import { isPlatformAdmin } from "@/server/admin";
import { getSession } from "@/server/org-context";
import { signOutAction } from "./actions";

/** Current workspace balance; links to the credits page. */
async function BalanceChip() {
  const session = await getSession();
  const orgId = session?.session.activeOrganizationId;
  if (!orgId) return null;
  const t = await getTranslations("app");
  const balance = await credits.balance(orgId);
  return (
    <Link
      href="/app/billing"
      className="rounded-full border border-border px-3 py-1 text-xs tabular-nums hover:border-accent"
      data-testid="balance"
    >
      {t("balance", { count: balance })}
    </Link>
  );
}

/** "Admin" in the menu for platform administrators only. */
async function AdminLink() {
  const session = await getSession();
  if (!session?.user.emailVerified || !isPlatformAdmin(session.user.email)) return null;
  const t = await getTranslations("app.nav");
  return (
    <Link href="/app/admin" className="hover:text-foreground" data-testid="admin-link">
      {t("admin")}
    </Link>
  );
}

export default async function AppLayout({ children, params }: LayoutProps<"/[locale]/app">) {
  const locale = await resolveLocale(params);
  const t = await getTranslations();
  return (
    <div className="flex flex-1 flex-col">
      <SkipLink />
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-6 py-4">
          <Link href="/app" className="font-serif text-2xl tracking-wide">
            {brand.logoText}
          </Link>
          <nav className="flex gap-5 text-sm text-muted">
            <Link href="/app" className="hover:text-foreground">
              {t("app.nav.projects")}
            </Link>
            <Link href="/app/leads" className="hover:text-foreground">
              {t("app.nav.leads")}
            </Link>
            <Link href="/app/team" className="hover:text-foreground">
              {t("app.nav.team")}
            </Link>
            <Link href="/app/billing" className="hover:text-foreground">
              {t("app.nav.billing")}
            </Link>
            <Link href="/app/account" className="hover:text-foreground">
              {t("app.nav.account")}
            </Link>
            <Suspense fallback={null}>
              <AdminLink />
            </Suspense>
          </nav>
          <div className="ms-auto flex items-center gap-3">
            <Suspense fallback={null}>
              <BalanceChip />
            </Suspense>
            <LocaleSwitcher
              itemClassName="text-muted hover:text-foreground"
              activeClassName="bg-foreground text-background hover:text-background"
            />
            <form action={signOutAction}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className="text-sm text-muted hover:text-foreground">
                {t("auth.signOut")}
              </button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        {children}
      </main>
    </div>
  );
}
