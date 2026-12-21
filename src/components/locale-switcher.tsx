"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { localeInfo, routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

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
            title={localeInfo[locale].name}
            aria-current={active ? "true" : undefined}
            disabled={isPending}
            onClick={() => startTransition(() => router.replace(currentPath(), { locale }))}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs transition-colors",
              itemClassName,
              active && activeClassName,
            )}
          >
            {localeInfo[locale].short}
          </button>
        );
      })}
    </nav>
  );
}

/**
 * The current path without its locale prefix, read on click: reading it during render
 * would make every page with a dynamic segment wait for the request.
 */
function currentPath() {
  const { pathname, search, hash } = window.location;
  return (pathname.replace(/^\/[^/]+/, "") || "/") + search + hash;
}
