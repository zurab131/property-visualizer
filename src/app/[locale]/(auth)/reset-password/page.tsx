import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/password-forms";
import { resolveLocale } from "@/lib/locale-params";

export default async function ResetPasswordPage({ params }: PageProps<"/[locale]/reset-password">) {
  await resolveLocale(params);
  const t = await getTranslations("auth");
  return (
    <AuthShell title={t("resetTitle")}>
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  );
}
