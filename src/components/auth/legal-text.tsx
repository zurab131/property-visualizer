"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

const link = "underline underline-offset-2 hover:text-foreground";

export function ConsentText({ kind }: { kind: "consent" | "socialConsent" }) {
  const t = useTranslations("auth");
  return t.rich(kind, {
    terms: (chunks) => (
      <Link href="/legal/terms" className={link} target="_blank">
        {chunks}
      </Link>
    ),
    privacy: (chunks) => (
      <Link href="/legal/privacy" className={link} target="_blank">
        {chunks}
      </Link>
    ),
  });
}
