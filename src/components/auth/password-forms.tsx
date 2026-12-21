"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/field";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { authErrorKey } from "./auth-error";

export function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const locale = useLocale();
  const [sent, setSent] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    await authClient.requestPasswordReset({ email, redirectTo: `/${locale}/reset-password` });
    // Same answer whether or not the account exists (no account enumeration).
    setSent(true);
  }

  if (sent) return <Alert tone="success">{t("resetSent")}</Alert>;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t("forgotText")}</p>
      <Field label={t("email")}>
        <Input name="email" type="email" autoComplete="email" required />
      </Field>
      <Button type="submit">{t("sendLink")}</Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const [error, setError] = useState<string | null>(params.get("error") ? t("errors.invalidToken") : null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return setError(t("errors.invalidToken"));
    const newPassword = String(new FormData(event.currentTarget).get("password"));
    const { error } = await authClient.resetPassword({ newPassword, token });
    if (error) return setError(t(`errors.${authErrorKey(error)}`));
    router.push("/sign-in?reset=1");
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field label={t("password")} hint={t("passwordHint")}>
        <Input name="password" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <Button type="submit">{t("save")}</Button>
    </form>
  );
}

export function CheckEmailText() {
  const t = useTranslations("auth");
  const email = useSearchParams().get("email") ?? "";
  return <p className="text-muted">{t("checkEmailText", { email })}</p>;
}
