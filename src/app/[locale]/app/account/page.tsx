import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { DeleteAccountForm } from "@/components/app/account-forms";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { resolveLocale } from "@/lib/locale-params";
import { requirePageSession } from "@/server/page-session";

export default function AccountPage({ params }: PageProps<"/[locale]/app/account">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Account params={params} />
    </Suspense>
  );
}

async function Account({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requirePageSession(locale, "/app/account");
  const t = await getTranslations("account");
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <div>
        <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
        <p className="mt-2 text-sm text-muted">
          {session.user.name} · {session.user.email}
        </p>
      </div>
      <Card>
        <h2 className="text-lg font-medium">{t("exportTitle")}</h2>
        <p className="mt-2 mb-4 text-sm text-muted">{t("exportText")}</p>
        <a href="/api/account/export" className={buttonVariants({ variant: "outline" })} download>
          {t("export")}
        </a>
      </Card>
      <Card className="border-red-200">
        <h2 className="text-lg font-medium">{t("deleteTitle")}</h2>
        <p className="mt-2 mb-4 text-sm text-muted">{t("deleteText")}</p>
        <DeleteAccountForm />
      </Card>
    </div>
  );
}
