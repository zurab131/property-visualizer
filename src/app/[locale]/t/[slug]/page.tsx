import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PublicTour } from "@/components/tour/public-tour";
import { resolveLocale } from "@/lib/locale-params";
import { formatPhone, telHref } from "@/lib/phone";
import { loadPublicTour } from "@/server/tours/public";

export async function generateMetadata({ params }: PageProps<"/[locale]/t/[slug]">): Promise<Metadata> {
  const { slug, locale } = await params;
  const tour = await loadPublicTour(slug, locale);
  // Tours are shared by link, not listed: keep them out of search engines.
  return { title: tour?.title ?? "", robots: { index: false, follow: false } };
}

export default function TourPage({ params, searchParams }: PageProps<"/[locale]/t/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <Tour params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Tour({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await resolveLocale(params);
  const { slug } = await params;
  const embed = (await searchParams).embed === "1";
  const tour = await loadPublicTour(slug, locale);
  if (!tour) notFound();

  if (embed && !tour.entitlements.embed) {
    const t = await getTranslations("tour");
    return (
      <main className="grid min-h-screen place-items-center p-6 text-center text-sm text-muted">
        <p>
          {t("embedUnavailable")}{" "}
          <a
            href={`/${locale}/t/${slug}`}
            target="_blank"
            rel="noopener"
            className="underline underline-offset-4"
          >
            {t("openTour")}
          </a>
        </p>
      </main>
    );
  }

  const country = tour.organization.country;
  const phone = tour.contacts.phone;
  return (
    <main id="main" className="flex-1 bg-background">
      <PublicTour
        tour={tour}
        embed={embed}
        contacts={{
          name: tour.contacts.name,
          email: tour.contacts.email,
          phone,
          phoneDisplay: phone ? formatPhone(phone, country) : null,
          phoneHref: phone ? telHref(phone, country) : null,
        }}
      />
    </main>
  );
}
