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

const palette = {
  wall: "#efe7da",
  backWall: "#d9c3a8",
  ceiling: "#f5efe6",
  floorLight: "#c39a6b",
  floorDark: "#9c7650",
  sofa: "#7d8b74",
  accent: "#b5532f",
};

const gridBackground = {
  backgroundImage:
    "linear-gradient(to right, rgba(35,32,28,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(35,32,28,0.06) 1px, transparent 1px)",
  backgroundSize: "48px 48px",
};

/** Direction C — "Atelier": architect's studio, visible grid, drawing lines, stone and terracotta. */
export default async function AtelierPage({ params }: PageProps<"/[locale]/design/atelier">) {
  await resolveLocale(params);
  const t = await getTranslations();

  return (
    <div className="flex-1 bg-[#ece6dc] font-onest text-[#23201c] [--accent:#b5532f]" style={gridBackground}>
      <SkipLink />
      <header className="border-b border-[#23201c]">
        <div className="mx-auto flex max-w-7xl items-stretch justify-between">
          <Link
            href="/"
            className="flex items-center border-e border-[#23201c] px-6 py-4 font-display text-lg font-semibold uppercase"
          >
            {brand.logoText}
          </Link>
          <nav className="hidden flex-1 items-center gap-8 px-8 text-xs tracking-[0.15em] uppercase md:flex">
            <a href="#how">{t("demo.nav.features")}</a>
            <a href="#audience">{t("demo.nav.audience")}</a>
            <span>{t("demo.nav.pricing")}</span>
          </nav>
          <div className="flex items-center gap-2 border-s border-[#23201c] px-4">
            <LocaleSwitcher
              itemClassName="rounded-none text-[#23201c]/60"
              activeClassName="bg-[#23201c] text-[#ece6dc]"
            />
          </div>
          <span className="hidden items-center bg-[#b5532f] px-6 text-xs tracking-[0.15em] text-white uppercase sm:flex">
            {t("demo.nav.signIn")}
          </span>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-7xl lg:grid-cols-12">
          <div className="border-b border-[#23201c] px-6 py-14 lg:col-span-5 lg:border-e lg:border-b-0 lg:py-24">
            <div className="rise">
              <p className="font-mono text-[11px] tracking-[0.2em] text-[#b5532f] uppercase">
                {t("demo.eyebrow")}
              </p>
              <h1 className="mt-6 font-display text-4xl leading-[1.08] font-semibold uppercase sm:text-5xl">
                {t("demo.heroTitle")}
              </h1>
              <p className="mt-8 max-w-md text-base leading-relaxed text-[#4a453e]">
                {t("demo.heroSubtitle")}
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <a
                  href="#start"
                  className="bg-[#23201c] px-6 py-3.5 text-xs tracking-[0.15em] text-[#ece6dc] uppercase transition hover:bg-[#b5532f]"
                >
                  {t("demo.ctaPrimary")}
                </a>
                <a
                  href="#start"
                  className="border border-[#23201c] px-6 py-3.5 text-xs tracking-[0.15em] uppercase transition hover:bg-[#23201c] hover:text-[#ece6dc]"
                >
                  {t("demo.ctaSecondary")}
                </a>
              </div>
            </div>
          </div>

          <div className="px-6 py-14 lg:col-span-7 lg:py-24">
            <div className="rise" style={{ animationDelay: "0.15s" }}>
              <div className="relative ps-10 pt-8">
                {/* dimension lines, drawing-style */}
                <div
                  aria-hidden="true"
                  className="absolute start-10 end-0 top-0 flex items-center gap-2 font-mono text-[11px] text-[#23201c]/70"
                >
                  <span className="h-px flex-1 bg-[#23201c]/50" />
                  <span>4 200</span>
                  <span className="h-px flex-1 bg-[#23201c]/50" />
                </div>
                <div
                  aria-hidden="true"
                  className="absolute start-0 top-8 bottom-0 flex flex-col items-center gap-2 font-mono text-[11px] text-[#23201c]/70"
                >
                  <span className="w-px flex-1 bg-[#23201c]/50" />
                  <span className="[writing-mode:vertical-rl]">2 800</span>
                  <span className="w-px flex-1 bg-[#23201c]/50" />
                </div>
                <BeforeAfterSlider
                  className="aspect-[3/2] border border-[#23201c]"
                  labelClassName="bg-[#ece6dc] px-2 py-1 font-mono tracking-[0.15em] uppercase"
                  handleClassName="rounded-none border border-[#23201c] bg-[#ece6dc]"
                  before={<RoomIllustration variant="shell" className="size-full" />}
                  after={<RoomIllustration variant="finished" palette={palette} className="size-full" />}
                />
              </div>
              <p className="mt-4 text-end font-mono text-[11px] tracking-[0.15em] text-[#23201c]/60 uppercase">
                {t("demo.stages.bare_shell")} / {t("demo.stages.finished")} — {t("demo.sliderHint")}
              </p>
            </div>
          </div>
        </section>

        <section id="start" className="border-y border-[#23201c] bg-[#e4dccf]">
          <div className="mx-auto max-w-7xl px-6 py-10">
            <PromptBar
              chipClassName="border border-[#23201c] px-3 py-1.5"
              inputClassName="border border-[#23201c] bg-[#ece6dc] px-3 py-3 placeholder:text-[#23201c]/40"
              buttonClassName="bg-[#b5532f] px-6 py-3 text-xs tracking-[0.12em] text-white uppercase"
            />
          </div>
        </section>

        <section id="how" className="mx-auto max-w-7xl px-6 py-24">
          <h2 className="font-display text-2xl font-semibold uppercase">{t("demo.howTitle")}</h2>
          <ol className="mt-12 grid border-s border-t border-[#23201c] md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step} className="border-e border-b border-[#23201c] bg-[#ece6dc] p-8">
                <span className="font-display text-5xl font-semibold text-[#b5532f]">{i + 1}</span>
                <h3 className="mt-6 text-lg font-medium">{t(`demo.steps.${step}.title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4a453e]">{t(`demo.steps.${step}.text`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="audience" className="bg-[#23201c] text-[#ece6dc]">
          <div className="mx-auto grid max-w-7xl gap-12 px-6 py-24 md:grid-cols-3">
            {AUDIENCE.map((key, i) => (
              <Reveal key={key} delay={i * 0.1}>
                <p className="font-mono text-[11px] tracking-[0.2em] text-[#d9886a] uppercase">
                  {t("demo.audienceTitle")}
                </p>
                <h3 className="mt-4 font-display text-xl font-semibold uppercase">
                  {t(`demo.audience.${key}.title`)}
                </h3>
                <p className="mt-4 text-sm leading-relaxed text-[#ece6dc]/70">
                  {t(`demo.audience.${key}.text`)}
                </p>
              </Reveal>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-8 font-mono text-[11px] text-[#23201c]/60 sm:flex-row sm:justify-between">
        <span>{t("demo.disclaimer")}</span>
        <Link href="/" className="underline underline-offset-4">
          {t("common.allDirections")}
        </Link>
      </footer>
    </div>
  );
}
