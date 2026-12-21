import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { CheckEmailText } from "@/components/auth/password-forms";
import { resolveLocale } from "@/lib/locale-params";

export default async function CheckEmailPage({ params }: PageProps<"/[locale]/check-email">) {
  await resolveLocale(params);
  const t = await getTranslations("auth");
  return (
    <AuthShell title={t("checkEmailTitle")}>
      <Suspense>
        <CheckEmailText />
      </Suspense>
    </AuthShell>
  );
}
