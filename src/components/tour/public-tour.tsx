"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState } from "react";
import type { ViewerApi } from "@/components/three/plan-viewer";
import { Viewer3d } from "@/components/three/viewer-loader";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { CompareView } from "@/components/workspace/compare-view";
import { brand } from "@/config/brand";
import type { TargetStage } from "@/config/generation";
import { formatArea, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PublicTour as Tour } from "@/server/tours/public";
import { useTourAnalytics } from "./analytics";
import { LeadForm } from "./lead-form";

export interface TourContacts {
  name: string | null;
  phone: string | null;
  phoneDisplay: string | null;
  phoneHref: string | null;
  email: string | null;
}

/** The buyer's page: finish packages first, then 3D, before/after, facts, contacts and the request form. */
export function PublicTour({
  tour,
  contacts,
  embed,
}: {
  tour: Tour;
  contacts: TourContacts;
  embed: boolean;
}) {
  const t = useTranslations("tour");
  const tStage = useTranslations("generation.stages");
  const locale = useLocale();
  const [packageId, setPackageId] = useState(tour.packages[0]?.id ?? null);
  const pkg = tour.packages.find((p) => p.id === packageId) ?? null;
  const analytics = useTourAnalytics(tour.slug, packageId);
  const viewer = useRef<ViewerApi | null>(null);
  const base = `/api/public/tours/${tour.slug}`;
  const renders = useMemo(
    () => (packageId ? (tour.renders[packageId] ?? []) : []),
    [tour.renders, packageId],
  );
  const [compareIndex, setCompareIndex] = useState(0);
  const area = useCallback((m2: number) => formatArea(m2, tour.areaUnit, locale), [tour.areaUnit, locale]);
  const money = (n: number) => formatMoney(n, tour.currency, locale);
  const styleName = (key: string | null) => tour.styles.find((s) => s.key === key)?.name ?? "";
  const photoName = (id: string) => tour.photos.find((p) => p.id === id)?.name ?? "";
  const watermark = tour.entitlements.watermark ? t("watermark", { brand: brand.name }) : null;

  const choose = (id: string) => {
    if (id === packageId) return;
    setPackageId(id);
    setCompareIndex(0);
    analytics.selectPackage(id);
  };

  const photoSource = useCallback(
    (assetId: string) => {
      const render = renders.find((r) => r.assetId === assetId);
      return {
        before: `${base}/photos/${assetId}`,
        after: render ? `${base}/renders/${render.jobId}/${render.n}` : null,
      };
    },
    [renders, base],
  );
  const finish = useMemo(
    () => (pkg ? { stage: pkg.stage as TargetStage, style: pkg.style, furniture: pkg.furniture } : undefined),
    [pkg],
  );
  const onActivity = useCallback(
    (kind: "mode" | "photo") => analytics.track({ type: kind, packageId }),
    [analytics, packageId],
  );

  const facts = [
    tour.facts.areaM2 !== null && { label: t("facts.area"), value: area(tour.facts.areaM2) },
    tour.facts.rooms !== null && { label: t("facts.rooms"), value: String(tour.facts.rooms) },
    tour.facts.floor !== null && { label: t("facts.floor"), value: String(tour.facts.floor) },
    tour.facts.price !== null && { label: t("facts.price"), value: money(tour.facts.price) },
  ].filter(Boolean) as { label: string; value: string }[];

  const current = renders[compareIndex] ?? renders[0];

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-6xl flex-col gap-8",
        embed ? "p-3" : "px-4 py-6 sm:px-6 sm:py-10",
      )}
    >
      {!embed && (
        <header className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-muted">{tour.organization.name}</span>
          <LocaleSwitcher
            itemClassName="text-muted hover:text-foreground"
            activeClassName="bg-foreground text-background hover:text-background"
          />
        </header>
      )}

      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-3xl font-light sm:text-5xl">{tour.title}</h1>
        {facts.length > 0 && (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="facts">
            {facts.map((f) => (
              <div key={f.label} className="flex gap-1.5">
                <dt className="text-muted">{f.label}</dt>
                <dd className="tabular-nums">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {tour.packages.length > 0 && (
        <section aria-labelledby="packages-title" className="flex flex-col gap-3">
          <h2 id="packages-title" className="caps text-xs text-muted">
            {t("packages")}
          </h2>
          <div
            role="radiogroup"
            aria-labelledby="packages-title"
            className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] sm:px-0"
            data-testid="package-switcher"
          >
            {tour.packages.map((p) => {
              const active = p.id === packageId;
              const style = tour.styles.find((s) => s.key === p.style);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => choose(p.id)}
                  className={cn(
                    "flex min-w-[13rem] snap-start flex-col gap-2 rounded-2xl border p-4 text-start transition",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-surface hover:border-foreground/40",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{p.name}</span>
                    {style && (
                      <span className="flex" aria-hidden>
                        {style.swatches.map((c) => (
                          <span
                            key={c}
                            className="-ms-1 size-4 rounded-full border border-white"
                            style={{ background: c }}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                  <span className={cn("text-xs", active ? "text-background/70" : "text-muted")}>
                    {[
                      tStage(p.stage as TargetStage),
                      p.style && styleName(p.style),
                      p.stage === "finished" && (p.furniture ? t("withFurniture") : t("noFurniture")),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {p.price !== null && (
                    <span className="text-sm tabular-nums">
                      {t("packagePrice", { price: money(p.price) })}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {tour.plan ? (
        <Viewer3d
          plan={tour.plan}
          styles={tour.styles}
          photos={tour.photos.map((p) => ({ id: p.id, name: p.name }))}
          finish={finish}
          photoSource={photoSource}
          onActivity={onActivity}
          apiRef={viewer}
          watermark={watermark}
          formatArea={area}
          exports={false}
        />
      ) : null}

      {current && (
        <section aria-labelledby="compare-title" className="flex flex-col gap-3">
          <h2 id="compare-title" className="caps text-xs text-muted">
            {t("beforeAfter")}
          </h2>
          <div
            className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-[#1f1d1a] text-[#f4f1ea]"
            data-testid="tour-compare"
          >
            <CompareView
              key={`${current.jobId}-${current.n}`}
              before={`${base}/photos/${current.assetId}`}
              after={`${base}/renders/${current.jobId}/${current.n}`}
              alt={photoName(current.assetId)}
            />
            {watermark && (
              <span
                aria-hidden
                className="pointer-events-none absolute end-3 top-3 rounded-full bg-black/40 px-2 py-0.5 text-[10px]"
              >
                {watermark}
              </span>
            )}
          </div>
          {renders.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {renders.map((r, i) => (
                <button
                  key={`${r.jobId}-${r.n}`}
                  type="button"
                  onClick={() => setCompareIndex(i)}
                  aria-pressed={i === compareIndex}
                  aria-label={photoName(r.assetId)}
                  className={cn(
                    "shrink-0 overflow-hidden rounded-lg border-2",
                    i === compareIndex ? "border-foreground" : "border-transparent",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect */}
                  <img
                    src={`${base}/photos/${r.assetId}?variant=thumb`}
                    alt=""
                    className="h-16 w-24 object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        {(contacts.name || contacts.phone || contacts.email) && (
          <section
            aria-labelledby="contacts-title"
            className="flex flex-col gap-2 text-sm"
            data-testid="contacts"
          >
            <h2 id="contacts-title" className="caps text-xs text-muted">
              {t("contacts")}
            </h2>
            {contacts.name && <p className="text-base">{contacts.name}</p>}
            {contacts.phone && contacts.phoneHref && (
              <a
                href={contacts.phoneHref}
                className="text-lg tabular-nums underline-offset-4 hover:underline"
                dir="ltr"
              >
                {contacts.phoneDisplay}
              </a>
            )}
            {contacts.email && (
              <a href={`mailto:${contacts.email}`} className="underline-offset-4 hover:underline">
                {contacts.email}
              </a>
            )}
          </section>
        )}
        <div className="lg:col-start-2">
          <LeadForm
            slug={tour.slug}
            locale={locale}
            packageId={packageId}
            packageName={pkg?.name ?? null}
            session={() => analytics.session.current}
            snapshot={() => viewer.current?.snapshot() ?? null}
          />
        </div>
      </div>

      <footer className="flex flex-col gap-2 border-t border-border pt-4 text-xs text-muted">
        <p data-testid="disclaimer">{tour.disclaimer || t("disclaimer")}</p>
        {tour.entitlements.watermark && <p>{t("madeWith", { brand: brand.name })}</p>}
      </footer>
    </div>
  );
}
