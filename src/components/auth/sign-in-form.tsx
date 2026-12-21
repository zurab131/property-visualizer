"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";
import { authErrorKey } from "./auth-error";
import { GoogleButton } from "./google-button";

export function SignInForm({ googleEnabled }: { googleEnabled: boolean }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const params = useSearchParams();
  const next = safeNext(params.get("next"), `/${locale}/app`);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL: next,
    });
    if (error) {
      setPending(false);
      return setError(t(`errors.${authErrorKey(error)}`));
    }
    // Full navigation so server components see the new session cookie.
    window.location.assign(next);
  }

  return (
    <div className="flex flex-col gap-6">
      {params.get("reset") === "1" && <Alert tone="success">{t("passwordUpdated")}</Alert>}
      {googleEnabled && <GoogleButton callbackURL={next} />}
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label={t("email")}>
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label={t("password")}>
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" disabled={pending}>
          {t("signIn")}
        </Button>
      </form>
      <div className="flex flex-col gap-2 text-sm text-muted">
        <Link href="/forgot-password" className="underline">
          {t("forgot")}
        </Link>
        <span>
          {t("noAccount")}{" "}
          <Link href={`/sign-up?next=${encodeURIComponent(next)}`} className="text-foreground underline">
            {t("signUp")}
          </Link>
        </span>
      </div>
    </div>
  );
}
