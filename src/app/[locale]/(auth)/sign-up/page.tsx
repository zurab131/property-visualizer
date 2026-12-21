import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { resolveLocale } from "@/lib/locale-params";
import { authFeatures } from "@/server/auth-features";

export default async function SignUpPage({ params }: PageProps<"/[locale]/sign-up">) {
  await resolveLocale(params);
  const t = await getTranslations("auth");
  return (
    <AuthShell title={t("signUpTitle")}>
      <Suspense>
        <SignUpForm googleEnabled={authFeatures().google} />
      </Suspense>
    </AuthShell>
  );
}
