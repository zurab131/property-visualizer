"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";

export function DeleteAccountForm() {
  const t = useTranslations();
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const password = String(new FormData(event.currentTarget).get("password"));
    const { error } = await authClient.deleteUser({ password });
    setPending(false);
    if (error) {
      return setError(
        error.message === "TRANSFER_OWNERSHIP_FIRST"
          ? t("account.errors.transferOwnership")
          : error.code === "INVALID_PASSWORD"
            ? t("auth.errors.invalidCredentials")
            : t("auth.errors.generic"),
      );
    }
    // Full reload: the deleted session must not survive in the client router cache.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/${locale}`);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field label={t("account.confirmPassword")}>
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" variant="danger" disabled={pending} className="self-start">
        {t("account.delete")}
      </Button>
    </form>
  );
}
