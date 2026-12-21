import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignInForm } from "@/components/auth/sign-in-form";
import { resolveLocale } from "@/lib/locale-params";
import { authFeatures } from "@/server/auth-features";

export default async function SignInPage({ params }: PageProps<"/[locale]/sign-in">) {
  await resolveLocale(params);
  const t = await getTranslations("auth");
  return (
    <AuthShell title={t("signInTitle")}>
      <Suspense>
        <SignInForm googleEnabled={authFeatures().google} />
      </Suspense>
    </AuthShell>
  );
}
