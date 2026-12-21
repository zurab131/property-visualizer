import { getTranslations } from "next-intl/server";
import { BeforeAfterSlider } from "@/components/demo/before-after-slider";
import { PromptBar } from "@/components/demo/prompt-bar";
import { RoomIllustration } from "@/components/demo/room-illustration";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Reveal } from "@/components/reveal";
import { SkipLink } from "@/components/skip-link";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/locale-params";

const STEPS = ["upload", "choose", "get"] as const;
const AUDIENCE = ["developers", "agencies", "owners"] as const;

/** Illustration palette for the "after" state, in the Ma tones. */
const finishedPalette = {
  wall: "#f1ece3",
  backWall: "#e9e1d4",
  ceiling: "#f7f4ee",
  floorLight: "#d2b48c",
  floorDark: "#b0906a",
  sofa: "#dcd5c8",
  accent: "#3d5a4c",
};

/** Landing page — design direction A "Ma" (chosen by the owner on 2026-12-21). */
export default async function HomePage({ params }: PageProps<"/[locale]">) {
  await resolveLocale(params);
  const t = await getTranslations();

  return (
    <div className="flex-1">
      <SkipLink />
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-8 sm:px-10">
        <Link href="/" className="font-serif text-2xl tracking-[0.08em]">
          {brand.logoText}
        </Link>
        <nav className="hidden items-center gap-10 text-sm text-muted md:flex">
          <a href="#how" className="hover:text-foreground">
            {t("demo.nav.features")}
          </a>
          <a href="#audience" className="hover:text-foreground">
            {t("demo.nav.audience")}
          </a>
        </nav>
        <div className="flex items-center gap-4">
          <LocaleSwitcher
            itemClassName="text-faint hover:text-foreground"
            activeClassName="text-foreground underline underline-offset-4"
          />
          <Link href="/sign-in" className="hidden text-sm hover:text-accent sm:inline">
            {t("demo.nav.signIn")}
          </Link>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-6 pt-10 pb-24 sm:px-10 lg:grid-cols-[1fr_1.15fr] lg:pt-20">
          <div className="rise">
            <p className="caps text-xs text-faint">{t("demo.eyebrow")}</p>
            <h1 className="mt-8 font-serif text-5xl leading-[1.02] font-light sm:text-6xl lg:text-7xl">
              {t("demo.heroTitle")}
            </h1>
            <p className="mt-8 max-w-md text-base leading-relaxed text-muted">{t("demo.heroSubtitle")}</p>
            <div className="mt-10 flex flex-wrap items-center gap-6">
              <Link
                href="/sign-up"
                className="rounded-full bg-foreground px-7 py-3.5 text-sm text-background transition hover:bg-accent"
              >
                {t("demo.ctaPrimary")}
              </Link>
              <a href="#start" className="text-sm underline decoration-sand underline-offset-[6px]">
                {t("demo.ctaSecondary")}
              </a>
            </div>
          </div>

          <div className="rise" style={{ animationDelay: "0.15s" }}>
            <figure>
              <BeforeAfterSlider
                className="aspect-[4/3] rounded-[2px] shadow-[0_40px_80px_-40px_rgba(31,29,26,0.35)]"
                labelClassName="caps rounded-full bg-background/85 px-2.5 py-1 text-foreground backdrop-blur"
                before={<RoomIllustration variant="shell" className="size-full" />}
                after={
                  <RoomIllustration variant="finished" palette={finishedPalette} className="size-full" />
                }
              />
              <figcaption className="mt-4 flex justify-between gap-4 text-xs text-faint">
                <span>
                  {t("demo.stages.bare_shell")} → {t("demo.stages.finished")}
                </span>
                <span>{t("demo.sliderHint")}</span>
              </figcaption>
            </figure>
          </div>
        </section>

        <section id="how" className="border-t border-border">
          <div className="mx-auto max-w-6xl px-6 py-24 sm:px-10">
            <h2 className="font-serif text-3xl font-light">{t("demo.howTitle")}</h2>
            <ol className="mt-14 grid gap-12 md:grid-cols-3">
              {STEPS.map((step, i) => (
                <Reveal as="li" key={step} delay={i * 0.12} className="border-s border-line ps-6">
                  <span className="font-serif text-sm text-sand-ink">0{i + 1}</span>
                  <h3 className="mt-3 text-lg">{t(`demo.steps.${step}.title`)}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-muted">{t(`demo.steps.${step}.text`)}</p>
                </Reveal>
              ))}
            </ol>
          </div>
        </section>

        <section id="start" className="mx-auto max-w-4xl px-6 pb-24 sm:px-10">
          <Reveal>
            <PromptBar
              className="rounded-[2px] border border-border bg-surface p-5 shadow-[0_30px_60px_-45px_rgba(31,29,26,0.4)]"
              chipClassName="rounded-full border border-border px-3 py-1.5"
              inputClassName="border-b border-line py-2 placeholder:text-faint"
              buttonClassName="rounded-full bg-accent px-6 py-2.5 text-accent-foreground"
            />
          </Reveal>
        </section>

        <section id="audience" className="bg-paper-deep">
          <div className="mx-auto max-w-6xl px-6 py-24 sm:px-10">
            <h2 className="font-serif text-3xl font-light">{t("demo.audienceTitle")}</h2>
            <div className="mt-14 grid gap-px overflow-hidden bg-line md:grid-cols-3">
              {AUDIENCE.map((key) => (
                <div key={key} className="bg-paper-deep p-8">
                  <h3 className="font-serif text-2xl font-light">{t(`demo.audience.${key}.title`)}</h3>
                  <p className="mt-4 text-sm leading-relaxed text-muted">{t(`demo.audience.${key}.text`)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 text-xs text-faint sm:flex-row sm:justify-between sm:px-10">
        <span>{t("demo.disclaimer")}</span>
        <nav className="flex gap-5">
          <Link href="/legal/privacy" className="hover:text-foreground">
            {t("legal.privacyTitle")}
          </Link>
          <Link href="/legal/terms" className="hover:text-foreground">
            {t("legal.termsTitle")}
          </Link>
        </nav>
      </footer>
    </div>
  );
}
