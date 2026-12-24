import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { requireAdminPage } from "@/server/admin";

const sections = ["overview", "organizations", "plans", "pricing", "generations", "settings"] as const;
export type AdminSection = (typeof sections)[number];
const href = (s: AdminSection) => (s === "overview" ? "/app/admin" : `/app/admin/${s}`);

/** Platform admin area: checks access (404 for everyone else) and shows the section menu. */
export async function AdminFrame({ active, children }: { active: AdminSection; children: ReactNode }) {
  await requireAdminPage();
  const t = await getTranslations("admin");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
        <nav className="flex flex-wrap gap-4 text-sm text-muted" aria-label={t("title")}>
          {sections.map((s) => (
            <Link
              key={s}
              href={href(s)}
              aria-current={s === active ? "page" : undefined}
              className={
                s === active ? "text-foreground underline underline-offset-4" : "hover:text-foreground"
              }
            >
              {t(`nav.${s}`)}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}

export const th = "py-2 pe-3 text-start font-normal text-muted";
export const thEnd = "py-2 pe-3 text-end font-normal text-muted";
export const td = "py-2 pe-3 align-top";
export const input = "h-9 rounded-[3px] border border-border bg-surface px-2 text-sm";
