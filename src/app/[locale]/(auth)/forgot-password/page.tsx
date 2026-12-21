import { getTranslations } from "next-intl/server";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/password-forms";
import { resolveLocale } from "@/lib/locale-params";

export default async function ForgotPasswordPage({ params }: PageProps<"/[locale]/forgot-password">) {
  await resolveLocale(params);
  const t = await getTranslations("auth");
  return (
    <AuthShell title={t("forgotTitle")}>
      <ForgotPasswordForm />
    </AuthShell>
  );
}
