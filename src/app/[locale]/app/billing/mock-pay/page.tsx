import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { MockPay } from "@/components/billing/billing-actions";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Card } from "@/components/ui/field";
import { formatMoney } from "@/lib/format";
import { resolveLocale } from "@/lib/locale-params";
import { mockEnabled } from "@/server/billing/providers/mock";
import { billingRepo } from "@/server/billing/service";
import { AccessError, loadOrgContext } from "@/server/org-context";
import { requirePageSession } from "@/server/page-session";

/** The test provider's payment page: no money moves; only when PAYMENTS_MOCK allows it. */
export default function MockPayPage({ params, searchParams }: PageProps<"/[locale]/app/billing/mock-pay">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <MockPayment params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function MockPayment({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!mockEnabled()) notFound();
  const locale = await resolveLocale(params);
  const query = await searchParams;
  const session = await requirePageSession(locale, "/app/billing");
  let ctx;
  try {
    ctx = await loadOrgContext(session.user.id, session.session.activeOrganizationId);
  } catch (error) {
    if (error instanceof AccessError) redirect(`/${locale}/app`);
    throw error;
  }
  const payment = await billingRepo(ctx).payment(String(query.payment ?? ""));
  if (!payment || payment.provider !== "mock" || payment.status !== "pending") notFound();
  const back = String(query.return ?? "");
  const returnUrl = back.startsWith(process.env.BETTER_AUTH_URL ?? "\u0000")
    ? back
    : `/${locale}/app/billing?paid=1`;
  const t = await getTranslations("billing.mock");
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 py-10">
      <Card className="flex flex-col gap-4">
        <p className="caps text-xs text-faint">{t("badge")}</p>
        <h1 className="font-serif text-3xl font-light">{t("title")}</h1>
        <p className="font-serif text-4xl font-light tabular-nums" data-testid="mock-amount">
          {formatMoney(Number(payment.amount), payment.currency, locale)}
        </p>
        <p className="text-sm text-muted">{t("hint")}</p>
        <MockPay paymentId={payment.id} returnUrl={returnUrl} />
      </Card>
    </div>
  );
}
