"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { ConsentText } from "./legal-text";

export function GoogleButton({ callbackURL }: { callbackURL: string }) {
  const t = useTranslations("auth");
  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="outline"
        onClick={() => authClient.signIn.social({ provider: "google", callbackURL })}
      >
        {t("google")}
      </Button>
      <p className="text-xs text-muted">
        <ConsentText kind="socialConsent" />
      </p>
      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" />
        {t("or")}
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}
