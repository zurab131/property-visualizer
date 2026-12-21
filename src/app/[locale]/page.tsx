import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SkipLink } from "@/components/skip-link";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";

const DIRECTIONS = [
  { key: "ma", swatches: ["#f4f1ea", "#1f1d1a", "#3d5a4c", "#c8b99c"] },
  { key: "lumen", swatches: ["#09090b", "#ededed", "#e8b86d", "#5fb3a8"] },
  { key: "atelier", swatches: ["#ece6dc", "#23201c", "#b5532f", "#7d8b74"] },
] as const;

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  await resolveLocale(params);
  const t = await getTranslations();

  return (
    <>
      <SkipLink />
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-6">
        <span className="font-serif text-2xl tracking-wide">{brand.logoText}</span>
        <LocaleSwitcher
          itemClassName="text-muted hover:text-foreground"
          activeClassName="bg-foreground text-background hover:text-background"
        />
      </header>

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-6 pt-10 pb-24">
        <p className="mb-6 inline-block rounded-full border border-border px-3 py-1 text-xs text-muted">
          {t("common.previewBadge")}
        </p>
        <h1 className="max-w-3xl font-serif text-5xl leading-[1.05] font-light sm:text-6xl">
          {t("home.title")}
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">{t("home.subtitle")}</p>

        <section className="mt-20" aria-labelledby="directions">
          <h2 id="directions" className="text-sm tracking-[0.2em] text-muted uppercase">
            {t("home.directionsTitle")}
          </h2>
          <p className="mt-2 max-w-xl text-sm text-muted">{t("home.directionsHint")}</p>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {DIRECTIONS.map(({ key, swatches }) => (
              <li key={key}>
                <Link
                  href={`/design/${key}`}
                  className="group flex h-full flex-col rounded-2xl border border-border bg-surface p-6 transition hover:-translate-y-0.5 hover:shadow-xl"
                >
                  <div className="flex gap-1.5" aria-hidden="true">
                    {swatches.map((c) => (
                      <span
                        key={c}
                        className="size-6 rounded-full border border-black/10"
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                  <span className="mt-6 text-xs text-muted">{t(`home.directions.${key}.label`)}</span>
                  <span className="mt-1 text-lg font-medium">{t(`home.directions.${key}.name`)}</span>
                  <span className="mt-2 flex-1 text-sm text-muted">
                    {t(`home.directions.${key}.description`)}
                  </span>
                  <span className="mt-6 text-sm font-medium text-accent">
                    {t("home.open")}{" "}
                    <span className="inline-block transition group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1">
                      →
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
