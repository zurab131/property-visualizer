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
const STAGES = ["bare_shell", "white_box", "pre_finish", "finished"] as const;

const palette = {
  wall: "#e9e4dc",
  backWall: "#ddd5c8",
  ceiling: "#f2efea",
  floorLight: "#b89470",
  floorDark: "#8f6f4e",
  sofa: "#3b3a38",
  accent: "#e8b86d",
};

/** Direction B — "Lumen": cinematic dark UI, soft light, precise detail. */
export default async function LumenPage({ params }: PageProps<"/[locale]/design/lumen">) {
  await resolveLocale(params);
  const t = await getTranslations();

  return (
    <div className="relative flex-1 overflow-hidden bg-[#09090b] font-geist text-[#ededed] [--accent:#e8b86d]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[640px] w-[1100px] -translate-x-1/2 rounded-full opacity-60 blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, rgba(232,184,109,0.35), transparent), radial-gradient(closest-side at 70% 60%, rgba(95,179,168,0.25), transparent)",
        }}
      />
      <SkipLink />
      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <span
            className="size-5 rounded-md bg-gradient-to-br from-[#e8b86d] to-[#5fb3a8]"
            aria-hidden="true"
          />
          {brand.logoText}
        </Link>
        <nav className="hidden items-center gap-8 text-sm text-white/60 md:flex">
          <a href="#how" className="hover:text-white">
            {t("demo.nav.features")}
          </a>
          <a href="#audience" className="hover:text-white">
            {t("demo.nav.audience")}
          </a>
          <span>{t("demo.nav.pricing")}</span>
        </nav>
        <div className="flex items-center gap-3">
          <LocaleSwitcher
            className="rounded-full border border-white/10 bg-white/[0.03] p-0.5"
            itemClassName="text-white/50 hover:text-white"
            activeClassName="bg-white/10 text-white"
          />
          <span className="hidden rounded-full bg-white px-4 py-1.5 text-sm font-medium text-black sm:inline">
            {t("demo.nav.signIn")}
          </span>
        </div>
      </header>

      <main id="main" className="relative">
        <section className="mx-auto max-w-6xl px-6 pt-16 text-center sm:pt-24">
          <div className="rise">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-xs text-white/70">
              <span className="size-1.5 rounded-full bg-[#5fb3a8]" aria-hidden="true" />
              {t("demo.eyebrow")}
            </p>
            <h1 className="mx-auto mt-8 max-w-4xl bg-gradient-to-b from-white to-white/55 bg-clip-text text-5xl font-semibold tracking-[-0.035em] text-transparent sm:text-7xl">
              {t("demo.heroTitle")}
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-white/60">{t("demo.heroSubtitle")}</p>
            <div className="mt-10 flex flex-wrap justify-center gap-3">
              <a
                href="#start"
                className="rounded-full bg-white px-6 py-3 text-sm font-medium text-black transition hover:bg-white/85"
              >
                {t("demo.ctaPrimary")}
              </a>
              <a
                href="#start"
                className="rounded-full border border-white/15 px-6 py-3 text-sm text-white/85 transition hover:bg-white/5"
              >
                {t("demo.ctaSecondary")}
              </a>
            </div>
          </div>

          <div className="rise mt-16" style={{ animationDelay: "0.2s" }}>
            <div className="rounded-[22px] border border-white/10 bg-white/[0.02] p-2 shadow-[0_0_120px_-20px_rgba(232,184,109,0.35)]">
              <BeforeAfterSlider
                className="aspect-[16/10] rounded-2xl"
                labelClassName="rounded-full bg-black/55 px-2.5 py-1 font-mono text-white backdrop-blur"
                handleClassName="bg-black/70 text-white ring-1 ring-white/20 backdrop-blur"
                before={<RoomIllustration variant="shell" className="size-full" />}
                after={<RoomIllustration variant="finished" palette={palette} className="size-full" />}
              />
            </div>
            <ul className="mt-5 flex flex-wrap justify-center gap-2 font-mono text-xs text-white/50">
              {STAGES.map((s, i) => (
                <li
                  key={s}
                  className={
                    i === STAGES.length - 1
                      ? "rounded-full border border-[#e8b86d]/40 px-3 py-1 text-[#e8b86d]"
                      : "rounded-full border border-white/10 px-3 py-1"
                  }
                >
                  {t(`demo.stages.${s}`)}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="start" className="mx-auto max-w-3xl px-6 pt-20">
          <Reveal>
            <PromptBar
              className="rounded-2xl border border-white/10 bg-[#111113]/80 p-4 shadow-2xl backdrop-blur"
              chipClassName="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-white/85"
              inputClassName="rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-white placeholder:text-white/35"
              buttonClassName="rounded-lg bg-gradient-to-r from-[#e8b86d] to-[#d9a35a] px-5 py-2.5 text-black"
            />
          </Reveal>
        </section>

        <section id="how" className="mx-auto max-w-6xl px-6 py-28">
          <h2 className="text-center text-3xl font-semibold tracking-tight">{t("demo.howTitle")}</h2>
          <ol className="mt-14 grid gap-4 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal
                as="li"
                key={step}
                delay={i * 0.1}
                className="h-full rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.05] to-transparent p-7"
              >
                <span className="font-mono text-xs text-[#e8b86d]">0{i + 1}</span>
                <h3 className="mt-4 text-lg font-medium">{t(`demo.steps.${step}.title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/55">{t(`demo.steps.${step}.text`)}</p>
              </Reveal>
            ))}
          </ol>
        </section>

        <section id="audience" className="border-t border-white/10">
          <div className="mx-auto grid max-w-6xl gap-10 px-6 py-24 md:grid-cols-[1fr_2fr]">
            <h2 className="text-3xl font-semibold tracking-tight">{t("demo.audienceTitle")}</h2>
            <div className="divide-y divide-white/10">
              {AUDIENCE.map((key) => (
                <div key={key} className="grid gap-2 py-6 sm:grid-cols-[200px_1fr]">
                  <h3 className="font-medium">{t(`demo.audience.${key}.title`)}</h3>
                  <p className="text-sm text-white/55">{t(`demo.audience.${key}.text`)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="relative mx-auto flex max-w-6xl flex-col gap-4 border-t border-white/10 px-6 py-8 text-xs text-white/40 sm:flex-row sm:justify-between">
        <span>{t("demo.disclaimer")}</span>
        <Link href="/" className="hover:text-white">
          {t("common.allDirections")}
        </Link>
      </footer>
    </div>
  );
}
