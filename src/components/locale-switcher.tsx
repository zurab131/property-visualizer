"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

const SHORT: Record<(typeof routing.locales)[number], string> = { ka: "ქარ", ru: "Рус", en: "Eng" };

export function LocaleSwitcher({
  className,
  itemClassName,
  activeClassName,
}: {
  className?: string;
  itemClassName?: string;
  activeClassName?: string;
}) {
  const t = useTranslations("common");
  const current = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  return (
    <nav aria-label={t("language")} className={cn("flex items-center gap-1", className)}>
      {routing.locales.map((locale) => {
        const active = locale === current;
        return (
          <button
            key={locale}
            type="button"
            lang={locale}
            title={t(`languages.${locale}`)}
            aria-current={active ? "true" : undefined}
            disabled={isPending}
            onClick={() => startTransition(() => router.replace(pathname, { locale }))}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs transition-colors",
              itemClassName,
              active && activeClassName,
            )}
          >
            {SHORT[locale]}
          </button>
        );
      })}
    </nav>
  );
}
