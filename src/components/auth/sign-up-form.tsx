"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/field";
import { CONSENT_VERSION } from "@/config/legal";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";
import { authErrorKey } from "./auth-error";
import { ConsentText } from "./legal-text";
import { GoogleButton } from "./google-button";

export function SignUpForm({ googleEnabled }: { googleEnabled: boolean }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"), `/${locale}/app`);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("consent") !== "on") return setError(t("errors.consentRequired"));
    setPending(true);
    setError(null);
    const email = String(form.get("email"));
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email,
      password: String(form.get("password")),
      locale,
      consentVersion: CONSENT_VERSION,
      callbackURL: next,
    });
    setPending(false);
    if (error) return setError(t(`errors.${authErrorKey(error)}`));
    router.push(`/check-email?email=${encodeURIComponent(email)}`);
  }

  return (
    <div className="flex flex-col gap-6">
      {googleEnabled && <GoogleButton callbackURL={next} />}
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label={t("name")}>
          <Input name="name" autoComplete="name" required maxLength={100} />
        </Field>
        <Field label={t("email")}>
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label={t("password")} hint={t("passwordHint")}>
          <Input name="password" type="password" autoComplete="new-password" required minLength={10} />
        </Field>
        <label className="flex items-start gap-3 text-sm text-muted">
          <input type="checkbox" name="consent" className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span>
            <ConsentText kind="consent" />
          </span>
        </label>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" disabled={pending}>
          {t("signUp")}
        </Button>
      </form>
      <p className="text-sm text-muted">
        {t("haveAccount")}{" "}
        <Link href={`/sign-in?next=${encodeURIComponent(next)}`} className="text-foreground underline">
          {t("signIn")}
        </Link>
      </p>
    </div>
  );
}
