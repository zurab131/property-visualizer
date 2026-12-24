import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFrame, input } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { resolveLocale } from "@/lib/locale-params";
import { operationPrices } from "@/server/admin-service";
import { setPricesAction } from "../actions";

const knownOps = ["renovation", "floorplan"] as const;
const knownOptions = ["base", "hd", "furniture"] as const;

export default function PricingPage({ params }: PageProps<"/[locale]/app/admin/pricing">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Pricing params={params} />
    </Suspense>
  );
}

async function Pricing({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  return (
    <AdminFrame active="pricing">
      <Editor locale={locale} />
    </AdminFrame>
  );
}

async function Editor({ locale }: { locale: string }) {
  const t = await getTranslations("admin.pricing");
  const rows = await operationPrices();
  const operations = [...new Set(rows.map((r) => r.operation))];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t("hint")}</p>
      {operations.map((op) => {
        const options = rows.filter((r) => r.operation === op);
        return (
          <Card key={op}>
            <form
              action={setPricesAction}
              className="flex flex-wrap items-end gap-3"
              data-testid={`pricing-${op}`}
            >
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="operation" value={op} />
              <div className="w-full">
                <h2 className="font-medium">
                  {knownOps.find((k) => k === op) ? t(`operations.${op as (typeof knownOps)[number]}`) : op}
                </h2>
                <p className="text-xs text-muted">{t("version", { version: options[0]!.version })}</p>
              </div>
              {options.map((o) => (
                <label key={o.option} className="flex flex-col gap-1 text-xs text-muted">
                  {knownOptions.find((k) => k === o.option)
                    ? t(`options.${o.option as (typeof knownOptions)[number]}`)
                    : o.option}
                  <input
                    name={`opt_${o.option}`}
                    type="number"
                    min={0}
                    required
                    defaultValue={o.credits}
                    className={`${input} w-24`}
                  />
                </label>
              ))}
              <Button type="submit" size="sm">
                {t("save")}
              </Button>
            </form>
          </Card>
        );
      })}
    </div>
  );
}
